import { describe, expect, it } from "vitest";
import type { AreaChange } from "../../types";
import {
  areaName,
  areaSentences,
  defaultChangePair,
  formatArea,
  formatSigned,
  laterEpochs,
  seasonText,
  sortAreas,
  transitionShade,
} from "./changeUtils";

function area(name: string, water: [number, number] | null, built?: [number, number]): AreaChange {
  return {
    id: name,
    name,
    kind: "ward",
    area_m2: 1e6,
    observed_fraction: water ? 0.95 : 0.4,
    reportable: water !== null,
    classes: water
      ? [{ class_id: "water", before_m2: water[0], after_m2: water[1], gained_m2: 0, lost_m2: 0 }]
      : [],
    built_up: built
      ? {
          from_year: 1990,
          to_year: 2020,
          from_note: null,
          to_note: null,
          from_m2: built[0],
          to_m2: built[1],
          transitions_m2: [],
        }
      : null,
  };
}

describe("formatArea", () => {
  it("switches to km² from one square kilometre", () => {
    expect(formatArea(57_700_000)).toBe("57.7 km²");
    expect(formatArea(250_000)).toBe("25 ha");
    expect(formatArea(9_000)).toBe("0.9 ha");
  });

  it("uses a true minus sign and an explicit plus", () => {
    expect(formatSigned(-2_000_000)).toBe("\u22122.0 km²");
    expect(formatSigned(30_000)).toBe("+3 ha");
    expect(formatSigned(0)).toBe("0 ha");
  });
});

describe("epoch pairs", () => {
  const epochs = [{ id: "c1990" }, { id: "c2005" }, { id: "c2023" }];

  it("defaults to the widest span", () => {
    expect(defaultChangePair(epochs)).toEqual(["c1990", "c2023"]);
    expect(defaultChangePair(epochs.slice(0, 1))).toBeNull();
  });

  it("only offers later epochs as the second", () => {
    expect(laterEpochs(epochs, "c2005").map((e) => e.id)).toEqual(["c2023"]);
    expect(laterEpochs(epochs, "c2023")).toEqual([]);
    expect(laterEpochs(epochs, null)).toEqual([]);
  });

  it("names the median acquisition day", () => {
    expect(
      seasonText({
        id: "c1990",
        label: "c. 1990",
        date_range: { start: "1989-10-01", end: "1991-12-31" },
        platforms: ["landsat-5"],
        scene_count: 6,
        median_day_of_year: 350,
      }),
    ).toBe("16 Dec");
  });
});

describe("sortAreas", () => {
  const items = [
    area("Begumpet", [100, 40], [10, 50]),
    area("Amberpet", [100, 90], [10, 90]),
    area("Cloudy", null),
    area("Darulshifa", [0, 50], [10, 20]),
  ];

  it("puts the largest water loss first and withheld areas last", () => {
    expect(sortAreas(items, "water", "").map((a) => a.name)).toEqual([
      "Begumpet",
      "Amberpet",
      "Darulshifa",
      "Cloudy",
    ]);
  });

  it("puts the largest built-up gain first", () => {
    expect(sortAreas(items, "built", "").map((a) => a.name)).toEqual([
      "Amberpet",
      "Begumpet",
      "Darulshifa",
      "Cloudy",
    ]);
  });

  it("filters by name without case", () => {
    expect(sortAreas(items, "name", "PET").map((a) => a.name)).toEqual(["Amberpet", "Begumpet"]);
  });
});

describe("transitionShade", () => {
  it("scales off-diagonal cells to the largest change and leaves the diagonal blank", () => {
    const m = [
      [10, 2, 0],
      [4, 50, 1],
      [0, 0, 99],
    ];
    expect(transitionShade(m, 1, 0)).toBe(1);
    expect(transitionShade(m, 0, 1)).toBe(0.5);
    expect(transitionShade(m, 2, 2)).toBe(0);
  });
});

describe("areaSentences", () => {
  const e = (start: string, end: string) =>
    ({ date_range: { start, end } }) as Parameters<typeof areaSentences>[1]["from_epoch"];
  const report = {
    from_epoch: e("1990-12-26", "1992-12-31"),
    to_epoch: e("2022-10-31", "2024-12-31"),
  };
  const text = (a: AreaChange) => areaSentences(a, report).map((s) => s.text);

  it("says how many times building grew and which way water went", () => {
    expect(text(area("Ward 1 X", [1_000_000, 400_000], [1_000_000, 2_500_000]))).toEqual([
      "Buildings cover 2.5 times as much land: 1.0 km² in 1990, 2.5 km² in 2020.",
      "60 ha less open water in 2022–24 than in 1990–92.",
    ]);
  });

  it("keeps both building figures in one unit", () => {
    expect(text(area("Ward 121 Kukatpally", [0, 15_000], [700_000, 1_440_000]))).toEqual([
      "Buildings cover 2.1 times as much land: 0.7 km² in 1990, 1.4 km² in 2020.",
      "About the same amount of open water in 2022–24 as in 1990–92.",
    ]);
  });

  it("does not call a small water difference a change", () => {
    // Khairatabad: mostly Hussain Sagar, whose own change is within the uncertainty.
    expect(text(area("Ward 91 Khairatabad", [4_658_400, 4_343_400]))[1]).toBe(
      "About the same amount of open water in 2022–24 as in 1990–92.",
    );
  });

  it("says it cannot tell when figures are withheld", () => {
    expect(text(area("Ward 2 Y", null))[0]).toMatch(/^We can't tell/);
  });

  it("splits the ward number from the name", () => {
    expect(areaName(area("Ward 104 Kondapur", null))).toEqual({
      title: "Kondapur",
      ward: "Ward 104",
    });
  });
});
