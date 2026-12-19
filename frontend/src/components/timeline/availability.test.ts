import { describe, expect, it } from "vitest";
import type { DatasetEntry } from "../../types";
import { buildTracks, trackDomain } from "./availability";

function dataset(partial: Partial<DatasetEntry>): DatasetEntry {
  return {
    id: "ds",
    name: "Dataset",
    provider: "p",
    url: "https://example.org",
    licence: "CC BY 4.0",
    attribution: "a",
    coverage: "global",
    observation: "epochs",
    access_method: "http",
    method: "observed",
    phase: 1,
    status: "planned",
    verified: true,
    ...partial,
  } as DatasetEntry;
}

describe("buildTracks", () => {
  const ghsl = dataset({
    id: "ghsl",
    name: "GHSL",
    resolution_m: 100,
    epochs: [
      { year: 1980, label: "1980", method: "derived" },
      { year: 1975, label: "1975", method: "derived" },
      { year: 2030, label: "2030", method: "simulated", note: "Projection" },
    ],
  });

  it("sorts markers and marks every interval between epochs as a gap", () => {
    const [track] = buildTracks([ghsl]);
    expect(track!.markers.map((m) => m.year)).toEqual([1975, 1980, 2030]);
    expect(track!.gaps).toEqual([
      expect.objectContaining({ from: 1975, to: 1980 }),
      expect.objectContaining({ from: 1980, to: 2030 }),
    ]);
  });

  it("never treats planned data as ingested", () => {
    const [track] = buildTracks([ghsl]);
    expect(track!.markers.every((m) => !m.ingested)).toBe(true);
    expect(track!.markers[2]!.tooltip).toContain("simulated");
    expect(track!.markers[2]!.tooltip).toContain("Projection");
  });

  it("marks only built epochs as ingested and links them to their series", () => {
    const [track] = buildTracks([ghsl], (_, e) => ({
      ingested: e.year !== 2030,
      seriesId: "ghsl-built-up",
      epochId: String(e.year),
    }));
    expect(track!.markers.map((m) => m.ingested)).toEqual([true, true, false]);
    expect(track!.markers[0]!.epochId).toBe("1975");
    expect(track!.markers[2]!.seriesId).toBeNull();
    expect(track!.markers[2]!.tooltip).toContain("not ingested");
  });

  it("has no gap between consecutive years", () => {
    const [track] = buildTracks([
      dataset({
        epochs: [
          { year: 2020, label: "2020", method: "observed" },
          { year: 2021, label: "2021", method: "observed" },
        ],
      }),
    ]);
    expect(track!.gaps).toEqual([]);
  });

  it("skips datasets without epochs and unused datasets", () => {
    expect(buildTracks([dataset({ epochs: [] }), dataset({ status: "not_used" })])).toEqual([]);
  });

  it("pads the domain and always reaches today", () => {
    expect(trackDomain(buildTracks([ghsl]), 2026)).toEqual([1973, 2032]);
    expect(trackDomain([], 2026)).toEqual([2016, 2026]);
  });
});
