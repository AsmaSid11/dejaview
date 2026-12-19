import { useChanges, useLakes } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { defaultChangePair } from "./changeUtils";

/** The chosen epoch pair (widest span by default) and its change report. */
export function useChangeReport(enabled = true) {
  const lakes = useLakes();
  const chosenFrom = useMapStore((s) => s.change.from);
  const chosenTo = useMapStore((s) => s.change.to);
  const epochs = lakes.data?.available ? lakes.data.epochs : [];
  const pair = defaultChangePair(epochs);
  const from = chosenFrom ?? pair?.[0] ?? null;
  const to = chosenTo ?? pair?.[1] ?? null;
  const report = useChanges(enabled ? from : null, enabled ? to : null);
  return { lakes, epochs, from, to, report };
}
