import type { Map as MapLibreMap } from "maplibre-gl";
import { createContext, useContext } from "react";

export const MapContext = createContext<{
  map: MapLibreMap | null;
  retry: () => void;
}>({ map: null, retry: () => {} });

export function useMapInstance() {
  return useContext(MapContext);
}
