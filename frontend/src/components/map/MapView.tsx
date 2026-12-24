import maplibregl, {
  type GeoJSONSource,
  type Map as MapLibreMap,
  type MapGeoJSONFeature,
} from "maplibre-gl";
import { Protocol } from "pmtiles";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { prefersReducedMotion } from "../../hooks/useBreakpoint";
import {
  BASEMAP_SOURCE,
  EPOCH_FILL_LAYER,
  EPOCH_LINE_LAYER,
  GHOST_GLOW_LAYER,
  GHOST_GLOW_OPACITY,
  GHOST_LAYER,
  ghostFilter,
  INTERACTIVE_LAYERS,
  OPACITY,
  PIN_LAYER,
  PIN_SOURCE,
  restingOpacity,
} from "../../layers/basemapStyle";
import { type Selection, scenarioTakesClicks, useMapStore } from "../../store/mapStore";
import type { City, Layer, ModuleId } from "../../types";
import { formatCameraHash, parseCameraHash, parseInspectHash } from "../../utils/hash";
import { inspectedPoint } from "../inspect/inspectUtils";
import { type OutlineSpec, showOutlines } from "./areaOutlines";
import { type MobilitySpec, showMobility } from "./mobilityLayers";
import { type DifferenceSpec, type RasterSpec, showDifference, showRaster } from "./rasterLayers";
import { type ScenarioSpec, showScenario } from "./scenarioLayers";
import {
  LAKE_LAYER_ID,
  type StyleInputs,
  epochColor,
  layerVisible,
  sourcePaths,
  styleFor,
} from "./styleInputs";
import { whenLayer } from "./whenLayer";

let protocolRegistered = false;
function ensurePmtilesProtocol() {
  if (protocolRegistered) return;
  maplibregl.addProtocol("pmtiles", new Protocol({ metadata: true }).tile);
  protocolRegistered = true;
}

const fadeMs = () => (prefersReducedMotion() ? 0 : 200);

interface FeatureRef {
  source: string;
  sourceLayer?: string;
  id: string | number;
}

function featureRef(f: MapGeoJSONFeature): FeatureRef | null {
  if (f.id === undefined || f.id === null) return null;
  return { source: f.source, sourceLayer: f.sourceLayer, id: f.id };
}

function stringTags(props: Record<string, unknown>): Record<string, string> {
  const tags: Record<string, string> = {};
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || k === "osm_id") continue;
    tags[k] = String(v);
  }
  return tags;
}

export interface MapViewProps {
  city: City;
  layers: Layer[];
  /** Layers are drawn only in the modules that list them. */
  moduleId: ModuleId;
  /** Observed-extent epoch ids, oldest first (empty until `just lakes` has run). */
  epochIds: string[];
  padding: { top: number; right: number; bottom: number; left: number };
  retryToken: number;
  /** Time Machine raster epoch drawn on this map, if any. */
  raster: RasterSpec | null;
  difference: DifferenceSpec | null;
  /** Statistics zones (OSM wards) outlined in the change view. */
  outlines: OutlineSpec | null;
  /** Invisible City route or reach result. */
  mobility: MobilitySpec | null;
  /** Scenario points and result. */
  scenario: ScenarioSpec | null;
  onMap: (map: MapLibreMap | null) => void;
}

