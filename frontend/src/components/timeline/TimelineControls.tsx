import { useEffect } from "react";
import { useTimeline } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { availableEpochs, stepEpoch } from "./timelineUtils";

const PLAY_STEP_MS = 1600;

const BUTTON =
  "flex h-7 min-w-7 items-center justify-center rounded-md border border-white/10 px-1.5 text-[12px] text-ink-1 hover:bg-white/5 disabled:opacity-30";

/** Previous, play and next across built epochs of the active series. Rendered only when at
 *  least two epochs can be shown, so no control is ever inert. */
export function TimelineControls() {
  const { data } = useTimeline();
  const tl = useMapStore((s) => s.timeline);
  const setTimeline = useMapStore((s) => s.setTimeline);
  const series = data?.series.find((s) => s.id === tl.seriesId);
  const epochs = availableEpochs(series);
  const current = epochs.find((e) => e.id === tl.epochId);
  const prev = stepEpoch(series, tl.epochId, -1);
  const next = stepEpoch(series, tl.epochId, 1);

  useEffect(() => {
    if (!tl.playing) return;
    const timer = window.setTimeout(() => {
      const following = stepEpoch(series, useMapStore.getState().timeline.epochId, 1);
      setTimeline(following ? { epochId: following } : { playing: false });
    }, PLAY_STEP_MS);
    return () => window.clearTimeout(timer);
  }, [tl.playing, tl.epochId, series, setTimeline]);

  if (!series || epochs.length < 2 || tl.compare !== "off") return null;
  const play = () =>
    setTimeline(
      tl.playing
        ? { playing: false }
        : { playing: true, epochId: next ? tl.epochId : epochs[0]!.id },
    );

  return (
    <div
      className="flex shrink-0 items-center gap-1.5"
      role="group"
      aria-label="Step through epochs"
    >
      <button
        type="button"
        className={BUTTON}
        disabled={!prev}
        onClick={() => prev && setTimeline({ epochId: prev, playing: false })}
        aria-label="Previous epoch"
      >
        ◀
      </button>
      <button
        type="button"
        className={BUTTON}
        onClick={play}
        aria-label={tl.playing ? "Pause" : "Play through epochs"}
        aria-pressed={tl.playing}
      >
        {tl.playing ? "❚❚" : "▶"}
      </button>
      <button
        type="button"
        className={BUTTON}
        disabled={!next}
        onClick={() => next && setTimeline({ epochId: next, playing: false })}
        aria-label="Next epoch"
      >
        ▶▶
      </button>
      <span className="ml-1 text-[12px] whitespace-nowrap text-ink-1" aria-live="polite">
        {current?.label}
        <span
          className={`ml-1.5 text-[11px] ${current?.method === "simulated" ? "text-simulated" : "text-ink-3"}`}
        >
          {current?.method === "simulated" ? "projection" : current?.method}
        </span>
      </span>
    </div>
  );
}
