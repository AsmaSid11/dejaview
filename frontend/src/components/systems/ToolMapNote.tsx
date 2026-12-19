import type { CSSProperties } from "react";
import { useMapStore, type SystemsTool } from "../../store/mapStore";
import { toolPrompt } from "./systemsUtils";

const TOOL_NAME: Record<SystemsTool, string> = {
  none: "",
  route: "Shortest drive",
  reach: "Drive-time reach",
};

/** What the next map click does while a mobility tool is active. */
export function ToolMapNote({
  tool,
  points,
  style,
}: {
  tool: SystemsTool;
  points: number;
  style: CSSProperties;
}) {
  const setSystems = useMapStore((s) => s.setSystems);
  const prompt = toolPrompt(tool, points);
  if (!prompt) return null;
  return (
    <div className="pointer-events-none absolute z-20 flex justify-center px-3" style={style}>
      <div
        role="status"
        aria-label={TOOL_NAME[tool]}
        className="panel pointer-events-auto flex max-w-[min(480px,100%)] items-center gap-3 px-3 py-2 text-[12px]"
      >
        <span className="text-ink-3">{TOOL_NAME[tool]}</span>
        <span className="text-ink-1">{prompt}</span>
        <button
          type="button"
          onClick={() => setSystems({ tool: "none", points: [] })}
          className="-my-0.5 shrink-0 rounded px-1.5 py-0.5 text-ink-3 hover:bg-white/5 hover:text-ink-1"
        >
          Done <span className="hidden text-ink-3/70 sm:inline">Esc</span>
        </button>
      </div>
    </div>
  );
}
