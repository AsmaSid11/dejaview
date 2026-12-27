import { useMapStore } from "../../store/mapStore";
import type { LakeSummary, Provenance } from "../../types";
import { zoomForLake } from "./lakeUtils";
import { useMapInstance } from "../map/mapContext";

/** Fly to a measured lake and open its story. */
export function useOpenLake() {
  const { map } = useMapInstance();
  const select = useMapStore((s) => s.select);
  return (lake: LakeSummary, provenance: Provenance[]) => {
    if (map) {
      const { clientWidth: w, clientHeight: h } = map.getContainer();
      // Below 768 px the story opens as a sheet over the lower half of the map.
      const sheet = w < 768;
      map.flyTo({
        center: [lake.lon, lake.lat],
        zoom: zoomForLake(lake, Math.min(w, sheet ? h / 2 : h) * 0.6),
        offset: [0, sheet ? -h * 0.2 : 0],
        essential: true,
      });
    }
    select({
      kind: "place",
      lngLat: [lake.lon, lake.lat],
      name: lake.name,
      placeKind: "lake",
      osmId: lake.id,
      provenance,
    });
  };
}
