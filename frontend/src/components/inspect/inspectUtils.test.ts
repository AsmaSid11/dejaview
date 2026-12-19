import { describe, expect, it } from "vitest";
import type { Selection } from "../../store/mapStore";
import type { Provenance } from "../../types";
import { formatDistance, inspectedPoint, mergeProvenance } from "./inspectUtils";

const prov = (source_id: string, start: string, end: string): Provenance => ({
  attribution: "a",
  dataset_name: source_id,
  date_range: { start, end },
  licence: "l",
  method: "observed",
  processing: "p",
  provider: "p",
  source_id,
  url: "https://example.org",
});

describe("inspectedPoint", () => {
  it("returns the clicked point for pins and features", () => {
    const pin: Selection = { kind: "point", lngLat: [78.4, 17.4] };
    expect(inspectedPoint(pin)).toEqual({ lat: 17.4, lon: 78.4 });
  });

  it("ignores gazetteer places and empty selections", () => {
    const place: Selection = {
      kind: "place",
      lngLat: [78.4, 17.4],
      name: "X",
      placeKind: "suburb",
      osmId: "n1",
      provenance: [],
    };
    expect(inspectedPoint(place)).toBeNull();
    expect(inspectedPoint(null)).toBeNull();
  });
});

describe("mergeProvenance", () => {
  it("keeps one entry per source with the widest date range", () => {
    const out = mergeProvenance([
      prov("lakes", "1988-10-01", "1992-12-31"),
      prov("ghsl", "1975-01-01", "2030-12-31"),
      prov("lakes", "2022-10-01", "2024-12-31"),
    ]);
    expect(out.map((p) => p.source_id)).toEqual(["lakes", "ghsl"]);
    expect(out[0]!.date_range).toEqual({ start: "1988-10-01", end: "2024-12-31" });
  });
});

describe("formatDistance", () => {
  it("says when the point is inside the feature", () => {
    expect(formatDistance(0)).toBe("contains this point");
    expect(formatDistance(437)).toBe("440 m away");
    expect(formatDistance(1234)).toBe("1.2 km away");
  });
});
