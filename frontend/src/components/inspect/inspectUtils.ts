import type { Selection } from "../../store/mapStore";
import type { LandCoverSample, Provenance } from "../../types";
import type { HashPoint } from "../../utils/hash";

/** Clicked points and features are inspected where they were clicked; gazetteer places are not. */
export function inspectedPoint(selection: Selection | null): HashPoint | null {
  if (!selection || selection.kind === "place") return null;
  return { lat: selection.lngLat[1], lon: selection.lngLat[0] };
}

/** Where to ask "what was here?". A searched place is asked at its centre, which the card says. */
export function askedPoint(selection: Selection): HashPoint {
  return { lat: selection.lngLat[1], lon: selection.lngLat[0] };
}

export const SOURCE = {
  water: "dejaview_lake_epochs",
  jrc: "jrc_gsw",
  cover: "esa_worldcover",
  built: "ghsl_built_s_r2023a",
} as const;

export interface SampleGroups {
  water: LandCoverSample[];
  jrc: LandCoverSample[];
  cover: LandCoverSample[];
  built: LandCoverSample[];
}

export function groupSamples(samples: LandCoverSample[]): SampleGroups {
  const of = (id: string) => samples.filter((s) => s.provenance.source_id === id);
  return {
    water: of(SOURCE.water),
    jrc: of(SOURCE.jrc),
    cover: of(SOURCE.cover),
    built: of(SOURCE.built),
  };
}

/** One entry per source; date ranges of its samples are merged so the span is not understated. */
export function mergeProvenance(items: Provenance[]): Provenance[] {
  const merged = new Map<string, Provenance>();
  for (const p of items) {
    const seen = merged.get(p.source_id);
    if (!seen) {
      merged.set(p.source_id, p);
      continue;
    }
    const a = seen.date_range;
    const b = p.date_range;
    if (a && b) {
      merged.set(p.source_id, {
        ...seen,
        date_range: {
          start: a.start < b.start ? a.start : b.start,
          end: a.end > b.end ? a.end : b.end,
        },
      });
    }
  }
  return [...merged.values()];
}

export function formatDistance(m: number): string {
  if (m < 1) return "right here";
  if (m < 1000) return `${Math.round(m / 10) * 10} m away`;
  return `${(m / 1000).toFixed(1)} km away`;
}
