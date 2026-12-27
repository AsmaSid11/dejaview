import type {
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from "maplibre-gl";

export const BASEMAP_SOURCE = "basemap";
export const BOUNDARY_SOURCE = "city-boundary";
export const PIN_SOURCE = "pin";
export const PIN_LAYER = "pin";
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
  "jrc-occurrence-fill": {
    prop: "fill-opacity",
    value: ["match", ["get", "class"], "frequent", 0.55, "intermittent", 0.4, 0.3],
  },
  "lake-ghost-line": { prop: "line-opacity", value: 0.95 },
  "net-class": { prop: "line-opacity", value: 0.9 },
  "net-centrality": { prop: "line-opacity", value: 0.95 },
  "net-fragments": { prop: "line-opacity", value: 0.95 },
  "lst-raster": { prop: "raster-opacity", value: 0.82 },
  "population-raster": { prop: "raster-opacity", value: 0.85 },
};

export const NETWORK_SOURCE = "road-network";

/** A raster PMTiles overlay from the layer registry; `styleLayer` is its only style layer. */
export interface RasterOverlay {
  styleLayer: string;
  path: string;
  attribution: string;
}

/** Model cells are drawn as blocks so their 100 m size stays visible; imagery is smoothed. */
const RASTER_RESAMPLING: Record<string, "nearest" | "linear"> = {
  "population-raster": "nearest",
};

const byClass = (
  motorway: number,
  primary: number,
  secondary: number,
  tertiary: number,
  other: number,
): ExpressionSpecification => [
  "match",
  ["get", "class"],
  ["motorway", "trunk"],
  motorway,
  "primary",
  primary,
  "secondary",
  secondary,
  "tertiary",
  tertiary,
  other,
];

const byCentrality = <T extends number | string>(
  top: T,
  high: T,
  mid: T,
  low: T,
): ExpressionSpecification => ["match", ["get", "cent"], 4, top, 3, high, 2, mid, low];

function networkLayers(isVisible: (id: string) => boolean): LayerSpecification[] {
  const v = (id: string) => (isVisible(id) ? "visible" : "none");
  const base = { type: "line", source: NETWORK_SOURCE, "source-layer": "roads" } as const;
  return [
    {
      ...base,
      id: "net-class",
      layout: {
        visibility: v("net-class"),
        "line-cap": "round",
        "line-join": "round",
        "line-sort-key": byClass(5, 4, 3, 2, 1),
      },
      paint: {
        "line-color": [
          "match",
          ["get", "class"],
          ["motorway", "trunk"],
          "#9BEAF5",
          "primary",
          "#52D6E8",
          "secondary",
          "#3FB3C4",
          "tertiary",
          "#2E8A99",
          "#2A5561",
        ],
        "line-width": [
          "interpolate",
          ["exponential", 1.5],
          ["zoom"],
          9,
          byClass(1.6, 1.2, 0.9, 0.6, 0.3),
          14,
          byClass(4.5, 3.6, 2.8, 2.2, 1.1),
          18,
          byClass(16, 13, 10, 8, 4),
        ],
        "line-opacity": restingOpacity("net-class", isVisible("net-class")),
      },
    },
    {
      ...base,
      id: "net-centrality",
      filter: [">", ["get", "cent"], 0],
      layout: {
        visibility: v("net-centrality"),
        "line-cap": "round",
        "line-join": "round",
        "line-sort-key": ["get", "cent"],
      },
      paint: {
        "line-color": byCentrality("#E8FBFF", "#52D6E8", "#2E8A99", "#1F4A57"),
        "line-width": [
          "interpolate",
          ["exponential", 1.5],
          ["zoom"],
          9,
          byCentrality(2.4, 1.5, 0.8, 0.4),
          14,
          byCentrality(6, 4, 2.4, 1.2),
          18,
          byCentrality(18, 12, 8, 4),
        ],
        "line-opacity": restingOpacity("net-centrality", isVisible("net-centrality")),
      },
    },
    {
      ...base,
      id: "net-fragments",
      filter: ["==", ["get", "main"], 0],
      layout: { visibility: v("net-fragments"), "line-cap": "round", "line-join": "round" },
      paint: {
        "line-color": "#E07A6A",
        "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.4, 14, 3, 18, 8],
        "line-opacity": restingOpacity("net-fragments", isVisible("net-fragments")),
      },
    },
  ];
}

