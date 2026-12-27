import type { LakeEpoch, LakeSummary } from "../../types";
import { GROUP_COLOUR, hectares, lakeWords } from "./lakeWords";

export function LakeRow({
  lake,
  epochs,
  note,
  onOpen,
}: {
  lake: LakeSummary;
  epochs: LakeEpoch[];
  /** Replaces the sizes, for example with a distance. */
  note?: string;
  onOpen: () => void;
}) {
  const w = lakeWords(lake, epochs);
  const sizes =
    w.first !== null && w.last !== null
      ? `${hectares(w.first)} → ${hectares(w.last)} hectares`
      : "not measured in both";
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left hover:bg-white/5"
    >
      <span className="min-w-0">
        <span className="block truncate text-[14px] text-ink-1">{lake.name}</span>
        <span className="block text-[12px] text-ink-3">{note ?? sizes}</span>
      </span>
      <span className={`shrink-0 text-right text-[13px] font-medium ${GROUP_COLOUR[w.group]}`}>
        {w.short}
      </span>
    </button>
  );
}
