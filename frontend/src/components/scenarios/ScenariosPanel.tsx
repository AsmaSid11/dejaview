import { useId, type ReactNode } from "react";
import { useScenarioCatalog } from "../../hooks/queries";
import { SCENARIO_POINTS, useMapStore } from "../../store/mapStore";
import type { RestorableLake, ScenarioCase, ScenarioDefinition, ScenarioResult } from "../../types";
import { useMapInstance } from "../map/mapContext";
import { SCENARIO_KEY } from "../map/scenarioLayers";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { ConfidenceChip } from "../ui/ConfidenceChip";
import { EmptyState } from "../ui/EmptyState";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";
import { figureCells, formatFigure, scenarioPrompt } from "./scenarioUtils";
import { useScenario } from "./useScenario";

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 text-[11px] font-medium tracking-wider text-ink-3 uppercase">{children}</h3>
  );
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section>
      <Heading>{title}</Heading>
      <ul className="list-disc space-y-1 pl-4 text-[12px] leading-relaxed text-ink-2">
        {items.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </section>
  );
}

function CasePicker({ cases }: { cases: ScenarioDefinition[] }) {
  const active = useMapStore((s) => s.scenario.case);
  const setScenario = useMapStore((s) => s.setScenario);
  return (
    <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Scenario">
      {cases.map((c) => (
        <button
          key={c.case}
          type="button"
          role="radio"
          aria-checked={active === c.case}
          onClick={() => setScenario({ case: c.case, points: [] })}
          className={`min-h-9 rounded-md border px-2 text-[12px] ${
            active === c.case
              ? "border-simulated/60 bg-simulated/10 text-simulated"
              : "border-white/10 text-ink-1 hover:bg-white/5"
          }`}
        >
          {c.label}
        </button>
      ))}
    </div>
  );
}

