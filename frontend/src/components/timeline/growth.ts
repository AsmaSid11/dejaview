import { useMapStore } from "../../store/mapStore";
import type { TimelineEpoch, TimelineSeries } from "../../types";
import { availableEpochs } from "./timelineUtils";

/** Plain words for each series. Technical names stay under "How do we know?". */
export const PLAIN: Record<string, { tab: string; title: string; text: string }> = {
  "ghsl-built-up": {
    tab: "City growth",
    title: "Watch Hyderabad grow",
    text: "Gold is land covered by buildings. The brighter it is, the more is built.",
  },
  "landsat-true-colour": {
    tab: "Satellite",
    title: "Hyderabad from space",
    text: "Satellite photos taken after the rains, from October to December.",
  },
  worldcover: {
    tab: "Land use",
    title: "What covers the land",
    text: "Buildings, trees, crops, grass and water. The mapping method changed between these two years, so a difference may not be a real change.",
  },
};

export const plain = (s: TimelineSeries) =>
  PLAIN[s.id] ?? { tab: s.label, title: s.label, text: s.description };

/** Order of the tabs: the growth film first. */
export function orderedSeries(all: TimelineSeries[]): TimelineSeries[] {
  const order = Object.keys(PLAIN);
  const rank = (s: TimelineSeries) => (order.indexOf(s.id) + 1 || order.length + 1) - 1;
  return all.filter((s) => s.available).sort((a, b) => rank(a) - rank(b));
}

/** What the player steps through. Projections are never part of the film. */
export const filmEpochs = (s: TimelineSeries | undefined): TimelineEpoch[] =>
  availableEpochs(s).filter((e) => e.method !== "simulated");

/** The last projection, offered as a separate, marked step. */
export const projection = (s: TimelineSeries | undefined): TimelineEpoch | undefined =>
  availableEpochs(s)
    .filter((e) => e.method === "simulated")
    .at(-1);

/** The years the pictures were really taken: "1990–92" for a composite, else one year. */
export function yearText(e: TimelineEpoch): string {
  const [a, b] = [e.date_range?.start.slice(0, 4), e.date_range?.end.slice(0, 4)];
  return a && b && a !== b ? `${a}–${b.slice(2)}` : String(e.year);
}

export const km2 = (m2: number) => `${Math.round(m2 / 1e6).toLocaleString("en-IN")} km²`;

/** "3.6 times as much as in 1975", from the first year of the same series. */
export function growthText(s: TimelineSeries, e: TimelineEpoch): string | null {
  const first = filmEpochs(s)[0];
  if (!first?.built_up_m2 || !e.built_up_m2 || first.id === e.id) return null;
  const times = (e.built_up_m2 / first.built_up_m2).toFixed(1);
  return `${times} times as much as in ${first.year}`;
}

/** Open a picture at its latest real year; null shows today's map alone. */
export function openSeries(series: TimelineSeries | null) {
  const film = filmEpochs(series ?? undefined);
  useMapStore.getState().setTimeline({
    started: true,
    seriesId: series?.id ?? null,
    epochId: film.at(-1)?.id ?? null,
    playing: false,
    compare: "off",
    left: null,
    right: null,
  });
}
