import { SCENARIO_POINTS, type ScenarioState } from "../../store/mapStore";
import type { ScenarioCase, ScenarioFigure, ScenarioRequest } from "../../types";
import { formatDistance, formatShare } from "../systems/systemsUtils";

const MINUS = "\u2212";
const EMPTY = "—";

/** About 0.1 m, so the request, its id and the cache key stay short and stable. */
const at = ([lon, lat]: [number, number]) => ({
  lon: Number(lon.toFixed(6)),
  lat: Number(lat.toFixed(6)),
});

/** The API request for the current inputs, or null while something is still missing. */
export function scenarioRequest(s: ScenarioState, cityId: string): ScenarioRequest | null {
  const p = s.points.map(at);
  if (p.length < SCENARIO_POINTS[s.case].length) return null;
  switch (s.case) {
    case "road_closure":
      return {
        case: s.case,
        city_id: cityId,
        closed_at: p[0]!,
        origin: p[1]!,
        destination: p[2]!,
      };
    case "corridor":
      return {
        case: s.case,
        city_id: cityId,
        start: p[0]!,
        end: p[1]!,
        origin: p[2]!,
        destination: p[3]!,
        speed_kph: s.speedKph,
      };
    case "lake_restoration":
      return s.lakeId && s.epochId
        ? { case: s.case, city_id: cityId, lake_id: s.lakeId, epoch_id: s.epochId }
        : null;
    case "added_green":
      return {
        case: s.case,
        city_id: cityId,
        center: p[0]!,
        radius_m: s.radiusM,
        share_percent: s.sharePercent,
      };
  }
}

/** What the next map click sets, or null when no click is awaited. */
export function scenarioPrompt({ case: id, points }: ScenarioState): string | null {
  const next = SCENARIO_POINTS[id][points.length];
  if (next) return `Click ${next}.`;
  return id === "added_green" ? "Click again to move the circle." : null;
}

export function formatFigure(unit: ScenarioFigure["unit"], value: number): string {
  switch (unit) {
    case "s":
      return `${(value / 60).toFixed(1)} min`;
    case "m":
      return formatDistance(value);
    case "m2": {
      const ha = value / 10_000;
      return `${ha.toLocaleString("en-IN", { maximumFractionDigits: ha < 100 ? 1 : 0 })} ha`;
    }
    case "share":
      return formatShare(value);
  }
}

export function figureCells(f: ScenarioFigure): { now: string; scenario: string; change: string } {
  const cell = (v: number | null | undefined) =>
    v === null || v === undefined ? EMPTY : formatFigure(f.unit, v);
  const d = f.difference;
  let change = EMPTY;
  if (d !== null && d !== undefined) {
    // A share changes by percentage points, not by percent.
    const size =
      f.unit === "share"
        ? `${(Math.abs(d) * 100).toFixed(1)} pts`
        : formatFigure(f.unit, Math.abs(d));
    change = d === 0 ? "none" : `${d > 0 ? "+" : MINUS}${size}`;
  }
  return { now: cell(f.now), scenario: cell(f.scenario), change };
}

/** The biggest limit of each what-if, said before its answer. */
export const CAUTION: Record<ScenarioCase, string> = {
  road_closure: "Empty roads only. Real traffic would make a detour slower.",
  corridor: "A straight line on empty roads. It ignores buildings, land and cost.",
  lake_restoration: "This is about the water's surface only, not depth, rain or flooding.",
  added_green: "This shows room for trees. It does not say how much cooler it would get.",
};

/** Figure names from the API in plain words. */
export const figureLabel = (label: string) =>
  label === "Free-flow time" ? "Time on empty roads" : label;
