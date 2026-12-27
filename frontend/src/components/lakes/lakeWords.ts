import type { LakeEpoch, LakeSummary } from "../../types";
import { areaFor, changeDirection } from "./lakeUtils";

/** Which way a lake went between the first and last measurement. */
export type LakeGroup = "less" | "more" | "same" | "unknown";

export const GROUPS: { id: LakeGroup; label: string }[] = [
  { id: "less", label: "Clearly smaller" },
  { id: "more", label: "Clearly bigger" },
  { id: "same", label: "No clear change" },
  { id: "unknown", label: "Can't tell" },
];

export const GROUP_COLOUR: Record<LakeGroup, string> = {
  less: "text-historical",
  more: "text-present",
  same: "text-ink-2",
  unknown: "text-ink-2",
};

/** A full-size football pitch, 105 m by 68 m. */
const PITCH_M2 = 105 * 68;

export function hectares(m2: number): string {
  const ha = m2 / 10_000;
  return ha.toLocaleString("en-IN", { maximumFractionDigits: ha < 10 ? 1 : 0 });
}

/** The years the pictures were really taken: "1990–92". */
export function yearsOf(e: { date_range: { start: string; end: string } }): string {
  const [a, b] = [e.date_range.start.slice(0, 4), e.date_range.end.slice(0, 4)];
  return a === b ? a : `${a}–${b.slice(2)}`;
}

/** An area as football pitches, rounded because the measurement is not exact. */
export function pitches(m2: number): string | null {
  const n = m2 / PITCH_M2;
  if (n < 0.75) return null;
  if (n < 1.5) return "about one football pitch";
  const step = n < 20 ? 1 : n < 1000 ? 10 : 100;
  return `about ${(Math.round(n / step) * step).toLocaleString("en-IN")} football pitches`;
}

export function groupOf(lake: LakeSummary, epochs: LakeEpoch[]): LakeGroup {
  const d = changeDirection(lake, epochs);
  return d === null ? "unknown" : d < 0 ? "less" : d > 0 ? "more" : "same";
}

function lossWords(lost: number): string {
  if (lost >= 0.95) return "nearly all";
  if (lost >= 0.8) return "most of";
  if (lost >= 0.7) return "about three quarters of";
  if (lost >= 0.55) return "more than half";
  if (lost >= 0.48) return "about half";
  if (lost >= 0.42) return "almost half";
  if (lost >= 0.29) return "about a third of";
  if (lost >= 0.2) return "about a quarter of";
  return `about ${Math.round(lost * 100)}% of`;
}

const times = (ratio: number) =>
  ratio.toLocaleString("en-IN", { maximumFractionDigits: ratio < 3 ? 1 : 0 });

export interface LakeWords {
  group: LakeGroup;
  /** The answer in one line. */
  headline: string;
  /** The same answer for a list row. */
  short: string;
  first: number | null;
  last: number | null;
}

/** Plain words for the first-to-last change. A change within the shoreline uncertainty is never
 *  called a change, and no cause is given. */
export function lakeWords(lake: LakeSummary, epochs: LakeEpoch[]): LakeWords {
  const group = groupOf(lake, epochs);
  const first = epochs[0] ? (areaFor(lake, epochs[0].id)?.area_m2 ?? null) : null;
  const end = epochs[epochs.length - 1];
  const last = end ? (areaFor(lake, end.id)?.area_m2 ?? null) : null;
  const base = { group, first, last };
  if (first === null || last === null || group === "unknown")
    return { ...base, headline: "We can't tell if this lake changed", short: "can't tell" };
  if (group === "same")
    return { ...base, headline: "No clear change in size", short: "no clear change" };
  if (group === "less") {
    if (last === 0)
      return { ...base, headline: "No open water seen here any more", short: "no water seen" };
    const lost = 1 - last / first;
    return {
      ...base,
      headline: `Lost ${lossWords(lost)} its open water`,
      short: `${Math.min(99, Math.round(lost * 100))}% less`,
    };
  }
  if (first === 0)
    return { ...base, headline: "Open water now, none seen before", short: "none before" };
  const ratio = last / first;
  if (ratio > 10)
    return { ...base, headline: "Far more open water than before", short: "far more" };
  if (ratio >= 1.95)
    return {
      ...base,
      headline: `${times(ratio)} times as much open water`,
      short: `${times(ratio)} times`,
    };
  const more = Math.round((ratio - 1) * 100);
  return { ...base, headline: `About ${more}% more open water`, short: `${more}% more` };
}

/** A middle measurement clearly below or above both ends, which first-to-last would hide. */
export function middleSurprise(lake: LakeSummary, epochs: LakeEpoch[]): string | null {
  const ends = [epochs[0], epochs[epochs.length - 1]].map((e) => e && areaFor(lake, e.id));
  for (const e of epochs.slice(1, -1)) {
    const mid = areaFor(lake, e.id);
    if (mid?.area_m2 == null) continue;
    const signs = ends.map((end) => {
      if (end?.area_m2 == null) return 0;
      const d = mid.area_m2! - end.area_m2;
      const unsure = mid.shoreline_uncertainty_m2 + end.shoreline_uncertainty_m2;
      return Math.abs(d) <= unsure ? 0 : Math.sign(d);
    });
    if (signs[0] === 0 || signs[0] !== signs[1]) continue;
    if (mid.area_m2 === 0) return `In between, in ${yearsOf(e)}, no open water was seen.`;
    return `In between, in ${yearsOf(e)}, it was ${signs[0]! < 0 ? "smaller" : "bigger"}: ${hectares(mid.area_m2)} hectares.`;
  }
  return null;
}

/** Lakes of one group, biggest change first; unchanged lakes by size. */
export function lakesIn(lakes: LakeSummary[], group: LakeGroup, epochs: LakeEpoch[]) {
  const weight = (l: LakeSummary) => {
    const { first, last } = lakeWords(l, epochs);
    if (first === null || last === null) return l.osm_area_m2;
    return group === "same" ? last : Math.abs(last - first);
  };
  return lakes
    .filter((l) => groupOf(l, epochs) === group)
    .sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name));
}
