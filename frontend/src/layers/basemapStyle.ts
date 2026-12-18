import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from "maplibre-gl";

export const BASEMAP_SOURCE = "basemap";
export const BOUNDARY_SOURCE = "city-boundary";
export const PIN_SOURCE = "pin";
export const OSM_ATTRIBUTION =
  '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a>';

/** Style layers the user can hover, select and inspect. */
export const INTERACTIVE_LAYERS = [
  "water-fill",
  "park-fill",
  "building-fill",
  "road-major",
  "road-minor",
  "waterway-line",
];

const hover: ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];
const selected: ExpressionSpecification = ["boolean", ["feature-state", "selected"], false];
const name: ExpressionSpecification = ["coalesce", ["get", "name_en"], ["get", "name"]];

/** Opacity for an outline that is quiet at rest and strong on hover or selection. */
const stateOpacity = (resting: number): ExpressionSpecification => [
  "case",
  selected,
  1,
  hover,
  0.7,
  resting,
];

/** Paint property and resting opacity for each style layer; used for fades. */
export const OPACITY: Record<string, { prop: string; value: number | ExpressionSpecification }> = {
  "water-fill": { prop: "fill-opacity", value: 0.95 },
  "water-outline": { prop: "line-opacity", value: stateOpacity(0.55) },
  "waterway-line": { prop: "line-opacity", value: 0.85 },
  "park-fill": { prop: "fill-opacity", value: 0.9 },
  "park-outline": { prop: "line-opacity", value: stateOpacity(0) },
  "road-minor": {
    prop: "line-opacity",
    value: ["interpolate", ["linear"], ["zoom"], 12, 0.35, 14, 0.9],
  },
  "road-major": {
    prop: "line-opacity",
    value: ["interpolate", ["linear"], ["zoom"], 7, 0.35, 13, 0.75],
  },
  "building-fill": { prop: "fill-opacity", value: 0.9 },
  "building-outline": { prop: "line-opacity", value: stateOpacity(0.8) },
  "place-label": { prop: "text-opacity", value: 1 },
  "water-label": { prop: "text-opacity", value: 0.85 },
  "city-boundary-line": { prop: "line-opacity", value: 0.45 },
};

export function restingOpacity(styleLayer: string, visible: boolean) {
  return visible ? (OPACITY[styleLayer]?.value ?? 1) : 0;
}

export interface StyleOptions {
  origin: string;
  archivePath: string | null;
  boundaryPath: string | null;
  isVisible: (styleLayer: string) => boolean;
}

