import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import type { FeatureCollection, Geometry } from "geojson";
import type { Map as MapLibreMap } from "maplibre-gl";
import { lazy, Suspense, useEffect, useMemo, useState, type CSSProperties } from "react";
import { Navigate, useLocation } from "react-router";
import {
  CITY_ID,
  useCity,
  useDensity,
  useDifference,
  useLakes,
  useLayers,
  useStory,
  useTimeline,
  useUrbanHeat,
} from "../../hooks/queries";
import { prefersReducedMotion, useBreakpoint } from "../../hooks/useBreakpoint";
import { moduleForPath } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { ChangeMapNote } from "../change/ChangeMapNote";
import { useChangeReport } from "../change/useChangeReport";
import type { OutlineSpec } from "../map/areaOutlines";
import { MapContext } from "../map/mapContext";
import { ApiUnreachable, MapStatusOverlay } from "../map/MapStatusOverlay";
import type { MobilitySpec } from "../map/mobilityLayers";
import type { DifferenceSpec, RasterSpec } from "../map/rasterLayers";
import type { ScenarioSpec } from "../map/scenarioLayers";
import { ScenarioMapNote } from "../scenarios/ScenarioMapNote";
import { useScenario } from "../scenarios/useScenario";
import { ToolMapNote } from "../systems/ToolMapNote";
import { useMobility } from "../systems/useMobility";
import { canDifference, RASTER_OPACITY } from "../timeline/timelineUtils";
import { GrowthCard } from "../timeline/GrowthCard";
import { filmEpochs, orderedSeries } from "../timeline/growth";
import { DockContent } from "../panels/DockContent";
import { LocationCard } from "../panels/LocationCard";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { Icon } from "../ui/Icon";
import { BottomBar } from "./BottomBar";
import { LeftDock } from "./LeftDock";
import { RightDock } from "./RightDock";
import { Sheet } from "./Sheet";
import { ModuleNav, TopBar } from "./TopBar";

// MapLibre is most of the download. Fetching starts at once, and the panels do not wait.
const mapView = import("../map/MapView");
const MapView = lazy(() => mapView.then((m) => ({ default: m.MapView })));
const CompareOverlay = lazy(() =>
  import("../lakes/CompareOverlay").then((m) => ({ default: m.CompareOverlay })),
);
const TimelineCompare = lazy(() =>
  import("../timeline/TimelineCompare").then((m) => ({ default: m.TimelineCompare })),
);

const TOPBAR = 52;
const PLAYER = 132;
const PLAYER_COMPACT = 128;
const OPEN_BUTTON = 76;
const INSET = 12;
const DOCK_LEFT = 328;
const DOCK_RIGHT = 360;

