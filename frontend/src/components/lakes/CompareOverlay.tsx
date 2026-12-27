import type { Map as MapLibreMap } from "maplibre-gl";
import { useMemo } from "react";
import { EPOCH_FILL_LAYER, EPOCH_LINE_LAYER } from "../../layers/basemapStyle";
import { useMapStore } from "../../store/mapStore";
import type { LakeEpoch, Layer } from "../../types";
import { SideLabel, SwipeCompare } from "../map/SwipeCompare";
import { epochColor, sourcePaths, styleFor, type StyleInputs } from "../map/styleInputs";
import { whenLayer } from "../map/whenLayer";
import { yearsOf } from "./lakeWords";

/** Swipe comparison of two observed-extent epochs. */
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
  const epochIds = useMemo(() => epochs.map((e) => e.id), [epochs]);

  const inputs = useMemo<StyleInputs>(() => {
    const owners = new Map<string, Layer>();
    for (const layer of layers) for (const sl of layer.style_layers) owners.set(sl, layer);
    return { owners, moduleId: "disappeared", ...sourcePaths(layers), epochIds };
  }, [layers, epochIds]);
  // The second map is created once; later epoch changes go through applyRight.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const style = useMemo(() => styleFor(inputs, useMapStore.getState().compare.right), [main]);

  const left = epochs.find((e) => e.id === compare.left);
  const right = epochs.find((e) => e.id === compare.right);

  return (
    <SwipeCompare
      main={main}
      style={style}
      rightKey={`${compare.right}|${epochIds.join(",")}`}
      applyRight={(second) =>
        whenLayer(second, EPOCH_FILL_LAYER, () => {
          const color = epochColor(epochIds, compare.right);
          for (const id of [EPOCH_FILL_LAYER, EPOCH_LINE_LAYER]) {
            second.setFilter(id, ["==", ["get", "epoch"], compare.right ?? ""]);
            second.setLayoutProperty(id, "visibility", compare.right ? "visible" : "none");
          }
          second.setPaintProperty(EPOCH_FILL_LAYER, "fill-color", color);
          second.setPaintProperty(EPOCH_LINE_LAYER, "line-color", color);
        })
      }
      left={
        left && (
          <SideLabel
            title={yearsOf(left)}
            detail="Water then"
            color={epochColor(epochIds, left.id)}
            align="left"
          />
        )
      }
      right={
        right && (
          <SideLabel
            title={yearsOf(right)}
            detail="Water now"
            color={epochColor(epochIds, right.id)}
            align="right"
          />
        )
      }
      leftText={left ? yearsOf(left) : ""}
      rightText={right ? yearsOf(right) : ""}
      footnote="Drag the line. Both sides show open water seen by satellite, not a legal lake boundary."
      split={compare.split}
      onSplit={(split) => setCompare({ split })}
      onClose={() => setCompare({ active: false })}
      padding={padding}
    />
  );
}