function Select({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-3">
      <label htmlFor={id} className="shrink-0 text-[12px] text-ink-3">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-w-0 rounded-md border border-white/10 bg-bg-1 px-1.5 py-1 text-[12px] text-ink-1"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const numbers = (values: number[], unit: string) =>
  values.map((v) => ({ value: String(v), label: `${v}${unit}` }));

function LakeInputs({ lakes }: { lakes: RestorableLake[] }) {
  const { map } = useMapInstance();
  const { lakeId, epochId } = useMapStore((s) => s.scenario);
  const setScenario = useMapStore((s) => s.setScenario);
  const lake = lakes.find((l) => l.lake_id === lakeId);
  const choose = (id: string) => {
    const next = lakes.find((l) => l.lake_id === id);
    setScenario({ lakeId: next?.lake_id ?? null, epochId: next?.epochs[0]?.epoch_id ?? null });
    if (next) map?.flyTo({ center: [next.lon, next.lat], zoom: 13.5, essential: true });
  };
  return (
    <div className="space-y-2">
      <Select
        label="Lake"
        value={lake?.lake_id ?? ""}
        onChange={choose}
        options={[
          { value: "", label: "Choose a lake" },
          ...lakes.map((l) => ({ value: l.lake_id, label: l.name })),
        ]}
      />
      {lake && epochId && (
        <Select
          label="Past extent"
          value={epochId}
          onChange={(id) => setScenario({ epochId: id })}
          options={lake.epochs.map((e) => ({
            value: e.epoch_id,
            label: `${e.label} (${formatFigure("m2", e.loss_m2)} more)`,
          }))}
        />
      )}
      <p className="text-[11px] leading-relaxed text-ink-3">
        Only lakes whose observed water shrank by more than the shoreline uncertainty are listed.
      </p>
    </div>
  );
}

function Inputs({ id, lakes }: { id: ScenarioCase; lakes: RestorableLake[] }) {
  const scenario = useMapStore((s) => s.scenario);
  const setScenario = useMapStore((s) => s.setScenario);
  const steps = SCENARIO_POINTS[id];
  const prompt = scenarioPrompt(scenario);
  if (id === "lake_restoration") return <LakeInputs lakes={lakes} />;
  return (
    <div className="space-y-2">
      {steps.length > 1 && (
        <ol className="space-y-1 text-[12px]">
          {steps.map((step, i) => {
            const done = i < scenario.points.length;
            return (
              <li key={step} className={done ? "text-ink-3" : "text-ink-1"}>
                <span aria-hidden className="mr-2 inline-block w-3 font-mono text-simulated">
                  {done ? "✓" : i + 1}
                </span>
                {step.charAt(0).toUpperCase() + step.slice(1)}
                {done && <span className="sr-only"> (set)</span>}
              </li>
            );
          })}
        </ol>
      )}
      {prompt && (
        <p className="text-[12px] text-ink-2" aria-live="polite">
          {prompt}
          {id === "road_closure" && scenario.points.length === 0 && " Zoom in to pick one road."}
        </p>
      )}
      {id === "corridor" && (
        <Select
          label="Speed on the new road"
          value={String(scenario.speedKph)}
          onChange={(v) => setScenario({ speedKph: Number(v) })}
          options={numbers([30, 40, 60, 80], " km/h")}
        />
      )}
      {id === "added_green" && (
        <>
          <Select
            label="Radius"
            value={String(scenario.radiusM)}
            onChange={(v) => setScenario({ radiusM: Number(v) })}
            options={numbers([250, 500, 1000], " m")}
          />
          <Select
            label="Share of open ground planted"
            value={String(scenario.sharePercent)}
            onChange={(v) => setScenario({ sharePercent: Number(v) })}
            options={numbers([25, 50, 75, 100], "%")}
          />
        </>
      )}
    </div>
  );
}

function MapKey({ result }: { result: ScenarioResult }) {
  const features = result.features.features as { properties: { kind: string } }[];
  const kinds = new Set(features.map((f) => f.properties.kind));
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-2" aria-label="On the map">
      {SCENARIO_KEY.filter((k) => kinds.has(k.kind)).map((k) => (
        <li key={k.kind} className="flex items-center gap-1.5">
          <span
            aria-hidden
            className={`w-4 border-t-2 ${k.dotted ? "border-dotted" : ""}`}
            style={{ borderColor: k.color }}
          />
          {k.label}
        </li>
      ))}
    </ul>
  );
}

/** Assumptions, inputs and limitations come before any number. */
export function ScenarioResultView({ result }: { result: ScenarioResult }) {
  const compared = result.figures.filter((f) => f.scenario != null || f.difference != null);
  const facts = result.figures.filter((f) => !compared.includes(f));
  const lost = result.figures.some((f) => f.unit === "s" && f.scenario == null);
  const rows = lost ? result.figures : compared;
  return (
    <section
      aria-label="Scenario result"
      className="space-y-4 rounded-lg border border-simulated/30 bg-simulated/5 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[14px] font-semibold text-ink-1">{result.title}</h2>
        <MethodBadge method="simulated" />
      </div>
      <List title="Assumptions" items={result.assumptions} />
      <section>
        <Heading>Inputs</Heading>
        <dl className="space-y-1 text-[12px]">
          {result.inputs.map((i) => (
            <div key={i.label} className="flex justify-between gap-3">
              <dt className="shrink-0 text-ink-3">{i.label}</dt>
              <dd className="text-right text-ink-2">{i.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <List title="Not modelled" items={result.limitations} />
      <section className="space-y-3">
        <Heading>Result</Heading>
        <p className="text-[13px] leading-relaxed text-ink-1">{result.statement}</p>
        <table className="w-full text-[12px]">
          <thead className="text-[10.5px] text-ink-3">
            <tr>
              <th className="pb-1 text-left font-normal">
                <span className="sr-only">Figure</span>
              </th>
              <th className="pb-1 pl-2 text-right font-normal">Now</th>
              <th className="pb-1 pl-2 text-right font-normal text-simulated">Scenario</th>
              <th className="pb-1 pl-2 text-right font-normal">Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => {
              const c = figureCells(f);
              return (
                <tr key={f.label} className="border-t border-white/5 align-baseline">
                  <th scope="row" className="py-1 pr-2 text-left font-normal text-ink-2">
                    {f.label}
                  </th>
                  <td className="py-1 text-right font-mono text-[11px] whitespace-nowrap text-ink-1">
                    {c.now}
                  </td>
                  <td className="py-1 pl-2 text-right font-mono text-[11px] whitespace-nowrap text-simulated">
                    {c.scenario}
                  </td>
                  <td className="py-1 pl-2 text-right font-mono text-[11px] whitespace-nowrap text-ink-2">
                    {c.change}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!lost && facts.length > 0 && (
          <dl className="space-y-1 text-[12px]">
            {facts.map((f) => (
              <div key={f.label} className="flex justify-between gap-3">
                <dt className="text-ink-3">{f.label}</dt>
                <dd className="font-mono text-[11px] text-ink-2">{figureCells(f).now}</dd>
              </div>
            ))}
          </dl>
        )}
        {result.figures.map(
          (f) =>
            f.note && (
              <p key={f.label} className="text-[11px] text-ink-3">
                {f.note}
              </p>
            ),
        )}
        <MapKey result={result} />
        <ConfidenceChip confidence={result.confidence} />
      </section>
      <details className="text-[12px]">
        <summary className="cursor-pointer text-ink-3 hover:text-ink-2">
          Sources ({result.provenance.length})
        </summary>
        <div className="mt-2">
          <ProvenanceBlock items={result.provenance} />
        </div>
      </details>
    </section>
  );
}

export function ScenariosPanel() {
  const catalog = useScenarioCatalog(true);
  const active = useMapStore((s) => s.scenario.case);
  const { request, query } = useScenario(true);
  if (catalog.isLoading) return <Skeleton rows={4} />;
  if (catalog.isError || !catalog.data)
    return (
      <EmptyState tone="alert" title="Scenarios could not be loaded">
        {catalog.error?.message}
      </EmptyState>
    );
  const chosen = catalog.data.cases.find((c) => c.case === active);
  if (!chosen) return null;
  return (
    <div className="space-y-5">
      <CasePicker cases={catalog.data.cases} />
      <p className="text-[13px] text-ink-1">{chosen.question}</p>
      {!chosen.available ? (
        <EmptyState title="This scenario cannot run here">{chosen.unavailable_reason}</EmptyState>
      ) : (
        <>
          <Inputs id={active} lakes={catalog.data.lakes} />
          {request && query.isFetching && <Skeleton rows={3} />}
          {request && query.isError && (
            <p role="alert" className="text-[12px] text-alert">
              {query.error.message}
            </p>
          )}
          {request && query.data ? (
            <ScenarioResultView result={query.data} />
          ) : (
            <List title="Assumptions" items={chosen.assumptions} />
          )}
        </>
      )}
    </div>
  );
}
