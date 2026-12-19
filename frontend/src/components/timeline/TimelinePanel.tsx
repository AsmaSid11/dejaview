import { useDifference, useTimeline } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import type { TimelineEpoch, TimelineSeries } from "../../types";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { Command, EmptyState } from "../ui/EmptyState";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";
import {
  availableEpochs,
  canDifference,
  defaultEpoch,
  defaultPair,
  formatHaPrecise,
} from "./timelineUtils";

const SWATCH: Record<string, string> = {
  historical: "var(--color-historical)",
  environmental: "var(--color-environmental)",
  current: "var(--color-present)",
  simulated: "var(--color-simulated)",
  neutral: "var(--color-ink-2)",
};

function Heading({ children }: { children: string }) {
  return (
    <h3 className="mb-2 text-[11px] font-medium tracking-wider text-ink-3 uppercase">{children}</h3>
  );
}

function spanText(e: TimelineEpoch): string {
  if (!e.date_range) return String(e.year);
  const fmt = (d: string) =>
    new Date(d).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
  return e.date_range.start.slice(0, 4) === e.date_range.end.slice(0, 4) &&
    e.date_range.start.endsWith("-01-01") &&
    e.date_range.end.endsWith("-12-31")
    ? `Nominal year ${e.year}`
    : `${fmt(e.date_range.start)} to ${fmt(e.date_range.end)}`;
}

function openSeries(series: TimelineSeries | null) {
  useMapStore.getState().setTimeline({
    seriesId: series?.id ?? null,
    epochId: series ? defaultEpoch(series) : null,
    playing: false,
    compare: "off",
    left: null,
    right: null,
  });
}

function SeriesOption({ series, checked }: { series: TimelineSeries | null; checked: boolean }) {
  const built = series ? availableEpochs(series).length : 0;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      onClick={() => openSeries(series)}
      className={`flex w-full items-start gap-2.5 rounded-lg border px-2.5 py-2 text-left ${
        checked ? "border-white/20 bg-white/5" : "border-white/5 hover:bg-white/5"
      }`}
    >
      <span
        aria-hidden
        className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full border"
        style={{
          borderColor: series ? SWATCH[series.identity] : "var(--color-ink-3)",
          background: checked
            ? series
              ? SWATCH[series.identity]
              : "var(--color-ink-2)"
            : "transparent",
        }}
      />
      <span className="min-w-0">
        <span className="block text-[13px] text-ink-1">
          {series ? series.label : "Today's basemap only"}
        </span>
        <span className="block text-[11px] text-ink-3">
          {series
            ? `${series.resolution_m} m · ${built} of ${series.epochs.length} epochs built`
            : "OpenStreetMap layers, no raster epoch"}
        </span>
      </span>
    </button>
  );
}

