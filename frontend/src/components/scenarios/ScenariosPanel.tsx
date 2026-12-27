import { useId, type ReactNode } from "react";
import { useScenarioCatalog } from "../../hooks/queries";
import { SCENARIO_POINTS, useMapStore } from "../../store/mapStore";
import type {
  RestorableLake,
  ScenarioCase,
  ScenarioDefinition,
  ScenarioFigure,
  ScenarioResult,
} from "../../types";
import { plainText } from "../../utils/plainText";
import { useMapInstance } from "../map/mapContext";
import { SCENARIO_KEY } from "../map/scenarioLayers";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { ConfidenceChip } from "../ui/ConfidenceChip";
import { Disclosure } from "../ui/Disclosure";
import { EmptyState } from "../ui/EmptyState";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";
import { CAUTION, figureCells, figureLabel, formatFigure, scenarioPrompt } from "./scenarioUtils";
import { useScenario } from "./useScenario";

function Heading({ children }: { children: ReactNode }) {
  return <h2 className="mb-1.5 text-[13px] font-medium text-ink-1">{children}</h2>;
}

function List({ title, items }: { title: string; items: string[] }) {
  return (
    <section>
      <Heading>{title}</Heading>
      <ul className="list-disc space-y-1 pl-4 text-[12.5px] leading-relaxed text-ink-2">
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
    <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="What to change">
      {cases.map((c) => (
        <button
          key={c.case}
          type="button"
          role="radio"
          aria-checked={active === c.case}
          onClick={() => setScenario({ case: c.case, points: [] })}
          className={`min-h-11 rounded-md border px-2 text-[14px] ${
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
    <div className="space-y-1">
      <label htmlFor={id} className="block text-[13px] text-ink-2">
        {label}
      </label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-10 pointer-coarse:min-h-11 w-full rounded-md border border-white/10 bg-bg-1 px-2 text-[14px] text-ink-1"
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
    if (!next || !map) return;
    // On phones the panel covers the lower half of the map.
    const { clientWidth: w, clientHeight: h } = map.getContainer();
    map.flyTo({
      center: [next.lon, next.lat],
      zoom: w < 768 ? 12.8 : 13.5,
      offset: [0, w < 768 ? -h * 0.2 : 0],
      essential: true,
    });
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
          label="Fill it back to"
          value={epochId}
          onChange={(id) => setScenario({ epochId: id })}
          options={lake.epochs.map((e) => ({
            value: e.epoch_id,
            label: plainText(`${e.label} (${formatFigure("m2", e.loss_m2)} more water)`),
          }))}
        />
      )}
      <p className="text-[12.5px] leading-relaxed text-ink-3">
        Only lakes that clearly shrank between two of our three measurements are listed.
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
        <ol className="space-y-1.5 text-[14px]">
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
        <p className="text-[13px] text-ink-2" aria-live="polite">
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
            label="How far around"
            value={String(scenario.radiusM)}
            onChange={(v) => setScenario({ radiusM: Number(v) })}
            options={numbers([250, 500, 1000], " m")}
          />
          <Select
            label="How much of the open ground to plant"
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
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-ink-2" aria-label="On the map">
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

/** Now and imagined, side by side, for the figure the question is about. */
function BeforeAfter({ figure }: { figure: ScenarioFigure }) {
  if (figure.now == null || figure.scenario == null) return null;
  const max = Math.max(figure.now, figure.scenario, 1e-9);
  const row = (label: string, value: number, imagined: boolean) => (
    <div>
      <div className="mb-1 flex justify-between text-[13.5px]">
        <span className={imagined ? "text-simulated" : "text-ink-2"}>{label}</span>
        <span className="text-ink-1">{plainText(formatFigure(figure.unit, value))}</span>
      </div>
      <div className="h-3 rounded-full bg-white/5" aria-hidden>
        <div
          className={`h-full rounded-full ${imagined ? "bg-simulated" : "bg-present"}`}
          style={{ width: `${(value / max) * 100}%` }}
        />
      </div>
    </div>
  );
  return (
    <div className="space-y-2.5" role="group" aria-label={figureLabel(figure.label)}>
      {row("Now", figure.now, false)}
      {row("Imagined", figure.scenario, true)}
    </div>
  );
}

function FigureTable({ figures }: { figures: ScenarioFigure[] }) {
  return (
    <table className="w-full text-[12.5px]">
      <thead className="text-ink-3">
        <tr>
          <th className="pb-1 text-left font-normal">
            <span className="sr-only">Figure</span>
          </th>
          <th className="pb-1 pl-2 text-right font-normal">Now</th>
          <th className="pb-1 pl-2 text-right font-normal text-simulated">Imagined</th>
          <th className="pb-1 pl-2 text-right font-normal">Change</th>
        </tr>
      </thead>
      <tbody>
        {figures.map((f) => {
          const c = figureCells(f);
          return (
            <tr key={f.label} className="border-t border-white/5 align-baseline">
              <th scope="row" className="py-1 pr-2 text-left font-normal text-ink-2">
                {figureLabel(f.label)}
              </th>
              <td className="py-1 text-right whitespace-nowrap text-ink-1">{c.now}</td>
              <td className="py-1 pl-2 text-right whitespace-nowrap text-simulated">
                {c.scenario}
              </td>
              <td className="py-1 pl-2 text-right whitespace-nowrap text-ink-2">{c.change}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Marked as imagined, with its biggest limit, before the answer; the working is one tap away. */
export function ScenarioResultView({ result }: { result: ScenarioResult }) {
  const main = result.figures.find((f) => f.now != null && f.scenario != null);
  return (
    <section
      aria-label="What would happen"
      className="space-y-4 rounded-lg border border-simulated/30 bg-simulated/5 p-3"
    >
      <p className="text-[13px] leading-relaxed text-ink-2">
        <strong className="font-semibold text-simulated">Imagined.</strong> {CAUTION[result.case]}
      </p>
      <p className="text-[16px] leading-snug font-semibold text-ink-1" aria-live="polite">
        {plainText(result.statement)}
      </p>
      {main && main.difference !== 0 && <BeforeAfter figure={main} />}
      <MapKey result={result} />
      <Disclosure title="What this assumes and leaves out">
        <List title="We assumed" items={result.assumptions} />
        <List title="We left out" items={result.limitations} />
        <section>
          <Heading>You chose</Heading>
          <dl className="space-y-1 text-[12.5px]">
            {result.inputs.map((i) => (
              <div key={i.label} className="flex justify-between gap-3">
                <dt className="shrink-0 text-ink-3">{i.label}</dt>
                <dd className="text-right text-ink-2">{plainText(i.value)}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="space-y-2">
          <Heading>All the figures</Heading>
          <FigureTable figures={result.figures} />
          {result.figures.map(
            (f) =>
              f.note && (
                <p key={f.label} className="text-[12.5px] text-ink-3">
                  {f.note}
                </p>
              ),
          )}
          <div className="flex flex-wrap items-start gap-2">
            <MethodBadge method="simulated" />
            <ConfidenceChip confidence={result.confidence} />
          </div>
        </section>
        <section>
          <Heading>Sources</Heading>
          <ProvenanceBlock items={result.provenance} />
        </section>
      </Disclosure>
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
      <EmptyState tone="alert" title="The what-ifs could not be loaded">
        {catalog.error?.message}
      </EmptyState>
    );
  const chosen = catalog.data.cases.find((c) => c.case === active);
  if (!chosen) return null;
  return (
    <div className="space-y-5">
      <CasePicker cases={catalog.data.cases} />
      <p className="text-[16px] leading-snug font-semibold text-ink-1">{chosen.question}</p>
      {!chosen.available ? (
        <EmptyState title="This one cannot run on this computer">
          {chosen.unavailable_reason}
        </EmptyState>
      ) : (
        <>
          <Inputs id={active} lakes={catalog.data.lakes} />
          {request && query.isFetching && <Skeleton rows={3} />}
          {request && query.isError && (
            <p role="alert" className="text-[13px] text-alert">
              {query.error.message}
            </p>
          )}
          {request && query.data ? (
            <ScenarioResultView result={query.data} />
          ) : (
            <Disclosure title="What this assumes and leaves out">
              <List title="We assume" items={chosen.assumptions} />
              <List title="We leave out" items={chosen.limitations} />
            </Disclosure>
          )}
        </>
      )}
    </div>
  );
}
