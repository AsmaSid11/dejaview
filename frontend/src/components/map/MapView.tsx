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
  INTERACTIVE_LAYERS,
  OPACITY,
  PIN_SOURCE,
  buildBasemapStyle,
  restingOpacity,
} from "../../layers/basemapStyle";
import { type Selection, useMapStore } from "../../store/mapStore";
import type { City, Layer } from "../../types";
import { formatCameraHash, parseCameraHash } from "../../utils/hash";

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

interface StyleInputs {
  owners: Map<string, Layer>;
  archivePath: string | undefined;
  boundaryPath: string | undefined;
}

function styleFor({ owners, archivePath, boundaryPath }: StyleInputs) {
  const vis = useMapStore.getState().visibility;
  return buildBasemapStyle({
    origin: window.location.origin,
    archivePath: archivePath ?? null,
    boundaryPath: boundaryPath ?? null,
    isVisible: (sl) => {
      const owner = owners.get(sl);
      return !!owner && owner.available && (vis[owner.id] ?? owner.default_visible);
    },
  });
}

export interface MapViewProps {
  city: City;
  layers: Layer[];
  padding: { top: number; right: number; bottom: number; left: number };
  retryToken: number;
  onMap: (map: MapLibreMap | null) => void;
}

export function MapView({ city, layers, padding, retryToken, onMap }: MapViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const hideTimers = useRef(new Map<string, number>());
  const visibility = useMapStore((s) => s.visibility);

  const archivePath = useMemo(
    () => layers.find((l) => l.source?.kind === "pmtiles-vector" && l.available)?.source?.path,
    [layers],
  );
  const boundaryPath = useMemo(
    () => layers.find((l) => l.source?.kind === "geojson" && l.available)?.source?.path,
    [layers],
  );

  /** style layer id -> registry layer */
  const owners = useMemo(() => {
    const m = new Map<string, Layer>();
    for (const layer of layers) for (const sl of layer.style_layers) m.set(sl, layer);
    return m;
  }, [layers]);
  /** Latest inputs for handlers registered once at map creation. */
  const inputs = useRef<StyleInputs>({ owners, archivePath, boundaryPath });
  useLayoutEffect(() => {
    inputs.current = { owners, archivePath, boundaryPath };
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
    map
      .getCanvas()
      .setAttribute("aria-label", `Map of ${city.name}. Press Enter to inspect the centre.`);

    store().setBasemapStatus(archivePath ? "loading" : "missing");

    map.on("idle", () => {
      if (store().basemapStatus === "loading") store().setBasemapStatus("ready");
    });
    map.on("error", (ev) => {
      const message = ev.error?.message ?? "Unknown map error";
      const sourceId = (ev as unknown as { sourceId?: string }).sourceId;
      if (/glyph|fonts\//i.test(message)) return;
      if (sourceId === BASEMAP_SOURCE || /pmtiles/i.test(message)) {
        store().setBasemapStatus("error", message);
      } else {
        console.warn("[map]", message);
      }
    });

    const syncCamera = () => {
      const c = map.getCenter();
      const camera = { lat: c.lat, lon: c.lng, zoom: map.getZoom() };
      store().setCamera(camera);
      window.history.replaceState(null, "", formatCameraHash(camera));
    };
    map.on("moveend", syncCamera);
    syncCamera();

    const onHashChange = () => {
      const h = parseCameraHash(window.location.hash);
      if (h) map.jumpTo({ center: [h.lon, h.lat], zoom: h.zoom });
    };
    window.addEventListener("hashchange", onHashChange);

    const interactive = () => INTERACTIVE_LAYERS.filter((id) => map.getLayer(id));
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
      map.getCanvas().style.cursor = f ? "pointer" : "";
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
  const styleKey = `${archivePath}|${boundaryPath}|${retryToken}`;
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
    if (!map || !map.isStyleLoaded()) return;
    const duration = fadeMs();
    for (const [styleLayer, owner] of owners) {
      if (!map.getLayer(styleLayer) || !OPACITY[styleLayer]) continue;
      const visible = owner.available && (visibility[owner.id] ?? owner.default_visible);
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
  }, [visibility, owners]);

  // Mirror the selection onto feature-state and the pin source.
  useEffect(() => {
    let previous: FeatureRef | null = null;
    const apply = (selection: Selection | null) => {
      const map = mapRef.current;
      if (!map || !map.isStyleLoaded()) return;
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
        map.setFeatureState(previous, { selected: true });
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
    apply(useMapStore.getState().selection);
    return useMapStore.subscribe((state, prev) => {
      if (state.selection !== prev.selection) apply(state.selection);
    });
  }, []);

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