function rasterLayer(r: RasterOverlay, isVisible: (id: string) => boolean): LayerSpecification {
  return {
    id: r.styleLayer,
    type: "raster",
    source: `raster-${r.styleLayer}`,
    layout: { visibility: isVisible(r.styleLayer) ? "visible" : "none" },
    paint: {
      "raster-opacity": restingOpacity(r.styleLayer, isVisible(r.styleLayer)),
      "raster-resampling": RASTER_RESAMPLING[r.styleLayer] ?? "linear",
      "raster-fade-duration": 0,
    },
  };
}

export const LAKE_EPOCHS_SOURCE = "lake-epochs";
export const JRC_SOURCE = "jrc-occurrence";
export const GHOST_LAYER = "lake-ghost-line";
export const EPOCH_FILL_LAYER = "lake-epoch-fill";
export const EPOCH_LINE_LAYER = "lake-epoch-line";
export const AMBER = "#F2B45A";
export const CYAN = "#52D6E8";

/** Soft halo under the ghost outline. Only its constant opacity is animated: changing
 *  line-dasharray or a data-driven value would re-lay out every lake tile each frame. */
export const GHOST_GLOW_LAYER = "lake-ghost-glow";
export const GHOST_GLOW_OPACITY = { min: 0.08, max: 0.4 };

/** One past epoch; small ponds would read as speckle at city scale, so they appear as you zoom in. */
export function ghostFilter(epoch: string | null): FilterSpecification {
  return [
    "all",
    ["==", ["get", "epoch"], epoch ?? ""],
    [">=", ["get", "area_m2"], ["step", ["zoom"], 200000, 12, 20000, 14, 0]],
  ];
}

export interface OverlayOptions {
  lakeEpochsPath: string | null;
  jrcPath: string | null;
  /** Drivable road graph tiles (`just graph`). */
  roadsPath?: string | null;
  rasters?: RasterOverlay[];
  ghostEpoch: string | null;
  /** When set, the compare fill for this epoch replaces the ghost outline. */
  fillEpoch: string | null;
  fillColor: string;
}

const LANDSAT_ATTRIBUTION = "Landsat imagery courtesy of the U.S. Geological Survey";
const JRC_ATTRIBUTION = "Source: EC JRC/Google";

function jrcLayer(isVisible: (id: string) => boolean): LayerSpecification {
  return {
    id: "jrc-occurrence-fill",
    type: "fill",
    source: JRC_SOURCE,
    "source-layer": "occurrence",
    layout: { visibility: isVisible("jrc-occurrence-fill") ? "visible" : "none" },
    paint: {
      "fill-color": [
        "match",
        ["get", "class"],
        "frequent",
        "#E9A23B",
        "intermittent",
        "#B9782C",
        "#7A5226",
      ],
      "fill-opacity": restingOpacity("jrc-occurrence-fill", isVisible("jrc-occurrence-fill")),
    },
  };
}

