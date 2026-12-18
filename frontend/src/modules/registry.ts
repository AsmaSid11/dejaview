import type { ModuleId } from "../types";

export interface ModuleDef {
  id: ModuleId;
  path: string;
  label: string;
  title: string;
  intro: string;
  status: string;
}

export const MODULES: ModuleDef[] = [
  {
    id: "time-machine",
    path: "/",
    label: "Time Machine",
    title: "Hyderabad through dated evidence",
    intro:
      "Lakes, built-up surface and land cover, one dated dataset at a time. The strip below shows when each source actually observed the city, and leaves the gaps visible.",
    status:
      "Today's map comes from OpenStreetMap. Historical layers appear here once their pipelines have been run.",
  },
  {
    id: "what-was-here",
    path: "/what-was-here",
    label: "What Was Here",
    title: "What each source recorded at a point",
    intro:
      "Click the map to inspect a location. Each answer names its dataset, date, resolution and whether it was observed, derived or simulated.",
    status:
      "Currently answers from OpenStreetMap only. Land cover, built-up surface and lake epochs per point arrive with the inspect API in Phase 3.",
  },
  {
    id: "disappeared",
    path: "/disappeared",
    label: "Disappeared",
    title: "Lakes that have shrunk or vanished",
    intro:
      "This module is about change over time, not current systems. Observed water extent, Full Tank Level and official boundaries are three different lines; DejaView keeps them apart and never measures one against another.",
    status:
      "Lake epochs (c. 1990, c. 2005, c. 2023) come from `just lakes`. FTL and notified boundaries are blocked: no openly licensed source has been found.",
  },
  {
    id: "invisible-city",
    path: "/invisible-city",
    label: "Invisible City",
    title: "Systems a street map does not show",
    intro:
      "This module is about current systems, not change: mobility, green cover, the water network, land-surface heat and modelled density. Each layer says whether it was measured or modelled, and when.",
    status:
      "Roads, parks and waterways come from the OpenStreetMap basemap. Land-surface temperature has no date yet because the composite has not been computed.",
  },
  {
    id: "stories",
    path: "/stories",
    label: "Stories",
    title: "Cited walk-throughs",
    intro:
      "Short editorial tours that move the map to the evidence. Every claim links to a dataset or published source.",
    status: "No stories published. A story ships only when every sentence in it has a source.",
  },
];

export function moduleForPath(pathname: string): ModuleDef | undefined {
  return MODULES.find((m) => m.path === pathname);
}
