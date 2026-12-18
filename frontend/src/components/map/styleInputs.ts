import { AMBER, CYAN, buildBasemapStyle } from "../../layers/basemapStyle";
import { useMapStore } from "../../store/mapStore";
import type { Layer } from "../../types";

export const LAKE_LAYER_ID = "lake-observed-extent";
export const JRC_LAYER_ID = "jrc-occurrence";

export interface StyleInputs {
  owners: Map<string, Layer>;
  archivePath: string | undefined;
  boundaryPath: string | undefined;
  lakeEpochsPath: string | undefined;
  jrcPath: string | undefined;
  /** Observed-extent epoch ids, oldest first. */
  epochIds: string[];
}

/** Latest epoch reads as present-day cyan, earlier ones as historical amber. */
export function epochColor(epochIds: string[], epoch: string | null): string {
  return epoch !== null && epoch === epochIds[epochIds.length - 1] ? CYAN : AMBER;
}

export function sourcePaths(layers: Layer[]) {
  const path = (pred: (l: Layer) => boolean) =>
    layers.find((l) => l.available && pred(l))?.source?.path;
  return {
    archivePath: path((l) => l.group === "basemap" && l.source?.kind === "pmtiles-vector"),
    boundaryPath: path((l) => l.group === "basemap" && l.source?.kind === "geojson"),
    lakeEpochsPath: path((l) => l.id === LAKE_LAYER_ID),
    jrcPath: path((l) => l.id === JRC_LAYER_ID),
  };
}

/** Full style for the current store state. ``fillEpoch`` overrides the compare side. */
export function styleFor(inputs: StyleInputs, fillEpoch?: string | null) {
  const { visibility, ghostEpoch, compare } = useMapStore.getState();
  const fill = fillEpoch !== undefined ? fillEpoch : compare.active ? compare.left : null;
  return buildBasemapStyle({
    origin: window.location.origin,
    archivePath: inputs.archivePath ?? null,
    boundaryPath: inputs.boundaryPath ?? null,
    isVisible: (sl) => {
      const owner = inputs.owners.get(sl);
      return !!owner && owner.available && (visibility[owner.id] ?? owner.default_visible);
    },
    overlays: {
      lakeEpochsPath: inputs.lakeEpochsPath ?? null,
      jrcPath: inputs.jrcPath ?? null,
      ghostEpoch,
      fillEpoch: fill,
      fillColor: epochColor(inputs.epochIds, fill),
    },
  });
}
