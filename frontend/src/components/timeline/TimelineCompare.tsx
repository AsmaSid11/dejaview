import type { Map as MapLibreMap } from "maplibre-gl";
import { useMemo } from "react";
import { PIN_LAYER } from "../../layers/basemapStyle";
import { useMapStore } from "../../store/mapStore";
import type { Layer, TimelineEpoch, TimelineSeries } from "../../types";
import { showRaster } from "../map/rasterLayers";
import { SideLabel, SwipeCompare } from "../map/SwipeCompare";
import { sourcePaths, styleFor, type StyleInputs } from "../map/styleInputs";
import { whenLayer } from "../map/whenLayer";
import { RASTER_OPACITY } from "./timelineUtils";

const methodText = (e: TimelineEpoch) => (e.method === "simulated" ? "projection" : e.method);

/** Swipe between two epochs of one raster series; the main map shows the left epoch. */
export function TimelineCompare({
  main,
  layers,
  epochIds,
  series,
  padding,
}: {
  main: MapLibreMap;
  layers: Layer[];
  epochIds: string[];
  series: TimelineSeries;
  padding: { top: number; right: number; bottom: number; left: number };
}) {
  const tl = useMapStore((s) => s.timeline);
  const setTimeline = useMapStore((s) => s.setTimeline);
  const inputs = useMemo<StyleInputs>(() => {
    const owners = new Map<string, Layer>();
    for (const layer of layers) for (const sl of layer.style_layers) owners.set(sl, layer);
    return { owners, moduleId: "time-machine", ...sourcePaths(layers), epochIds };
  }, [layers, epochIds]);
  // The second map is created once; epoch changes go through applyRight.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const style = useMemo(() => styleFor(inputs, null), [main]);

  const left = series.epochs.find((e) => e.id === tl.left);
  const right = series.epochs.find((e) => e.id === tl.right);
  const detail = (e: TimelineEpoch) =>
    `${series.label} · ${series.resolution_m} m · ${methodText(e)}`;

  return (
    <SwipeCompare
      main={main}
      style={style}
      rightKey={`${series.id}|${right?.tile_url}`}
      applyRight={(second) =>
        whenLayer(second, PIN_LAYER, () =>
          showRaster(
            second,
            right?.tile_url
              ? {
                  path: right.tile_url,
                  opacity: RASTER_OPACITY[series.id] ?? 0.9,
                  attribution: series.provenance.attribution,
                }
              : null,
            0,
          ),
        )
      }
      left={left && <SideLabel title={left.label} detail={detail(left)} align="left" />}
      right={right && <SideLabel title={right.label} detail={detail(right)} align="right" />}
      leftText={left?.label ?? ""}
      rightText={right?.label ?? ""}
      footnote={
        series.comparison === "difference"
          ? series.comparison_note
          : `Not a change comparison. ${series.comparison_note}`
      }
      split={tl.split}
      onSplit={(split) => setTimeline({ split })}
      onClose={() => setTimeline({ compare: "off" })}
      padding={padding}
    />
  );
}
