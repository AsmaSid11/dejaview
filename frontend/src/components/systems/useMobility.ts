import { useReach, useRoute } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { REACH_MINUTES } from "./systemsUtils";

/** Route or reach query for the active Invisible City tool; shared by the panel and the map. */
export function useMobility(enabled: boolean) {
  const { tool, points } = useMapStore((s) => s.systems);
  const on = enabled && tool !== "none";
  const route = useRoute(
    on && tool === "route" ? (points[0] ?? null) : null,
    on && tool === "route" ? (points[1] ?? null) : null,
  );
  const reach = useReach(on && tool === "reach" ? (points[0] ?? null) : null, REACH_MINUTES);
  return { tool: on ? tool : "none", points: on ? points : [], route, reach } as const;
}
