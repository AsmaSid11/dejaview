import { useEffect, useMemo, useRef, useState } from "react";
import { useMapStore } from "../../store/mapStore";
import type { AreaChange, ChangeClass, ChangeReport } from "../../types";
import { useMapInstance } from "../map/mapContext";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { ConfidenceChip } from "../ui/ConfidenceChip";
import { Command, EmptyState } from "../ui/EmptyState";
import { Disclosure } from "../ui/Disclosure";
import { Skeleton } from "../ui/Skeleton";
import { Switch } from "../ui/Switch";
import { yearsOf } from "../lakes/lakeWords";
import { AreaSentences } from "./AreaSentences";
import {
  areaName,
  type AreaSort,
  classChange,
  formatArea,
  formatSigned,
  laterEpochs,
  netChange,
  platformsText,
  seasonText,
  sortAreas,
  transitionShade,
} from "./changeUtils";
import { useChangeReport } from "./useChangeReport";

const SHORT_LIST = 7;

function Heading({ children }: { children: string }) {
  return <h3 className="mb-1.5 text-[13px] font-medium text-ink-1">{children}</h3>;
}

function Swatch({ color }: { color: string }) {
  return (
    <span aria-hidden className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} />
  );
}

/** Segmented switch between the lake list and the city and ward statistics. */
export function DisappearedViewToggle() {
  const view = useMapStore((s) => s.change.view);
  const setChange = useMapStore((s) => s.setChange);
  const options = [
    { id: "lakes", label: "Lakes" },
    { id: "areas", label: "Neighbourhoods" },
  ] as const;
  return (
    <div
      className="flex gap-1 rounded-lg bg-bg-0/50 p-1"
      role="radiogroup"
      aria-label="Show lakes or neighbourhoods"
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={view === o.id}
          onClick={() => setChange({ view: o.id })}
          className={`min-h-9 pointer-coarse:min-h-11 flex-1 rounded-md px-2 text-[13px] ${
            view === o.id ? "bg-white/10 text-ink-1" : "text-ink-2 hover:bg-white/5"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function TransitionMatrix({
  matrix,
  classes,
  caption,
  fromLabel,
  toLabel,
}: {
  matrix: number[][];
  classes: ChangeClass[];
  caption: string;
  fromLabel: string;
  toLabel: string;
}) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0.5 text-[11px]">
      <caption className="mb-1.5 text-left text-[11px] text-ink-3">{caption}</caption>
      <thead>
        <tr>
          <th scope="col" className="w-[30%] text-left align-bottom font-normal text-ink-3">
            <span className="block text-[10px] leading-tight">
              {fromLabel} ↓<br />
              {toLabel} →
            </span>
          </th>
          {classes.map((c) => (
            <th
              key={c.id}
              scope="col"
              className="px-1 pb-1 text-right align-bottom text-[10px] leading-tight font-normal text-ink-2"
            >
              {c.label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {classes.map((row, i) => (
          <tr key={row.id}>
            <th scope="row" className="pr-1 text-left font-normal text-ink-2">
              <span className="flex items-center gap-1.5 leading-tight">
                <Swatch color={row.color} />
                {row.label}
              </span>
            </th>
            {classes.map((col, j) => {
              const shade = transitionShade(matrix, i, j);
              return (
                <td
                  key={col.id}
                  title={`${row.label} in ${fromLabel}, ${col.label} in ${toLabel}`}
                  className={`rounded px-1 py-1 text-right font-mono text-[10.5px] ${
                    i === j ? "text-ink-3" : "text-ink-1"
                  }`}
                  style={
                    i === j
                      ? { background: "rgba(255,255,255,0.03)" }
                      : {
                          background: `color-mix(in srgb, ${col.color} ${Math.round(8 + shade * 40)}%, transparent)`,
                        }
                  }
                >
                  {formatArea(matrix[i]?.[j] ?? 0)}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AreaFigures({ area, report }: { area: AreaChange; report: ChangeReport }) {
  const a = report.from_epoch.label;
  const b = report.to_epoch.label;
  if (!area.reportable)
    return (
      <p className="rounded-md border border-white/5 px-2.5 py-2 text-[12px] text-ink-3">
        Figures withheld. {area.note}
      </p>
    );
  const built = area.built_up;
  return (
    <div className="space-y-4">
      <ul className="space-y-2.5" aria-label="Landsat classes">
        {report.classes
          .filter((c) => report.compared_classes.includes(c.id))
          .map((c) => {
            const change = classChange(area, c.id);
            if (!change) return null;
            return (
              <li key={c.id} className="text-[12px]">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-ink-1" title={c.definition}>
                    <Swatch color={c.color} />
                    {c.label}
                  </span>
                  <span className="font-mono text-[11px] text-ink-1">
                    {formatSigned(change.after_m2 - change.before_m2)}
                  </span>
                </div>
                <p className="mt-0.5 pl-4 font-mono text-[11px] text-ink-3">
                  {formatArea(change.before_m2)} → {formatArea(change.after_m2)} · became{" "}
                  {formatArea(change.gained_m2)}, stopped {formatArea(change.lost_m2)}
                </p>
              </li>
            );
          })}
      </ul>
      {area.mean_ndvi_before != null && area.mean_ndvi_after != null && (
        <p className="text-[11px] text-ink-3">
          Mean NDVI {area.mean_ndvi_before.toFixed(2)} in {a}, {area.mean_ndvi_after.toFixed(2)} in{" "}
          {b} (pixels observed in both).
        </p>
      )}
      {built ? (
        <div className="text-[12px]">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-ink-1">
              Built-up surface{" "}
              <span className="text-ink-3">
                · GHSL {built.from_year} → {built.to_year}
              </span>
            </span>
            <span className="font-mono text-[11px] text-ink-1">
              {formatSigned(built.to_m2 - built.from_m2)}
            </span>
          </div>
          <p className="mt-0.5 font-mono text-[11px] text-ink-3">
            {formatArea(built.from_m2)} → {formatArea(built.to_m2)}
          </p>
          {[built.from_note, built.to_note]
            .filter((n): n is string => !!n)
            .map((n) => (
              <p key={n} className="mt-1 text-[11px] text-ink-3">
                {n}
              </p>
            ))}
        </div>
      ) : (
        <p className="text-[11px] text-ink-3">
          Built-up change needs the GHSL grid. Run <Command>just indices</Command>.
        </p>
      )}
      {area.transitions_m2 && (
        <TransitionMatrix
          matrix={area.transitions_m2}
          classes={report.classes}
          caption={`Landsat classes, ${a} to ${b}`}
          fromLabel={a}
          toLabel={b}
        />
      )}
      {built && (
        <TransitionMatrix
          matrix={built.transitions_m2}
          classes={report.built_classes}
          caption={`GHSL 100 m cells by built-up share, ${built.from_year} to ${built.to_year}`}
          fromLabel={String(built.from_year)}
          toLabel={String(built.to_year)}
        />
      )}
    </div>
  );
}

/** The answer for the whole area or one ward: name, then one sentence each. */
function AreaAnswer({
  area,
  report,
  onBack,
}: {
  area: AreaChange;
  report: ChangeReport;
  onBack?: () => void;
}) {
  const { title, ward } = areaName(area);
  return (
    <div className="space-y-2">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 min-h-9 rounded px-1 text-[13px] text-present hover:underline"
        >
          ← The whole area
        </button>
      )}
      <div>
        {ward && <p className="text-[12.5px] text-ink-3">{ward}</p>}
        <h2 className="text-[17px] leading-snug font-semibold text-ink-1">{title}</h2>
      </div>
      <AreaSentences area={area} report={report} />
    </div>
  );
}

function WardList({ report }: { report: ChangeReport }) {
  const { map } = useMapInstance();
  const areaId = useMapStore((s) => s.change.areaId);
  const setChange = useMapStore((s) => s.setChange);
  const [sort, setSort] = useState<AreaSort>("water");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const wards = useMemo(() => sortAreas(report.areas, sort, query), [report.areas, sort, query]);

  if (report.areas_unavailable_reason)
    return (
      <EmptyState title="Neighbourhood figures are not available">
        {report.areas_unavailable_reason}
      </EmptyState>
    );

  const open = (w: AreaChange) => {
    setChange({ areaId: w.id });
    const b = w.bbox;
    if (map && b && b.length === 4)
      map.fitBounds(
        [
          [b[0]!, b[1]!],
          [b[2]!, b[3]!],
        ],
        { padding: 48, maxZoom: 15, essential: true },
      );
  };
  const cell = (v: number | null) => (v === null ? "—" : formatSigned(v));
  const shown = all ? wards : wards.slice(0, SHORT_LIST);

  return (
    <section aria-label="Neighbourhoods" className="space-y-2">
      <Heading>Pick a neighbourhood</Heading>
      <div className="space-y-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a neighbourhood"
          aria-label="Find a neighbourhood"
          className="min-h-10 pointer-coarse:min-h-11 w-full rounded-md border border-white/10 bg-bg-1 px-3 text-[14px] text-ink-1 placeholder:text-ink-3"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as AreaSort)}
          aria-label="Sort neighbourhoods"
          className="min-h-10 pointer-coarse:min-h-11 w-full rounded-md border border-white/10 bg-bg-1 px-2 text-[14px] text-ink-1"
        >
          <option value="water">Lost the most water first</option>
          <option value="built">Most new buildings first</option>
          <option value="name">A to Z</option>
        </select>
      </div>
      <div className="grid grid-cols-[1fr_4.5rem_4.5rem] gap-x-2 px-2 text-[12px] text-ink-3">
        <span>Name</span>
        <span className="text-right">Water</span>
        <span className="text-right">Buildings</span>
      </div>
      <ul className="-mx-2 space-y-0.5">
        {shown.map((w) => (
          <li key={w.id}>
            <button
              type="button"
              onClick={() => open(w)}
              aria-current={areaId === w.id}
              title={w.reportable ? undefined : (w.note ?? undefined)}
              className={`grid min-h-10 pointer-coarse:min-h-11 w-full grid-cols-[1fr_4.5rem_4.5rem] items-center gap-x-2 rounded-md px-2 text-left ${
                areaId === w.id ? "bg-white/10" : "hover:bg-white/5"
              }`}
            >
              <span className="min-w-0 truncate text-[14px] text-ink-1">{areaName(w).title}</span>
              <span className="text-right text-[12.5px] text-ink-2">
                {cell(netChange(w, "water"))}
              </span>
              <span className="text-right text-[12.5px] text-ink-2">
                {cell(netChange(w, "built"))}
              </span>
            </button>
          </li>
        ))}
        {wards.length === 0 && <li className="px-2 py-1.5 text-[12px] text-ink-3">No match.</li>}
      </ul>
      {wards.length > SHORT_LIST && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="min-h-11 text-[13px] text-present hover:underline"
        >
          {all ? "Show fewer" : `Show all ${wards.length}`}
        </button>
      )}
      <p className="text-[12.5px] leading-relaxed text-ink-3">
        ha means hectares: one is about one and a half football pitches. Small water changes can be
        noise, and rain changes water from year to year, so this does not say why.
      </p>
    </section>
  );
}

function EpochPair({ report }: { report: ChangeReport }) {
  const setChange = useMapStore((s) => s.setChange);
  const epochs = report.epochs;
  const later = laterEpochs(epochs, report.from_epoch.id);
  const select =
    "mt-1 block w-full rounded-md border border-white/10 bg-bg-1 px-2 py-2 text-[13px] text-ink-1";
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <label className="flex-1 text-[11px] text-ink-3">
          From
          <select
            value={report.from_epoch.id}
            onChange={(e) => {
              const next = laterEpochs(epochs, e.target.value);
              const keep = next.some((x) => x.id === report.to_epoch.id);
              setChange({
                from: e.target.value,
                to: keep ? report.to_epoch.id : (next[next.length - 1]?.id ?? null),
              });
            }}
            className={select}
          >
            {epochs.slice(0, -1).map((e) => (
              <option key={e.id} value={e.id}>
                {yearsOf(e)}
              </option>
            ))}
          </select>
        </label>
        <label className="flex-1 text-[11px] text-ink-3">
          To
          <select
            value={report.to_epoch.id}
            onChange={(e) => setChange({ from: report.from_epoch.id, to: e.target.value })}
            className={select}
          >
            {later.map((e) => (
              <option key={e.id} value={e.id}>
                {yearsOf(e)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-[11px] leading-relaxed text-ink-3">
        {[report.from_epoch, report.to_epoch]
          .map(
            (e) =>
              `${yearsOf(e)}: ${platformsText(e)}, ${e.scene_count} scenes, middle date ${seasonText(e)}`,
          )
          .join(". ")}
        .
      </p>
    </div>
  );
}

function Report({ report }: { report: ChangeReport }) {
  const areaId = useMapStore((s) => s.change.areaId);
  const overlay = useMapStore((s) => s.change.overlay);
  const setChange = useMapStore((s) => s.setChange);
  const selected = report.areas.find((a) => a.id === areaId) ?? null;
  const area = selected ?? report.city;
  const detailRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (areaId) detailRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [areaId]);

  return (
    <div className="space-y-5">
      <section ref={detailRef} aria-label={area.name} className="scroll-mt-4 space-y-3">
        <AreaAnswer
          area={area}
          report={report}
          onBack={selected ? () => setChange({ areaId: null }) : undefined}
        />
      </section>
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="text-[14px] text-ink-1">Show water changes on the map</span>
        <Switch
          checked={overlay}
          onChange={(v) => setChange({ overlay: v })}
          label="Show water changes on the map"
          identity="historical"
        />
      </div>
      <WardList report={report} />
      <div>
        <Disclosure title="Choose other years">
          <EpochPair report={report} />
        </Disclosure>
        <Disclosure title={`All figures for ${areaName(area).title}`}>
          <p className="text-[12.5px] text-ink-3">
            {formatArea(area.area_m2)}, {Math.round(area.observed_fraction * 100)}% of it seen
            clearly in both periods.
          </p>
          <AreaFigures area={area} report={report} />
          {area.confidence && <ConfidenceChip confidence={area.confidence} />}
          <p className="text-[12.5px] leading-relaxed text-ink-2">
            {report.comparison_note ??
              `One instrument, one season: water, green (NDVI ≥ ${report.green_ndvi_threshold}) and other land are compared.`}
          </p>
          <ul className="list-disc space-y-1 pl-4 text-[12.5px] leading-relaxed text-ink-2">
            {report.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <ul className="space-y-1 text-[12.5px] text-ink-3">
            {[...report.classes, ...report.built_classes].map((c) => (
              <li key={c.id}>
                <span className="text-ink-2">{c.label}:</span> {c.definition}
              </li>
            ))}
          </ul>
          <Heading>Sources</Heading>
          <ProvenanceBlock items={report.provenance} />
        </Disclosure>
      </div>
    </div>
  );
}

export function ChangePanel() {
  const { lakes, epochs, report } = useChangeReport();
  if (lakes.isLoading || report.isLoading) return <Skeleton rows={5} />;
  if (lakes.isError)
    return (
      <EmptyState tone="alert" title="Lakes could not be loaded">
        {lakes.error?.message}
      </EmptyState>
    );
  if (epochs.length < 2)
    return (
      <EmptyState title="The lakes have not been measured on this computer">
        Run <Command>just lakes</Command>, then <Command>just indices</Command> for vegetation and
        GHSL built-up.
      </EmptyState>
    );
  if (report.isError)
    return (
      <EmptyState tone="alert" title="These figures are not available">
        {report.error?.message}
      </EmptyState>
    );
  if (!report.data) return null;
  return <Report report={report.data} />;
}
