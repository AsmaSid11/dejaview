import { useDatasets, useDifference, useTimeline } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import type { TimelineEpoch, TimelineSeries } from "../../types";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { Disclosure } from "../ui/Disclosure";
import { Command, EmptyState } from "../ui/EmptyState";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";
import { AvailabilityStrip } from "./AvailabilityStrip";
import { yearText } from "./growth";
import { availableEpochs, canDifference, defaultPair, formatHaPrecise } from "./timelineUtils";

function Heading({ children }: { children: string }) {
  return (
    <h2 className="mb-2 text-[11px] font-medium tracking-wider text-ink-3 uppercase">{children}</h2>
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
        <p className="text-[12px] text-ink-2">What changed on the map</p>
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
                {water && area != null ? formatHaPrecise(area) : `${px(count)} squares`}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] leading-relaxed text-ink-3">
        {water
          ? `${px(data.unobserved_pixels)} pixels were cloudy in one epoch and are not drawn. Areas are counts of ${data.pixel_size_m} m pixels in EPSG:32644.`
          : `Each square is ${data.pixel_size_m} m wide. ${px(data.unchanged_pixels)} changed too little to draw, or not at all.`}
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
    return <p className="text-[12px] text-ink-3">Comparing needs two years of this picture.</p>;

  const start = (mode: "swipe" | "difference") =>
    setTimeline({
      compare: mode,
      playing: false,
      left: tl.left ?? pair?.[0] ?? epochs[0]!.id,
      right: tl.right ?? pair?.[1] ?? epochs[epochs.length - 1]!.id,
    });
  const modes: { id: "off" | "swipe" | "difference"; label: string }[] = [
    { id: "off", label: "Off" },
    { id: "swipe", label: "Slide" },
    ...(differenceAllowed ? [{ id: "difference" as const, label: "What changed" }] : []),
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
            {yearText(e)}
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
            className={`min-h-8 pointer-coarse:min-h-11 flex-1 rounded-md px-2 text-[12px] ${
              tl.compare === m.id ? "bg-white/10 text-ink-1" : "text-ink-2 hover:bg-white/5"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>
      {series.comparison !== "difference" && (
        <p className="rounded-md border border-historical/30 bg-historical/5 px-2.5 py-2 text-[12.5px] leading-relaxed text-ink-2">
          The mapping method changed between these years, so a difference may not be a real change.
        </p>
      )}
      {tl.compare !== "off" && (
        <div className="flex gap-2">
          {picker("left", "Earlier")}
          {picker("right", "Later")}
        </div>
      )}
      {tl.compare !== "off" && tl.left === tl.right && (
        <p className="text-[12px] text-historical">Choose two different years.</p>
      )}
      {tl.compare === "difference" && tl.left && tl.right && tl.left !== tl.right && (
        <DifferenceSummary series={series} left={tl.left} right={tl.right} />
      )}
    </div>
  );
}

/** Swipe between two years, for series with at least two. */
export function CompareYears() {
  const { data } = useTimeline();
  const seriesId = useMapStore((s) => s.timeline.seriesId);
  const series = data?.series.find((s) => s.id === seriesId && s.available);
  if (!series || availableEpochs(series).length < 2) return null;
  return (
    <Disclosure title="Compare two years">
      <Compare series={series} />
    </Disclosure>
  );
}

/** Dates, colours, sources and gaps behind the Time Machine. */
export function TimelineSources() {
  const { data, isLoading, isError, error } = useTimeline();
  const { data: datasets } = useDatasets();
  const tl = useMapStore((s) => s.timeline);
  if (isLoading) return <Skeleton rows={4} />;
  if (isError)
    return (
      <EmptyState tone="alert" title="The timeline could not be loaded">
        {error?.message}
      </EmptyState>
    );
  const all = data?.series ?? [];
  const missing = all.filter((s) => !s.available);
  const series = all.find((s) => s.id === tl.seriesId && s.available);
  const current = series?.epochs.find((e) => e.id === tl.epochId);
  return (
    <>
      {current && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[13px] text-ink-1">{spanText(current)}</p>
            <MethodBadge method={current.method} />
          </div>
          {current.note && <p className="text-[12px] text-ink-3">{current.note}</p>}
        </div>
      )}
      {series && (
        <div>
          <Heading>Colours</Heading>
          <ul className="space-y-1 text-[12px]" aria-label="Colours of this picture">
            {series.legend.map((item) => (
              <li key={item.label} className="flex items-center gap-2 text-ink-2">
                <span className="h-2.5 w-3.5 rounded-sm" style={{ background: item.color }} />
                {item.label}
              </li>
            ))}
          </ul>
        </div>
      )}
      {datasets && (
        <div>
          <Heading>Years each source has data for</Heading>
          <AvailabilityStrip datasets={datasets} compact pickable />
          <p className="mt-1 text-[12px] text-ink-3">
            Dots are years with data. Hatching between them means no data.
          </p>
        </div>
      )}
      {series && (
        <div>
          <Heading>Source</Heading>
          <p className="mb-2 text-[12px] text-ink-3">{series.comparison_note}</p>
          <ProvenanceBlock items={[series.provenance]} />
        </div>
      )}
      {missing.map((s) => (
        <p key={s.id} className="text-[12px] text-ink-3">
          <span className="text-ink-2">{s.label}:</span> not built here. Run{" "}
          <Command>just timeline</Command>
          {s.id === "landsat-true-colour" ? " after `just lakes`" : " after `just rasters`"}.
        </p>
      ))}
    </>
  );
}
