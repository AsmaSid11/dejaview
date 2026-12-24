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
      "Pick one raster series at a time and step only through the epochs actually built. Comparisons stay within a series: same sensor or model, same grid. Not available: pre-1984 imagery (no licensed, georeferenced CORONA or historical map with a recorded error is ingested).",
  },
  {
    id: "what-was-here",
    path: "/what-was-here",
    label: "What Was Here",
    title: "What each source recorded at a point",
    intro:
      "Click the map to inspect a location. Each answer names its dataset, date, resolution and whether it was observed, derived or simulated.",
    status:
      "Answers come from the native pixel of each dataset, never resampled: observed open water per lake epoch (30 m), JRC water occurrence 1984 to 2024, ESA WorldCover 2020 and 2021 (10 m) and modelled GHSL built-up surface 1975 to 2030 (100 m). Not available yet: notified FTL and buffer boundaries, building age (GHS-AGE) and historical imagery tiles.",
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
      "Roads and the drive graph come from OpenStreetMap, with free-flow speeds rather than live traffic. Land-surface temperature is one dated Landsat scene. Density is the GHS-POP 2020 model, not a census.",
  },
  {
    id: "stories",
    path: "/stories",
    label: "Stories",
    title: "Cited walk-throughs",
    intro:
      "Short editorial tours that move the map to the evidence. Every claim links to a dataset or published source.",
    status:
      "Every sentence cites a published source or a dataset, and numbers are computed from DejaView's datasets when you open the story; a figure that cannot be computed here is marked missing, with the reason. Not published yet: transport corridors, for want of a verified source.",
  },
  {
    id: "scenarios",
    path: "/scenarios",
    label: "Scenarios",
    title: "The city that could be",
    intro:
      "Change one thing and see what follows directly from it. Violet marks what is imagined; everything else is what DejaView measured or mapped.",
    status:
      "Four simplified scenarios computed from the same data as the other modules. They are not forecasts or proposals: traffic, flooding, temperature, cost and land ownership are left out, and confidence is always low.",
  },
];

export function moduleForPath(pathname: string): ModuleDef | undefined {
  return MODULES.find((m) => m.path === pathname);
}
