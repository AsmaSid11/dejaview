import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "framer-motion";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Navigate, useLocation } from "react-router";
import {
  CITY_ID,
  useCity,
  useDifference,
  useLakes,
  useLayers,
  useTimeline,
} from "../../hooks/queries";
import { useBreakpoint } from "../../hooks/useBreakpoint";
import { moduleForPath } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { ChangeMapNote } from "../change/ChangeMapNote";
import { useChangeReport } from "../change/useChangeReport";
import { CompareOverlay } from "../lakes/CompareOverlay";
import type { OutlineSpec } from "../map/areaOutlines";
import { MapContext } from "../map/mapContext";
import { ApiUnreachable, MapStatusOverlay } from "../map/MapStatusOverlay";
import { MapView } from "../map/MapView";
import type { DifferenceSpec, RasterSpec } from "../map/rasterLayers";
import { TimelineCompare } from "../timeline/TimelineCompare";
import { canDifference, RASTER_OPACITY } from "../timeline/timelineUtils";
import { DockContent } from "../panels/DockContent";
import { LocationCard } from "../panels/LocationCard";
import { BottomBar } from "./BottomBar";
import { LeftDock } from "./LeftDock";
import { RightDock } from "./RightDock";
import { Sheet } from "./Sheet";
import { ModuleNav, TopBar } from "./TopBar";

const TOPBAR = 52;
const BOTTOMBAR = 88;
const INSET = 12;
const RAIL = 44;
const DOCK_LEFT = 328;
const DOCK_RIGHT = 360;

export function AppShell() {
  const { pathname } = useLocation();
  const module = moduleForPath(pathname);
  const breakpoint = useBreakpoint();
  const desktop = breakpoint === "desktop";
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
  const shownEpochId = tl.compare === "off" ? tl.epochId : tl.compare === "swipe" ? tl.left : null;
  const shownTile = series?.epochs.find((e) => e.id === shownEpochId)?.tile_url ?? null;
  const raster = useMemo<RasterSpec | null>(
    () =>
      series && shownTile
        ? {
            path: shownTile,
            opacity: RASTER_OPACITY[series.id] ?? 0.9,
            attribution: series.provenance.attribution,
          }
        : null,
    [series, shownTile],
  );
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
  const hasWards = (report?.areas.length ?? 0) > 0;
  const outlines = useMemo<OutlineSpec | null>(
    () =>
      hasWards
        ? {
            url: `${window.location.origin}/api/cities/${CITY_ID}/changes/wards.geojson`,
            selectedId: changeState.areaId,
          }
        : null,
    [hasWards, changeState.areaId],
  );
  const ghostEpoch = useMapStore((s) => s.ghostEpoch);
  const setGhostEpoch = useMapStore((s) => s.setGhostEpoch);

  useEffect(() => {
    if (ghostEpoch === null && epochIds.length > 1) setGhostEpoch(epochIds[0]!);
  }, [ghostEpoch, epochIds, setGhostEpoch]);
  const [map, setMap] = useState<MapLibreMap | null>(null);
  const [retryToken, setRetryToken] = useState(0);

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
      if (state.sheet !== "none" && state.sheet !== "inspect") state.setSheet("none");
      else if (state.selection) state.select(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const padding = useMemo(() => {
    const top = TOPBAR + INSET * 2;
    const bottom = BOTTOMBAR + INSET * 2;
    if (!desktop) return { top, bottom, left: 0, right: 0 };
    return {
      top,
      bottom,
      left: INSET + RAIL + (leftOpen ? 8 + DOCK_LEFT : 0) + INSET,
      right: selection ? DOCK_RIGHT + INSET * 2 : 0,
    };
  }, [desktop, leftOpen, selection]);

  const context = useMemo(() => ({ map, retry: () => setRetryToken((t) => t + 1) }), [map]);

  if (!module) return <Navigate to="/" replace />;

  const apiError = city.isError || layers.isError;
  const ready = city.data && layers.data;

  const shellStyle = {
    "--ctrl-right": desktop && selection ? `${DOCK_RIGHT + INSET}px` : "0px",
  } as CSSProperties;

  return (
    <MapContext.Provider value={context}>
      <div className="fixed inset-0 overflow-hidden bg-bg-0" style={shellStyle}>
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
            onMap={setMap}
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
        {apiError ? (
          <ApiUnreachable
            message={(city.error ?? layers.error)?.message}
            onRetry={() => queryClient.refetchQueries()}
          />
        ) : (
          ready && <MapStatusOverlay onRetry={context.retry} />
        )}

        <TopBar breakpoint={breakpoint} module={module} />
        {desktop && <LeftDock module={module} />}
        {desktop && <RightDock module={module} />}
        <BottomBar compact={breakpoint === "phone"} moduleId={module.id} />

        {!desktop && (
          <AnimatePresence>
            {sheet === "layers" && breakpoint === "tablet" && (
              <motion.aside
                key="drawer"
                aria-label="Layers and legend"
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
                <DockContent module={module} section="both" />
              </motion.aside>
            )}
            {sheet === "layers" && breakpoint === "phone" && (
              <Sheet key="layers" label="Layers and legend" onClose={() => setSheet("none")}>
                <DockContent module={module} section="both" />
              </Sheet>
            )}
            {sheet === "modules" && (
              <Sheet key="modules" label="Modules" onClose={() => setSheet("none")}>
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
                <LocationCard
                  selection={selection}
                  layers={layers.data ?? []}
                  moduleId={module.id}
                />
              </Sheet>
            )}
          </AnimatePresence>
        )}
      </div>
    </MapContext.Provider>
  );
}
