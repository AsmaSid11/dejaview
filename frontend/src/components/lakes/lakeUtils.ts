import type { Selection } from "../../store/mapStore";
import type { LakeEpoch, LakeEpochArea, LakeSummary } from "../../types";

export const formatHa = (m2: number) =>
  `${(m2 / 10_000).toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} ha`;

const OSM_PREFIX: Record<string, string> = { way: "w", relation: "r", node: "n" };

/** Lake ids are OSM refs (`w123`, `r456`); map a selection onto one. */
export function lakeIdForSelection(selection: Selection | null): string | null {
  if (!selection) return null;
  if (selection.kind === "place") return selection.osmId;
  if (selection.kind === "feature" && selection.featureId !== null) {
    const prefix = OSM_PREFIX[selection.tags.osm_type ?? ""];
    return prefix ? `${prefix}${selection.featureId}` : null;
  }
  return null;
}

export function epochSpan(e: LakeEpoch): string {
  const months = e.months.map((m) =>
    new Date(Date.UTC(2000, m - 1, 1)).toLocaleString("en", { month: "short", timeZone: "UTC" }),
  );
  const season = months.length > 1 ? `${months[0]}–${months[months.length - 1]}` : months[0];
  // Years of the scenes used, not of the window that was searched for them.
  const [first, last] = [e.date_range.start.slice(0, 4), e.date_range.end.slice(0, 4)];
  const years = first === last ? first : `${first}–${last}`;
  return `${season} ${years}`;
}

export function platformText(e: LakeEpoch): string {
  return e.platforms.map((p) => p.replace("landsat-", "Landsat ")).join(", ");
}

export function areaFor(lake: LakeSummary, epochId: string): LakeEpochArea | undefined {
  return lake.areas.find((a) => a.epoch_id === epochId);
}

/** -1 / 1 when first-to-last change exceeds both shoreline uncertainties, 0 when within, null
 *  when either side is unobserved. Mirrors the backend rule; the API holds the statements. */
export function changeDirection(lake: LakeSummary, epochs: LakeEpoch[]): -1 | 0 | 1 | null {
  const change = overallChange(lake, epochs);
  if (change === null) return null;
  const unc =
    (areaFor(lake, epochs[0]!.id)?.shoreline_uncertainty_m2 ?? 0) +
    (areaFor(lake, epochs[epochs.length - 1]!.id)?.shoreline_uncertainty_m2 ?? 0);
  if (Math.abs(change) <= unc) return 0;
  return change < 0 ? -1 : 1;
}

/** Change between the first and last epoch, or null when either side is unobserved. */
export function overallChange(lake: LakeSummary, epochs: LakeEpoch[]): number | null {
  if (epochs.length < 2) return null;
  const first = areaFor(lake, epochs[0]!.id)?.area_m2;
  const last = areaFor(lake, epochs[epochs.length - 1]!.id)?.area_m2;
  if (first == null || last == null) return null;
  return last - first;
}

/** Zoom at which the largest measured or mapped extent of a lake fits in about ``px`` pixels. */
export function zoomForLake(lake: LakeSummary, px: number): number {
  const area = Math.max(lake.osm_area_m2, ...lake.areas.map((a) => a.area_m2 ?? 0), 1);
  // Lakes are longer than they are wide: allow twice the side of a square of the same area.
  const metresPerPixel = (2 * Math.sqrt(area)) / px;
  const atZoom0 = 78_271.5 * Math.cos((lake.lat * Math.PI) / 180);
  return Math.min(15, Math.max(10, Math.log2(atZoom0 / metresPerPixel)));
}
