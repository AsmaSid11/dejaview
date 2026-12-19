import { describe, expect, it } from "vitest";
import { useMapStore } from "../../store/mapStore";
import {
  formatDistance,
  formatDuration,
  formatPeople,
  formatShare,
  formatSignedCelsius,
  rankWards,
  sceneDate,
  toolPrompt,
} from "./systemsUtils";

describe("formatting", () => {
  it("rounds free-flow time to minutes", () => {
    expect(formatDuration(20)).toBe("under 1 min");
    expect(formatDuration(754)).toBe("13 min");
    expect(formatDuration(3600)).toBe("1 h");
    expect(formatDuration(4500)).toBe("1 h 15 min");
  });

  it("switches from metres to kilometres", () => {
    expect(formatDistance(847)).toBe("850 m");
    expect(formatDistance(12_340)).toBe("12.3 km");
  });

  it("writes modelled counts without false precision", () => {
    expect(formatPeople(10_123_000)).toBe("10.1 million");
    expect(formatPeople(254_300)).toBe("2,54,300");
  });

  it("keeps a decimal only at the extremes of a share", () => {
    expect(formatShare(0.995)).toBe("99.5%");
    expect(formatShare(0.42)).toBe("42%");
    expect(formatShare(0.004)).toBe("0.4%");
  });

  it("signs temperature differences with a true minus", () => {
    expect(formatSignedCelsius(2.34)).toBe("+2.3 °C");
    expect(formatSignedCelsius(-1.05)).toBe("\u22121.1 °C");
    expect(formatSignedCelsius(0.01)).toBe("±0.0 °C");
  });

  it("dates the scene in India", () => {
    expect(sceneDate("2026-04-09T05:09:30+00:00")).toBe("9 April 2026");
  });
});

describe("rankWards", () => {
  const wards = [
    { name: "Banjara Hills", reportable: true, v: 41.2 },
    { name: "Amberpet", reportable: true, v: 44.8 },
    { name: "Cloudy", reportable: false, v: null },
    { name: "Charminar", reportable: true, v: 44.8 },
  ];
  const value = (w: (typeof wards)[number]) => w.v;

  it("puts the highest first and withheld wards last", () => {
    expect(rankWards(wards, value, "high", "").map((w) => w.name)).toEqual([
      "Amberpet",
      "Charminar",
      "Banjara Hills",
      "Cloudy",
    ]);
  });

  it("sorts lowest first and filters by name", () => {
    expect(rankWards(wards, value, "low", "").map((w) => w.name)[0]).toBe("Banjara Hills");
    expect(rankWards(wards, value, "name", "char").map((w) => w.name)).toEqual(["Charminar"]);
  });
});

describe("tool points", () => {
  it("collects two points for a route, then starts over", () => {
    const s = useMapStore.getState();
    s.setSystems({ tool: "route", points: [] });
    s.addToolPoint([78.4, 17.4]);
    s.addToolPoint([78.5, 17.4]);
    expect(useMapStore.getState().systems.points).toHaveLength(2);
    s.addToolPoint([78.6, 17.5]);
    expect(useMapStore.getState().systems.points).toEqual([[78.6, 17.5]]);
    expect(toolPrompt("route", 1)).toMatch(/destination/);
  });

  it("keeps one point for reach and ignores clicks without a tool", () => {
    const s = useMapStore.getState();
    s.setSystems({ tool: "reach", points: [] });
    s.addToolPoint([78.4, 17.4]);
    s.addToolPoint([78.45, 17.41]);
    expect(useMapStore.getState().systems.points).toEqual([[78.45, 17.41]]);
    s.setSystems({ tool: "none", points: [] });
    s.addToolPoint([78.4, 17.4]);
    expect(useMapStore.getState().systems.points).toEqual([]);
  });
});
