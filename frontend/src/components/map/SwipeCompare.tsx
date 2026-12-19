import maplibregl, { type Map as MapLibreMap, type StyleSpecification } from "maplibre-gl";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { Icon } from "../ui/Icon";

const STEP = 0.02;

export function SideLabel({
  title,
  detail,
  color,
  align,
}: {
  title: string;
  detail: string;
  color?: string;
  align: "left" | "right";
}) {
  return (
    <div
      className={`panel pointer-events-auto max-w-[45%] px-3 py-2 text-[12px] ${align === "right" ? "text-right" : ""}`}
    >
      <p
        className={`flex items-center gap-1.5 font-medium text-ink-1 ${align === "right" ? "justify-end" : ""}`}
      >
        {color && (
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} aria-hidden />
        )}
        {title}
      </p>
      <p className="text-ink-3">{detail}</p>
    </div>
  );
}

/** Swipe comparison. A second, non-interactive map mirrors the main camera and is clipped to
 *  the right of the divider; the main map stays interactive underneath. */
export function SwipeCompare({
  main,
  style,
  applyRight,
  rightKey,
  left,
  right,
  leftText,
  rightText,
  footnote,
  split,
  onSplit,
  onClose,
  padding,
}: {
  main: MapLibreMap;
  /** Style for the second map when it is created. */
  style: StyleSpecification;
  /** Draws the right-hand state on the second map; re-run when ``rightKey`` changes. */
  applyRight: (second: MapLibreMap) => (() => void) | void;
  rightKey: string;
  left: ReactNode;
  right: ReactNode;
  leftText: string;
  rightText: string;
  footnote: ReactNode;
  split: number;
  onSplit: (split: number) => void;
  onClose: () => void;
  padding: { top: number; right: number; bottom: number; left: number };
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef(style);
  const applyRef = useRef(applyRight);
  useEffect(() => {
    applyRef.current = applyRight;
  });
  const [second, setSecond] = useState<MapLibreMap | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const map = new maplibregl.Map({
      container,
      style: styleRef.current,
      center: main.getCenter(),
      zoom: main.getZoom(),
      bearing: main.getBearing(),
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
    });
    const sync = () =>
      map.jumpTo({
        center: main.getCenter(),
        zoom: main.getZoom(),
        bearing: main.getBearing(),
        pitch: main.getPitch(),
        padding: main.getPadding(),
      });
    sync();
    main.on("move", sync);
    setSecond(map);
    return () => {
      main.off("move", sync);
      setSecond(null);
      map.remove();
    };
  }, [main]);

  useEffect(() => {
    if (!second) return;
    return applyRef.current(second);
  }, [second, rightKey]);

  const drag = (e: PointerEvent<HTMLButtonElement>) => {
    const root = rootRef.current;
    if (!root || !(e.buttons & 1)) return;
    const rect = root.getBoundingClientRect();
    onSplit((e.clientX - rect.left) / rect.width);
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft") onSplit(split - STEP);
    else if (e.key === "ArrowRight") onSplit(split + STEP);
    else if (e.key === "Escape") onClose();
    else return;
    e.preventDefault();
  };

  const pct = `${split * 100}%`;
  return (
    <div ref={rootRef} className="pointer-events-none absolute inset-0 z-[5]">
      <div className="absolute inset-0" style={{ clipPath: `inset(0 0 0 ${pct})` }} aria-hidden>
        <div ref={containerRef} className="h-full w-full" />
      </div>
      <div className="absolute inset-y-0 w-px bg-ink-1/80" style={{ left: pct }} aria-hidden />
      <button
        type="button"
        role="slider"
        aria-label="Comparison divider. Left and right arrows move it."
        aria-orientation="horizontal"
        aria-valuemin={5}
        aria-valuemax={95}
        aria-valuenow={Math.round(split * 100)}
        aria-valuetext={`${leftText} on the left, ${rightText} on the right`}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={drag}
        onKeyDown={onKey}
        className="pointer-events-auto absolute top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center rounded-full border border-white/20 bg-bg-1/90 text-ink-1 shadow-lg"
        style={{ left: pct }}
      >
        <span aria-hidden className="text-[13px] tracking-tighter">
          ◀▶
        </span>
      </button>
      <div
        className="absolute flex items-start justify-between gap-3"
        style={{ top: padding.top, left: padding.left + 12, right: padding.right + 12 }}
      >
        {left}
        <button
          type="button"
          onClick={onClose}
          className="panel pointer-events-auto flex items-center gap-1 px-2.5 py-1.5 text-[12px] text-ink-2 hover:text-ink-1"
        >
          <Icon name="close" size={14} /> Close
        </button>
        {right}
      </div>
      <p
        className="panel absolute left-1/2 max-w-[min(640px,calc(100%-24px))] -translate-x-1/2 px-3 py-1.5 text-center text-[11px] text-ink-2"
        style={{ bottom: padding.bottom }}
      >
        {footnote}
      </p>
    </div>
  );
}
