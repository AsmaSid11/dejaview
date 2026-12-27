import { useMemo } from "react";
import { CITY_ID, useScenarioRun } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { scenarioRequest } from "./scenarioUtils";

/** The scenario for the current inputs; shared by the panel and the map. */
export function useScenario(enabled: boolean) {
  const state = useMapStore((s) => s.scenario);
  const request = useMemo(
    () => (enabled ? scenarioRequest(state, CITY_ID) : null),
    [enabled, state],
  );
  return { points: state.points, request, query: useScenarioRun(request) };
}
