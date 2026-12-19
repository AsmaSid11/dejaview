import type { ImageSource, Map as MapLibreMap, MapSourceDataEvent } from "maplibre-gl";

const RASTER_PREFIX = "timeline-raster-";
export const DIFFERENCE_ID = "timeline-difference";

/** Raster epochs sit above today's water fill and under the shoreline, roads and labels. */
const RASTER_ANCHORS = ["water-outline", "waterway-line", "road-minor", "pin-halo"];
const DIFFERENCE_ANCHORS = ["road-minor", "building-fill", "pin-halo"];
const REVEAL_TIMEOUT_MS = 1500;

export interface RasterSpec {
  /** Raster PMTiles path under /tiles. */
  path: string;
  opacity: number;
  attribution: string;
}

export interface DifferenceSpec {
  url: string;
  coordinates: [[number, number], [number, number], [number, number], [number, number]];
}

const firstLayer = (map: MapLibreMap, ids: string[]) => ids.find((id) => map.getLayer(id));

let counter = 0;

/** Show one raster epoch. A new epoch fades in over the old one once its tiles have loaded,
 *  so stepping through epochs never flashes an empty map. */
export function showRaster(map: MapLibreMap, spec: RasterSpec | null, fadeMs: number): void {
  const existing = map
    .getStyle()
    .layers.filter((l) => l.id.startsWith(RASTER_PREFIX))
    .map((l) => l.id);
  const url = spec ? `pmtiles://${window.location.origin}/${spec.path}` : null;
  const current = existing[existing.length - 1];
  if (current && url && (map.getSource(current) as { url?: string } | undefined)?.url === url) {
    map.setPaintProperty(current, "raster-opacity", spec!.opacity);
    return;
  }
  const removeOld = () => {
    for (const id of existing) {
      if (map.getLayer(id)) map.removeLayer(id);
      if (map.getSource(id)) map.removeSource(id);
    }
  };
  if (!spec || !url) {
    removeOld();
    return;
  }
  const id = `${RASTER_PREFIX}${++counter}`;
  map.addSource(id, { type: "raster", url, tileSize: 256, attribution: spec.attribution });
  map.addLayer(
    {
      id,
      type: "raster",
      source: id,
      paint: {
        "raster-opacity": 0,
        "raster-opacity-transition": { duration: fadeMs, delay: 0 },
        "raster-fade-duration": 0,
      },
    },
    firstLayer(map, RASTER_ANCHORS),
  );
  let revealed = false;
  const reveal = () => {
    if (revealed) return;
    revealed = true;
    map.off("sourcedata", onData);
    if (!map.getLayer(id)) return;
    map.setPaintProperty(id, "raster-opacity", spec.opacity);
    window.setTimeout(removeOld, fadeMs + 50);
  };
  const onData = (e: MapSourceDataEvent) => {
    if (e.sourceId === id && map.isSourceLoaded(id)) reveal();
  };
  map.on("sourcedata", onData);
  window.setTimeout(reveal, REVEAL_TIMEOUT_MS);
}

export function showDifference(map: MapLibreMap, spec: DifferenceSpec | null): void {
  if (!spec) {
    if (map.getLayer(DIFFERENCE_ID)) map.removeLayer(DIFFERENCE_ID);
    if (map.getSource(DIFFERENCE_ID)) map.removeSource(DIFFERENCE_ID);
    return;
  }
  const source = map.getSource<ImageSource>(DIFFERENCE_ID);
  if (source) {
    source.updateImage({ url: spec.url, coordinates: spec.coordinates });
    return;
  }
  map.addSource(DIFFERENCE_ID, { type: "image", url: spec.url, coordinates: spec.coordinates });
  map.addLayer(
    {
      id: DIFFERENCE_ID,
      type: "raster",
      source: DIFFERENCE_ID,
      paint: { "raster-resampling": "nearest", "raster-fade-duration": 0 },
    },
    firstLayer(map, DIFFERENCE_ANCHORS),
  );
}
