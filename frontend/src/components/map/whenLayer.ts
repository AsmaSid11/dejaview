import type { Map as MapLibreMap } from "maplibre-gl";

/** Run ``fn`` once ``layerId`` exists in the style (now, or after a style change).
 *  `isStyleLoaded()` is not usable here: it stays false while tiles are loading. */
export function whenLayer(
  map: MapLibreMap,
  layerId: string,
  fn: () => (() => void) | void,
): () => void {
  let cleanup: (() => void) | void;
  if (map.getLayer(layerId)) {
    cleanup = fn();
    return () => cleanup?.();
  }
  const onStyle = () => {
    if (!map.getLayer(layerId)) return;
    map.off("styledata", onStyle);
    cleanup = fn();
  };
  map.on("styledata", onStyle);
  return () => {
    map.off("styledata", onStyle);
    cleanup?.();
  };
}
