import maplibregl, { type Map as MapLibreMap } from "maplibre-gl";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { EPOCH_FILL_LAYER, EPOCH_LINE_LAYER } from "../../layers/basemapStyle";
import { useMapStore } from "../../store/mapStore";
import type { LakeEpoch, Layer } from "../../types";
import { Icon } from "../ui/Icon";
import { epochColor, sourcePaths, styleFor, type StyleInputs } from "../map/styleInputs";
import { whenLayer } from "../map/whenLayer";
import { epochSpan, platformText } from "./lakeUtils";

const STEP = 0.02;

function SideLabel({
  epoch,
  color,
  align,
}: {
  epoch: LakeEpoch;
  color: string;
  align: "left" | "right";
}) {
  return (
    <div
      className={`panel pointer-events-auto max-w-[45%] px-3 py-2 text-[12px] ${align === "right" ? "text-right" : ""}`}
    >
      <p className="flex items-center gap-1.5 font-medium text-ink-1">
        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} aria-hidden />
        {epoch.label} observed water
      </p>
      <p className="text-ink-3">
        {epochSpan(epoch)} · {platformText(epoch)} · {epoch.scene_count} scenes · 30 m
      </p>
    </div>
  );
}

/** Swipe comparison of two observed-extent epochs. The second map mirrors the main camera
 *  and is clipped to the right of the divider; the main map stays interactive underneath. */
export function CompareOverlay({
  main,
  layers,
  epochs,
  padding,
}: {
  main: MapLibreMap;
  layers: Layer[];
  epochs: LakeEpoch[];
  padding: { top: number; right: number; bottom: number; left: number };
}) {
  const compare = useMapStore((s) => s.compare);
  const setCompare = useMapStore((s) => s.setCompare);
  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const secondRef = useRef<MapLibreMap | null>(null);
  const epochIds = useMemo(() => epochs.map((e) => e.id), [epochs]);

  const inputs = useMemo<StyleInputs>(() => {
    const owners = new Map<string, Layer>();
    for (const layer of layers) for (const sl of layer.style_layers) owners.set(sl, layer);
    return { owners, ...sourcePaths(layers), epochIds };
  }, [layers, epochIds]);
  const inputsRef = useRef(inputs);
  useLayoutEffect(() => {
    inputsRef.current = inputs;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const second = new maplibregl.Map({
      container,
      style: styleFor(inputsRef.current, useMapStore.getState().compare.right),
      center: main.getCenter(),
      zoom: main.getZoom(),
      bearing: main.getBearing(),
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
    });
    secondRef.current = second;
    const sync = () =>
      second.jumpTo({
        center: main.getCenter(),
        zoom: main.getZoom(),
        bearing: main.getBearing(),
        pitch: main.getPitch(),
        padding: main.getPadding(),
      });
    sync();
    main.on("move", sync);
    return () => {
      main.off("move", sync);
      second.remove();
      secondRef.current = null;
    };
  }, [main]);

  useEffect(() => {
    const second = secondRef.current;
    if (!second) return;
    return whenLayer(second, EPOCH_FILL_LAYER, () => {
      const color = epochColor(epochIds, compare.right);
      for (const id of [EPOCH_FILL_LAYER, EPOCH_LINE_LAYER]) {
        second.setFilter(id, ["==", ["get", "epoch"], compare.right ?? ""]);
        second.setLayoutProperty(id, "visibility", compare.right ? "visible" : "none");
      }
      second.setPaintProperty(EPOCH_FILL_LAYER, "fill-color", color);
      second.setPaintProperty(EPOCH_LINE_LAYER, "line-color", color);
    });
  }, [compare.right, epochIds]);

  const drag = (e: PointerEvent<HTMLButtonElement>) => {
    const root = rootRef.current;
    if (!root || !(e.buttons & 1)) return;
    const rect = root.getBoundingClientRect();
    setCompare({ split: (e.clientX - rect.left) / rect.width });
  };
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowLeft") setCompare({ split: compare.split - STEP });
    else if (e.key === "ArrowRight") setCompare({ split: compare.split + STEP });
    else if (e.key === "Escape") setCompare({ active: false });
    else return;
    e.preventDefault();
  };

  const left = epochs.find((e) => e.id === compare.left);
  const right = epochs.find((e) => e.id === compare.right);
  const pct = `${compare.split * 100}%`;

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
        aria-valuenow={Math.round(compare.split * 100)}
        aria-valuetext={`${left?.label ?? ""} on the left, ${right?.label ?? ""} on the right`}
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
        {left && <SideLabel epoch={left} color={epochColor(epochIds, left.id)} align="left" />}
        <button
          type="button"
          onClick={() => setCompare({ active: false })}
          className="panel pointer-events-auto flex items-center gap-1 px-2.5 py-1.5 text-[12px] text-ink-2 hover:text-ink-1"
        >
          <Icon name="close" size={14} /> Close
        </button>
        {right && <SideLabel epoch={right} color={epochColor(epochIds, right.id)} align="right" />}
      </div>
      <p
        className="panel absolute left-1/2 -translate-x-1/2 px-3 py-1.5 text-[11px] text-ink-2"
        style={{ bottom: padding.bottom }}
      >
        Same sensor family, same October–December window, same 30 m grid. Observed extent, not Full
        Tank Level.
      </p>
    </div>
  );
}
