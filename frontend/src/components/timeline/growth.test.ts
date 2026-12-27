import { describe, expect, it } from "vitest";
import type { TimelineEpoch, TimelineSeries } from "../../types";
import { filmEpochs, growthText, orderedSeries, projection, yearText } from "./growth";

const epoch = (year: number, built: number | null, extra: Partial<TimelineEpoch> = {}) =>
  ({
    id: String(year),
    label: String(year),
    year,
    method: "derived",
    available: true,
    built_up_m2: built,
    ...extra,
  }) as TimelineEpoch;
const series = (id: string, epochs: TimelineEpoch[], available = true) =>
  ({ id, epochs, available }) as TimelineSeries;

const ghsl = series("ghsl-built-up", [
  epoch(1975, 80e6),
  epoch(2020, 288e6),
  epoch(2025, 299e6, { method: "simulated" }),
  epoch(2030, 306e6, { method: "simulated" }),
]);

describe("growth film", () => {
  it("never plays a projection as history", () => {
    expect(filmEpochs(ghsl).map((e) => e.year)).toEqual([1975, 2020]);
    expect(projection(ghsl)?.year).toBe(2030);
  });

  it("compares each year with the first one, and says nothing without figures", () => {
    expect(growthText(ghsl, ghsl.epochs[1]!)).toBe("3.6 times as much as in 1975");
    expect(growthText(ghsl, ghsl.epochs[0]!)).toBeNull();
    const unknown = series("ghsl-built-up", [epoch(1975, null), epoch(2020, null)]);
    expect(growthText(unknown, unknown.epochs[1]!)).toBeNull();
  });

  it("shows the years the pictures were taken", () => {
    const range = { date_range: { start: "1990-12-26", end: "1992-12-31" } };
    expect(yearText(epoch(1990, null, range))).toBe("1990–92");
    expect(yearText(epoch(1995, null))).toBe("1995");
  });

  it("puts the growth film first and leaves out what is not built", () => {
    const all = [series("worldcover", []), series("landsat-true-colour", [], false), ghsl];
    expect(orderedSeries(all).map((s) => s.id)).toEqual(["ghsl-built-up", "worldcover"]);
  });
});
