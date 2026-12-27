import type { ReactNode } from "react";
import { useLakeAutopsy } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import type { LakeAutopsy as Autopsy } from "../../types";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { ConfidenceChip } from "../ui/ConfidenceChip";
import { Disclosure } from "../ui/Disclosure";
import { EmptyState } from "../ui/EmptyState";
import { Skeleton } from "../ui/Skeleton";
import { epochColor } from "../map/styleInputs";
import { epochSpan, formatHa, platformText } from "./lakeUtils";
import { GROUP_COLOUR, hectares, lakeWords, middleSurprise, pitches, yearsOf } from "./lakeWords";

const BOUNDARY_LABEL: Record<string, string> = {
  observed_extent: "Observed extent",
  ftl: "Full Tank Level",
  official: "Official boundary",
};

function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="mb-1.5 text-[13px] font-medium text-ink-1">{children}</h3>;
}

function Bars({ data }: { data: Autopsy }) {
  const ids = data.epochs.map((e) => e.id);
  const max = Math.max(1, ...data.lake.areas.map((a) => a.area_m2 ?? 0));
  return (
    <ul className="space-y-2.5" aria-label="Open water in each period">
      {data.epochs.map((epoch) => {
        const m2 = data.lake.areas.find((a) => a.epoch_id === epoch.id)?.area_m2 ?? null;
        return (
          <li key={epoch.id}>
            <div className="mb-1 flex items-baseline justify-between gap-2 text-[13.5px]">
              <span className="text-ink-2">{yearsOf(epoch)}</span>
              <span className="text-ink-1">
                {m2 === null ? "can't tell" : `${hectares(m2)} hectares`}
              </span>
            </div>
            <div className="h-3 rounded-full bg-white/5" aria-hidden>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${((m2 ?? 0) / max) * 100}%`,
                  background: epochColor(ids, epoch.id),
                }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Statements, uncertainty, boundary types, caveats and sources: everything behind the answer. */
function Evidence({ data }: { data: Autopsy }) {
  return (
    <>
      <div>
        <SubHeading>What was measured</SubHeading>
        <ul className="space-y-3">
          {data.comparisons.map((c) => (
            <li key={`${c.from_epoch}-${c.to_epoch}`} className="space-y-1.5">
              <p className="text-[13px] leading-relaxed text-ink-2">{c.statement}</p>
              <ConfidenceChip confidence={c.confidence} />
            </li>
          ))}
        </ul>
      </div>
      <div>
        <SubHeading>How exact it is</SubHeading>
        <ul className="space-y-1 text-[12.5px] text-ink-2">
          {data.epochs.map((epoch) => {
            const area = data.lake.areas.find((a) => a.epoch_id === epoch.id);
            if (!area) return null;
            const unseen = `${Math.round(area.unobserved_fraction * 100)}%`;
            return (
              <li key={epoch.id}>
                {epochSpan(epoch)}:{" "}
                {area.area_m2 !== null
                  ? `${formatHa(area.area_m2)}, ± ${formatHa(area.shoreline_uncertainty_m2)} at the shoreline, ${unseen} not seen`
                  : `not reported, ${unseen} had fewer than two clear views`}{" "}
                ({epoch.scene_count} scenes, {platformText(epoch)})
              </li>
            );
          })}
          <li>
            Today&rsquo;s OpenStreetMap outline: {formatHa(data.lake.osm_area_m2)}. It was drawn by
            people, so it is not compared with the satellite sizes.
          </li>
        </ul>
      </div>
      <div>
        <SubHeading>Which boundary this is</SubHeading>
        <ul className="space-y-1 text-[12.5px] text-ink-2">
          <li>{BOUNDARY_LABEL[data.boundary_type]}: measured here from Landsat.</li>
          {data.unavailable_boundaries.map((b) => (
            <li key={b.boundary_type}>
              {BOUNDARY_LABEL[b.boundary_type]}: not available. {b.reason}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <SubHeading>Good to know</SubHeading>
        <ul className="list-disc space-y-1 pl-4 text-[12.5px] leading-relaxed text-ink-2">
          {data.caveats.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <p className="mt-2 text-[12.5px] leading-relaxed text-ink-3">{data.methodology}</p>
      </div>
      <div>
        <SubHeading>Sources</SubHeading>
        <ProvenanceBlock items={data.provenance} />
      </div>
    </>
  );
}

/** One lake's story: the answer, three bars, a look at the map, then the evidence. */
export function LakeAutopsy({ lakeId, facts }: { lakeId: string; facts?: ReactNode }) {
  const { data, isLoading, isError, error } = useLakeAutopsy(lakeId);
  const setCompare = useMapStore((s) => s.setCompare);
  const compareActive = useMapStore((s) => s.compare.active);

  if (isLoading) return <Skeleton rows={4} />;
  if (isError || !data)
    return (
      <EmptyState tone="alert" title="This lake could not be loaded">
        {error?.message}
      </EmptyState>
    );

  const first = data.epochs[0];
  const last = data.epochs[data.epochs.length - 1];
  const w = lakeWords(data.lake, data.epochs);
  const difference = w.first !== null && w.last !== null ? Math.abs(w.last - w.first) : 0;
  const size = pitches(w.group === "same" ? (w.last ?? 0) : difference);
  const between = middleSurprise(data.lake, data.epochs);

  return (
    <section aria-label="Lake story" className="space-y-4">
      <div className="space-y-1.5">
        <p className={`text-[20px] leading-snug font-semibold ${GROUP_COLOUR[w.group]}`}>
          {w.headline}
        </p>
        {size && last && (w.group === "less" || w.group === "more") && (
          <p className="text-[14px] leading-relaxed text-ink-1">
            {w.group === "less" ? "The lost water would cover" : "The extra water would cover"}{" "}
            {size}.
          </p>
        )}
        {w.group === "same" && (
          <p className="text-[14px] leading-relaxed text-ink-1">
            {size && last && `It covered ${size} in ${yearsOf(last)}. `}
            {difference > 0 &&
              "The sizes below differ a little, but by less than we can measure reliably from space."}
          </p>
        )}
        {w.group === "unknown" && (
          <p className="text-[14px] leading-relaxed text-ink-1">
            Clouds hid too much of it in at least one period.
          </p>
        )}
      </div>

      <Bars data={data} />
      {between && <p className="text-[14px] leading-relaxed text-ink-1">{between}</p>}

      {first && last && first.id !== last.id && (
        <button
          type="button"
          onClick={() =>
            setCompare({ active: !compareActive, left: first.id, right: last.id, split: 0.5 })
          }
          className="min-h-11 w-full rounded-md border border-present/40 px-3 text-[14px] text-present hover:bg-present/10"
          aria-pressed={compareActive}
        >
          {compareActive ? "Close then and now" : "See then and now on the map"}
        </button>
      )}

      <p className="text-[12.5px] leading-relaxed text-ink-3">
        This is the open water a satellite saw after the rains. It shows how much there was, not
        why. Rainfall, water plants, dams and building can all make a difference.
      </p>

      <Disclosure title="How do we know?">
        <Evidence data={data} />
        {facts}
      </Disclosure>
    </section>
  );
}
