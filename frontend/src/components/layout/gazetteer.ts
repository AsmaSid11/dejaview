import type { GazetteerEntry } from "../../types";

const MAX_RESULTS = 8;

/** Prefix matches first, then substring matches; at least two characters. */
export function searchGazetteer(items: GazetteerEntry[], query: string): GazetteerEntry[] {
  const q = query.trim().toLocaleLowerCase();
  if (q.length < 2) return [];
  const starts: GazetteerEntry[] = [];
  const contains: GazetteerEntry[] = [];
  for (const item of items) {
    const name = item.name.toLocaleLowerCase();
    if (name.startsWith(q)) starts.push(item);
    else if (name.includes(q)) contains.push(item);
    if (starts.length >= MAX_RESULTS) break;
  }
  return [...starts, ...contains].slice(0, MAX_RESULTS);
}

export function zoomForKind(kind: string): number {
  if (kind.startsWith("place=city") || kind.startsWith("boundary")) return 11.5;
  if (kind.startsWith("place=suburb") || kind.startsWith("place=town")) return 13.5;
  return 15;
}
