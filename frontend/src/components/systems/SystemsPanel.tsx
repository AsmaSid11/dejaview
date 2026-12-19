import { useMemo, useState, type ReactNode } from "react";
import { useDensity, useNetwork, useUrbanHeat } from "../../hooks/queries";
import { type SystemsTab, type SystemsTool, useMapStore } from "../../store/mapStore";
import type {
  DensityReport,
  NetworkSummary,
  Provenance,
  ReachResult,
  RouteResult,
  UrbanHeatReport,
  WardDensity,
  WardHeat,
} from "../../types";
import { useMapInstance } from "../map/mapContext";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { Command, EmptyState } from "../ui/EmptyState";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";
import {
  TAB_LAYERS,
  type WardSort,
  formatCelsius,
  formatDistance,
  formatDuration,
  formatKm2,
  formatPeople,
  formatShare,
  formatSignedCelsius,
  platformText,
  rankWards,
  sceneDate,
  toolPrompt,
} from "./systemsUtils";
import { useMobility } from "./useMobility";

function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="mb-2 text-[11px] font-medium tracking-wider text-ink-3 uppercase">{children}</h3>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border border-white/5 bg-bg-0/40 px-2.5 py-2" title={hint}>
      <dt className="text-[10.5px] text-ink-3">{label}</dt>
      <dd className="mt-0.5 font-mono text-[13px] text-ink-1">{value}</dd>
    </div>
  );
}

