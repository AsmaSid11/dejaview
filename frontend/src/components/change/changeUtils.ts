import type { AreaChange, ChangeEpoch, ChangeReport, ClassChange } from "../../types";
import { splitWard } from "../../utils/plainText";
import { yearsOf } from "../lakes/lakeWords";

export type AreaSort = "name" | "water" | "built";

const MINUS = "\u2212";

/** km² from 1 km² up, hectares below; both from EPSG:32644 pixel areas. */
export function formatArea(m2: number): string {
  const abs = Math.abs(m2);
  const sign = m2 < 0 ? MINUS : "";
  if (abs >= 1_000_000)
    return `${sign}${(abs / 1_000_000).toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} km²`;
  return `${sign}${(abs / 10_000).toLocaleString("en-IN", { maximumFractionDigits: abs < 100_000 ? 1 : 0 })} ha`;
}

export function formatSigned(m2: number): string {
  if (m2 === 0) return formatArea(0);
  return m2 > 0 ? `+${formatArea(m2)}` : formatArea(m2);
}

/** Earliest and latest epoch, the widest like-for-like span the lake epochs allow. */
export function defaultChangePair(epochs: { id: string }[]): [string, string] | null {
  if (epochs.length < 2) return null;
  return [epochs[0]!.id, epochs[epochs.length - 1]!.id];
}

/** Epochs strictly after `from`, in the order the API lists them (chronological). */
export function laterEpochs<T extends { id: string }>(epochs: T[], from: string | null): T[] {
  const i = epochs.findIndex((e) => e.id === from);
  return i < 0 ? [] : epochs.slice(i + 1);
}

export function classChange(area: AreaChange, id: ClassChange["class_id"]): ClassChange | null {
  return area.classes?.find((c) => c.class_id === id) ?? null;
}

/** Net change used for sorting; null when the area's figures are withheld. */
export function netChange(area: AreaChange, key: Exclude<AreaSort, "name">): number | null {
  if (!area.reportable) return null;
  if (key === "water") {
    const c = classChange(area, "water");
    return c ? c.after_m2 - c.before_m2 : null;
  }
  return area.built_up ? area.built_up.to_m2 - area.built_up.from_m2 : null;
}

/** Filter by name, then sort. Water sorts largest loss first, built-up largest gain first;
 *  areas without figures always go last. */
export function sortAreas(areas: AreaChange[], sort: AreaSort, query: string): AreaChange[] {
  const q = query.trim().toLocaleLowerCase();
  const items = q ? areas.filter((a) => a.name.toLocaleLowerCase().includes(q)) : [...areas];
  if (sort === "name") return items.sort((a, b) => a.name.localeCompare(b.name));
  const direction = sort === "water" ? 1 : -1;
  return items.sort((a, b) => {
    const x = netChange(a, sort);
    const y = netChange(b, sort);
    if (x === null || y === null)
      return x === y ? a.name.localeCompare(b.name) : x === null ? 1 : -1;
    return direction * (x - y) || a.name.localeCompare(b.name);
  });
}

/** Share of the largest changed (off-diagonal) cell, for shading a transition matrix. */
export function transitionShade(matrix: number[][], row: number, col: number): number {
  let max = 0;
  matrix.forEach((r, i) =>
    r.forEach((v, j) => {
      if (i !== j) max = Math.max(max, v);
    }),
  );
  if (row === col || max === 0) return 0;
  return (matrix[row]?.[col] ?? 0) / max;
}

export function seasonText(e: ChangeEpoch): string {
  const d = new Date(Date.UTC(2001, 0, e.median_day_of_year));
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export function platformsText(e: ChangeEpoch): string {
  return e.platforms.map((p) => p.replace("landsat-", "Landsat ")).join(", ");
}

/** "Ward 104 Kondapur" as a name and a ward number. */
export function areaName(area: Pick<AreaChange, "kind" | "name">): {
  title: string;
  ward: string | null;
} {
  if (area.kind === "city") return { title: "Hyderabad and around", ward: null };
  return splitWard(area.name);
}

/** Water moves with every monsoon and shoreline pixel; below this it is not worded as a change. */
const SMALL_WATER_M2 = 20_000;
const SMALL_WATER_SHARE = 0.1;

/** ``m2`` in the unit ``formatArea`` picks for ``other``, so two figures can be compared. */
const sameUnit = (m2: number, other: number) =>
  other >= 1_000_000 && m2 < 1_000_000 ? `${(m2 / 1_000_000).toFixed(1)} km²` : formatArea(m2);

export interface AreaSentence {
  kind: "water" | "built" | "missing";
  text: string;
}

/** The net water and building change of an area in words. */
export function areaSentences(
  area: AreaChange,
  report: Pick<ChangeReport, "from_epoch" | "to_epoch">,
): AreaSentence[] {
  if (!area.reportable)
    return [{ kind: "missing", text: `We can't tell for this area. ${area.note ?? ""}`.trim() }];
  const out: AreaSentence[] = [];
  const b = area.built_up;
  if (b) {
    const d = b.to_m2 - b.from_m2;
    const ratio = b.from_m2 > 0 ? b.to_m2 / b.from_m2 : Infinity;
    const text =
      ratio >= 1.95 && Number.isFinite(ratio)
        ? `Buildings cover ${ratio.toFixed(1)} times as much land: ${sameUnit(b.from_m2, b.to_m2)} in ${b.from_year}, ${formatArea(b.to_m2)} in ${b.to_year}.`
        : d === 0
          ? `As much land covered by buildings in ${b.to_year} as in ${b.from_year}.`
          : `${formatArea(Math.abs(d))} ${d > 0 ? "more" : "less"} land covered by buildings in ${b.to_year} than in ${b.from_year}.`;
    out.push({ kind: "built", text });
  } else out.push({ kind: "missing", text: "We don't have building figures for this area." });
  const w = classChange(area, "water");
  if (w) {
    const d = w.after_m2 - w.before_m2;
    const [from, to] = [yearsOf(report.from_epoch), yearsOf(report.to_epoch)];
    const small = Math.abs(d) < Math.max(SMALL_WATER_M2, w.before_m2 * SMALL_WATER_SHARE);
    out.push({
      kind: "water",
      text:
        w.before_m2 === 0 && w.after_m2 === 0
          ? "No open water seen in either period."
          : small
            ? `About the same amount of open water in ${to} as in ${from}.`
            : `${formatArea(Math.abs(d))} ${d > 0 ? "more" : "less"} open water in ${to} than in ${from}.`,
    });
  } else out.push({ kind: "missing", text: "We don't have water figures for this area." });
  return out;
}
