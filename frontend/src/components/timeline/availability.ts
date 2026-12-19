import type { DatasetEntry, Epoch } from "../../types";

export interface Marker {
  year: number;
  label: string;
  method: Epoch["method"];
  note: string | null;
  ingested: boolean;
  tooltip: string;
  /** Time Machine series and epoch this marker opens, when its tiles are built. */
  seriesId: string | null;
  epochId: string | null;
}

export interface EpochState {
  ingested: boolean;
  seriesId?: string | null;
  epochId?: string | null;
}

export type EpochResolver = (ds: DatasetEntry, e: Epoch) => EpochState;

const byStatus: EpochResolver = (ds) => ({ ingested: ds.status === "ingested" });

export interface Gap {
  from: number;
  to: number;
  tooltip: string;
}

export interface Track {
  datasetId: string;
  name: string;
  resolutionM: number | null;
  markers: Marker[];
  gaps: Gap[];
}

function describe(ds: DatasetEntry, e: Epoch, ingested: boolean): string {
  const res = ds.resolution_m ? `, ${ds.resolution_m} m` : "";
  const state = ingested ? "ingested" : "not ingested";
  const note = e.note ? `. ${e.note}` : "";
  return `${ds.name} ${e.label}${res}, ${e.method}, ${state}${note}`;
}

/**
 * One track per dataset with explicit epochs. Between consecutive epochs there is
 * no observation, so each interval is a gap; we never draw continuous coverage.
 */
export function buildTracks(datasets: DatasetEntry[], resolve: EpochResolver = byStatus): Track[] {
  return datasets
    .filter((ds) => (ds.epochs ?? []).length > 0 && ds.status !== "not_used")
    .map((ds) => {
      const epochs = [...(ds.epochs ?? [])].sort((a, b) => a.year - b.year);
      const markers = epochs.map((e) => {
        const state = resolve(ds, e);
        return {
          year: e.year,
          label: e.label,
          method: e.method,
          note: e.note ?? null,
          ingested: state.ingested,
          tooltip: describe(ds, e, state.ingested),
          seriesId: state.ingested ? (state.seriesId ?? null) : null,
          epochId: state.ingested ? (state.epochId ?? null) : null,
        };
      });
      const gaps: Gap[] = [];
      for (let i = 1; i < markers.length; i++) {
        const prev = markers[i - 1]!;
        const next = markers[i]!;
        if (next.year - prev.year > 1) {
          gaps.push({
            from: prev.year,
            to: next.year,
            tooltip: `No ${ds.name} epoch between ${prev.label} and ${next.label}.`,
          });
        }
      }
      return {
        datasetId: ds.id,
        name: ds.name,
        resolutionM: ds.resolution_m ?? null,
        markers,
        gaps,
      };
    });
}

export function trackDomain(tracks: Track[], now: number): [number, number] {
  const years = tracks.flatMap((t) => t.markers.map((m) => m.year));
  if (years.length === 0) return [now - 10, now];
  return [Math.min(...years) - 2, Math.max(now, ...years) + 2];
}