export function MapView({
  city,
  layers,
  moduleId,
  epochIds,
  padding,
  retryToken,
  raster,
  difference,
  outlines,
  mobility,
  scenario,
  onMap,
}: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const hideTimers = useRef(new Map<string, number>());
  const visibility = useMapStore((s) => s.visibility);
  const ghostEpoch = useMapStore((s) => s.ghostEpoch);
  const compareActive = useMapStore((s) => s.compare.active);
  const compareLeft = useMapStore((s) => s.compare.left);

  const { archivePath, boundaryPath, lakeEpochsPath, jrcPath, roadsPath, rasters } = useMemo(
    () => sourcePaths(layers),
    [layers],
  );

  /** style layer id -> registry layer */
  const owners = useMemo(() => {
    const m = new Map<string, Layer>();
    for (const layer of layers) for (const sl of layer.style_layers) m.set(sl, layer);
    return m;
  }, [layers]);
  /** Latest inputs for handlers registered once at map creation. */
  const inputs = useRef<StyleInputs>({
    owners,
    moduleId,
    archivePath,
    boundaryPath,
    lakeEpochsPath,
    jrcPath,
    roadsPath,
    rasters,
    epochIds,
  });
  useLayoutEffect(() => {
    inputs.current = {
      owners,
      moduleId,
      archivePath,
      boundaryPath,
      lakeEpochsPath,
      jrcPath,
      roadsPath,
      rasters,
      epochIds,
    };
  });

  // Create the map once per city.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    ensurePmtilesProtocol();
    const store = useMapStore.getState;
    const timers = hideTimers.current;
    const hash = parseCameraHash(window.location.hash);
    const [w, s, e, n] = [city.bbox.west, city.bbox.south, city.bbox.east, city.bbox.north];
    const options: maplibregl.MapOptions = {
      container,
      style: styleFor(inputs.current),
      center: hash ? [hash.lon, hash.lat] : [city.camera.lon, city.camera.lat],
      zoom: hash ? hash.zoom : city.camera.zoom,
      minZoom: 8,
      maxZoom: 18,
      maxBounds: [
        [w - 0.6, s - 0.6],
        [e + 0.6, n + 0.6],
      ],
      attributionControl: false,
      pitchWithRotate: false,
      fadeDuration: prefersReducedMotion() ? 0 : 300,
    };
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map(options);
    } catch (err) {
      store().setBasemapStatus(
        "error",
        `The map could not start: ${(err as Error).message}. DejaView needs WebGL 2.`,
      );
      return;
    }
    mapRef.current = map;
    if (import.meta.env.DEV)
      (window as unknown as { __dejaviewMap?: MapLibreMap }).__dejaviewMap = map;
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: false }), "bottom-right");
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
    map.once("load", () => {
      if (map.getContainer().clientWidth < 640)
        map
          .getContainer()
          .querySelector(".maplibregl-ctrl-attrib")
          ?.classList.remove("maplibregl-compact-show");
    });
    map
      .getCanvas()
      .setAttribute("aria-label", `Map of ${city.name}. Press Enter to inspect the centre.`);

    store().setBasemapStatus(archivePath ? "loading" : "missing");

    // `idle` alone is not enough: the animated ghost outline keeps the map repainting.
    const markReady = () => {
      if (store().basemapStatus === "loading") store().setBasemapStatus("ready");
    };
    map.on("idle", markReady);
    map.on("sourcedata", (ev) => {
      if (ev.sourceId === BASEMAP_SOURCE && map.isSourceLoaded(BASEMAP_SOURCE)) markReady();
    });
    map.on("error", (ev) => {
      const message = ev.error?.message ?? "Unknown map error";
      const sourceId = (ev as unknown as { sourceId?: string }).sourceId;
      if (/glyph|fonts\//i.test(message)) return;
      if (sourceId === BASEMAP_SOURCE || (sourceId === undefined && /pmtiles/i.test(message))) {
        store().setBasemapStatus("error", message);
      } else {
        console.warn("[map]", message);
      }
    });

    const inspectAt = parseInspectHash(window.location.hash);
    if (inspectAt) store().select({ kind: "point", lngLat: [inspectAt.lon, inspectAt.lat] });

    const syncCamera = () => {
      const c = map.getCenter();
      const camera = { lat: c.lat, lon: c.lng, zoom: map.getZoom() };
      store().setCamera(camera);
      window.history.replaceState(
        null,
        "",
        formatCameraHash(camera, inspectedPoint(store().selection)),
      );
    };
    map.on("moveend", syncCamera);
    syncCamera();
    const unsubscribeSelection = useMapStore.subscribe((state, prev) => {
      if (state.selection !== prev.selection) syncCamera();
    });

    const onHashChange = () => {
      const h = parseCameraHash(window.location.hash);
      if (h) map.jumpTo({ center: [h.lon, h.lat], zoom: h.zoom });
    };
    window.addEventListener("hashchange", onHashChange);

    const interactive = () => INTERACTIVE_LAYERS.filter((id) => map.getLayer(id));
    const scenarioActive = () =>
      inputs.current.moduleId === "scenarios" && scenarioTakesClicks(store().scenario);
    const toolActive = () =>
      scenarioActive() ||
      (inputs.current.moduleId === "invisible-city" && store().systems.tool !== "none");
    let hovered: FeatureRef | null = null;
    const setHover = (next: FeatureRef | null) => {
      if (hovered) map.setFeatureState(hovered, { hover: false });
      hovered = next;
      if (hovered) map.setFeatureState(hovered, { hover: true });
    };

    let frame = 0;
    map.on("mousemove", (ev) => {
      const f = map.queryRenderedFeatures(ev.point, { layers: interactive() })[0];
      const ref = f ? featureRef(f) : null;
      if (ref?.id !== hovered?.id || ref?.sourceLayer !== hovered?.sourceLayer) setHover(ref);
      map.getCanvas().style.cursor = toolActive() ? "crosshair" : f ? "pointer" : "";
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        store().setPointer({ lat: ev.lngLat.lat, lon: ev.lngLat.lng }),
      );
    });
    map.on("mouseout", () => {
      setHover(null);
      store().setPointer(null);
    });

    const selectAt = (point: maplibregl.PointLike, lngLat: maplibregl.LngLat) => {
      if (scenarioActive()) {
        store().addScenarioPoint([lngLat.lng, lngLat.lat]);
        return;
      }
      if (toolActive()) {
        store().addToolPoint([lngLat.lng, lngLat.lat]);
        return;
      }
      const f = map.queryRenderedFeatures(point, { layers: interactive() })[0];
      const owner = f ? inputs.current.owners.get(f.layer.id) : undefined;
      if (f && owner) {
        const props = f.properties as Record<string, unknown>;
        const name = (props.name_en ?? props.name ?? null) as string | null;
        store().select({
          kind: "feature",
          lngLat: [lngLat.lng, lngLat.lat],
          layerId: owner.id,
          layerLabel: owner.label,
          sourceLayer: f.sourceLayer ?? f.source,
          featureId: f.id ?? null,
          name,
          tags: stringTags(props),
          provenance: owner.provenance,
        });
      } else if (store().selection) {
        store().select(null);
      } else {
        store().select({ kind: "point", lngLat: [lngLat.lng, lngLat.lat] });
      }
    };
    map.on("click", (ev) => selectAt(ev.point, ev.lngLat));
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Enter") return;
      const { width, height } = map.getCanvas().getBoundingClientRect();
      const p = map.unproject([width / 2, height / 2]);
      selectAt(map.project(p), p);
    };
    map.getCanvas().addEventListener("keydown", onKey);

    onMap(map);
    return () => {
      cancelAnimationFrame(frame);
      unsubscribeSelection();
      window.removeEventListener("hashchange", onHashChange);
      map.getCanvas().removeEventListener("keydown", onKey);
      timers.forEach((t) => window.clearTimeout(t));
      onMap(null);
      map.remove();
      mapRef.current = null;
    };
    // Recreating the map on layer or callback identity changes would lose the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city.id]);

  // Rebuild the style when the set of built artefacts changes, or on retry.
  const rasterKey = rasters.map((r) => r.path).join(",");
  const styleKey = `${archivePath}|${boundaryPath}|${lakeEpochsPath}|${jrcPath}|${roadsPath}|${rasterKey}|${retryToken}`;
  const appliedStyleKey = useRef<string | null>(null);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (appliedStyleKey.current === null || appliedStyleKey.current === styleKey) {
      appliedStyleKey.current = styleKey;
      return;
    }
    appliedStyleKey.current = styleKey;
    useMapStore.getState().setBasemapStatus(archivePath ? "loading" : "missing");
    map.setStyle(styleFor(inputs.current));
  }, [archivePath, styleKey]);

  // Fade layers in and out instead of toggling visibility abruptly.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const duration = fadeMs();
    for (const [styleLayer, owner] of owners) {
      if (!map.getLayer(styleLayer) || !OPACITY[styleLayer]) continue;
      const visible =
        layerVisible(owner, moduleId, visibility) && !(styleLayer === GHOST_LAYER && compareActive);
      const prop = OPACITY[styleLayer].prop;
      const pending = hideTimers.current.get(styleLayer);
      if (pending) window.clearTimeout(pending);
      map.setPaintProperty(styleLayer, `${prop}-transition`, { duration, delay: 0 });
      if (visible) {
        map.setLayoutProperty(styleLayer, "visibility", "visible");
        map.setPaintProperty(styleLayer, prop, restingOpacity(styleLayer, true));
      } else {
        map.setPaintProperty(styleLayer, prop, 0);
        const timer = window.setTimeout(() => {
          if (map.getLayer(styleLayer)) map.setLayoutProperty(styleLayer, "visibility", "none");
          hideTimers.current.delete(styleLayer);
        }, duration);
        hideTimers.current.set(styleLayer, timer);
      }
    }
  }, [visibility, owners, compareActive, moduleId]);

  // Ghost outline: which past epoch, and a slowly breathing halo (static under reduced motion).
  const ghostVisible =
    !compareActive &&
    !!lakeEpochsPath &&
    layerVisible(
      layers.find((l) => l.id === LAKE_LAYER_ID),
      moduleId,
      visibility,
    );
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return whenLayer(map, GHOST_GLOW_LAYER, () => {
      for (const id of [GHOST_GLOW_LAYER, GHOST_LAYER]) map.setFilter(id, ghostFilter(ghostEpoch));
      map.setLayoutProperty(GHOST_GLOW_LAYER, "visibility", ghostVisible ? "visible" : "none");
      map.setPaintProperty(GHOST_GLOW_LAYER, "line-opacity-transition", { duration: 0, delay: 0 });
      map.setPaintProperty(GHOST_GLOW_LAYER, "line-opacity", GHOST_GLOW_OPACITY.min);
      if (!ghostVisible || prefersReducedMotion()) return;
      const { min, max } = GHOST_GLOW_OPACITY;
      let last = 0;
      let raf = 0;
      const tick = (t: number) => {
        if (t - last > 50) {
          last = t;
          const phase = (1 - Math.cos((t / 2400) * 2 * Math.PI)) / 2;
          if (map.getLayer(GHOST_GLOW_LAYER))
            map.setPaintProperty(GHOST_GLOW_LAYER, "line-opacity", min + (max - min) * phase);
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      return () => cancelAnimationFrame(raf);
    });
  }, [ghostEpoch, ghostVisible, styleKey]);

  // Time Machine raster epoch and difference overlay, re-added after a style rebuild.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return whenLayer(map, PIN_LAYER, () => showRaster(map, raster, fadeMs()));
  }, [raster, styleKey]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return whenLayer(map, PIN_LAYER, () => showDifference(map, difference));
  }, [difference, styleKey]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return whenLayer(map, PIN_LAYER, () => showOutlines(map, outlines));
  }, [outlines, styleKey]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return whenLayer(map, PIN_LAYER, () => showMobility(map, mobility));
  }, [mobility, styleKey]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return whenLayer(map, PIN_LAYER, () => showScenario(map, scenario));
  }, [scenario, styleKey]);

  // Compare mode: this map shows the left epoch as a fill.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    return whenLayer(map, EPOCH_FILL_LAYER, () => {
      const epoch = compareActive ? compareLeft : null;
      const color = epochColor(inputs.current.epochIds, epoch);
      for (const id of [EPOCH_FILL_LAYER, EPOCH_LINE_LAYER]) {
        map.setFilter(id, ["==", ["get", "epoch"], epoch ?? ""]);
        map.setLayoutProperty(id, "visibility", epoch ? "visible" : "none");
      }
      map.setPaintProperty(EPOCH_FILL_LAYER, "fill-color", color);
      map.setPaintProperty(EPOCH_LINE_LAYER, "line-color", color);
    });
  }, [compareActive, compareLeft, styleKey]);

  // Mirror the selection onto feature-state and the pin source.
  useEffect(() => {
    let previous: FeatureRef | null = null;
    const apply = (selection: Selection | null) => {
      const map = mapRef.current;
      if (!map) return;
      if (previous && map.getSource(previous.source)) {
        map.setFeatureState(previous, { selected: false });
      }
      previous = null;
      if (selection?.kind === "feature" && selection.featureId !== null) {
        previous = {
          source: BASEMAP_SOURCE,
          sourceLayer: selection.sourceLayer,
          id: selection.featureId,
        };
        if (map.getSource(BASEMAP_SOURCE)) map.setFeatureState(previous, { selected: true });
      }
      const pin = map.getSource<GeoJSONSource>(PIN_SOURCE);
      pin?.setData({
        type: "FeatureCollection",
        features:
          selection && selection.kind !== "feature"
            ? [
                {
                  type: "Feature",
                  properties: {},
                  geometry: { type: "Point", coordinates: selection.lngLat },
                },
              ]
            : [],
      });
    };
    const map = mapRef.current;
    if (!map) return;
    // A permalinked selection is made before the style exists; draw it once the pin layer does.
    return whenLayer(map, PIN_LAYER, () => {
      apply(useMapStore.getState().selection);
      return useMapStore.subscribe((state, prev) => {
        if (state.selection !== prev.selection) apply(state.selection);
      });
    });
  }, [styleKey]);

  // Keep the visual centre clear of the docks.
  const { top, right, bottom, left } = padding;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => map.easeTo({ padding: { top, right, bottom, left }, duration: fadeMs() });
    // Easing now would cancel a fly-to in progress (e.g. from search); pad once it lands.
    if (map.isMoving()) {
      map.once("moveend", apply);
      return () => {
        map.off("moveend", apply);
      };
    }
    apply();
  }, [top, right, bottom, left]);

  // maplibre-gl.css sets `position: relative` on the container, so it fills a positioned parent.
  return (
    <div className="absolute inset-0">
      <div ref={containerRef} className="h-full w-full" data-testid="map" />
    </div>
  );
}
