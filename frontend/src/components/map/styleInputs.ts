import { AMBER, CYAN, type RasterOverlay, buildBasemapStyle } from "../../layers/basemapStyle";
import { useMapStore } from "../../store/mapStore";
import type { Layer, ModuleId } from "../../types";

export const LAKE_LAYER_ID = "lake-observed-extent";
export const JRC_LAYER_ID = "jrc-occurrence";
/** Every road-network layer reads the one tile archive this recipe writes. */
export const ROAD_GRAPH_RECIPE = "graph";

export interface StyleInputs {
  owners: Map<string, Layer>;
  moduleId: ModuleId;
  archivePath: string | undefined;
  boundaryPath: string | undefined;
  lakeEpochsPath: string | undefined;
  jrcPath: string | undefined;
  roadsPath: string | undefined;
  rasters: RasterOverlay[];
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
    roadsPath: path((l) => l.source?.build_recipe === ROAD_GRAPH_RECIPE),
    rasters: rasterOverlays(layers),
  };
}

export function rasterOverlays(layers: Layer[]): RasterOverlay[] {
  return layers
    .filter((l) => l.available && l.source?.kind === "pmtiles-raster" && l.style_layers[0])
    .map((l) => ({
      styleLayer: l.style_layers[0]!,
      path: l.source!.path,
      attribution: [...new Set(l.provenance.map((p) => p.attribution))].join("; "),
    }));
}

/** A layer is drawn only in the modules that list it, and only when switched on. */
export function layerVisible(
  owner: Layer | undefined,
  moduleId: ModuleId,
  visibility: Record<string, boolean>,
): boolean {
  return (
    !!owner &&
    owner.available &&
    owner.modules.includes(moduleId) &&
    (visibility[owner.id] ?? owner.default_visible)
  );
}

/** Full style for the current store state. ``fillEpoch`` overrides the compare side. */
export function styleFor(inputs: StyleInputs, fillEpoch?: string | null) {
  const { visibility, ghostEpoch, compare } = useMapStore.getState();
  const fill = fillEpoch !== undefined ? fillEpoch : compare.active ? compare.left : null;
  return buildBasemapStyle({
    origin: window.location.origin,
    archivePath: inputs.archivePath ?? null,
    boundaryPath: inputs.boundaryPath ?? null,
    isVisible: (sl) => layerVisible(inputs.owners.get(sl), inputs.moduleId, visibility),
    overlays: {
      lakeEpochsPath: inputs.lakeEpochsPath ?? null,
      jrcPath: inputs.jrcPath ?? null,
      roadsPath: inputs.roadsPath ?? null,
      rasters: inputs.rasters,
      ghostEpoch,
      fillEpoch: fill,
      fillColor: epochColor(inputs.epochIds, fill),
    },
  });
}
