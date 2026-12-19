import type { SystemsTab, SystemsTool } from "../../store/mapStore";

export const REACH_MINUTES = [5, 10, 15];

const MINUS = "\u2212";

/** Free-flow seconds as whole minutes; hours from 60 minutes. */
export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes < 1) return "under 1 min";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Metres below 1 km, else kilometres with one decimal. */
export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m / 10) * 10} m`;
  return `${(m / 1000).toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km`;
}

export function formatKm2(km2: number): string {
  return `${km2.toLocaleString("en-IN", { maximumFractionDigits: km2 < 10 ? 1 : 0 })} km²`;
}

/** Modelled counts: millions with one decimal, otherwise Indian digit grouping. */
export function formatPeople(n: number): string {
  if (n >= 1_000_000)
    return `${(n / 1_000_000).toLocaleString("en-IN", { maximumFractionDigits: 1 })} million`;
  return n.toLocaleString("en-IN", { maximumFractionDigits: 0 });
}

export function formatShare(fraction: number): string {
  const pct = fraction * 100;
  return `${pct >= 99.5 || pct < 1 ? pct.toFixed(1) : Math.round(pct)}%`;
}

export function formatCelsius(c: number): string {
  return `${c.toFixed(1)} °C`;
}

export function formatSignedCelsius(c: number): string {
  if (Math.abs(c) < 0.05) return "±0.0 °C";
  return `${c > 0 ? "+" : MINUS}${Math.abs(c).toFixed(1)} °C`;
}

export function platformText(platform: string): string {
  return platform.replace(/^landsat-/, "Landsat ");
}

/** e.g. "9 April 2026" for the scene's UTC date (the overpass is mid-morning in India). */
export function sceneDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

export function toolPrompt(tool: SystemsTool, points: number): string | null {
  if (tool === "route")
    return points === 0
      ? "Click the map to set the start."
      : points === 1
        ? "Now click the destination."
        : "Click again to start a new route.";
  if (tool === "reach")
    return points === 0 ? "Click the map to set the start." : "Click again to move the start.";
  return null;
}

/** Layers each tab turns on; the others it names are turned off so two rasters never stack
 * and the bright road classes do not hide a raster. */
export const TAB_LAYERS: Record<SystemsTab, Record<string, boolean>> = {
  mobility: { "road-hierarchy": true, "surface-temperature": false, population: false },
  heat: { "surface-temperature": true, population: false, "road-hierarchy": false },
  density: { population: true, "surface-temperature": false, "road-hierarchy": false },
};

export type WardSort = "high" | "low" | "name";

interface Ranked {
  name: string;
  reportable: boolean;
}

/** Filter by name, then sort by value; wards without figures always go last. */
export function rankWards<T extends Ranked>(
  wards: T[],
  value: (w: T) => number | null | undefined,
  sort: WardSort,
  query: string,
): T[] {
  const q = query.trim().toLocaleLowerCase();
  const items = q ? wards.filter((w) => w.name.toLocaleLowerCase().includes(q)) : [...wards];
  if (sort === "name") return items.sort((a, b) => a.name.localeCompare(b.name));
  const direction = sort === "high" ? -1 : 1;
  return items.sort((a, b) => {
    const x = a.reportable ? (value(a) ?? null) : null;
    const y = b.reportable ? (value(b) ?? null) : null;
    if (x === null || y === null)
      return x === y ? a.name.localeCompare(b.name) : x === null ? 1 : -1;
    return direction * (x - y) || a.name.localeCompare(b.name);
  });
}
