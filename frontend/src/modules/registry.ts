import type { ModuleId } from "../types";

export interface ModuleDef {
  id: ModuleId;
  path: string;
  label: string;
  /** The question this tab answers, in plain words. */
  title: string;
  intro: string;
  /** Method and limits, shown under "How do we know?". */
  status: string;
}

export const MODULES: ModuleDef[] = [
  {
    id: "time-machine",
    path: "/",
    label: "Time Machine",
    title: "How did the city grow?",
    intro: "Press play and watch Hyderabad spread.",
    status:
      "City growth comes from a worldwide model (GHSL) built from satellite images. The images are from 1975, 1990, 2000, 2014 and 2018, and the years between are estimates. Totals cover the city and the land around it, about 3,267 km². The model starts in 1975, and no free, reusable map from before then was found.",
  },
  {
    id: "what-was-here",
    path: "/what-was-here",
    label: "Any Place",
    title: "What was here before?",
    intro: "Click anywhere on the map, or search for a place, to see its past.",
    status:
      "Each answer is read from the one square of each dataset that covers your point: water from Landsat (30 m), land use from ESA WorldCover (10 m) and built-up land from the GHSL model (100 m). A small building or pond can be missed.",
  },
  {
    id: "disappeared",
    path: "/disappeared",
    label: "Lost Lakes",
    title: "Which lakes shrank, and which grew?",
    intro: "Pick a lake or a neighbourhood to see its story.",
    status:
      "Water is measured from Landsat satellite images taken from October to December. It is the open water seen on those dates, not a lake's legal boundary or its Full Tank Level: no openly licensed map of those was found. Rainfall and floating weeds change what a satellite sees.",
  },
  {
    id: "invisible-city",
    path: "/invisible-city",
    label: "City Today",
    title: "How hot, crowded and connected is it?",
    intro: "Three things about today's city that a street map does not show.",
    status:
      "Drive times use OpenStreetMap roads at normal speeds, with no traffic. Heat is the temperature of the ground on one clear morning. Population is a 2020 model, not a census.",
  },
  {
    id: "stories",
    path: "/stories",
    label: "Stories",
    title: "What happened here?",
    intro: "Short stories. Scroll, and the map moves with you.",
    status:
      "Every sentence has a source you can open. The numbers are worked out from the map data when you open a story, and a number that cannot be worked out is shown as missing.",
  },
  {
    id: "scenarios",
    path: "/scenarios",
    label: "What If?",
    title: "What if we changed something?",
    intro: "Change one thing and see what follows. Anything violet is imagined.",
    status:
      "These are simple what-ifs, not forecasts or plans. Traffic, flooding, temperature, cost and land ownership are left out, so confidence is always low.",
  },
];

export function moduleForPath(pathname: string): ModuleDef | undefined {
  return MODULES.find((m) => m.path === pathname);
}