function DifferenceSummary({
  series,
  left,
  right,
}: {
  series: TimelineSeries;
  left: string;
  right: string;
}) {
  const { data, isLoading, isError, error } = useDifference(series.id, left, right);
  if (isLoading) return <Skeleton rows={3} />;
  if (isError)
    return (
      <EmptyState tone="alert" title="Difference could not be drawn">
        {error?.message}
      </EmptyState>
    );
  if (!data) return null;
  const water = series.difference === "water";
  const px = (n: number) => n.toLocaleString("en-IN");
  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12px] text-ink-2">Difference overlay</p>
        <MethodBadge method={data.method} />
      </div>
      <ul className="space-y-1.5 text-[12px]">
        {data.legend.map((item, i) => {
          const count = i === 0 ? data.gained_pixels : data.lost_pixels;
          const area = i === 0 ? data.gained_m2 : data.lost_m2;
          return (
            <li key={item.label} className="flex items-baseline justify-between gap-2">
              <span className="flex items-center gap-1.5 text-ink-2">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} />
                {item.label}
              </span>
              <span className="text-right font-mono text-[11px] text-ink-1">
                {water && area != null ? formatHaPrecise(area) : `${px(count)} cells`}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] leading-relaxed text-ink-3">
        {water
          ? `${px(data.unobserved_pixels)} pixels were cloudy in one epoch and are not drawn. Areas are counts of ${data.pixel_size_m} m pixels in EPSG:32644.`
          : `Counts are ${data.pixel_size_m} m model cells. ${px(data.unchanged_pixels)} cells changed by less than the threshold or not at all.`}
      </p>
      <ul className="list-disc space-y-1 pl-4 text-[11px] leading-relaxed text-ink-3">
        {data.caveats.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </div>
  );
}

function Compare({ series }: { series: TimelineSeries }) {
  const tl = useMapStore((s) => s.timeline);
  const setTimeline = useMapStore((s) => s.setTimeline);
  const epochs = availableEpochs(series);
  const pair = defaultPair(series);
  const differenceAllowed = canDifference(series);
  if (epochs.length < 2)
    return (
      <p className="text-[12px] text-ink-3">Comparison needs two built epochs of this series.</p>
    );

  const start = (mode: "swipe" | "difference") =>
    setTimeline({
      compare: mode,
      playing: false,
      left: tl.left ?? pair?.[0] ?? epochs[0]!.id,
      right: tl.right ?? pair?.[1] ?? epochs[epochs.length - 1]!.id,
    });
  const modes: { id: "off" | "swipe" | "difference"; label: string }[] = [
    { id: "off", label: "Off" },
    { id: "swipe", label: "Swipe" },
    ...(differenceAllowed ? [{ id: "difference" as const, label: "Difference" }] : []),
  ];

  const picker = (side: "left" | "right", label: string) => (
    <label className="flex-1 text-[11px] text-ink-3">
      {label}
      <select
        value={(side === "left" ? tl.left : tl.right) ?? ""}
        onChange={(e) => setTimeline({ [side]: e.target.value })}
        className="mt-1 block w-full rounded-md border border-white/10 bg-bg-1 px-1.5 py-1 text-[12px] text-ink-1"
      >
        {epochs.map((e) => (
          <option key={e.id} value={e.id}>
            {e.label}
            {e.method === "simulated" ? " (projection)" : ""}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <div className="space-y-3">
      <div
        className="flex gap-1 rounded-lg bg-bg-0/50 p-1"
        role="radiogroup"
        aria-label="Compare mode"
      >
        {modes.map((m) => (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={tl.compare === m.id}
            onClick={() => (m.id === "off" ? setTimeline({ compare: "off" }) : start(m.id))}
            className={`min-h-8 flex-1 rounded-md px-2 text-[12px] ${
              tl.compare === m.id ? "bg-white/10 text-ink-1" : "text-ink-2 hover:bg-white/5"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      <p
        className={`rounded-md border px-2.5 py-2 text-[11px] leading-relaxed ${
          series.comparison === "difference"
            ? "border-white/5 text-ink-3"
            : "border-historical/30 bg-historical/5 text-ink-2"
        }`}
      >
        {series.comparison !== "difference" && (
          <span className="font-medium text-historical">Not a change comparison. </span>
        )}
        {series.comparison_note}
      </p>
      {tl.compare !== "off" && (
        <div className="flex gap-2">
          {picker("left", "Left (earlier)")}
          {picker("right", "Right (later)")}
        </div>
      )}
      {tl.compare !== "off" && tl.left === tl.right && (
        <p className="text-[12px] text-historical">Choose two different epochs.</p>
      )}
      {tl.compare === "difference" && tl.left && tl.right && tl.left !== tl.right && (
        <DifferenceSummary series={series} left={tl.left} right={tl.right} />
      )}
    </div>
  );
}

function ActiveSeries({ series }: { series: TimelineSeries }) {
  const tl = useMapStore((s) => s.timeline);
  const setTimeline = useMapStore((s) => s.setTimeline);
  const current = series.epochs.find((e) => e.id === tl.epochId);
  return (
    <div className="space-y-4">
      <p className="text-[12px] leading-relaxed text-ink-2">{series.description}</p>
      {series.unavailable_reason && (
        <p className="text-[11px] leading-relaxed text-ink-3">{series.unavailable_reason}</p>
      )}
      <div>
        <Heading>Epoch</Heading>
        <div
          className="flex flex-wrap gap-1"
          role="radiogroup"
          aria-label={`${series.label} epoch`}
        >
          {availableEpochs(series).map((e) => (
            <button
              key={e.id}
              type="button"
              role="radio"
              aria-checked={tl.epochId === e.id}
              disabled={tl.compare !== "off"}
              onClick={() => setTimeline({ epochId: e.id, playing: false })}
              title={e.note ?? undefined}
              className={`min-h-8 rounded-md border px-2 font-mono text-[11px] disabled:opacity-40 ${
                tl.epochId === e.id
                  ? "border-white/30 bg-white/10 text-ink-1"
                  : e.method === "simulated"
                    ? "border-simulated/40 text-simulated hover:bg-simulated/10"
                    : "border-white/10 text-ink-2 hover:bg-white/5"
              }`}
            >
              {e.label}
            </button>
          ))}
        </div>
        {current && tl.compare === "off" && (
          <div className="mt-2 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] text-ink-1">{spanText(current)}</p>
              <MethodBadge method={current.method} />
            </div>
            {current.note && <p className="text-[11px] text-ink-3">{current.note}</p>}
          </div>
        )}
      </div>
      <ul className="space-y-1 text-[12px]" aria-label="Legend">
        {series.legend.map((item) => (
          <li key={item.label} className="flex items-center gap-2 text-ink-2">
            <span className="h-2.5 w-3.5 rounded-sm" style={{ background: item.color }} />
            {item.label}
          </li>
        ))}
      </ul>
      <div>
        <Heading>Compare two epochs</Heading>
        <Compare series={series} />
      </div>
      <div>
        <Heading>Source</Heading>
        <ProvenanceBlock items={[series.provenance]} />
      </div>
    </div>
  );
}

export function TimelinePanel() {
  const { data, isLoading, isError, error } = useTimeline();
  const seriesId = useMapStore((s) => s.timeline.seriesId);
  if (isLoading) return <Skeleton rows={4} />;
  if (isError)
    return (
      <EmptyState tone="alert" title="Timeline could not be loaded">
        {error?.message}
      </EmptyState>
    );
  const all = data?.series ?? [];
  const built = all.filter((s) => s.available);
  const missing = all.filter((s) => !s.available);
  const active = built.find((s) => s.id === seriesId);

  return (
    <section aria-label="Raster epochs" className="space-y-4">
      <div>
        <Heading>Raster epochs</Heading>
        <div className="space-y-1.5" role="radiogroup" aria-label="Raster series">
          <SeriesOption series={null} checked={!active} />
          {built.map((s) => (
            <SeriesOption key={s.id} series={s} checked={active?.id === s.id} />
          ))}
        </div>
        {missing.length > 0 && (
          <div className="mt-3 space-y-1.5 text-[12px] text-ink-3">
            {missing.map((s) => (
              <p key={s.id}>
                <span className="text-ink-2">{s.label}:</span> not built here. Run{" "}
                <Command>just timeline</Command>
                {s.id === "landsat-true-colour" ? " after `just lakes`" : " after `just rasters`"}.
              </p>
            ))}
          </div>
        )}
      </div>
      {active && <ActiveSeries series={active} />}
    </section>
  );
}
