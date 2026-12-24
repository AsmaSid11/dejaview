import { create } from "zustand";
import type { CoordFormat, Layer, Provenance, ScenarioCase } from "../types";

export interface FeatureSelection {
  kind: "feature";
  lngLat: [number, number];
  layerId: string;
  layerLabel: string;
  sourceLayer: string;
  featureId: string | number | null;
  name: string | null;
  tags: Record<string, string>;
  provenance: Provenance[];
}

export interface PointSelection {
  kind: "point";
  lngLat: [number, number];
}

export interface PlaceSelection {
  kind: "place";
  lngLat: [number, number];
  name: string;
  placeKind: string;
  osmId: string;
  provenance: Provenance[];
}

export type Selection = FeatureSelection | PointSelection | PlaceSelection;

export type SheetId = "none" | "layers" | "inspect" | "modules";
export type BasemapStatus = "loading" | "ready" | "missing" | "error";

interface MapState {
  visibility: Record<string, boolean>;
  initVisibility: (layers: Layer[]) => void;
  setVisible: (id: string, visible: boolean) => void;
  toggle: (id: string) => void;

  selection: Selection | null;
  select: (selection: Selection | null) => void;

  pointer: { lat: number; lon: number } | null;
  setPointer: (pointer: { lat: number; lon: number } | null) => void;
  camera: { lat: number; lon: number; zoom: number };
  setCamera: (camera: { lat: number; lon: number; zoom: number }) => void;

  coordFormat: CoordFormat;
  setCoordFormat: (format: CoordFormat) => void;

  leftDockOpen: boolean;
  leftSection: "layers" | "legend";
  setLeftDock: (open: boolean, section?: "layers" | "legend") => void;

  sheet: SheetId;
  setSheet: (sheet: SheetId) => void;

  basemapStatus: BasemapStatus;
  basemapError: string | null;
  setBasemapStatus: (status: BasemapStatus, error?: string | null) => void;

  /** Past observed-extent epoch drawn as the amber ghost outline. */
  ghostEpoch: string | null;
  setGhostEpoch: (epoch: string | null) => void;

  compare: CompareState;
  setCompare: (patch: Partial<CompareState>) => void;

  /** Time Machine raster series and epoch on the main map; compare uses left/right. */
  timeline: TimelineState;
  setTimeline: (patch: Partial<TimelineState>) => void;

  /** Disappeared module: lake list or city and ward change statistics. */
  change: ChangeState;
  setChange: (patch: Partial<ChangeState>) => void;

  /** Invisible City: which system, and the map tool that intercepts clicks. */
  systems: SystemsState;
  setSystems: (patch: Partial<SystemsState>) => void;
  /** Add a clicked point to the active tool; a full tool starts over from this point. */
  addToolPoint: (lngLat: [number, number]) => void;

  /** Stories: the open story and the chapter the map is showing. */
  story: StoryState;
  setStory: (patch: Partial<StoryState>) => void;

  /** Scenarios: the case being asked and its inputs. */
  scenario: ScenarioState;
  setScenario: (patch: Partial<ScenarioState>) => void;
  /** Add a clicked point; once every point is set only a single-point case takes more. */
  addScenarioPoint: (lngLat: [number, number]) => void;
}

export interface ScenarioState {
  case: ScenarioCase;
  /** In the order SCENARIO_POINTS lists them. */
  points: [number, number][];
  speedKph: number;
  lakeId: string | null;
  epochId: string | null;
  radiusM: number;
  sharePercent: number;
}

/** What each map click means, in order. */
export const SCENARIO_POINTS: Record<ScenarioCase, string[]> = {
  road_closure: ["the road to close", "the start of the trip", "the destination"],
  corridor: [
    "one end of the new road",
    "its other end",
    "the start of the trip",
    "the destination",
  ],
  lake_restoration: [],
  added_green: ["the centre of the circle"],
};

/** Whether the next map click belongs to the scenario rather than to feature selection. */
export function scenarioTakesClicks({ case: id, points }: ScenarioState): boolean {
  const needed = SCENARIO_POINTS[id].length;
  return points.length < needed || needed === 1;
}

export interface StoryState {
  id: string | null;
  chapterId: string | null;
}

export type SystemsTab = "mobility" | "heat" | "density";
export type SystemsTool = "none" | "route" | "reach";

export interface SystemsState {
  tab: SystemsTab;
  tool: SystemsTool;
  /** Route: origin then destination. Reach: the single origin. */
  points: [number, number][];
  wardId: string | null;
}

