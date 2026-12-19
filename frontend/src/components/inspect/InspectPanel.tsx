import { useState } from "react";
import { useInspect, useLakes } from "../../hooks/queries";
import { ApiError } from "../../services/api";
import type { InspectResponse, LandCoverSample, NearbyFeature } from "../../types";
import type { HashPoint } from "../../utils/hash";
import { formatHa } from "../lakes/lakeUtils";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { ConfidenceChip } from "../ui/ConfidenceChip";
import { EmptyState } from "../ui/EmptyState";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";
import { formatDistance, groupSamples, mergeProvenance } from "./inspectUtils";

function Heading({ children }: { children: string }) {
  return (
    <h4 className="mb-2 text-[11px] font-medium tracking-wider text-ink-3 uppercase">{children}</h4>
  );
}

function SampleRow({ sample, dot }: { sample: LandCoverSample; dot?: string }) {
  return (
    <li className="space-y-1">
      <div className="flex items-baseline justify-between gap-3 text-[12px]">
        <span className="text-ink-3">{sample.epoch_label}</span>
        <span className="flex items-center gap-1.5 text-right text-ink-1">
          {dot && <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: dot }} />}
          {sample.classification}
        </span>
      </div>
      <ConfidenceChip confidence={sample.confidence} />
    </li>
  );
}

/** Modelled built-up share of the 100 m cell per GHSL epoch; projections in violet. */
function BuiltUp({ samples }: { samples: LandCoverSample[] }) {
  const [active, setActive] = useState(() =>
    Math.max(
      0,
      samples.findLastIndex((s) => s.provenance.method !== "simulated"),
    ),
  );
  const current = samples[active];
  if (!current) return null;
  return (
    <div>
      <div
        className="flex h-20 items-end gap-1"
        role="group"
        aria-label="Built-up surface per epoch, share of the 100 m cell"
      >
        {samples.map((s, i) => {
          const share = Math.min(1, (s.value ?? 0) / 10_000);
          const simulated = s.provenance.method === "simulated";
          const interpolated = s.confidence.factors?.temporal_coverage === 0;
          return (
            <button
              key={s.epoch_label}
              type="button"
              aria-pressed={i === active}
              aria-label={`${s.epoch_label}: ${s.classification}${simulated ? ", projection" : ""}`}
              onClick={() => setActive(i)}
              className={`group relative flex h-full flex-1 items-end rounded-sm ${i === active ? "bg-white/10" : "hover:bg-white/5"}`}
            >
              <span
                className={`w-full rounded-sm ${simulated ? "bg-simulated" : "bg-historical"}`}
                style={{
                  height: `${Math.max(share * 100, 2)}%`,
                  opacity: interpolated ? 0.45 : 0.9,
                }}
              />
            </button>
          );
        })}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-ink-3" aria-hidden>
        <span>{samples[0]?.epoch_label}</span>
        <span>{samples[samples.length - 1]?.epoch_label}</span>
      </div>
      <div className="mt-2 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="text-ink-1">
            {current.epoch_label}: {current.classification}
          </span>
          <MethodBadge method={current.provenance.method} />
        </div>
        <p className="font-mono text-[11px] text-ink-3">
          {Math.round(current.value ?? 0).toLocaleString("en-IN")} {current.unit}
        </p>
        <ConfidenceChip confidence={current.confidence} />
      </div>
      <p className="mt-2 text-[11px] leading-relaxed text-ink-3">
        Faded bars are interpolated between satellite epochs; violet bars are projections, not
        observations. A 100 m model cannot see a single building.
      </p>
    </div>
  );
}

function NearbyRow({ f, epochs }: { f: NearbyFeature; epochs: string[] }) {
  return (
    <li className="space-y-0.5 text-[12px]">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-ink-1">{f.name ?? "Unnamed water"}</span>
        <span className="text-ink-3">{formatDistance(f.distance_m)}</span>
      </div>
      {f.boundary_type === "observed_extent" ? (
        <p className="text-ink-3">
          Observed extent {epochs[0] ?? "then"}:{" "}
          <span className="font-mono text-ink-2">
            {f.area_then_m2 != null ? formatHa(f.area_then_m2) : "not reported"}
          </span>
          {" · "}
          {epochs[1] ?? "now"}:{" "}
          <span className="font-mono text-ink-2">
            {f.area_now_m2 != null ? formatHa(f.area_now_m2) : "not reported"}
          </span>
        </p>
      ) : (
        <p className="text-ink-3">OpenStreetMap outline; not measured.</p>
      )}
    </li>
  );
}

