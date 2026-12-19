import type { FilterSpecification, Map as MapLibreMap } from "maplibre-gl";

const SOURCE = "change-areas";
const LINE = "change-areas-line";
const SELECTED = "change-areas-selected";
const ANCHORS = ["pin-halo"];

export interface OutlineSpec {
  /** GeoJSON FeatureCollection URL; features carry an `id` property. */
  url: string;
  selectedId: string | null;
}

const selectedFilter = (id: string | null): FilterSpecification => ["==", ["get", "id"], id ?? ""];

/** Faint outlines of every statistics zone, with the selected one drawn bright on top. */
export function showOutlines(map: MapLibreMap, spec: OutlineSpec | null): void {
  if (!spec) {
    for (const id of [SELECTED, LINE]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(SOURCE)) map.removeSource(SOURCE);
    return;
  }
  if (!map.getSource(SOURCE)) map.addSource(SOURCE, { type: "geojson", data: spec.url });
  const before = ANCHORS.find((id) => map.getLayer(id));
  if (!map.getLayer(LINE))
    map.addLayer(
      {
        id: LINE,
        type: "line",
        source: SOURCE,
        paint: {
          "line-color": "#C9D3DC",
          "line-opacity": 0.35,
          "line-width": ["interpolate", ["linear"], ["zoom"], 10, 0.5, 14, 1.2],
        },
      },
      before,
    );
  if (!map.getLayer(SELECTED))
    map.addLayer(
      {
        id: SELECTED,
        type: "line",
        source: SOURCE,
        filter: selectedFilter(spec.selectedId),
        paint: { "line-color": "#FFFFFF", "line-width": 2.2 },
      },
      before,
    );
  else map.setFilter(SELECTED, selectedFilter(spec.selectedId));
}
