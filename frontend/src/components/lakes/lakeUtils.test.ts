import { describe, expect, it } from "vitest";
import type { Selection } from "../../store/mapStore";
import type { LakeEpoch, LakeSummary } from "../../types";
import {
  changeDirection,
  epochSpan,
  lakeIdForSelection,
  overallChange,
  zoomForLake,
} from "./lakeUtils";

const epoch = (id: string, start: number, end: number): LakeEpoch => ({
  id,
  label: id,
  method: "observed",
  months: [10, 11, 12],
  platforms: ["landsat-5"],
  resolution_m: 30,
  scene_count: 7,
  sensor: "landsat-c2-l2-sr",
  date_range: { start: `${start}-10-01`, end: `${end}-12-31` },
  year_start: start,
  year_end: end,
});

const epochs = [epoch("c1990", 1988, 1992), epoch("c2023", 2022, 2024)];

const lake = (first: number | null, last: number | null, unc = 10_000): LakeSummary => ({
  id: "r1",
  osm_id: "r1",
  name: "Test Tank",
  lat: 17,
  lon: 78,
  osm_area_m2: 0,
  areas: [
    {
      epoch_id: "c1990",
      area_m2: first,
      water_pixels: 0,
      shoreline_uncertainty_m2: unc,
      unobserved_fraction: 0,
      median_clear_observations: 5,
    },
    {
      epoch_id: "c2023",
      area_m2: last,
      water_pixels: 0,
      shoreline_uncertainty_m2: unc,
      unobserved_fraction: 0,
      median_clear_observations: 5,
    },
  ],
});

describe("changeDirection", () => {
  it("claims no change within the summed shoreline uncertainty", () => {
    expect(changeDirection(lake(100_000, 81_000), epochs)).toBe(0);
  });

  it("reports loss and gain beyond the uncertainty", () => {
    expect(changeDirection(lake(100_000, 70_000), epochs)).toBe(-1);
    expect(changeDirection(lake(100_000, 130_000), epochs)).toBe(1);
  });

  it("returns null when an epoch was unobserved", () => {
    expect(changeDirection(lake(null, 70_000), epochs)).toBeNull();
    expect(overallChange(lake(100_000, null), epochs)).toBeNull();
  });
});

describe("lakeIdForSelection", () => {
  const feature = (osmType: string | undefined, id: number | null): Selection => ({
    kind: "feature",
    lngLat: [78, 17],
    layerId: "water",
    layerLabel: "Water",
    sourceLayer: "water",
    featureId: id,
    name: null,
    tags: osmType ? { osm_type: osmType } : {},
    provenance: [],
  });

  it("maps OSM element types onto lake ids", () => {
    expect(lakeIdForSelection(feature("relation", 39024))).toBe("r39024");
    expect(lakeIdForSelection(feature("way", 12))).toBe("w12");
  });

  it("returns null without a type or id", () => {
    expect(lakeIdForSelection(feature(undefined, 12))).toBeNull();
    expect(lakeIdForSelection(feature("way", null))).toBeNull();
    expect(lakeIdForSelection({ kind: "point", lngLat: [78, 17] })).toBeNull();
  });
});

describe("epochSpan", () => {
  it("names the season window and years", () => {
    // Searched 1988 to 1992, but the scenes used start in 1990.
    const used = { start: "1990-12-26", end: "1992-12-31" };
    expect(epochSpan({ ...epochs[0]!, date_range: used })).toBe("Oct–Dec 1990–1992");
  });
});

describe("zoomForLake", () => {
  it("steps back for big lakes and stays within sensible limits", () => {
    const big = zoomForLake(lake(20_000_000, 8_000_000), 400);
    const small = zoomForLake(lake(300_000, 200_000), 400);
    expect(big).toBeLessThan(small);
    expect(big).toBeGreaterThan(11);
    expect(zoomForLake(lake(null, 900), 400)).toBe(15);
  });
});
