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
  const years = e.year_start === e.year_end ? `${e.year_start}` : `${e.year_start}–${e.year_end}`;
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
