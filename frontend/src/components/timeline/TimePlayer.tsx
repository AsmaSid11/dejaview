import { useEffect } from "react";
import { useTimeline } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { filmEpochs, openSeries, orderedSeries, plain, projection, yearText } from "./growth";

const PLAY_STEP_MS = 1500;

/** Play button, one slider and the choice of picture. */
export function TimePlayer({ compact }: { compact: boolean }) {
  const { data } = useTimeline();
  const tl = useMapStore((s) => s.timeline);
  const setTimeline = useMapStore((s) => s.setTimeline);
  const mapReady = useMapStore((s) => s.basemapStatus === "ready");
  const built = orderedSeries(data?.series ?? []);
  const series = built.find((s) => s.id === tl.seriesId);
  const film = filmEpochs(series);
  const later = projection(series);
  const found = film.findIndex((e) => e.id === tl.epochId);
  const at = found === -1 ? film.length - 1 : found;
  const current = film[at];
  const nextId = film[at + 1]?.id;
  const projecting = !!later && tl.epochId === later.id;

  useEffect(() => {
    if (!tl.playing || !mapReady) return;
    const timer = window.setTimeout(
      () => setTimeline(nextId ? { epochId: nextId } : { playing: false }),
      PLAY_STEP_MS,
    );
    return () => window.clearTimeout(timer);
  }, [tl.playing, nextId, mapReady, setTimeline]);

  if (built.length === 0)
    return (
      <p className="text-[13px] text-ink-2">
        No past pictures are built on this computer yet. Open “How do we know?” for the commands.
      </p>
    );

  const play = () =>
    setTimeline(
      tl.playing
        ? { playing: false }
        : { playing: true, epochId: nextId && !projecting ? tl.epochId : film[0]!.id },
    );
  const tab = (id: string | null, label: string, open: () => void) => (
    <button
      key={label}
      type="button"
      role="radio"
      aria-checked={(series?.id ?? null) === id}
      onClick={open}
      className={`min-h-9 rounded-full border px-3.5 text-[13px] whitespace-nowrap pointer-coarse:min-h-11 ${
        (series?.id ?? null) === id
          ? "border-historical/60 bg-historical/15 text-ink-1"
          : "border-white/10 text-ink-2 hover:bg-white/5 hover:text-ink-1"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-2">
      {series && tl.compare !== "off" ? (
        <div className="flex min-h-14 items-center justify-between gap-3">
          <p className="text-[14px] text-ink-1">Comparing two years on the map</p>
          <button
            type="button"
            onClick={() => setTimeline({ compare: "off" })}
            className="min-h-10 rounded-lg border border-white/15 px-3 text-[13px] text-ink-1 hover:bg-white/5"
          >
            Stop comparing
          </button>
        </div>
      ) : (
        series &&
        current && (
          <div className="flex min-h-14 items-center gap-4">
            <button
              type="button"
              onClick={play}
              aria-label={tl.playing ? "Pause" : "Play"}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-historical text-bg-0 hover:brightness-110"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 20 20"
                fill="currentColor"
                aria-hidden="true"
              >
                <path
                  d={tl.playing ? "M5 3h3.5v14H5zm6.5 0H15v14h-3.5z" : "M6 3.2v13.6L16.5 10z"}
                />
              </svg>
            </button>
            <div className="min-w-0 flex-1">
              <input
                type="range"
                min={0}
                max={film.length - 1}
                step={1}
                value={at}
                onChange={(e) =>
                  setTimeline({ epochId: film[Number(e.target.value)]!.id, playing: false })
                }
                aria-label="Year"
                aria-valuetext={yearText(current)}
                className="time-slider w-full"
              />
              <div className="flex justify-between text-[12px] text-ink-2" aria-hidden="true">
                {film.map((e, i) => (
                  <span
                    key={e.id}
                    className={`w-0 text-center whitespace-nowrap ${
                      i === 0
                        ? "text-left"
                        : i === film.length - 1
                          ? "flex justify-end"
                          : "flex justify-center"
                    } ${i === at && !projecting ? "font-semibold text-historical" : ""} ${
                      compact && film.length > 4 && i % 3 !== 0 ? "invisible" : ""
                    }`}
                  >
                    {yearText(e)}
                  </span>
                ))}
              </div>
            </div>
            {later && (
              <button
                type="button"
                aria-pressed={projecting}
                onClick={() =>
                  setTimeline({ epochId: projecting ? film.at(-1)!.id : later.id, playing: false })
                }
                className={`min-h-10 shrink-0 rounded-lg border border-dashed border-simulated/60 px-2.5 text-[12.5px] text-simulated hover:bg-simulated/10 ${
                  projecting ? "bg-simulated/15" : ""
                }`}
              >
                {later.year}?{!compact && <span className="ml-1 text-[11.5px]">projection</span>}
              </button>
            )}
          </div>
        )
      )}
      <div
        role="radiogroup"
        aria-label="What to show"
        className="scrollbar-thin flex items-center gap-1.5 overflow-x-auto"
      >
        {built.map((s) => tab(s.id, plain(s).tab, () => openSeries(s)))}
        {tab(null, "Today's map", () => openSeries(null))}
      </div>
    </div>
  );
}
