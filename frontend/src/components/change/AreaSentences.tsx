import type { AreaChange, ChangeReport } from "../../types";
import { areaSentences, type AreaSentence } from "./changeUtils";

const DOT: Record<AreaSentence["kind"], string> = {
  water: "bg-present",
  built: "bg-historical",
  missing: "bg-ink-3",
};

/** One plain sentence each for buildings and water. */
export function AreaSentences({ area, report }: { area: AreaChange; report: ChangeReport }) {
  return (
    <div className="space-y-2">
      {areaSentences(area, report).map((line) => (
        <p
          key={line.text}
          className="flex items-start gap-2 text-[14px] leading-relaxed text-ink-1"
        >
          <span
            aria-hidden
            className={`mt-[7px] h-2.5 w-2.5 shrink-0 rounded-sm ${DOT[line.kind]}`}
          />
          <span>{line.text}</span>
        </p>
      ))}
    </div>
  );
}
