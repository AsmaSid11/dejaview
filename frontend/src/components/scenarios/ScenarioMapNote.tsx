import type { CSSProperties } from "react";
import { useMapStore } from "../../store/mapStore";
import { scenarioPrompt } from "./scenarioUtils";

/** What the next click does, and a reminder that violet shapes on the map are imagined. */
export function ScenarioMapNote({
  simulated,
  style,
}: {
  simulated: boolean;
  style: CSSProperties;
}) {
  const scenario = useMapStore((s) => s.scenario);
  const setScenario = useMapStore((s) => s.setScenario);
  const prompt = scenarioPrompt(scenario);
  if (!prompt && !simulated) return null;
  return (
    <div className="pointer-events-none absolute z-20 flex justify-center px-3" style={style}>
      <div
        role="status"
        className="panel pointer-events-auto flex max-w-[min(480px,100%)] items-center gap-3 px-3 py-2 text-[12px]"
      >
        <span className="text-simulated">{simulated ? "Simulated" : "Scenario"}</span>
        <span className="text-ink-1">{prompt ?? "Violet is imagined, not observed."}</span>
        {scenario.points.length > 0 && (
          <button
            type="button"
            onClick={() => setScenario({ points: [] })}
            className="-my-0.5 shrink-0 rounded px-1.5 py-0.5 text-ink-3 hover:bg-white/5 hover:text-ink-1"
          >
            Start again <span className="hidden text-ink-3/70 sm:inline">Esc</span>
          </button>
        )}
      </div>
    </div>
  );
}
