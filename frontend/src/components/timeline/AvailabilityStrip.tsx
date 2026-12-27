import { scaleLinear } from "d3-scale";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useLakes, useTimeline } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import type { DatasetEntry } from "../../types";
import { buildTracks, trackDomain, type EpochResolver, type Marker } from "./availability";

const LAKE_DATASET_ID = "dejaview_lake_epochs";

const METHOD_COLOR: Record<Marker["method"], string> = {
  observed: "var(--color-present)",
  derived: "var(--color-historical)",
  simulated: "var(--color-simulated)",
};

const LABEL_W = 132;
const ROW_H = 14;

export function AvailabilityStrip({
  datasets,
  compact = false,
  pickable = false,
}: {
  datasets: DatasetEntry[];
  compact?: boolean;
  /** Built epochs open in the Time Machine when clicked. */
  pickable?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [active, setActive] = useState<{ text: string; left: number; top: number } | null>(null);
  const now = new Date().getFullYear();
  const { data: timeline } = useTimeline();
  const { data: lakes } = useLakes();
  const tl = useMapStore((s) => s.timeline);
  const setTimeline = useMapStore((s) => s.setTimeline);
  const tracks = useMemo(() => {
    const resolve: EpochResolver = (ds, e) => {
      const series = timeline?.series.find((s) => s.dataset_id === ds.id);
      const epoch = series?.epochs.find((x) => x.year === e.year && x.available);
      if (series) return { ingested: !!epoch, seriesId: series.id, epochId: epoch?.id };
      if (ds.id === LAKE_DATASET_ID) return { ingested: !!lakes?.available };
      return { ingested: ds.status === "ingested" };
    };
    return buildTracks(datasets, resolve);
  }, [datasets, timeline, lakes]);
  const open = (m: Marker) => {
    if (!m.seriesId || !m.epochId) return;
    const sameSeries = tl.seriesId === m.seriesId;
    setTimeline({
      started: true,
      seriesId: m.seriesId,
      epochId: m.epochId,
      playing: false,
      ...(sameSeries ? {} : { compare: "off", left: null, right: null }),
    });
  };
  const domain = trackDomain(tracks, now);
  const labelW = compact ? 0 : LABEL_W;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const show = (text: string, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setActive({ text, left: r.left + r.width / 2, top: r.top });
  };

  const plotW = Math.max(0, width - labelW);
  const x = scaleLinear().domain(domain).range([0, plotW]);
  const ticks = x.ticks(compact ? 4 : 8).filter(Number.isInteger);

  if (tracks.length === 0) {
    return <p className="text-[12px] text-ink-3">No dated datasets in the manifest.</p>;
  }

  return (
    <div className="relative" ref={ref} aria-label="Data availability by year">
      <div className="relative" style={{ height: tracks.length * ROW_H + 14 }}>
        {tracks.map((track, row) => (
          <div
            key={track.datasetId}
            className="absolute inset-x-0 flex items-center"
            style={{ top: row * ROW_H, height: ROW_H }}
          >
            {!compact && (
              <span
                className="truncate pr-2 text-[10px] text-ink-3"
                style={{ width: labelW }}
                title={track.name}
              >
                {track.name}
              </span>
            )}
            <div className="relative h-full" style={{ width: plotW }}>
              {track.gaps.map((gap) => (
                <span
                  key={`${gap.from}-${gap.to}`}
                  className="hatch absolute top-1/2 h-1 -translate-y-1/2 rounded-sm"
                  style={{ left: x(gap.from), width: Math.max(0, x(gap.to) - x(gap.from)) }}
                  title={gap.tooltip}
                />
              ))}
              {track.markers.map((m) => {
                const opens = pickable && !!m.seriesId;
                const current = opens && tl.seriesId === m.seriesId && tl.epochId === m.epochId;
                const tooltip = opens ? `${m.tooltip}. Click to show it on the map.` : m.tooltip;
                return (
                  <button
                    key={`${m.year}-${m.label}`}
                    type="button"
                    aria-label={tooltip}
                    aria-pressed={opens ? current : undefined}
                    onClick={opens ? () => open(m) : undefined}
                    className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
                      opens ? "cursor-pointer hover:scale-125" : "cursor-default"
                    } ${current ? "ring-2 ring-ink-1 ring-offset-1 ring-offset-bg-1" : ""}`}
                    style={{
                      left: x(m.year),
                      borderColor: METHOD_COLOR[m.method],
                      background: m.ingested ? METHOD_COLOR[m.method] : "var(--color-bg-1)",
                    }}
                    onMouseEnter={(ev) => show(tooltip, ev.currentTarget)}
                    onMouseLeave={() => setActive(null)}
                    onFocus={(ev) => show(tooltip, ev.currentTarget)}
                    onBlur={() => setActive(null)}
                  />
                );
              })}
            </div>
          </div>
        ))}
        <div
          className="absolute bottom-0 h-3"
          style={{ left: labelW, width: plotW }}
          aria-hidden="true"
        >
          {ticks.map((t) => (
            <span
              key={t}
              className="absolute -translate-x-1/2 font-mono text-[9px] text-ink-3"
              style={{ left: x(t) }}
            >
              {t}
            </span>
          ))}
        </div>
        <span
          className="absolute top-0 bottom-3 w-px bg-ink-1/30"
          style={{ left: labelW + x(now) }}
          title={`Today (${now})`}
          aria-hidden="true"
        />
      </div>
      {active && (
        <div
          role="tooltip"
          className="panel pointer-events-none fixed z-50 max-w-72 -translate-x-1/2 -translate-y-full px-2.5 py-1.5 text-[11px] text-ink-1"
          style={{
            left: Math.min(Math.max(active.left, 150), window.innerWidth - 150),
            top: active.top - 8,
          }}
        >
          {active.text}
        </div>
      )}
    </div>
  );
}