function epochLayers(o: OverlayOptions, isVisible: (id: string) => boolean): LayerSpecification[] {
  const ghostOn = isVisible(GHOST_LAYER) && !o.fillEpoch;
  return [
    {
      id: EPOCH_FILL_LAYER,
      type: "fill",
      source: LAKE_EPOCHS_SOURCE,
      "source-layer": "observed_extent",
      filter: ["==", ["get", "epoch"], o.fillEpoch ?? ""],
      layout: { visibility: o.fillEpoch ? "visible" : "none" },
      paint: { "fill-color": o.fillColor, "fill-opacity": 0.45 },
    },
    {
      id: EPOCH_LINE_LAYER,
      type: "line",
      source: LAKE_EPOCHS_SOURCE,
      "source-layer": "observed_extent",
      filter: ["==", ["get", "epoch"], o.fillEpoch ?? ""],
      layout: { visibility: o.fillEpoch ? "visible" : "none", "line-join": "round" },
      paint: {
        "line-color": o.fillColor,
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.6, 16, 1.6],
      },
    },
    {
      id: GHOST_GLOW_LAYER,
      type: "line",
      source: LAKE_EPOCHS_SOURCE,
      "source-layer": "observed_extent",
      filter: ghostFilter(o.ghostEpoch),
      layout: { visibility: ghostOn ? "visible" : "none", "line-join": "round" },
      paint: {
        "line-color": AMBER,
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 16, 10],
        "line-blur": ["interpolate", ["linear"], ["zoom"], 10, 3, 16, 8],
        "line-opacity": GHOST_GLOW_OPACITY.min,
      },
    },
    {
      id: GHOST_LAYER,
      type: "line",
      source: LAKE_EPOCHS_SOURCE,
      "source-layer": "observed_extent",
      filter: ghostFilter(o.ghostEpoch),
      layout: { visibility: ghostOn ? "visible" : "none", "line-join": "round" },
      paint: {
        "line-color": AMBER,
        "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1, 16, 2.4],
        "line-dasharray": [3, 2],
        "line-opacity": restingOpacity(GHOST_LAYER, ghostOn),
      },
    },
  ];
}

export function restingOpacity(styleLayer: string, visible: boolean) {
  return visible ? (OPACITY[styleLayer]?.value ?? 1) : 0;
}

export interface StyleOptions {
  origin: string;
  archivePath: string | null;
  boundaryPath: string | null;
  isVisible: (styleLayer: string) => boolean;
  overlays?: OverlayOptions;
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
      // City scale shows a handful of names; neighbourhoods appear as you zoom in.
      filter: [
        "step",
        ["zoom"],
        ["in", ["get", "place"], ["literal", ["city", "town"]]],
        11.5,
        ["in", ["get", "place"], ["literal", ["city", "town", "suburb"]]],
        13,
        true,
      ],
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
  const { origin, archivePath, boundaryPath, isVisible, overlays } = options;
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

  // JRC occurrence sits under today's water; epoch outlines sit above it, under labels.
  const insertBefore = (anchor: string, layers: LayerSpecification[]) => {
    const at = style.layers.findIndex((l) => l.id === anchor);
    style.layers.splice(at === -1 ? style.layers.length : at, 0, ...layers);
  };
  if (overlays?.jrcPath) {
    style.sources[JRC_SOURCE] = {
      type: "vector",
      url: `pmtiles://${origin}/${overlays.jrcPath}`,
      attribution: JRC_ATTRIBUTION,
    };
    insertBefore("water-fill", [jrcLayer(isVisible)]);
  }
  if (overlays?.lakeEpochsPath) {
    style.sources[LAKE_EPOCHS_SOURCE] = {
      type: "vector",
      url: `pmtiles://${origin}/${overlays.lakeEpochsPath}`,
      attribution: LANDSAT_ATTRIBUTION,
    };
    insertBefore("building-fill", epochLayers(overlays, isVisible));
  }
  // Raster fields sit over parks and water fill, under shorelines, roads and labels.
  for (const r of overlays?.rasters ?? []) {
    style.sources[`raster-${r.styleLayer}`] = {
      type: "raster",
      url: `pmtiles://${origin}/${r.path}`,
      tileSize: 256,
      attribution: r.attribution,
    };
    insertBefore("water-outline", [rasterLayer(r, isVisible)]);
  }
  if (overlays?.roadsPath) {
    style.sources[NETWORK_SOURCE] = {
      type: "vector",
      url: `pmtiles://${origin}/${overlays.roadsPath}`,
      attribution: OSM_ATTRIBUTION,
    };
    insertBefore("building-fill", networkLayers(isVisible));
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
      id: PIN_LAYER,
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