function Body({ data }: { data: InspectResponse }) {
  const samples = data.samples ?? [];
  const groups = groupSamples(samples);
  const changes = data.observed_changes ?? [];
  const nearby = data.nearby_features ?? [];
  const unavailable = data.unavailable ?? [];
  const epochs = useLakes().data?.epochs ?? [];
  const span = epochs.length > 1 ? [epochs[0]!.label, epochs[epochs.length - 1]!.label] : [];
  const provenance = mergeProvenance([
    ...(data.location.provenance ? [data.location.provenance] : []),
    ...samples.map((s) => s.provenance),
    ...nearby.map((f) => f.provenance),
  ]);

  return (
    <div className="space-y-5">
      {(data.location.neighbourhood || data.location.name) && (
        <p className="text-[12px] text-ink-2">
          {[data.location.name, data.location.neighbourhood].filter(Boolean).join(" · ")}
          <span className="text-ink-3"> (OpenStreetMap polygons)</span>
        </p>
      )}

      <div>
        <Heading>Changes at this point</Heading>
        {changes.length === 0 ? (
          <p className="text-[12px] leading-relaxed text-ink-3">
            No change is reported here. Only open water across the lake epochs and modelled built-up
            surface (1990 to 2020) are checked, each against itself.
          </p>
        ) : (
          <ul className="space-y-3">
            {changes.map((c) => (
              <li key={c.description} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-ink-3">
                    {c.from_label} → {c.to_label}
                  </p>
                  <MethodBadge method={c.method} />
                </div>
                <p className="text-[13px] leading-relaxed text-ink-1">{c.description}</p>
                <ConfidenceChip confidence={c.confidence} />
              </li>
            ))}
          </ul>
        )}
      </div>

      {(groups.water.length > 0 || groups.jrc.length > 0) && (
        <div>
          <Heading>Water at this pixel</Heading>
          <ul className="space-y-3">
            {groups.water.map((s, i) => (
              <SampleRow
                key={s.epoch_label}
                sample={s}
                dot={
                  s.classification === "Open water"
                    ? i === groups.water.length - 1
                      ? "var(--color-present)"
                      : "var(--color-historical)"
                    : "transparent"
                }
              />
            ))}
            {groups.jrc.map((s) => (
              <SampleRow key={s.epoch_label} sample={s} />
            ))}
          </ul>
        </div>
      )}

      {groups.cover.length > 0 && (
        <div>
          <Heading>Land cover (10 m)</Heading>
          <ul className="space-y-3">
            {groups.cover.map((s) => (
              <SampleRow key={s.epoch_label} sample={s} />
            ))}
          </ul>
        </div>
      )}

      {groups.built.length > 0 && (
        <div>
          <Heading>Built-up surface (modelled, 100 m)</Heading>
          <BuiltUp samples={groups.built} />
        </div>
      )}

      {nearby.length > 0 && (
        <div>
          <Heading>Water within 1 km</Heading>
          <ul className="space-y-2">
            {nearby.map((f) => (
              <NearbyRow key={f.feature_id} f={f} epochs={span} />
            ))}
          </ul>
        </div>
      )}

      {unavailable.length > 0 && (
        <div>
          <Heading>Not available here</Heading>
          <ul className="list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-ink-3">
            {unavailable.map((u) => (
              <li key={u}>{u}</li>
            ))}
          </ul>
        </div>
      )}

      {provenance.length > 0 && (
        <div>
          <Heading>Sources</Heading>
          <ProvenanceBlock items={provenance} />
        </div>
      )}
    </div>
  );
}

export function InspectPanel({ point }: { point: HashPoint }) {
  const { data, isLoading, isError, error } = useInspect(point);
  return (
    <section aria-label="What was here" className="space-y-3">
      <h3 className="text-[13px] font-semibold text-ink-1">What the data say at this point</h3>
      {isLoading && <Skeleton rows={5} />}
      {isError &&
        (error instanceof ApiError && error.code === "outside_city" ? (
          <EmptyState title="Outside the study area">{error.message}</EmptyState>
        ) : (
          <EmptyState tone="alert" title="Point inspection could not be loaded">
            {error?.message}
          </EmptyState>
        ))}
      {data && <Body data={data} />}
    </section>
  );
}