function Caveats({ items = [] }: { items?: string[] }) {
  if (items.length === 0) return null;
  return (
    <details className="text-[12px]">
      <summary className="cursor-pointer text-ink-3 hover:text-ink-2">
        How to read this ({items.length} caveats)
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-ink-2">
        {items.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </details>
  );
}

function Sources({ items = [] }: { items?: Provenance[] }) {
  return (
    <div>
      <Heading>Sources</Heading>
      <ProvenanceBlock items={items} />
    </div>
  );
}

/** Segmented switch between the three current systems; each turns on its own map layer. */
export function SystemsTabs() {
  const tab = useMapStore((s) => s.systems.tab);
  const setSystems = useMapStore((s) => s.setSystems);
  const setVisible = useMapStore((s) => s.setVisible);
  const options: { id: SystemsTab; label: string }[] = [
    { id: "mobility", label: "Mobility" },
    { id: "heat", label: "Heat" },
    { id: "density", label: "Density" },
  ];
  const choose = (id: SystemsTab) => {
    setSystems({ tab: id, tool: "none", points: [], wardId: null });
    for (const [layer, on] of Object.entries(TAB_LAYERS[id])) setVisible(layer, on);
  };
  return (
    <div className="flex gap-1 rounded-lg bg-bg-0/50 p-1" role="radiogroup" aria-label="System">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={tab === o.id}
          onClick={() => choose(o.id)}
          className={`min-h-8 flex-1 rounded-md px-2 text-[12px] ${
            tab === o.id ? "bg-white/10 text-ink-1" : "text-ink-2 hover:bg-white/5"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// --- mobility ---------------------------------------------------------------------------

function ToolButtons() {
  const tool = useMapStore((s) => s.systems.tool);
  const setSystems = useMapStore((s) => s.setSystems);
  const pick = (next: SystemsTool) =>
    setSystems({ tool: tool === next ? "none" : next, points: [] });
  const button = (id: SystemsTool, label: string, hint: string) => (
    <button
      type="button"
      aria-pressed={tool === id}
      title={hint}
      onClick={() => pick(id)}
      className={`min-h-9 flex-1 rounded-md border px-2 text-[12px] ${
        tool === id
          ? "border-present/60 bg-present/10 text-present"
          : "border-white/10 text-ink-1 hover:bg-white/5"
      }`}
    >
      {label}
    </button>
  );
  return (
    <div className="flex gap-2">
      {button("route", "Route", "Fastest free-flow path between two clicks")}
      {button("reach", "Reach 5–15 min", "Roads reachable in 5, 10 and 15 minutes of free flow")}
    </div>
  );
}

function ErrorNote({ error }: { error: Error | null }) {
  return (
    <p role="alert" className="text-[12px] text-alert">
      {error?.message ?? "The request failed."}
    </p>
  );
}

function RouteCard({ result }: { result: RouteResult }) {
  return (
    <div className="space-y-2">
      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Free-flow time" value={formatDuration(result.free_flow_s)} />
        <Stat label="Distance" value={formatDistance(result.length_m)} />
      </dl>
      {result.via.length > 0 && (
        <p className="text-[12px] text-ink-2">
          <span className="text-ink-3">Via </span>
          {result.via.join(", ")}
        </p>
      )}
      <p className="text-[11px] text-ink-3">
        Start and end snapped {Math.round(result.origin.snap_distance_m)} m and{" "}
        {Math.round(result.destination.snap_distance_m)} m to the nearest connected junction.
      </p>
    </div>
  );
}

function ReachCard({ result }: { result: ReachResult }) {
  return (
    <div className="space-y-2">
      <ul className="space-y-1">
        {result.bands.map((b) => (
          <li key={b.minutes} className="flex items-baseline justify-between text-[12px]">
            <span className="text-ink-1">Within {b.minutes} min</span>
            <span className="font-mono text-[11.5px] text-ink-2">{formatKm2(b.area_km2)}</span>
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-ink-3">
        Area within {result.buffer_m} m of every road reached; start snapped{" "}
        {Math.round(result.origin.snap_distance_m)} m to the network.
      </p>
    </div>
  );
}

function ToolResult() {
  const { tool, points, route, reach } = useMobility(true);
  const prompt = toolPrompt(tool, points.length);
  if (tool === "none") return null;
  const query = tool === "route" ? route : reach;
  return (
    <div
      className="space-y-3 rounded-lg border border-present/20 bg-present/5 p-3"
      aria-live="polite"
    >
      {prompt && <p className="text-[12px] text-ink-2">{prompt}</p>}
      {query.isFetching && <Skeleton rows={2} />}
      {query.isError && <ErrorNote error={query.error} />}
      {tool === "route" && route.data && !route.isFetching && <RouteCard result={route.data} />}
      {tool === "reach" && reach.data && !reach.isFetching && <ReachCard result={reach.data} />}
    </div>
  );
}

function NetworkStats({ n }: { n: NetworkSummary }) {
  return (
    <dl className="grid grid-cols-2 gap-2">
      <Stat
        label="Drivable road"
        value={`${Math.round(n.length_km ?? 0).toLocaleString("en-IN")} km`}
        hint="Along EPSG:32644 geometry, both directions of a two-way road counted once"
      />
      <Stat
        label="In the main network"
        value={formatShare(n.main_share ?? 0)}
        hint="Share of road length in the largest strongly connected part"
      />
      <Stat
        label="Disconnected pieces"
        value={Math.max(0, (n.weak_components ?? 1) - 1).toLocaleString("en-IN")}
        hint="Weakly connected components other than the main one"
      />
      <Stat
        label="Posted speed limit"
        value={formatShare(n.maxspeed_tagged_share ?? 0)}
        hint="Share of road length with a maxspeed tag in OSM; the rest use class speeds"
      />
    </dl>
  );
}

function MobilitySection() {
  const network = useNetwork(true);
  if (network.isLoading) return <Skeleton rows={4} />;
  if (network.isError)
    return (
      <EmptyState tone="alert" title="The road network could not be loaded">
        {network.error?.message}
      </EmptyState>
    );
  const n = network.data;
  if (!n) return null;
  if (!n.available)
    return (
      <div className="space-y-4">
        <EmptyState title="The road graph has not been built">
          {n.unavailable_reason?.includes("just graph") ? (
            <>
              Run <Command>just graph</Command> (about 25 minutes) to compute routes, reach and
              centrality.
            </>
          ) : (
            n.unavailable_reason
          )}
        </EmptyState>
        <Sources items={n.provenance} />
      </div>
    );
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-ink-2">Drivable OpenStreetMap graph</p>
        <MethodBadge method="derived" />
      </div>
      <NetworkStats n={n} />
      <section aria-label="Tools" className="space-y-2">
        <Heading>Free-flow tools</Heading>
        <ToolButtons />
        <ToolResult />
        <p className="text-[11px] leading-relaxed text-ink-3">
          Times assume empty roads at posted or class speeds: no traffic, signals or turns. They
          compare places; they do not predict a trip.
        </p>
      </section>
      {n.centrality_stability != null && (
        <p className="text-[11px] leading-relaxed text-ink-3">
          Centrality uses {n.centrality_sources} sampled start points. Two halves of the sample
          agree on {formatShare(n.centrality_stability)} of their top 5% roads, so only classes are
          shown.
        </p>
      )}
      <details className="text-[12px]">
        <summary className="cursor-pointer text-ink-3 hover:text-ink-2">
          Assumed speeds where OSM has no limit
        </summary>
        <table className="mt-2 w-full text-[12px]">
          <tbody>
            {(n.speeds ?? []).map((s) => (
              <tr key={s.road_class} className="border-b border-white/5 last:border-0">
                <td className="py-1 text-ink-2">{s.label}</td>
                <td className="py-1 text-right font-mono text-ink-1">{s.speed_kph} km/h</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <Caveats items={n.caveats} />
      <Sources items={n.provenance} />
    </div>
  );
}

// --- wards ------------------------------------------------------------------------------

interface WardColumn<T> {
  label: string;
  value: (w: T) => number | null | undefined;
  format: (v: number) => string;
}

function WardTable<T extends WardHeat | WardDensity>({
  wards = [],
  reason,
  sortValue,
  columns,
  sortLabels,
  note,
}: {
  wards?: T[];
  reason: string | null | undefined;
  sortValue: (w: T) => number | null | undefined;
  columns: [WardColumn<T>, WardColumn<T>];
  sortLabels: { high: string; low: string };
  note: string;
}) {
  const { map } = useMapInstance();
  const wardId = useMapStore((s) => s.systems.wardId);
  const setSystems = useMapStore((s) => s.setSystems);
  const [sort, setSort] = useState<WardSort>("high");
  const [query, setQuery] = useState("");
  const rows = useMemo(
    () => rankWards(wards, sortValue, sort, query),
    [wards, sortValue, sort, query],
  );
  if (reason) return <EmptyState title="Ward figures unavailable">{reason}</EmptyState>;
  if (wards.length === 0) return null;

  const open = (w: T) => {
    setSystems({ wardId: w.id });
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
  const cell = (c: WardColumn<T>, w: T) => {
    const v = w.reportable ? c.value(w) : null;
    return v === null || v === undefined ? "—" : c.format(v);
  };
  return (
    <section aria-label="Wards" className="space-y-2">
      <Heading>{`Wards (${wards.length})`}</Heading>
      <div className="flex gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a ward"
          aria-label="Find a ward"
          className="min-w-0 flex-1 rounded-md border border-white/10 bg-bg-1 px-2 py-1 text-[12px] text-ink-1 placeholder:text-ink-3"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as WardSort)}
          aria-label="Sort wards"
          className="rounded-md border border-white/10 bg-bg-1 px-1.5 py-1 text-[12px] text-ink-1"
        >
          <option value="high">{sortLabels.high}</option>
          <option value="low">{sortLabels.low}</option>
          <option value="name">Name</option>
        </select>
      </div>
      <div className="grid grid-cols-[1fr_4.75rem_4.75rem] gap-x-2 px-2 text-[10px] text-ink-3">
        <span>Ward</span>
        <span className="text-right">{columns[0].label}</span>
        <span className="text-right">{columns[1].label}</span>
      </div>
      <ul className="-mx-2 max-h-80 space-y-0.5 overflow-y-auto">
        {rows.map((w) => (
          <li key={w.id}>
            <button
              type="button"
              onClick={() => open(w)}
              aria-current={wardId === w.id}
              title={w.reportable ? undefined : (w.note ?? undefined)}
              className={`grid w-full grid-cols-[1fr_4.75rem_4.75rem] items-baseline gap-x-2 rounded-md px-2 py-1.5 text-left ${
                wardId === w.id ? "bg-white/10" : "hover:bg-white/5"
              }`}
            >
              <span className="min-w-0 truncate text-[12.5px] text-ink-1">{w.name}</span>
              <span className="text-right font-mono text-[10.5px] text-ink-2">
                {cell(columns[0], w)}
              </span>
              <span className="text-right font-mono text-[10.5px] text-ink-2">
                {cell(columns[1], w)}
              </span>
            </button>
          </li>
        ))}
        {rows.length === 0 && <li className="px-2 py-1.5 text-[12px] text-ink-3">No match.</li>}
      </ul>
      <p className="text-[11px] leading-relaxed text-ink-3">{note}</p>
    </section>
  );
}

// --- heat -------------------------------------------------------------------------------

const HEAT_COLUMNS: [WardColumn<WardHeat>, WardColumn<WardHeat>] = [
  { label: "Mean", value: (w) => w.mean_c, format: formatCelsius },
  { label: "vs median", value: (w) => w.difference_c, format: formatSignedCelsius },
];
const heatValue = (w: WardHeat) => w.mean_c;

function HeatReport({ r }: { r: UrbanHeatReport }) {
  const scene = r.scene!;
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-medium text-ink-1">
            {sceneDate(scene.acquired)}, {scene.local_time}
          </p>
          <MethodBadge method="derived" />
        </div>
        <p className="text-[11px] text-ink-3">
          {platformText(scene.platform)} · {formatShare(scene.observed_fraction)} of the study area
          clear · {r.pixel_size_m} m pixels
        </p>
      </div>
      <p className="rounded-md border border-environmental/30 bg-environmental/5 px-2.5 py-2 text-[11px] leading-relaxed text-ink-2">
        <span className="font-medium text-environmental">Surface, not air. </span>
        Roofs, roads and bare soil run far hotter than the air above them on a clear April morning;
        shade and water run cooler.
      </p>
      <dl className="grid grid-cols-2 gap-2">
        <Stat label="Study-area median" value={formatCelsius(r.median_c ?? 0)} />
        <Stat
          label="Most pixels between"
          value={`${r.p2_c?.toFixed(0)}–${r.p98_c?.toFixed(0)} °C`}
          hint="2nd to 98th percentile of clear pixels"
        />
      </dl>
      <WardTable
        wards={r.wards}
        reason={r.wards_unavailable_reason}
        sortValue={heatValue}
        columns={HEAT_COLUMNS}
        sortLabels={{ high: "Hottest first", low: "Coolest first" }}
        note="Ward means of clear pixels on this one scene. A dash means the ward was too small or too clouded."
      />
      <Caveats items={r.caveats} />
      <Sources items={r.provenance} />
    </div>
  );
}

function HeatSection() {
  const heat = useUrbanHeat(true);
  if (heat.isLoading) return <Skeleton rows={4} />;
  if (heat.isError)
    return (
      <EmptyState tone="alert" title="Surface temperature could not be loaded">
        {heat.error?.message}
      </EmptyState>
    );
  const r = heat.data;
  if (!r) return null;
  if (!r.available || !r.scene)
    return (
      <div className="space-y-4">
        <EmptyState title="Surface temperature has not been computed">
          Run <Command>just systems</Command> to pick the clearest April–May Landsat scene.
        </EmptyState>
        <Sources items={r.provenance} />
      </div>
    );
  return <HeatReport r={r} />;
}

// --- density ----------------------------------------------------------------------------

const roundHundred = (v: number) => (v >= 100 ? formatPeople(v) : "<100");
const DENSITY_COLUMNS: [WardColumn<WardDensity>, WardColumn<WardDensity>] = [
  { label: "per km²", value: (w) => w.per_km2, format: roundHundred },
  { label: "Residents", value: (w) => w.residents, format: roundHundred },
];
const densityValue = (w: WardDensity) => w.per_km2;

function DensityReportView({ r }: { r: DensityReport }) {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-ink-2">GHS-POP model, {r.epoch_year}</p>
        <MethodBadge method="derived" />
      </div>
      <dl className="grid grid-cols-2 gap-2">
        <Stat
          label="Modelled residents"
          value={formatPeople(r.residents ?? 0)}
          hint="Whole study area, rounded to the nearest 1,000"
        />
        <Stat label="Study area" value={formatKm2(r.area_km2 ?? 0)} />
      </dl>
      <p className="rounded-md border border-white/10 px-2.5 py-2 text-[11px] leading-relaxed text-ink-2">
        <span className="font-medium text-ink-1">A model, not a count. </span>
        Census-based totals are spread over built-up surface, so dense commercial cores can appear
        to house people who only work there.
      </p>
      <WardTable
        wards={r.wards}
        reason={r.wards_unavailable_reason}
        sortValue={densityValue}
        columns={DENSITY_COLUMNS}
        sortLabels={{ high: "Densest first", low: "Sparsest first" }}
        note="Modelled residents summed over each ward, rounded to the nearest 100."
      />
      <Caveats items={r.caveats} />
      <Sources items={r.provenance} />
    </div>
  );
}

function DensitySection() {
  const density = useDensity(true);
  if (density.isLoading) return <Skeleton rows={4} />;
  if (density.isError)
    return (
      <EmptyState tone="alert" title="Modelled population could not be loaded">
        {density.error?.message}
      </EmptyState>
    );
  const r = density.data;
  if (!r) return null;
  if (!r.available)
    return (
      <div className="space-y-4">
        <EmptyState title="Modelled population has not been ingested">
          Run <Command>just systems</Command> to download the GHS-POP 2020 tile.
        </EmptyState>
        <Sources items={r.provenance} />
      </div>
    );
  return <DensityReportView r={r} />;
}

export function SystemsPanel() {
  const tab = useMapStore((s) => s.systems.tab);
  if (tab === "heat") return <HeatSection />;
  if (tab === "density") return <DensitySection />;
  return <MobilitySection />;
}