function vectorLayers(isVisible: (id: string) => boolean): LayerSpecification[] {
  const v = (id: string) => (isVisible(id) ? "visible" : "none");
  const op = (id: string) => restingOpacity(id, isVisible(id));
  return [
    {
      id: "park-fill",
      type: "fill",
      source: BASEMAP_SOURCE,
      "source-layer": "park",
      layout: { visibility: v("park-fill") },
      paint: {
        "fill-color": ["case", selected, "#1F4536", hover, "#1B3B2E", "#163028"],
        "fill-opacity": op("park-fill"),
      },
    },
    {
      id: "park-outline",
      type: "line",
      source: BASEMAP_SOURCE,
      "source-layer": "park",
      layout: { visibility: v("park-outline") },
      paint: {
        "line-color": "#69C69A",
        "line-width": ["case", selected, 2, 1.25],
        "line-opacity": op("park-outline"),
      },
    },
    {
      id: "water-fill",
      type: "fill",
      source: BASEMAP_SOURCE,
      "source-layer": "water",
      layout: { visibility: v("water-fill") },
      paint: {
        "fill-color": ["case", selected, "#1E4D66", hover, "#193F55", "#143044"],
        "fill-opacity": op("water-fill"),
      },
    },
    {
      id: "water-outline",
      type: "line",
      source: BASEMAP_SOURCE,
      "source-layer": "water",
      layout: { visibility: v("water-outline") },
      paint: {
        "line-color": "#52D6E8",
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          ["case", selected, 2, hover, 1.6, 0.4],
          16,
          ["case", selected, 3, hover, 2.4, 1.2],
        ],
        "line-opacity": op("water-outline"),
      },
    },
    {
      id: "waterway-line",
      type: "line",
      source: BASEMAP_SOURCE,
      "source-layer": "waterway",
      layout: { visibility: v("waterway-line"), "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["case", selected, "#52D6E8", "#3A8FA3"],
        "line-width": [
          "interpolate",
          ["linear"],
          ["zoom"],
          9,
          ["case", ["any", selected, hover], 2, 0.6],
          16,
          ["case", ["any", selected, hover], 4, 2.5],
        ],
        "line-opacity": op("waterway-line"),
      },
    },
    {
      id: "road-minor",
      type: "line",
      source: BASEMAP_SOURCE,
      "source-layer": "road",
      filter: ["==", ["get", "rank"], "minor"],
      layout: { visibility: v("road-minor"), "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["case", selected, "#52D6E8", hover, "#3D566C", "#2A3C4E"],
        "line-width": ["interpolate", ["exponential", 1.6], ["zoom"], 12, 0.5, 16, 4, 18, 10],
        "line-opacity": op("road-minor"),
      },
    },
    {
      id: "road-major",
      type: "line",
      source: BASEMAP_SOURCE,
      "source-layer": "road",
      filter: ["==", ["get", "rank"], "major"],
      layout: { visibility: v("road-major"), "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": ["case", selected, "#52D6E8", hover, "#EAF0F5", "#C5D0DA"],
        "line-width": [
          "interpolate",
          ["exponential", 1.5],
          ["zoom"],
          7,
          0.4,
          12,
          1.4,
          16,
          6,
          18,
          14,
        ],
        "line-opacity": op("road-major"),
      },
    },
    {
      id: "building-fill",
      type: "fill",
      source: BASEMAP_SOURCE,
      "source-layer": "building",
      minzoom: 14,
      layout: { visibility: v("building-fill") },
      paint: {
        "fill-color": ["case", selected, "#24405A", hover, "#203548", "#1A2B3A"],
        "fill-opacity": op("building-fill"),
      },
    },
    {
      id: "building-outline",
      type: "line",
      source: BASEMAP_SOURCE,
      "source-layer": "building",
      minzoom: 14,
      layout: { visibility: v("building-outline") },
      paint: {
        "line-color": ["case", selected, "#52D6E8", "#2B4256"],
        "line-width": ["case", selected, 2, 0.6],
        "line-opacity": op("building-outline"),
      },
    },
    {
      id: "water-label",
      type: "symbol",
      source: BASEMAP_SOURCE,
      "source-layer": "water",
      minzoom: 12,
      filter: ["has", "name"],
      layout: {
        visibility: v("water-label"),
        "text-field": name,
        "text-font": ["Noto Sans Regular"],
        "text-size": 11,
        "text-letter-spacing": 0.04,
        "text-max-width": 8,
      },
      paint: {
        "text-color": "#7FCFDC",
        "text-halo-color": "#080E17",
        "text-halo-width": 1.4,
        "text-opacity": op("water-label"),
      },
    },
    {
      id: "place-label",
      type: "symbol",
      source: BASEMAP_SOURCE,
      "source-layer": "place",
      layout: {
        visibility: v("place-label"),
        "text-field": name,
        "text-font": [
          "case",
          ["in", ["get", "place"], ["literal", ["city", "town"]]],
          ["literal", ["Noto Sans Medium"]],
          ["literal", ["Noto Sans Regular"]],
        ],
        "text-size": ["match", ["get", "place"], "city", 16, "town", 13, "suburb", 12, 11],
        "text-transform": ["match", ["get", "place"], ["suburb", "quarter"], "uppercase", "none"],
        "text-letter-spacing": ["match", ["get", "place"], ["suburb", "quarter"], 0.08, 0.02],
        "text-max-width": 9,
        "symbol-sort-key": ["match", ["get", "place"], "city", 0, "town", 1, "suburb", 2, 3],
      },
      paint: {
        "text-color": ["match", ["get", "place"], "city", "#EAF0F5", "#91A3B3"],
        "text-halo-color": "#080E17",
        "text-halo-width": 1.6,
        "text-opacity": op("place-label"),
      },
    },
  ];
}

export function buildBasemapStyle(options: StyleOptions): StyleSpecification {
  const { origin, archivePath, boundaryPath, isVisible } = options;
  const style: StyleSpecification = {
    version: 8,
    name: "DejaView dark",
    glyphs: `${origin}/tiles/fonts/{fontstack}/{range}.pbf`,
    sources: {
      [PIN_SOURCE]: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [{ id: "background", type: "background", paint: { "background-color": "#080E17" } }],
  };

  if (archivePath) {
    style.sources[BASEMAP_SOURCE] = {
      type: "vector",
      url: `pmtiles://${origin}/${archivePath}`,
      attribution: OSM_ATTRIBUTION,
      promoteId: "osm_id",
    };
    style.layers.push(...vectorLayers(isVisible));
  }

  if (boundaryPath) {
    style.sources[BOUNDARY_SOURCE] = {
      type: "geojson",
      data: `${origin}/${boundaryPath}`,
      attribution: OSM_ATTRIBUTION,
    };
    style.layers.push({
      id: "city-boundary-line",
      type: "line",
      source: BOUNDARY_SOURCE,
      layout: { visibility: isVisible("city-boundary-line") ? "visible" : "none" },
      paint: {
        "line-color": "#EAF0F5",
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 0.8, 15, 1.6],
        "line-dasharray": [3, 2],
        "line-opacity": restingOpacity("city-boundary-line", isVisible("city-boundary-line")),
      },
    });
  }

  style.layers.push(
    {
      id: "pin-halo",
      type: "circle",
      source: PIN_SOURCE,
      paint: {
        "circle-radius": 14,
        "circle-color": "#52D6E8",
        "circle-opacity": 0.15,
      },
    },
    {
      id: "pin",
      type: "circle",
      source: PIN_SOURCE,
      paint: {
        "circle-radius": 5,
        "circle-color": "#080E17",
        "circle-stroke-color": "#52D6E8",
        "circle-stroke-width": 2,
      },
    },
  );
  return style;
}
