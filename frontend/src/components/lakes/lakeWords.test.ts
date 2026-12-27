import { describe, expect, it } from "vitest";
import type { LakeEpoch, LakeSummary } from "../../types";
import { lakesIn, lakeWords, middleSurprise, pitches, yearsOf } from "./lakeWords";

const epoch = (id: string, start: string, end: string) =>
  ({ id, date_range: { start, end } }) as LakeEpoch;
const epochs = [
  epoch("a", "1990-12-26", "1992-12-31"),
  epoch("b", "2004-10-13", "2006-12-06"),
  epoch("c", "2022-10-31", "2024-12-31"),
];

/** Areas and uncertainties in hectares. */
const lake = (ha: (number | null)[], unc = [0, 0, 0], name = "Test"): LakeSummary =>
  ({
    id: name,
    name,
    osm_area_m2: 0,
    areas: epochs.map((e, i) => ({
      epoch_id: e.id,
      area_m2: ha[i] === null ? null : ha[i]! * 10_000,
      shoreline_uncertainty_m2: unc[i]! * 10_000,
    })),
  }) as unknown as LakeSummary;

const words = (...a: Parameters<typeof lake>) => lakeWords(lake(...a), epochs);

describe("lakeWords", () => {
  it("words the measured loss of Mir Alam Tank", () => {
    const w = words([137.43, 116.19, 74.7], [25.74, 24.93, 13.32]);
    expect(w.headline).toBe("Lost almost half its open water");
    expect(w.short).toBe("46% less");
  });

  it("claims nothing when the change is within the shoreline uncertainty", () => {
    const w = words([476, 446.9, 437], [30, 30, 30]);
    expect([w.group, w.headline]).toEqual(["same", "No clear change in size"]);
  });

  it("does not say a lake is gone, only that no water was seen", () => {
    expect(words([27, 24, 0]).headline).toBe("No open water seen here any more");
    expect(words([24.66, 8.28, 0.27]).headline).toBe("Lost nearly all its open water");
  });

  it("words growth, including from nothing", () => {
    expect(words([97.29, 59.13, 363.87]).headline).toBe("4 times as much open water");
    expect(words([968, 232, 1608]).headline).toBe("About 66% more open water");
    expect(words([0, 0, 4]).headline).toBe("Open water now, none seen before");
    expect(words([0.09, 0, 14.58]).headline).toBe("Far more open water than before");
  });

  it("says it cannot tell when one end was hidden", () => {
    expect(words([null, 5, 5]).headline).toBe("We can't tell if this lake changed");
  });
});

describe("middleSurprise", () => {
  it("reports a dip that first-to-last hides", () => {
    expect(middleSurprise(lake([968, 232, 1608], [50, 50, 50]), epochs)).toBe(
      "In between, in 2004–06, it was smaller: 232 hectares.",
    );
    expect(middleSurprise(lake([25, 0, 65]), epochs)).toContain("no open water was seen");
  });

  it("stays quiet for steady change or differences within the uncertainty", () => {
    expect(middleSurprise(lake([137, 116, 75]), epochs)).toBeNull();
    expect(middleSurprise(lake([100, 90, 100], [10, 10, 10]), epochs)).toBeNull();
  });
});

describe("helpers", () => {
  it("rounds football pitches and skips tiny areas", () => {
    expect(pitches(627_300)).toBe("about 90 football pitches");
    expect(pitches(7_000)).toBe("about one football pitch");
    expect(pitches(900)).toBeNull();
  });

  it("uses the years of the pictures", () => {
    expect(yearsOf(epochs[0]!)).toBe("1990–92");
  });

  it("puts the biggest loss first", () => {
    const all = [lake([10, 5, 5], undefined, "small"), lake([90, 5, 5], undefined, "big")];
    expect(lakesIn(all, "less", epochs).map((l) => l.name)).toEqual(["big", "small"]);
  });
});
