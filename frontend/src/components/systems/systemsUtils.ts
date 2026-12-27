import type { SystemsTab, SystemsTool } from "../../store/mapStore";
import type { DensityReport, UrbanHeatReport } from "../../types";
import { splitWard } from "../../utils/plainText";

export const REACH_MINUTES = [5, 10, 15];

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

/** "1.6° hotter than the middle of the area", or about the same within half a degree. */
export function comparedWithMiddle(c: number): string {
  if (Math.abs(c) < 0.5) return "about the same as the area's middle value";
  return `${Math.abs(c).toFixed(1)}° ${c > 0 ? "hotter" : "cooler"} than the middle value`;
}

export const roundHundred = (v: number) => (v >= 100 ? formatPeople(v) : "under 100");

/** Highest and lowest reportable ward by a value; null with fewer than two. */
function ends<T extends Ranked>(
  wards: T[] | undefined,
  value: (w: T) => number | null | undefined,
) {
  const has = (wards ?? []).filter((w) => w.reportable && value(w) != null);
  if (has.length < 2) return null;
  const ranked = rankWards(has, value, "high", "");
  const [high, low] = [ranked[0]!, ranked[ranked.length - 1]!];
  return {
    high: { name: splitWard(high.name).title, value: value(high)! },
    low: { name: splitWard(low.name).title, value: value(low)! },
  };
}

export function heatWords(r: UrbanHeatReport): { title: string; text: string } {
  const e = ends(r.wards, (w) => w.mean_c);
  if (!e) return { title: `The ground was around ${Math.round(r.median_c ?? 0)} °C`, text: "" };
  return {
    title: `${e.high.name} was hottest: ${Math.round(e.high.value)} °C on the ground`,
    text: `${e.low.name} was coolest, at ${Math.round(e.low.value)} °C.`,
  };
}

export function crowdWords(r: DensityReport): { title: string; text: string } {
  const total = `About ${formatPeople(r.residents ?? 0)} people lived in and around Hyderabad in ${r.epoch_year}.`;
  const e = ends(r.wards, (w) => w.per_km2);
  if (!e) return { title: total, text: "" };
  return {
    title: `${e.high.name} is the most crowded`,
    text: `About ${roundHundred(e.high.value)} people for every square kilometre, against ${roundHundred(e.low.value)} in ${e.low.name}. ${total}`,
  };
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
