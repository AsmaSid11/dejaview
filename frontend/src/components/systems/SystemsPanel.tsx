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
import { splitWard } from "../../utils/plainText";
import { useMapInstance } from "../map/mapContext";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { Disclosure } from "../ui/Disclosure";
import { Command, EmptyState } from "../ui/EmptyState";
import { Skeleton } from "../ui/Skeleton";
import {
  TAB_LAYERS,
  type WardSort,
  comparedWithMiddle,
  crowdWords,
  formatCelsius,
  formatDistance,
  formatDuration,
  formatKm2,
  formatPeople,
  formatShare,
  heatWords,
  platformText,
  roundHundred,
  rankWards,
  sceneDate,
  toolPrompt,
} from "./systemsUtils";
import { useMobility } from "./useMobility";

const SHORT_LIST = 7;

function SubHeading({ children }: { children: ReactNode }) {
  return <h2 className="mb-1.5 text-[13px] font-medium text-ink-1">{children}</h2>;
}

/** The answer: one line to remember, then what it means. */
function Answer({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <p className="text-[18px] leading-snug font-semibold text-ink-1">{title}</p>
      <div className="text-[14px] leading-relaxed text-ink-2">{children}</div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-ink-3">{label}</dt>
      <dd className="text-right text-ink-1">{children}</dd>
    </div>
  );
}

/** The colours of the map in the panel, dark to light, with plain ends. */
function ColourBar({
  items,
  from,
  to,
}: {
  items: { label: string; color: string }[];
  from: string;
  to: string;
}) {
  if (items.length === 0) return null;
  return (
    <div role="img" aria-label={`Map colours, from ${from} to ${to}`}>
      <div
        className="h-3 rounded-full"
        style={{ background: `linear-gradient(to right, ${items.map((i) => i.color).join(", ")})` }}
      />
      <div className="mt-1 flex justify-between text-[12.5px] text-ink-2">
        <span>{from}</span>
        <span>{to}</span>
      </div>
    </div>
  );
}

