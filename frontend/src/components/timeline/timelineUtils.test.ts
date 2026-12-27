import { describe, expect, it } from "vitest";
import type { TimelineEpoch, TimelineSeries } from "../../types";
import { canDifference, defaultEpoch, defaultPair, stepEpoch } from "./timelineUtils";

const epoch = (id: string, available = true, method: TimelineEpoch["method"] = "derived") =>
  ({ id, label: id, year: Number(id), method, available, tile_url: null }) as TimelineEpoch;

const series = (epochs: TimelineEpoch[], comparison: TimelineSeries["comparison"] = "difference") =>
  ({
    id: "s",
    dataset_id: "d",
    label: "S",
    description: "",
    identity: "historical",
    resolution_m: 100,
    comparison,
    comparison_note: "",
    difference: comparison === "difference" ? "built_up" : null,
    legend: [],
    available: true,
    unavailable_reason: null,
    epochs,
    provenance: {} as TimelineSeries["provenance"],
  }) as TimelineSeries;

const s = series([
  epoch("1990"),
  epoch("1995", false),
  epoch("2000"),
  epoch("2020"),
  epoch("2030", true, "simulated"),
]);

describe("stepEpoch", () => {
  it("skips epochs that are not built", () => {
    expect(stepEpoch(s, "1990", 1)).toBe("2000");
    expect(stepEpoch(s, "2000", -1)).toBe("1990");
  });

  it("stops at either end instead of wrapping", () => {
    expect(stepEpoch(s, "2030", 1)).toBeNull();
    expect(stepEpoch(s, "1990", -1)).toBeNull();
  });

  it("starts from the matching end when nothing is selected", () => {
    expect(stepEpoch(s, null, 1)).toBe("1990");
    expect(stepEpoch(s, null, -1)).toBe("2030");
  });
});

describe("defaults", () => {
  it("opens on the latest epoch that is not a projection", () => {
    expect(defaultEpoch(s)).toBe("2020");
  });

  it("compares the earliest and latest non-projected epochs", () => {
    expect(defaultPair(s)).toEqual(["1990", "2020"]);
    expect(defaultPair(series([epoch("1990")]))).toBeNull();
  });

  it("allows a difference only for difference series", () => {
    expect(canDifference(s)).toBe(true);
    expect(canDifference(series([epoch("2020")], "side_by_side"))).toBe(false);
  });
});