export function AppShell() {
  const { pathname } = useLocation();
  const module = moduleForPath(pathname);
  const breakpoint = useBreakpoint();
  const desktop = breakpoint === "desktop";
  const player = breakpoint === "phone" ? PLAYER_COMPACT : PLAYER;
  const queryClient = useQueryClient();
  const city = useCity();
  const layers = useLayers();
  const lakes = useLakes();
  const epochs = useMemo(() => lakes.data?.epochs ?? [], [lakes.data]);
  const epochIds = useMemo(() => epochs.map((e) => e.id), [epochs]);
  const compareActive = useMapStore((s) => s.compare.active);
  const timeline = useTimeline();
  const tl = useMapStore((s) => s.timeline);
  const timeMachine = module?.id === "time-machine";
  const series = timeMachine
    ? timeline.data?.series.find((s) => s.id === tl.seriesId && s.available)
    : undefined;
  // The first visit opens on the growth film. It plays once, and pauses like any video.
  const setTimeline = useMapStore((s) => s.setTimeline);
  useEffect(() => {
    if (!timeMachine || !timeline.data || useMapStore.getState().timeline.started) return;
    const first = orderedSeries(timeline.data.series)[0];
    const film = filmEpochs(first);
    const still = prefersReducedMotion() || film.length < 2;
    setTimeline({
      started: true,
      seriesId: first?.id ?? null,
      epochId: (still ? film.at(-1) : film[0])?.id ?? null,
      playing: !still,
    });
  }, [timeMachine, timeline.data, setTimeline]);
  // Player, or on small screens the button that opens the panel.
  const bottomBar = timeMachine ? player : desktop ? 0 : OPEN_BUTTON;
  const shownEpochId = tl.compare === "off" ? tl.epochId : tl.compare === "swipe" ? tl.left : null;
  const shownTile = series?.epochs.find((e) => e.id === shownEpochId)?.tile_url ?? null;
  const storyState = useMapStore((s) => s.story);
  const storiesModule = module?.id === "stories";
  const story = useStory(storiesModule ? storyState.id : null).data;
  const chapter = story
    ? (story.chapters.find((c) => c.id === storyState.chapterId) ?? story.chapters[0])
    : undefined;
  const chapterRaster = chapter?.raster ?? null;
  const raster = useMemo<RasterSpec | null>(() => {
    if (series && shownTile)
      return {
        path: shownTile,
        opacity: RASTER_OPACITY[series.id] ?? 0.9,
        attribution: series.provenance.attribution,
      };
    if (chapterRaster)
      return {
        path: chapterRaster.tile_url,
        opacity: RASTER_OPACITY[chapterRaster.series_id] ?? 0.9,
        attribution: chapterRaster.attribution,
      };
    return null;
  }, [series, shownTile, chapterRaster]);
  const differenceQuery = useDifference(
    series && tl.compare === "difference" && canDifference(series) ? series.id : null,
    tl.left,
    tl.right,
  );
  const differenceData = tl.compare === "difference" ? differenceQuery.data : undefined;
  const changeState = useMapStore((s) => s.change);
  const changeView = module?.id === "disappeared" && changeState.view === "areas";
  const changeReport = useChangeReport(changeView).report.data;
  const report = changeView ? changeReport : undefined;
  const changeOverlay = report && changeState.overlay ? report : undefined;
  const difference = useMemo<DifferenceSpec | null>(() => {
    if (differenceData)
      return {
        url: `${window.location.origin}${differenceData.image_url}`,
        coordinates: differenceData.coordinates as DifferenceSpec["coordinates"],
      };
    if (changeOverlay)
      return {
        url: `${window.location.origin}${changeOverlay.overlay_url}`,
        coordinates: changeOverlay.overlay_coordinates as DifferenceSpec["coordinates"],
      };
    return null;
  }, [differenceData, changeOverlay]);
  const systems = useMapStore((s) => s.systems);
  const setSystems = useMapStore((s) => s.setSystems);
  const invisibleCity = module?.id === "invisible-city";
  const heat = useUrbanHeat(invisibleCity && systems.tab === "heat").data;
  const density = useDensity(invisibleCity && systems.tab === "density").data;
  const systemsWards =
    invisibleCity &&
    ((systems.tab === "heat" && (heat?.wards?.length ?? 0) > 0) ||
      (systems.tab === "density" && (density?.wards?.length ?? 0) > 0));
  const storyWard = chapter?.outline_area_id ?? null;
  const hasWards = (report?.areas.length ?? 0) > 0 || systemsWards || storyWard !== null;
  const selectedWard = storyWard ?? (systemsWards ? systems.wardId : changeState.areaId);
  const outlines = useMemo<OutlineSpec | null>(
    () =>
      hasWards
        ? {
            url: `${window.location.origin}/api/cities/${CITY_ID}/changes/wards.geojson`,
            selectedId: selectedWard,
          }
        : null,
    [hasWards, selectedWard],
  );
  const mobilityQuery = useMobility(invisibleCity && systems.tab === "mobility");
  const routeGeometry = mobilityQuery.route.data?.geometry;
  const reachBands = mobilityQuery.reach.data?.bands;
  const mobility = useMemo<MobilitySpec | null>(() => {
    if (mobilityQuery.tool === "none") return null;
    return {
      points: mobilityQuery.points,
      route:
        mobilityQuery.tool === "route" ? ((routeGeometry as Geometry | undefined) ?? null) : null,
      reach:
        mobilityQuery.tool === "reach"
          ? (reachBands ?? []).map((b) => ({
              minutes: b.minutes,
              geometry: (b.geometry as Geometry | null) ?? null,
            }))
          : [],
    };
  }, [mobilityQuery.tool, mobilityQuery.points, routeGeometry, reachBands]);

  useEffect(() => {
    if (!invisibleCity && useMapStore.getState().systems.tool !== "none")
      setSystems({ tool: "none", points: [] });
  }, [invisibleCity, setSystems]);
  const scenarios = module?.id === "scenarios";
  const scenarioRun = useScenario(scenarios);
  const scenarioResult = scenarioRun.query.data;
  const scenario = useMemo<ScenarioSpec | null>(
    () =>
      scenarios
        ? {
            points: scenarioRun.points,
            features: (scenarioResult?.features as FeatureCollection | undefined) ?? null,
          }
        : null,
    [scenarios, scenarioRun.points, scenarioResult],
  );
  const setScenario = useMapStore((s) => s.setScenario);
  useEffect(() => {
    if (!scenarios && useMapStore.getState().scenario.points.length > 0)
      setScenario({ points: [] });
  }, [scenarios, setScenario]);
  const setStory = useMapStore((s) => s.setStory);
  useEffect(() => {
    if (!storiesModule) setStory({ id: null, chapterId: null });
  }, [storiesModule, setStory]);
  const ghostEpoch = useMapStore((s) => s.ghostEpoch);
  const setGhostEpoch = useMapStore((s) => s.setGhostEpoch);

  useEffect(() => {
    if (ghostEpoch === null && epochIds.length > 1) setGhostEpoch(epochIds[0]!);
  }, [ghostEpoch, epochIds, setGhostEpoch]);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // Stories switch layers on and off; put them back for the other tabs.
  useEffect(() => {
    if (!storiesModule) return;
    const before = useMapStore.getState().visibility;
    return () => useMapStore.setState({ visibility: before });
  }, [storiesModule]);
  useEffect(() => {
    if (!storiesModule || !map || !layers.data) return;
    const state = useMapStore.getState();
    for (const layer of layers.data) {
      if (!layer.available || !layer.modules.includes("stories")) continue;
      state.setVisible(
        layer.id,
        chapter
          ? chapter.layers.includes(layer.id)
          : layer.default_visible && layer.group === "basemap",
      );
    }
    if (!chapter) return;
    if (chapter.ghost_epoch) state.setGhostEpoch(chapter.ghost_epoch);
    // Omit duration unless motion is reduced: MapLibre treats an explicit undefined as NaN.
    const motion = prefersReducedMotion() ? { duration: 0 } : {};
    const { bbox, center, zoom } = chapter.camera;
    if (bbox?.length === 4)
      map.fitBounds(
        [
          [bbox[0]!, bbox[1]!],
          [bbox[2]!, bbox[3]!],
        ],
        { padding: 48, maxZoom: 15, essential: true, ...motion },
      );
    else if (center?.length === 2)
      map.flyTo({
        center: [center[0]!, center[1]!],
        zoom: zoom ?? map.getZoom(),
        essential: true,
        ...motion,
      });
  }, [storiesModule, chapter, map, layers.data]);

  const selection = useMapStore((s) => s.selection);
  const select = useMapStore((s) => s.select);
  const leftOpen = useMapStore((s) => s.leftDockOpen);
  const sheet = useMapStore((s) => s.sheet);
  const setSheet = useMapStore((s) => s.setSheet);
  const initVisibility = useMapStore((s) => s.initVisibility);

  useEffect(() => {
    if (layers.data) initVisibility(layers.data);
  }, [layers.data, initVisibility]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const state = useMapStore.getState();
      if (state.systems.tool !== "none") state.setSystems({ tool: "none", points: [] });
      else if (state.scenario.points.length > 0) state.setScenario({ points: [] });
      else if (state.sheet !== "none" && state.sheet !== "inspect") state.setSheet("none");
      else if (state.selection) state.select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const label = module?.label;
  useEffect(() => {
    if (label) document.title = `${label} · DejaView`;
  }, [label]);

  const padding = useMemo(() => {
    const top = TOPBAR + INSET * 2;
    const bottom = bottomBar + INSET * 2;
    if (!desktop) return { top, bottom, left: 0, right: 0 };
    return {
      top,
      bottom,
      left: leftOpen ? DOCK_LEFT + INSET * 2 : 0,
      right: selection ? DOCK_RIGHT + INSET * 2 : 0,
    };
  }, [desktop, leftOpen, selection, bottomBar]);

  const context = useMemo(() => ({ map, retry: () => setRetryToken((t) => t + 1) }), [map]);

  if (!module) return <Navigate to="/" replace />;

  const apiError = city.isError || layers.isError;
  const ready = city.data && layers.data;

  const shellStyle = {
    "--bottombar-h": `${bottomBar}px`,
    "--ctrl-right": desktop && selection ? `${DOCK_RIGHT + INSET}px` : "0px",
  } as CSSProperties;

  return (
    <MapContext.Provider value={context}>
      <div className="fixed inset-0 overflow-hidden bg-bg-0" style={shellStyle}>
        <main aria-label="Map">
          <ErrorBoundary
            what="The map"
            className="panel absolute top-1/2 left-1/2 z-10 w-80 -translate-x-1/2 -translate-y-1/2 p-5"
          >
            <Suspense fallback={null}>
              {ready && (
                <MapView
                  city={city.data}
                  layers={layers.data}
                  epochIds={epochIds}
                  padding={padding}
                  retryToken={retryToken}
                  raster={raster}
                  difference={difference}
                  outlines={outlines}
                  moduleId={module.id}
                  mobility={mobility}
                  scenario={scenario}
                  onMap={setMap}
                />
              )}
              {ready && mobility && (
                <ToolMapNote
                  tool={mobilityQuery.tool}
                  points={mobilityQuery.points.length}
                  style={{
                    top: TOPBAR + INSET * 2,
                    left: padding.left,
                    right: padding.right,
                  }}
                />
              )}
              {ready && scenarios && (
                <ScenarioMapNote
                  simulated={!!scenarioResult}
                  style={{
                    top: TOPBAR + INSET * 2,
                    left: padding.left,
                    right: padding.right,
                  }}
                />
              )}
              {ready && changeOverlay && (
                <ChangeMapNote
                  report={changeOverlay}
                  style={{
                    top: TOPBAR + INSET * 2,
                    left: padding.left,
                    right: padding.right,
                  }}
                />
              )}
            </Suspense>
            {/* Its own boundary: loading a compare view must never hide or reset the map. */}
            <Suspense fallback={null}>
              {ready && map && compareActive && epochs.length > 1 && (
                <CompareOverlay main={map} layers={layers.data} epochs={epochs} padding={padding} />
              )}
              {ready && map && series && tl.compare === "swipe" && tl.left && tl.right && (
                <TimelineCompare
                  main={map}
                  layers={layers.data}
                  epochIds={epochIds}
                  series={series}
                  padding={padding}
                />
              )}
            </Suspense>
          </ErrorBoundary>
          {apiError ? (
            <ApiUnreachable
              message={(city.error ?? layers.error)?.message}
              onRetry={() => queryClient.refetchQueries()}
            />
          ) : (
            ready && <MapStatusOverlay onRetry={context.retry} />
          )}
        </main>

        <TopBar breakpoint={breakpoint} module={module} />
        {desktop && <LeftDock module={module} />}
        {desktop && <RightDock />}
        {timeMachine && <BottomBar compact={breakpoint === "phone"} />}
        {!desktop && timeMachine && sheet === "none" && !selection && tl.compare === "off" && (
          <div className="panel absolute top-[calc(var(--topbar-h)+var(--inset)*2)] left-[var(--inset)] z-20 max-w-[min(22rem,calc(100%-var(--inset)*2))] p-3">
            <GrowthCard compact />
            <button
              type="button"
              data-testid="open-panel"
              onClick={() => setSheet("layers")}
              className="mt-1 flex min-h-9 items-center gap-1 text-[13px] text-present pointer-coarse:min-h-11"
            >
              Compare years and see sources
              <Icon name="chevronRight" size={14} />
            </button>
          </div>
        )}
        {!desktop && !timeMachine && sheet === "none" && !selection && (
          <button
            type="button"
            data-testid="open-panel"
            onClick={() => setSheet("layers")}
            className="panel absolute right-[var(--inset)] bottom-[var(--inset)] left-[var(--inset)] z-20 mx-auto max-w-md p-4 text-left"
          >
            <span className="block text-[15px] font-semibold text-ink-1">{module.title}</span>
            <span className="mt-0.5 block text-[13px] text-present">Tap to open</span>
          </button>
        )}

        {!desktop && (
          <AnimatePresence>
            {sheet === "layers" && breakpoint === "tablet" && (
              <motion.aside
                key="drawer"
                aria-label={module.title}
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -16 }}
                transition={{ duration: 0.2 }}
                className="panel scrollbar-thin absolute left-[var(--inset)] z-40 w-[var(--dock-left-w)] overflow-y-auto overscroll-contain p-4"
                style={{
                  top: "calc(var(--topbar-h) + var(--inset) * 2)",
                  bottom: "calc(var(--bottombar-h) + var(--inset) * 2)",
                }}
              >
                <DockContent module={module} sheet />
              </motion.aside>
            )}
            {sheet === "layers" && breakpoint === "phone" && (
              <Sheet key="layers" label={module.title} onClose={() => setSheet("none")}>
                <DockContent module={module} sheet />
              </Sheet>
            )}
            {sheet === "modules" && (
              <Sheet key="modules" label="Menu" onClose={() => setSheet("none")}>
                <ModuleNav vertical onNavigate={() => setSheet("none")} />
              </Sheet>
            )}
            {sheet === "inspect" && selection && (
              <Sheet
                key="inspect"
                label="Location details"
                snaps={breakpoint === "tablet" ? [120 / window.innerHeight, 0.5] : undefined}
                onClose={() => select(null)}
              >
                <LocationCard selection={selection} />
              </Sheet>
            )}
          </AnimatePresence>
        )}
      </div>
    </MapContext.Provider>
  );
}