/** Limits and sources, closed until asked for. */
function Behind({
  caveats = [],
  provenance = [],
  children,
}: {
  caveats?: string[];
  provenance?: Provenance[];
  children?: ReactNode;
}) {
  return (
    <Disclosure title="The figures behind this">
      {children}
      {caveats.length > 0 && (
        <div>
          <SubHeading>Good to know</SubHeading>
          <ul className="list-disc space-y-1 pl-4 text-[12.5px] leading-relaxed text-ink-2">
            {caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <SubHeading>Sources</SubHeading>
        <ProvenanceBlock items={provenance} />
      </div>
    </Disclosure>
  );
}

/** Segmented switch between the three current systems; each turns on its own map layer. */
export function SystemsTabs() {
  const tab = useMapStore((s) => s.systems.tab);
  const setSystems = useMapStore((s) => s.setSystems);
  const setVisible = useMapStore((s) => s.setVisible);
  const options: { id: SystemsTab; label: string }[] = [
    { id: "mobility", label: "Driving" },
    { id: "heat", label: "Heat" },
    { id: "density", label: "People" },
  ];
  const choose = (id: SystemsTab) => {
    setSystems({ tab: id, tool: "none", points: [], wardId: null });
    for (const [layer, on] of Object.entries(TAB_LAYERS[id])) setVisible(layer, on);
  };
  return (
    <div
      className="flex gap-1 rounded-lg bg-bg-0/50 p-1"
      role="radiogroup"
      aria-label="What to look at"
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={tab === o.id}
          onClick={() => choose(o.id)}
          className={`min-h-9 pointer-coarse:min-h-11 flex-1 rounded-md px-2 text-[13px] ${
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
      onClick={() => pick(id)}
      className={`w-full rounded-lg border px-3 py-2.5 text-left ${
        tool === id ? "border-present/60 bg-present/10" : "border-white/10 hover:bg-white/5"
      }`}
    >
      <span
        className={`block text-[14px] font-medium ${tool === id ? "text-present" : "text-ink-1"}`}
      >
        {label}
      </span>
      <span className="block text-[12.5px] text-ink-2">{hint}</span>
    </button>
  );
  return (
    <div className="space-y-2">
      {button("route", "How long is the drive?", "Click a start and an end")}
      {button("reach", "How far can I get?", "Click a start, see 5, 10 and 15 minutes")}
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
    <Answer
      title={`About ${formatDuration(result.free_flow_s)}, ${formatDistance(result.length_m)}`}
    >
      On empty roads. Real traffic takes longer.
      {result.via.length > 0 && <span className="block">Along {result.via.join(", ")}.</span>}
    </Answer>
  );
}

function ReachCard({ result }: { result: ReachResult }) {
  const max = Math.max(1, ...result.bands.map((b) => b.area_km2));
  return (
    <div className="space-y-2.5">
      <p className="text-[14px] text-ink-1">Area you can reach on empty roads</p>
      <ul className="space-y-2">
        {result.bands.map((b) => (
          <li key={b.minutes}>
            <div className="mb-1 flex justify-between text-[13.5px]">
              <span className="text-ink-2">In {b.minutes} minutes</span>
              <span className="text-ink-1">{formatKm2(b.area_km2)}</span>
            </div>
            <div className="h-2.5 rounded-full bg-white/5" aria-hidden>
              <div
                className="h-full rounded-full bg-present"
                style={{ width: `${(b.area_km2 / max) * 100}%` }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How clicks were moved onto the road map; shown with the other figures. */
function SnapNote() {
  const { tool, route, reach } = useMobility(true);
  const text =
    tool === "route" && route.data
      ? `Your start and end were moved ${Math.round(route.data.origin.snap_distance_m)} m and ${Math.round(route.data.destination.snap_distance_m)} m to the nearest connected junction.`
      : tool === "reach" && reach.data
        ? `Your start was moved ${Math.round(reach.data.origin.snap_distance_m)} m to the road network. The area is everything within ${reach.data.buffer_m} m of a road you can reach.`
        : null;
  return text && <p className="text-[12.5px] leading-relaxed text-ink-2">{text}</p>;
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
      {prompt && <p className="text-[13.5px] text-ink-2">{prompt}</p>}
      {query.isFetching && <Skeleton rows={2} />}
      {query.isError && <ErrorNote error={query.error} />}
      {tool === "route" && route.data && !route.isFetching && <RouteCard result={route.data} />}
      {tool === "reach" && reach.data && !reach.isFetching && <ReachCard result={reach.data} />}
    </div>
  );
}

function NetworkFacts({ n }: { n: NetworkSummary }) {
  return (
    <>
      <dl className="space-y-1 text-[12.5px]">
        <Fact label="Roads you can drive on">
          {Math.round(n.length_km ?? 0).toLocaleString("en-IN")} km
        </Fact>
        <Fact label="Joined into one network">{formatShare(n.main_share ?? 0)}</Fact>
        <Fact label="Separate pieces">
          {Math.max(0, (n.weak_components ?? 1) - 1).toLocaleString("en-IN")}
        </Fact>
        <Fact label="Roads with a mapped speed limit">
          {formatShare(n.maxspeed_tagged_share ?? 0)}
        </Fact>
      </dl>
      <SnapNote />
      {n.centrality_stability != null && (
        <p className="text-[12.5px] leading-relaxed text-ink-2">
          The layer of most-used through roads is worked out from {n.centrality_sources} sample
          starting points. Two halves of the sample agree on {formatShare(n.centrality_stability)}{" "}
          of the top 5% of roads, so only broad groups are shown.
        </p>
      )}
      <div>
        <SubHeading>Speeds assumed where no limit is mapped</SubHeading>
        <dl className="space-y-1 text-[12.5px]">
          {(n.speeds ?? []).map((s) => (
            <Fact key={s.road_class} label={s.label}>
              {s.speed_kph} km/h
            </Fact>
          ))}
        </dl>
      </div>
    </>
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
        <EmptyState title="The road network has not been prepared on this computer">
          {n.unavailable_reason?.includes("just graph") ? (
            <>
              Run <Command>just graph</Command>. It takes about 25 minutes.
            </>
          ) : (
            n.unavailable_reason
          )}
        </EmptyState>
        <Behind provenance={n.provenance} />
      </div>
    );
  return (
    <div className="space-y-5">
      <ToolButtons />
      <ToolResult />
      <p className="text-[12.5px] leading-relaxed text-ink-3">
        Times are for empty roads: no traffic, signals or turns. Use them to compare places, not to
        plan a trip.
      </p>
      <Behind caveats={n.caveats} provenance={n.provenance}>
        <NetworkFacts n={n} />
      </Behind>
    </div>
  );
}

// --- wards ------------------------------------------------------------------------------

function WardList<T extends WardHeat | WardDensity>({
  wards = [],
  reason,
  value,
  main,
  detail,
  sortLabels,
}: {
  wards?: T[];
  reason: string | null | undefined;
  value: (w: T) => number | null | undefined;
  /** The figure on the right, and the small line under the name. */
  main: (w: T) => string | null;
  detail: (w: T) => string | null;
  sortLabels: { high: string; low: string };
}) {
  const { map } = useMapInstance();
  const wardId = useMapStore((s) => s.systems.wardId);
  const setSystems = useMapStore((s) => s.setSystems);
  const [sort, setSort] = useState<WardSort>("high");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);
  const rows = useMemo(() => rankWards(wards, value, sort, query), [wards, value, sort, query]);
  if (reason)
    return <EmptyState title="Neighbourhood figures are not available">{reason}</EmptyState>;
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
  const field =
    "min-h-10 pointer-coarse:min-h-11 w-full rounded-md border border-white/10 bg-bg-1 px-3 text-[14px] text-ink-1 placeholder:text-ink-3";
  return (
    <section aria-label="Neighbourhoods" className="space-y-2">
      <SubHeading>Pick a neighbourhood</SubHeading>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Find a neighbourhood"
        aria-label="Find a neighbourhood"
        className={field}
      />
      <select
        value={sort}
        onChange={(e) => setSort(e.target.value as WardSort)}
        aria-label="Sort neighbourhoods"
        className={field}
      >
        <option value="high">{sortLabels.high}</option>
        <option value="low">{sortLabels.low}</option>
        <option value="name">A to Z</option>
      </select>
      <ul className="-mx-2">
        {(all ? rows : rows.slice(0, SHORT_LIST)).map((w) => (
          <li key={w.id}>
            <button
              type="button"
              onClick={() => open(w)}
              aria-current={wardId === w.id}
              className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left ${
                wardId === w.id ? "bg-white/10" : "hover:bg-white/5"
              }`}
            >
              <span className="min-w-0">
                <span className="block truncate text-[14px] text-ink-1">
                  {splitWard(w.name).title}
                </span>
                <span className="block text-[12.5px] text-ink-3">
                  {(w.reportable ? detail(w) : w.note) ?? "no figure"}
                </span>
              </span>
              <span className="shrink-0 text-[14px] font-medium text-ink-1">
                {(w.reportable && main(w)) || "can't tell"}
              </span>
            </button>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="px-2 py-1.5 text-[13px] text-ink-2">No neighbourhood has that name.</li>
        )}
      </ul>
      {rows.length > SHORT_LIST && (
        <button
          type="button"
          onClick={() => setAll(!all)}
          className="min-h-11 text-[13px] text-present hover:underline"
        >
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </section>
  );
}

// --- heat -------------------------------------------------------------------------------

const heatValue = (w: WardHeat) => w.mean_c;

function HeatReport({ r }: { r: UrbanHeatReport }) {
  const scene = r.scene!;
  const words = heatWords(r);
  return (
    <div className="space-y-5">
      <Answer title={words.title}>
        {words.text} That is how hot roofs, roads and soil were at{" "}
        {scene.local_time.replace(" IST", "")} on {sceneDate(scene.acquired)}. The air is usually
        cooler than that.
      </Answer>
      <ColourBar items={r.legend ?? []} from="28 °C or cooler" to="52 °C or hotter" />
      <WardList
        wards={r.wards}
        reason={r.wards_unavailable_reason}
        value={heatValue}
        main={(w) => (w.mean_c == null ? null : formatCelsius(w.mean_c))}
        detail={(w) => (w.difference_c == null ? null : comparedWithMiddle(w.difference_c))}
        sortLabels={{ high: "Hottest first", low: "Coolest first" }}
      />
      <Behind caveats={r.caveats} provenance={r.provenance}>
        <dl className="space-y-1 text-[12.5px]">
          <Fact label="Middle value of the whole area">{formatCelsius(r.median_c ?? 0)}</Fact>
          <Fact label="Most places between">
            {r.p2_c?.toFixed(0)} and {r.p98_c?.toFixed(0)} °C
          </Fact>
          <Fact label="Satellite">{platformText(scene.platform)}</Fact>
          <Fact label="Seen without cloud">{formatShare(scene.observed_fraction)}</Fact>
          <Fact label="Size of one square">{r.pixel_size_m} m</Fact>
        </dl>
      </Behind>
    </div>
  );
}

function HeatSection() {
  const heat = useUrbanHeat(true);
  if (heat.isLoading) return <Skeleton rows={4} />;
  if (heat.isError)
    return (
      <EmptyState tone="alert" title="Ground heat could not be loaded">
        {heat.error?.message}
      </EmptyState>
    );
  const r = heat.data;
  if (!r) return null;
  if (!r.available || !r.scene)
    return (
      <div className="space-y-4">
        <EmptyState title="Ground heat has not been worked out on this computer">
          Run <Command>just systems</Command>. It picks the clearest April or May satellite image.
        </EmptyState>
        <Behind provenance={r.provenance} />
      </div>
    );
  return <HeatReport r={r} />;
}

// --- density ----------------------------------------------------------------------------

const densityValue = (w: WardDensity) => w.per_km2;

function DensityReportView({ r }: { r: DensityReport }) {
  const words = crowdWords(r);
  return (
    <div className="space-y-5">
      <Answer title={words.title}>{words.text}</Answer>
      <ColourBar items={r.legend ?? []} from="fewer people" to="more people" />
      <WardList
        wards={r.wards}
        reason={r.wards_unavailable_reason}
        value={densityValue}
        main={(w) => (w.per_km2 == null ? null : `${roundHundred(w.per_km2)} per km²`)}
        detail={(w) => (w.residents == null ? null : `${roundHundred(w.residents)} people`)}
        sortLabels={{ high: "Most crowded first", low: "Least crowded first" }}
      />
      <p className="text-[12.5px] leading-relaxed text-ink-3">
        An estimate, not a count. Census totals are spread over buildings, so an office area can
        look as if people live there.
      </p>
      <Behind caveats={r.caveats} provenance={r.provenance}>
        <dl className="space-y-1 text-[12.5px]">
          <Fact label="People in the whole area">{formatPeople(r.residents ?? 0)}</Fact>
          <Fact label="Size of the whole area">{formatKm2(r.area_km2 ?? 0)}</Fact>
          <Fact label="Year">{r.epoch_year}</Fact>
        </dl>
      </Behind>
    </div>
  );
}

function DensitySection() {
  const density = useDensity(true);
  if (density.isLoading) return <Skeleton rows={4} />;
  if (density.isError)
    return (
      <EmptyState tone="alert" title="Population could not be loaded">
        {density.error?.message}
      </EmptyState>
    );
  const r = density.data;
  if (!r) return null;
  if (!r.available)
    return (
      <div className="space-y-4">
        <EmptyState title="Population has not been downloaded to this computer">
          Run <Command>just systems</Command>.
        </EmptyState>
        <Behind provenance={r.provenance} />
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
