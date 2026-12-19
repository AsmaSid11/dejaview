import type { GeoJSONSource, LayerSpecification, Map as MapLibreMap } from "maplibre-gl";
import type { Feature, FeatureCollection, Geometry } from "geojson";

const SOURCE = "mobility-result";
const ANCHORS = ["pin-halo"];
const CYAN = "#52D6E8";

export interface MobilitySpec {
  /** Clicked points, in tool order (origin first). */
  points: [number, number][];
  route: Geometry | null;
  /** Reach polygons, cumulative, shortest time first. */
  reach: { minutes: number; geometry: Geometry | null }[];
}

const LAYERS: LayerSpecification[] = [
  {
    id: "mobility-reach-fill",
    type: "fill",
    source: SOURCE,
    filter: ["==", ["get", "kind"], "reach"],
    layout: { "fill-sort-key": ["-", 0, ["get", "minutes"]] },
    paint: { "fill-color": CYAN, "fill-opacity": 0.16 },
  },
  {
    id: "mobility-reach-line",
    type: "line",
    source: SOURCE,
    filter: ["==", ["get", "kind"], "reach"],
    paint: {
      "line-color": CYAN,
      "line-opacity": 0.75,
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.8, 15, 1.6],
    },
  },
  {
    id: "mobility-route-casing",
    type: "line",
    source: SOURCE,
    filter: ["==", ["get", "kind"], "route"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": "#080E17",
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 5, 16, 11],
    },
  },
  {
    id: "mobility-route",
    type: "line",
    source: SOURCE,
    filter: ["==", ["get", "kind"], "route"],
    layout: { "line-cap": "round", "line-join": "round" },
    paint: {
      "line-color": CYAN,
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 2.5, 16, 6],
    },
  },
  {
    id: "mobility-points",
    type: "circle",
    source: SOURCE,
    filter: ["==", ["get", "kind"], "point"],
    paint: {
      "circle-radius": 6,
      "circle-color": ["match", ["get", "index"], 0, "#080E17", CYAN],
      "circle-stroke-color": "#E8FBFF",
      "circle-stroke-width": 2.5,
    },
  },
];

export function mobilityFeatures(spec: MobilitySpec): FeatureCollection {
  const features: Feature[] = [];
  for (const band of [...spec.reach].reverse()) {
    if (band.geometry)
      features.push({
        type: "Feature",
        properties: { kind: "reach", minutes: band.minutes },
        geometry: band.geometry,
      });
  }
  if (spec.route)
    features.push({ type: "Feature", properties: { kind: "route" }, geometry: spec.route });
  spec.points.forEach((p, index) =>
    features.push({
      type: "Feature",
      properties: { kind: "point", index },
      geometry: { type: "Point", coordinates: p },
    }),
  );
  return { type: "FeatureCollection", features };
}

/** Route and reach results for the Invisible City tools; removed when there is nothing to show. */
export function showMobility(map: MapLibreMap, spec: MobilitySpec | null): void {
  if (!spec) {
    for (const layer of [...LAYERS].reverse())
      if (map.getLayer(layer.id)) map.removeLayer(layer.id);
    if (map.getSource(SOURCE)) map.removeSource(SOURCE);
    return;
  }
  const data = mobilityFeatures(spec);
  const source = map.getSource<GeoJSONSource>(SOURCE);
  if (source) source.setData(data);
  else map.addSource(SOURCE, { type: "geojson", data });
  const before = ANCHORS.find((id) => map.getLayer(id));
  for (const layer of LAYERS) if (!map.getLayer(layer.id)) map.addLayer(layer, before);
}
