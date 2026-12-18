import { useLakeAutopsy } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import type { LakeAutopsy as Autopsy, LakeEpoch } from "../../types";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { ConfidenceChip } from "../ui/ConfidenceChip";
import { EmptyState } from "../ui/EmptyState";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";
import { epochColor } from "../map/styleInputs";
import { epochSpan, formatHa, platformText } from "./lakeUtils";

const BOUNDARY_LABEL: Record<string, string> = {
  observed_extent: "Observed extent",
  ftl: "Full Tank Level",
  official: "Official boundary",
};

function Heading({ children }: { children: string }) {
  return (
    <h4 className="mb-2 text-[11px] font-medium tracking-wider text-ink-3 uppercase">{children}</h4>
  );
}

function EpochBars({ data }: { data: Autopsy }) {
  const ids = data.epochs.map((e) => e.id);
  const max = Math.max(
    1,
    ...data.lake.areas.map((a) => (a.area_m2 ?? 0) + a.shoreline_uncertainty_m2),
  );
  return (
    <ul className="space-y-2.5">
      {data.epochs.map((epoch) => {
        const area = data.lake.areas.find((a) => a.epoch_id === epoch.id);
        if (!area) return null;
        const color = epochColor(ids, epoch.id);
        const width = area.area_m2 !== null ? (area.area_m2 / max) * 100 : 0;
        const lo =
          area.area_m2 !== null ? ((area.area_m2 - area.shoreline_uncertainty_m2) / max) * 100 : 0;
        const hi =
          area.area_m2 !== null ? ((area.area_m2 + area.shoreline_uncertainty_m2) / max) * 100 : 0;
        return (
          <li key={epoch.id}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-[12px]">
              <span className="text-ink-1">
                {epoch.label}{" "}
                <span className="text-ink-3">
                  · {epochSpan(epoch)} · {epoch.scene_count} scenes
                </span>
              </span>
              <span className="font-mono text-ink-2">
                {area.area_m2 !== null ? formatHa(area.area_m2) : "not reported"}
              </span>
            </div>
            <div className="relative h-2 rounded-full bg-white/5" aria-hidden>
              {area.area_m2 !== null && (
                <>
                  <div
                    className="absolute inset-y-0 left-0 rounded-full"
                    style={{ width: `${width}%`, background: color, opacity: 0.85 }}
                  />
                  <div
                    className="absolute top-1/2 h-3 -translate-y-1/2 border-x border-ink-1/70"
                    style={{ left: `${Math.max(lo, 0)}%`, width: `${Math.max(hi - lo, 0.5)}%` }}
                    title="Shoreline uncertainty"
                  />
                </>
              )}
            </div>
            <p className="mt-1 text-[11px] text-ink-3">
              {area.area_m2 !== null
                ? `± ${formatHa(area.shoreline_uncertainty_m2)} shoreline · ${Math.round(area.unobserved_fraction * 100)}% of footprint unobserved`
                : `${Math.round(area.unobserved_fraction * 100)}% of the footprint had fewer than two clear observations`}
            </p>
          </li>
        );
      })}
    </ul>
  );
}

export function LakeAutopsy({ lakeId }: { lakeId: string }) {
  const { data, isLoading, isError, error } = useLakeAutopsy(lakeId);
  const setCompare = useMapStore((s) => s.setCompare);
  const compareActive = useMapStore((s) => s.compare.active);

  if (isLoading) return <Skeleton rows={4} />;
  if (isError || !data)
    return (
      <EmptyState tone="alert" title="Lake autopsy could not be loaded">
        {error?.message}
      </EmptyState>
    );

  const first: LakeEpoch | undefined = data.epochs[0];
  const last: LakeEpoch | undefined = data.epochs[data.epochs.length - 1];

  return (
    <section aria-label="Lake autopsy" className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-ink-1">Lake autopsy</h3>
        <MethodBadge method="derived" />
      </div>

      <div>
        <Heading>Boundary types</Heading>
        <ul className="space-y-1.5 text-[12px]">
          <li className="flex items-start gap-2">
            <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-historical" aria-hidden />
            <span>
              <span className="text-ink-1">{BOUNDARY_LABEL[data.boundary_type]}</span>
              <span className="text-ink-3"> · measured here from Landsat</span>
            </span>
          </li>
          {data.unavailable_boundaries.map((b) => (
            <li key={b.boundary_type} className="flex items-start gap-2">
              <span
                className="mt-1 h-2 w-2 shrink-0 rounded-full border border-ink-3"
                aria-hidden
              />
              <span>
                <span className="text-ink-2">{BOUNDARY_LABEL[b.boundary_type]}</span>
                <span className="text-ink-3"> · unavailable. {b.reason}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div>
        <Heading>Post-monsoon water extent</Heading>
        <EpochBars data={data} />
        <p className="mt-2 text-[11px] text-ink-3">
          Today&rsquo;s OpenStreetMap outline: {formatHa(data.lake.osm_area_m2)} (mapped, not
          measured; not compared with the epochs).
        </p>
      </div>

      <div>
        <Heading>Findings</Heading>
        <ul className="space-y-3">
          {data.comparisons.map((c) => {
            const from = data.epochs.find((e) => e.id === c.from_epoch)?.label ?? c.from_epoch;
            const to = data.epochs.find((e) => e.id === c.to_epoch)?.label ?? c.to_epoch;
            return (
              <li key={`${c.from_epoch}-${c.to_epoch}`} className="space-y-1.5">
                <p className="text-[11px] font-medium text-ink-3">
                  {from} → {to}
                </p>
                <p className="text-[13px] leading-relaxed text-ink-1">{c.statement}</p>
                <ConfidenceChip confidence={c.confidence} />
              </li>
            );
          })}
        </ul>
      </div>

      {first && last && first.id !== last.id && (
        <button
          type="button"
          onClick={() =>
            setCompare({ active: !compareActive, left: first.id, right: last.id, split: 0.5 })
          }
          className="w-full rounded-md border border-white/10 px-3 py-2 text-[12px] text-ink-1 hover:bg-white/5"
          aria-pressed={compareActive}
        >
          {compareActive
            ? "Close the comparison"
            : `Compare ${first.label} and ${last.label} on the map`}
        </button>
      )}

      <details className="text-[12px]">
        <summary className="cursor-pointer text-ink-3 hover:text-ink-2">
          How to read this ({data.caveats.length} caveats)
        </summary>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-ink-2">
          {data.caveats.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <p className="mt-2 leading-relaxed text-ink-3">{data.methodology}</p>
        <p className="mt-2 text-ink-3">
          Sensors: {data.epochs.map((e) => `${e.label} ${platformText(e)}`).join("; ")}.
        </p>
      </details>

      <div>
        <Heading>Sources</Heading>
        <ProvenanceBlock items={data.provenance} />
      </div>
    </section>
  );
}
