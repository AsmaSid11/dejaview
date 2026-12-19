import type { AreaChange, ChangeEpoch, ClassChange } from "../../types";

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
