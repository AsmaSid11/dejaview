import type { Provenance } from "../../types";

type Method = Provenance["method"];

const STYLE: Record<Method, { label: string; className: string; title: string }> = {
  observed: {
    label: "Observed",
    className: "border-present/40 text-present",
    title: "Measured by a sensor or mapped from the ground.",
  },
  derived: {
    label: "Derived",
    className: "border-historical/40 text-historical",
    title: "Computed or modelled from observations.",
  },
  simulated: {
    label: "Simulated",
    className: "border-simulated/50 text-simulated",
    title: "A simplified scenario, not an observation or forecast.",
  },
};

export function MethodBadge({ method }: { method: Method }) {
  const s = STYLE[method];
  return (
    <span
      title={s.title}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium tracking-wide uppercase ${s.className}`}
    >
      {s.label}
    </span>
  );
}
