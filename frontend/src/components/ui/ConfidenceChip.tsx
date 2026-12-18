import { useId, useState } from "react";
import type { Confidence, ConfidenceFactors } from "../../types";

const LEVEL: Record<Confidence["level"], { label: string; className: string }> = {
  high: { label: "High confidence", className: "border-environmental/50 text-environmental" },
  medium: { label: "Medium confidence", className: "border-historical/50 text-historical" },
  low: { label: "Low confidence", className: "border-alert/50 text-alert" },
  unavailable: { label: "Not assessed", className: "border-white/15 text-ink-3" },
};

const FACTORS: [keyof ConfidenceFactors, string][] = [
  ["source_quality", "Source quality"],
  ["spatial_resolution", "Spatial resolution"],
  ["temporal_coverage", "Temporal coverage"],
  ["observation_quality", "Observation quality"],
  ["observation_count", "Observation count"],
  ["source_agreement", "Source agreement"],
];

/** Level chip for one finding; expands to the six rubric factors and the reason. */
export function ConfidenceChip({ confidence }: { confidence: Confidence }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const s = LEVEL[confidence.level];
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex min-h-6 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium ${s.className} hover:bg-white/5`}
      >
        {s.label}
        <span aria-hidden className="text-[9px] opacity-70">
          {open ? "▲" : "▼"}
        </span>
      </button>
      {open && (
        <div id={id} className="mt-2 space-y-2 rounded-md bg-bg-0/50 p-2.5 text-[12px]">
          {confidence.factors && (
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
              {FACTORS.map(([key, label]) => {
                const value = confidence.factors![key];
                return (
                  <div key={key} className="contents">
                    <dt className="text-ink-3">{label}</dt>
                    <dd className="flex items-center gap-0.5" aria-label={`${value} of 2`}>
                      {[0, 1].map((i) => (
                        <span
                          key={i}
                          className={`h-1.5 w-3 rounded-full ${i < value ? "bg-ink-2" : "bg-white/10"}`}
                        />
                      ))}
                    </dd>
                  </div>
                );
              })}
            </dl>
          )}
          <p className="leading-relaxed text-ink-2">{confidence.reason}</p>
        </div>
      )}
    </div>
  );
}
