import type { TimelineEpoch, TimelineSeries } from "../../types";

export const availableEpochs = (series: TimelineSeries | undefined): TimelineEpoch[] =>
  (series?.epochs ?? []).filter((e) => e.available);

/** Next or previous available epoch; null at either end (play stops rather than wraps). */
export function stepEpoch(
  series: TimelineSeries | undefined,
  current: string | null,
  direction: 1 | -1,
): string | null {
  const epochs = availableEpochs(series);
  if (epochs.length === 0) return null;
  const at = epochs.findIndex((e) => e.id === current);
  if (at === -1) return epochs[direction === 1 ? 0 : epochs.length - 1]!.id;
  return epochs[at + direction]?.id ?? null;
}

/** Default epoch when a series is opened: the latest observed or derived one, never a projection. */
export function defaultEpoch(series: TimelineSeries | undefined): string | null {
  const epochs = availableEpochs(series);
  const real = epochs.filter((e) => e.method !== "simulated");
  return (real[real.length - 1] ?? epochs[epochs.length - 1])?.id ?? null;
}

/** Default pair for comparison: the earliest and the latest non-projected epochs. */
export function defaultPair(series: TimelineSeries | undefined): [string, string] | null {
  const epochs = availableEpochs(series).filter((e) => e.method !== "simulated");
  if (epochs.length < 2) return null;
  return [epochs[0]!.id, epochs[epochs.length - 1]!.id];
}

export const canDifference = (series: TimelineSeries | undefined) =>
  series?.comparison === "difference" && !!series.difference;

export const RASTER_OPACITY: Record<string, number> = {
  "landsat-true-colour": 1,
  "ghsl-built-up": 0.95,
  worldcover: 0.85,
};

export function formatHaPrecise(m2: number): string {
  const ha = m2 / 10_000;
  return `${ha.toLocaleString("en-IN", { maximumFractionDigits: ha < 10 ? 1 : 0 })} ha`;
}