export const TOOL_POINTS: Record<SystemsTool, number> = { none: 0, route: 2, reach: 1 };

export interface ChangeState {
  view: "lakes" | "areas";
  from: string | null;
  to: string | null;
  areaId: string | null;
  overlay: boolean;
}

export interface TimelineState {
  seriesId: string | null;
  epochId: string | null;
  playing: boolean;
  compare: "off" | "swipe" | "difference";
  left: string | null;
  right: string | null;
  split: number;
}

export interface CompareState {
  active: boolean;
  left: string | null;
  right: string | null;
  /** Divider position as a fraction of the map width. */
  split: number;
}

export const useMapStore = create<MapState>((set) => ({
  visibility: {},
  initVisibility: (layers) =>
    set((state) => {
      const next = { ...state.visibility };
      for (const layer of layers) {
        if (!(layer.id in next)) next[layer.id] = layer.default_visible;
      }
      return { visibility: next };
    }),
  setVisible: (id, visible) =>
    set((state) => {
      const selection =
        !visible && state.selection?.kind === "feature" && state.selection.layerId === id
          ? null
          : state.selection;
      return { visibility: { ...state.visibility, [id]: visible }, selection };
    }),
  toggle: (id) =>
    set((state) => {
      const visible = !state.visibility[id];
      const selection =
        !visible && state.selection?.kind === "feature" && state.selection.layerId === id
          ? null
          : state.selection;
      return { visibility: { ...state.visibility, [id]: visible }, selection };
    }),

  selection: null,
  select: (selection) =>
    set((state) => ({
      selection,
      sheet: selection ? "inspect" : state.sheet === "inspect" ? "none" : state.sheet,
    })),

  pointer: null,
  setPointer: (pointer) => set({ pointer }),
  camera: { lat: 0, lon: 0, zoom: 0 },
  setCamera: (camera) => set({ camera }),

  coordFormat: "decimal",
  setCoordFormat: (coordFormat) => set({ coordFormat }),

  leftDockOpen: true,
  leftSection: "layers",
  setLeftDock: (open, section) =>
    set((state) => ({ leftDockOpen: open, leftSection: section ?? state.leftSection })),

  sheet: "none",
  setSheet: (sheet) => set({ sheet }),

  basemapStatus: "loading",
  basemapError: null,
  setBasemapStatus: (basemapStatus, basemapError = null) => set({ basemapStatus, basemapError }),

  ghostEpoch: null,
  setGhostEpoch: (ghostEpoch) => set({ ghostEpoch }),

  compare: { active: false, left: null, right: null, split: 0.5 },
  setCompare: (patch) =>
    set((state) => ({
      compare: {
        ...state.compare,
        ...patch,
        split: Math.min(0.95, Math.max(0.05, patch.split ?? state.compare.split)),
      },
    })),

  timeline: {
    seriesId: null,
    epochId: null,
    playing: false,
    compare: "off",
    left: null,
    right: null,
    split: 0.5,
  },
  setTimeline: (patch) =>
    set((state) => ({
      timeline: {
        ...state.timeline,
        ...patch,
        split: Math.min(0.95, Math.max(0.05, patch.split ?? state.timeline.split)),
      },
    })),

  change: { view: "lakes", from: null, to: null, areaId: null, overlay: true },
  setChange: (patch) => set((state) => ({ change: { ...state.change, ...patch } })),

  systems: { tab: "mobility", tool: "none", points: [], wardId: null },
  setSystems: (patch) => set((state) => ({ systems: { ...state.systems, ...patch } })),
  addToolPoint: (lngLat) =>
    set((state) => {
      const { tool, points } = state.systems;
      const max = TOOL_POINTS[tool];
      if (max === 0) return state;
      const next = points.length >= max ? [lngLat] : [...points, lngLat];
      return { systems: { ...state.systems, points: next } };
    }),

  story: { id: null, chapterId: null },
  setStory: (patch) => set((state) => ({ story: { ...state.story, ...patch } })),

  scenario: {
    case: "road_closure",
    points: [],
    speedKph: 60,
    lakeId: null,
    epochId: null,
    radiusM: 500,
    sharePercent: 50,
  },
  setScenario: (patch) => set((state) => ({ scenario: { ...state.scenario, ...patch } })),
  addScenarioPoint: (lngLat) =>
    set((state) => {
      if (!scenarioTakesClicks(state.scenario)) return state;
      const single = SCENARIO_POINTS[state.scenario.case].length === 1;
      const points = single ? [lngLat] : [...state.scenario.points, lngLat];
      return { scenario: { ...state.scenario, points } };
    }),
}));
