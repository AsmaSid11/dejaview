import { useState, type ReactNode } from "react";
import { useInspect, useLakes } from "../../hooks/queries";
import { ApiError } from "../../services/api";
import type { InspectResponse, LandCoverSample } from "../../types";
import type { HashPoint } from "../../utils/hash";
import { LakeRow } from "../lakes/LakeRow";
import { useOpenLake } from "../lakes/useOpenLake";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { ConfidenceChip } from "../ui/ConfidenceChip";
import { Disclosure } from "../ui/Disclosure";
import { EmptyState } from "../ui/EmptyState";
import { Skeleton } from "../ui/Skeleton";
import { formatDistance, groupSamples, mergeProvenance } from "./inspectUtils";
import { builtShare, isEstimate, isProjection, placeWords } from "./placeWords";

function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="mb-1.5 text-[13px] font-medium text-ink-1">{children}</h3>;
}

/** How built up the spot was in each year: gold seen, pale estimated, violet projected. */
function BuiltTimeline({ samples }: { samples: LandCoverSample[] }) {
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      samples.findLastIndex((s) => !isProjection(s)),
    ),
  );
  const current = samples[active];
  if (!current) return null;
  const kind = isProjection(current)
    ? "a projection, not something seen"
    : isEstimate(current)
      ? "an estimate between two satellite images"
      : null;
  return (
    <div>
      <p className="mb-2 text-[13.5px] text-ink-2" aria-live="polite">
        <strong className={isProjection(current) ? "text-simulated" : "text-historical"}>
          {current.epoch_label}
        </strong>
        : about {Math.round(builtShare(current) * 100)}% covered by buildings
        {kind && <span className="block text-[12.5px] text-ink-3">{kind}</span>}
      </p>
      <div className="flex h-20 items-end gap-1" role="group" aria-label="Buildings here by year">
        {samples.map((s, i) => (
          <button
            key={s.epoch_label}
            type="button"
            aria-pressed={i === active}
            aria-label={`${s.epoch_label}: ${Math.round(builtShare(s) * 100)}%${isProjection(s) ? ", projection" : ""}`}
            onClick={() => setActive(i)}
            className={`flex h-full flex-1 items-end rounded-sm ${i === active ? "bg-white/12" : "bg-white/3 hover:bg-white/8"}`}
          >
            <span
              className={`w-full rounded-sm ${isProjection(s) ? "bg-simulated" : "bg-historical"}`}
              style={{
                height: `${Math.max(builtShare(s) * 100, 2)}%`,
                opacity: isEstimate(s) ? 0.45 : 0.95,
              }}
            />
          </button>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[12px] text-ink-3" aria-hidden>
        <span>{samples[0]?.epoch_label}</span>
        <span>{samples[samples.length - 1]?.epoch_label}</span>
      </div>
      <p className="mt-1 text-[12.5px] text-ink-3">
        Pale bars are estimates. <span className="text-simulated">Violet</span> is a projection.
      </p>
    </div>
  );
}

function LakesNearby({ data }: { data: InspectResponse }) {
  const lakes = useLakes().data;
  const openLake = useOpenLake();
  const near = (data.nearby_features ?? []).flatMap((f) => {
    const lake = lakes?.items.find((l) => l.id === f.feature_id);
    return lake ? [{ lake, distance: formatDistance(f.distance_m) }] : [];
  });
  if (!lakes || near.length === 0) return null;
  return (
    <div>
      <SubHeading>Lakes within a kilometre</SubHeading>
      <ul className="-mx-2">
        {near.map(({ lake, distance }) => (
          <li key={lake.id}>
            <LakeRow
              lake={lake}
              epochs={lakes.epochs}
              note={distance}
              onOpen={() => openLake(lake, lakes.provenance)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function Readings({ title, samples }: { title: string; samples: LandCoverSample[] }) {
  if (samples.length === 0) return null;
  return (
    <details>
      <summary className="min-h-8 cursor-pointer text-[13px] text-ink-2 hover:text-ink-1">
        {title} ({samples.length})
      </summary>
      <ul className="mt-1 mb-2 space-y-2.5">
        {samples.map((s) => (
          <li key={s.epoch_label} className="space-y-1">
            <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
              <span className="text-ink-3">{s.epoch_label}</span>
              <span className="text-right text-ink-1">{s.classification}</span>
            </div>
            <ConfidenceChip confidence={s.confidence} />
          </li>
        ))}
      </ul>
    </details>
  );
}

/** Every reading, its confidence, what is missing and the sources. */
function Evidence({ data }: { data: InspectResponse }) {
  const samples = data.samples ?? [];
  const groups = groupSamples(samples);
  const changes = data.observed_changes ?? [];
  const nearby = data.nearby_features ?? [];
  const unavailable = data.unavailable ?? [];
  const provenance = mergeProvenance([
    ...(data.location.provenance ? [data.location.provenance] : []),
    ...samples.map((s) => s.provenance),
    ...nearby.map((f) => f.provenance),
  ]);
  return (
    <>
      <p className="text-[13px] leading-relaxed text-ink-2">
        Each answer is one square on a map: 30 m wide for water, 10 m for land use and 100 m for
        buildings. A single house or a small pond can be missed. Sentences use only years with a
        satellite image.
      </p>
      {changes.length > 0 && (
        <div>
          <SubHeading>Changes found</SubHeading>
          <ul className="space-y-3">
            {changes.map((c) => (
              <li key={c.description} className="space-y-1.5">
                <p className="text-[13px] leading-relaxed text-ink-2">{c.description}</p>
                <ConfidenceChip confidence={c.confidence} />
              </li>
            ))}
          </ul>
        </div>
      )}
      {samples.length > 0 && (
        <div>
          <SubHeading>Every reading</SubHeading>
          <Readings title="Water" samples={[...groups.water, ...groups.jrc]} />
          <Readings title="Land use" samples={groups.cover} />
          <Readings title="Buildings" samples={groups.built} />
        </div>
      )}
      {unavailable.length > 0 && (
        <div>
          <SubHeading>What we don&rsquo;t have</SubHeading>
          <ul className="list-disc space-y-1 pl-4 text-[12.5px] leading-relaxed text-ink-2">
            {unavailable.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        </div>
      )}
      {provenance.length > 0 && (
        <div>
          <SubHeading>Sources</SubHeading>
          <ProvenanceBlock items={provenance} />
        </div>
      )}
    </>
  );
}

/** What was at one spot: a sentence, a small timeline, nearby lakes, then the evidence. */
export function InspectPanel({ point, facts }: { point: HashPoint; facts?: ReactNode }) {
  const { data, isLoading, isError, error } = useInspect(point);
  const evidence = (
    <Disclosure title="How do we know?">
      {data && <Evidence data={data} />}
      {facts}
    </Disclosure>
  );
  if (isLoading) return <Skeleton rows={4} />;
  if (isError || !data)
    return (
      <div className="space-y-4">
        {error instanceof ApiError && error.code === "outside_city" ? (
          <EmptyState title="Outside our map">{error.message}</EmptyState>
        ) : (
          <EmptyState tone="alert" title="This spot could not be looked up">
            {error?.message}
          </EmptyState>
        )}
        {evidence}
      </div>
    );
  const words = placeWords(data);
  return (
    <section aria-label="What was here" className="space-y-4">
      <div className="space-y-1.5">
        <p className="text-[18px] leading-snug font-semibold text-ink-1">{words.headline}</p>
        {words.lines.map((l) => (
          <p key={l} className="text-[14px] leading-relaxed text-ink-2">
            {l}
          </p>
        ))}
      </div>
      {words.showBuilt && <BuiltTimeline samples={groupSamples(data.samples ?? []).built} />}
      <LakesNearby data={data} />
      {evidence}
    </section>
  );
}
