import type { FeatureCollection } from "geojson";
import type { GeoJSONSource, LayerSpecification, Map as MapLibreMap } from "maplibre-gl";

const SOURCE = "scenario-result";
const ANCHOR = "pin-halo";
const CYAN = "#52D6E8";
const VIOLET = "#C4B5FD";
const EMERALD = "#69C69A";
const CORAL = "#E07A6A";

export interface ScenarioSpec {
  /** Clicked points, in the order the case asks for them. */
  points: [number, number][];
  features: FeatureCollection | null;
}

/** What each part of a result looks like; the panel prints the same key. */
export const SCENARIO_KEY = [
  { kind: "route_now", label: "Route today", color: CYAN, dotted: false },
  { kind: "route_scenario", label: "Route in the scenario", color: VIOLET, dotted: true },
  { kind: "closed", label: "Closed", color: CORAL, dotted: false },
  { kind: "corridor", label: "New road", color: VIOLET, dotted: false },
  { kind: "area_now", label: "Water now", color: CYAN, dotted: false },
  { kind: "area_added", label: "Refilled", color: VIOLET, dotted: true },
  { kind: "zone", label: "Circle", color: VIOLET, dotted: true },
  { kind: "open_ground", label: "Open ground today", color: EMERALD, dotted: false },
];

const is = (kind: string): ["==", ["get", string], string] => ["==", ["get", "kind"], kind];

const fill = (kind: string, color: string, opacity: number): LayerSpecification => ({
  id: `scenario-${kind}-fill`,
  type: "fill",
  source: SOURCE,
  filter: is(kind),
  paint: { "fill-color": color, "fill-opacity": opacity },
});

const line = (kind: string, color: string, width: number, dotted = false): LayerSpecification => ({
  id: `scenario-${kind}-line`,
  type: "line",
  source: SOURCE,
  filter: is(kind),
  layout: { "line-cap": "round", "line-join": "round" },
  paint: {
    "line-color": color,
    "line-width": ["interpolate", ["linear"], ["zoom"], 10, width, 16, width * 2],
    ...(dotted ? { "line-dasharray": [0.1, 1.8] } : {}),
  },
});

const LAYERS: LayerSpecification[] = [
  fill("open_ground", EMERALD, 0.45),
  fill("area_now", CYAN, 0.18),
  line("area_now", CYAN, 1),
  fill("area_added", VIOLET, 0.35),
  line("area_added", VIOLET, 1.5, true),
  line("zone", VIOLET, 2, true),
  line("corridor", VIOLET, 5),
  line("route_now", CYAN, 3),
  line("route_scenario", VIOLET, 4, true),
  line("closed", CORAL, 5),
  {
    id: "scenario-points",
    type: "circle",
    source: SOURCE,
    filter: is("click"),
    paint: {
      "circle-radius": 6,
      "circle-color": "#080E17",
      "circle-stroke-color": VIOLET,
      "circle-stroke-width": 2.5,
    },
  },
];

export function scenarioFeatures(spec: ScenarioSpec): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: [
      ...(spec.features?.features ?? []),
      ...spec.points.map((coordinates) => ({
        type: "Feature" as const,
        properties: { kind: "click" },
        geometry: { type: "Point" as const, coordinates },
      })),
    ],
  };
}

/** Scenario inputs and result; removed when the module is left. */
export function showScenario(map: MapLibreMap, spec: ScenarioSpec | null): void {
  if (!spec) {
    for (const layer of [...LAYERS].reverse())
      if (map.getLayer(layer.id)) map.removeLayer(layer.id);
    if (map.getSource(SOURCE)) map.removeSource(SOURCE);
    return;
  }
  const data = scenarioFeatures(spec);
  const source = map.getSource<GeoJSONSource>(SOURCE);
  if (source) source.setData(data);
  else map.addSource(SOURCE, { type: "geojson", data });
  const before = map.getLayer(ANCHOR) ? ANCHOR : undefined;
  for (const layer of LAYERS) if (!map.getLayer(layer.id)) map.addLayer(layer, before);
}
