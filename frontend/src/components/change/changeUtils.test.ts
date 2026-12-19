import { describe, expect, it } from "vitest";
import type { AreaChange } from "../../types";
import {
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
