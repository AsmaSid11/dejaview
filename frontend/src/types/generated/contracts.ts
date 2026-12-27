/* Generated from backend/app/schemas via `just schemas`. Do not edit by hand. */

/**
 * Generated from backend/app/schemas. Do not edit by hand.
 */
export interface DejaViewContracts {
  AddedGreenRequest?: AddedGreenRequest;
  AreaChange?: AreaChange;
  BBox?: BBox;
  BuiltUpChange?: BuiltUpChange;
  Camera?: Camera;
  ChangeClass?: ChangeClass;
  ChangeEpoch?: ChangeEpoch;
  ChangeReport?: ChangeReport;
  City?: City;
  CityList?: CityList;
  ClassChange?: ClassChange;
  Confidence?: Confidence;
  ConfidenceFactors?: ConfidenceFactors;
  CorridorRequest?: CorridorRequest;
  DatasetEntry?: DatasetEntry;
  DatasetList?: DatasetList;
  DatasetManifest?: DatasetManifest;
  DateRange?: DateRange;
  DensityReport?: DensityReport;
  Epoch?: Epoch;
  ErrorBody?: ErrorBody;
  ErrorDetail?: ErrorDetail;
  Gazetteer?: Gazetteer;
  GazetteerEntry?: GazetteerEntry;
  HealthResponse?: HealthResponse;
  HeatScene?: HeatScene;
  HistoricalImagery?: HistoricalImagery;
  InspectLocation?: InspectLocation;
  InspectResponse?: InspectResponse;
  LakeAutopsy?: LakeAutopsy;
  LakeComparison?: LakeComparison;
  LakeEpoch?: LakeEpoch;
  LakeEpochArea?: LakeEpochArea;
  LakeList?: LakeList;
  LakeRestorationRequest?: LakeRestorationRequest;
  LakeSummary?: LakeSummary;
  LandCoverSample?: LandCoverSample;
  Layer?: Layer;
  LayerConfig?: LayerConfig;
  LayerList?: LayerList;
  LayerSource?: LayerSource;
  LegendItem?: LegendItem;
  LonLat?: LonLat;
  NearbyFeature?: NearbyFeature;
  NetworkSummary?: NetworkSummary;
  ObservedChange?: ObservedChange;
  PageMeta?: PageMeta;
  Provenance?: Provenance;
  ReachBand?: ReachBand;
  ReachResult?: ReachResult;
  RestorableEpoch?: RestorableEpoch;
  RestorableLake?: RestorableLake;
  RoadClosureRequest?: RoadClosureRequest;
  RouteResult?: RouteResult;
  ScenarioCatalog?: ScenarioCatalog;
  ScenarioDefinition?: ScenarioDefinition;
  ScenarioFigure?: ScenarioFigure;
  ScenarioInput?: ScenarioInput;
  ScenarioResult?: ScenarioResult;
  SnappedPoint?: SnappedPoint;
  SpeedClass?: SpeedClass;
  Story?: Story;
  StoryCamera?: StoryCamera;
  StoryChapter?: StoryChapter;
  StoryList?: StoryList;
  StoryRaster?: StoryRaster;
  StoryReference?: StoryReference;
  StorySentence?: StorySentence;
  StorySummary?: StorySummary;
  Timeline?: Timeline;
  TimelineDifference?: TimelineDifference;
  TimelineEpoch?: TimelineEpoch;
  TimelineEpochConfig?: TimelineEpochConfig;
  TimelineSeries?: TimelineSeries;
  TimelineSeriesConfig?: TimelineSeriesConfig;
  UnavailableBoundary?: UnavailableBoundary;
  UrbanHeatReport?: UrbanHeatReport;
  WardDensity?: WardDensity;
  WardFigure?: WardFigure;
  WardHeat?: WardHeat;
  WaterBoundary?: WaterBoundary;
}
/**
 * Put tree cover on a share of the open ground inside a circle.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "AddedGreenRequest".
 */
export interface AddedGreenRequest {
  case: "added_green";
  center: LonLat;
  city_id: string;
  radius_m: number;
  share_percent: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LonLat".
 */
export interface LonLat {
  lat: number;
  lon: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "AreaChange".
 */
export interface AreaChange {
  /**
   * Pixel-centre area of the zone on the 30 m grid
   */
  area_m2: number;
  /**
   * [west, south, east, north] in degrees, for the map camera
   */
  bbox?: number[] | null;
  built_up?: BuiltUpChange | null;
  classes?: ClassChange[];
  /**
   * For this area's figures; absent when they are withheld
   */
  confidence?: Confidence | null;
  id: string;
  kind: "city" | "ward";
  mean_ndvi_after?: number | null;
  mean_ndvi_before?: number | null;
  name: string;
  note?: string | null;
  observed_fraction: number;
  reportable: boolean;
  /**
   * 3x3 Landsat classes, rows earlier, columns later; like-for-like pairs only
   */
  transitions_m2?: number[][] | null;
}
/**
 * GHSL modelled built-up surface on the 100 m EPSG:32644 grid (sum-preserving).
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "BuiltUpChange".
 */
export interface BuiltUpChange {
  from_m2: number;
  from_note: string | null;
  from_year: number;
  to_m2: number;
  to_note: string | null;
  to_year: number;
  /**
   * 3x3 cell areas by built-up share: rows earlier, columns later
   */
  transitions_m2: number[][];
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ClassChange".
 */
export interface ClassChange {
  after_m2: number;
  before_m2: number;
  class_id: "water" | "green" | "other" | "open" | "partly_built" | "mostly_built";
  /**
   * Became this class
   */
  gained_m2: number;
  /**
   * Stopped being this class
   */
  lost_m2: number;
}
/**
 * Confidence in one finding. Never a score for a whole location.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "Confidence".
 */
export interface Confidence {
  /**
   * Null when the finding is unavailable, or is a scenario: neither is scored
   */
  factors?: ConfidenceFactors | null;
  level: "high" | "medium" | "low" | "unavailable";
  reason: string;
}
/**
 * Each factor is scored 0, 1 or 2. The About page has the rubric.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ConfidenceFactors".
 */
export interface ConfidenceFactors {
  observation_count: number;
  observation_quality: number;
  source_agreement: number;
  source_quality: number;
  spatial_resolution: number;
  temporal_coverage: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "BBox".
 */
export interface BBox {
  east: number;
  north: number;
  south: number;
  west: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "Camera".
 */
export interface Camera {
  bearing?: number;
  lat: number;
  lon: number;
  pitch?: number;
  zoom: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ChangeClass".
 */
export interface ChangeClass {
  color: string;
  definition: string;
  id: "water" | "green" | "other" | "open" | "partly_built" | "mostly_built";
  label: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ChangeEpoch".
 */
export interface ChangeEpoch {
  date_range: DateRange;
  id: string;
  label: string;
  median_day_of_year: number;
  platforms: string[];
  scene_count: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "DateRange".
 */
export interface DateRange {
  end: string;
  start: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ChangeReport".
 */
export interface ChangeReport {
  areas: AreaChange[];
  areas_unavailable_reason?: string | null;
  built_classes: ChangeClass[];
  caveats: string[];
  city: AreaChange;
  city_id: string;
  classes: ChangeClass[];
  /**
   * Landsat classes whose change is reported for this pair
   */
  compared_classes: ("water" | "green" | "other" | "open" | "partly_built" | "mostly_built")[];
  /**
   * Why vegetation is not compared for this pair
   */
  comparison_note?: string | null;
  confidence: Confidence;
  /**
   * All epochs that can be paired
   */
  epochs: ChangeEpoch[];
  from_epoch: ChangeEpoch;
  green_ndvi_threshold: number;
  method: "observed" | "derived" | "simulated";
  overlay_coordinates: number[][];
  overlay_legend: LegendItem[];
  overlay_url: string;
  pixel_size_m: number;
  provenance: Provenance[];
  same_instrument: boolean;
  same_season: boolean;
  to_epoch: ChangeEpoch;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LegendItem".
 */
export interface LegendItem {
  color: string;
  label: string;
  shape: "fill" | "line" | "dashed-line" | "dotted-line" | "point" | "label";
}
/**
 * Where a value came from. Attached to every response that carries data.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "Provenance".
 */
export interface Provenance {
  /**
   * Exact credit line required by the licence
   */
  attribution: string;
  dataset_name: string;
  date_range?: DateRange | null;
  licence: string;
  limitations?: string[];
  method: "observed" | "derived" | "simulated";
  observation_date?: string | null;
  processing: string;
  prototype?: boolean;
  provider: string;
  resolution_m?: number | null;
  /**
   * Dataset id from data/manifest.yaml
   */
  source_id: string;
  url: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "City".
 */
export interface City {
  /**
   * Path of the basemap PMTiles under data/tiles/
   */
  basemap_archive: string;
  bbox: BBox;
  /**
   * Why this bbox, and whether it is provisional
   */
  bbox_status: string;
  boundary_note: string;
  boundary_osm_relation?: number | null;
  camera: Camera;
  country: string;
  id: string;
  name: string;
  /**
   * CRS used for every area and distance, e.g. EPSG:32644
   */
  projected_crs: string;
  region: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "CityList".
 */
export interface CityList {
  items: City[];
  page: PageMeta;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "PageMeta".
 */
export interface PageMeta {
  limit: number;
  offset: number;
  total: number;
}
/**
 * Add one straight road between two junctions, then drive from origin to destination.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "CorridorRequest".
 */
export interface CorridorRequest {
  case: "corridor";
  city_id: string;
  destination: LonLat;
  end: LonLat;
  origin: LonLat;
  speed_kph: number;
  start: LonLat;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "DatasetEntry".
 */
export interface DatasetEntry {
  access_method: string;
  attribution: string;
  citation?: string | null;
  city_ids?: string[];
  coverage: string;
  epochs?: Epoch[];
  id: string;
  licence: string;
  licence_url?: string | null;
  limitations?: string[];
  method: "observed" | "derived" | "simulated";
  name: string;
  /**
   * Observation dates or range, in words
   */
  observation: string;
  /**
   * Phase in which the dataset is first used
   */
  phase: number;
  processing_steps?: string[];
  provider: string;
  resolution_m?: number | null;
  status: "planned" | "ingested" | "blocked" | "deferred" | "not_used";
  url: string;
  verification_note: string;
  verified: boolean;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "Epoch".
 */
export interface Epoch {
  /**
   * e.g. '1990' or '2023 Oct-Dec'
   */
  label: string;
  method: "observed" | "derived" | "simulated";
  note?: string | null;
  year: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "DatasetList".
 */
export interface DatasetList {
  items: DatasetEntry[];
  page: PageMeta;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "DatasetManifest".
 */
export interface DatasetManifest {
  datasets: DatasetEntry[];
  version: number;
}
/**
 * GHS-POP modelled residents, city-wide and per OSM ward. A model, not a census.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "DensityReport".
 */
export interface DensityReport {
  area_km2?: number | null;
  available: boolean;
  caveats?: string[];
  city_id: string;
  epoch_year?: number | null;
  legend?: LegendItem[];
  method?: "observed" | "derived" | "simulated";
  provenance?: Provenance[];
  /**
   * Study area, rounded to 1,000
   */
  residents?: number | null;
  unavailable_reason?: string | null;
  wards?: WardDensity[];
  wards_unavailable_reason?: string | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "WardDensity".
 */
export interface WardDensity {
  /**
   * Pixel count times pixel area on the EPSG:32644 grid
   */
  area_km2: number;
  /**
   * WGS84 west, south, east, north
   */
  bbox?: number[] | null;
  id: string;
  name: string;
  note?: string | null;
  /**
   * Modelled, rounded to 100
   */
  per_km2?: number | null;
  reportable: boolean;
  /**
   * Modelled, rounded to 100
   */
  residents?: number | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ErrorBody".
 */
export interface ErrorBody {
  error: ErrorDetail;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ErrorDetail".
 */
export interface ErrorDetail {
  code: string;
  details?: {
    [k: string]: unknown | undefined;
  };
  message: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "Gazetteer".
 */
export interface Gazetteer {
  available: boolean;
  city_id: string;
  items: GazetteerEntry[];
  provenance: Provenance | null;
  unavailable_reason: string | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "GazetteerEntry".
 */
export interface GazetteerEntry {
  /**
   * OSM tag summary, e.g. 'place=suburb' or 'natural=water'
   */
  kind: string;
  lat: number;
  lon: number;
  name: string;
  osm_id: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "HealthResponse".
 */
export interface HealthResponse {
  basemap_archive: "present" | "missing";
  database: "ok" | "unavailable";
  database_detail?: string | null;
  status: "ok";
  version: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "HeatScene".
 */
export interface HeatScene {
  /**
   * Scene centre time, UTC
   */
  acquired: string;
  /**
   * Acquisition time in IST
   */
  local_time: string;
  /**
   * Share of study-area pixels kept after QA
   */
  observed_fraction: number;
  platform: string;
  /**
   * USGS whole-scene cloud cover, percent
   */
  scene_cloud_cover: number;
  scene_id: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "HistoricalImagery".
 */
export interface HistoricalImagery {
  date: string;
  provenance: Provenance;
  source: string;
  tile_url_template: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "InspectLocation".
 */
export interface InspectLocation {
  lat: number;
  lon: number;
  name?: string | null;
  /**
   * Only from a cited polygon; never inferred
   */
  neighbourhood?: string | null;
  /**
   * Source of name and neighbourhood, when either is set
   */
  provenance?: Provenance | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "InspectResponse".
 */
export interface InspectResponse {
  city_id: string;
  historical_imagery?: HistoricalImagery[];
  location: InspectLocation;
  nearby_features?: NearbyFeature[];
  observed_changes?: ObservedChange[];
  samples?: LandCoverSample[];
  /**
   * What we cannot answer here, stated plainly
   */
  unavailable?: string[];
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "NearbyFeature".
 */
export interface NearbyFeature {
  area_now_m2?: number | null;
  area_then_m2?: number | null;
  boundary_type?: ("official" | "ftl" | "observed_extent") | null;
  distance_m: number;
  feature_id: string;
  /**
   * e.g. 'lake'
   */
  kind: string;
  name?: string | null;
  provenance: Provenance;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ObservedChange".
 */
export interface ObservedChange {
  confidence: Confidence;
  description: string;
  from_label: string;
  method: "observed" | "derived" | "simulated";
  provenance: Provenance[];
  to_label: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LandCoverSample".
 */
export interface LandCoverSample {
  classification: string;
  confidence: Confidence;
  /**
   * Human label for the epoch, e.g. '1990' or 'Oct-Dec 2023'
   */
  epoch_label: string;
  observation_date?: string | null;
  provenance: Provenance;
  unit?: string | null;
  /**
   * Raw value when the product is continuous, e.g. built-up m²
   */
  value?: number | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LakeAutopsy".
 */
export interface LakeAutopsy {
  /**
   * The only boundary type measured here
   */
  boundary_type: "official" | "ftl" | "observed_extent";
  caveats: string[];
  city_id: string;
  comparisons: LakeComparison[];
  epochs: LakeEpoch[];
  lake: LakeSummary;
  methodology: string;
  provenance: Provenance[];
  unavailable_boundaries: UnavailableBoundary[];
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LakeComparison".
 */
export interface LakeComparison {
  change_m2: number | null;
  confidence: Confidence;
  from_epoch: string;
  /**
   * Only for lakes large enough at 30 m and changes beyond the uncertainty
   */
  percent_change: number | null;
  statement: string;
  to_epoch: string;
  within_uncertainty: boolean;
}
/**
 * One post-monsoon observed-extent composite.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LakeEpoch".
 */
export interface LakeEpoch {
  date_range: DateRange1;
  id: string;
  label: string;
  method: "observed" | "derived" | "simulated";
  /**
   * Calendar months included in the season window
   */
  months: number[];
  platforms: string[];
  resolution_m: number;
  scene_count: number;
  /**
   * Sensor family used for like-with-like checks
   */
  sensor: string;
  year_end: number;
  year_start: number;
}
/**
 * First and last scene actually used
 */
export interface DateRange1 {
  end: string;
  start: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LakeSummary".
 */
export interface LakeSummary {
  areas: LakeEpochArea[];
  id: string;
  lat: number;
  lon: number;
  name: string;
  /**
   * Area of today's OSM water polygon, EPSG:32644
   */
  osm_area_m2: number;
  osm_id: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LakeEpochArea".
 */
export interface LakeEpochArea {
  /**
   * Observed water area; null when too much of the footprint was unobserved
   */
  area_m2: number | null;
  epoch_id: string;
  median_clear_observations: number;
  /**
   * Area of shoreline pixels: what a one-pixel shift could move
   */
  shoreline_uncertainty_m2: number;
  unobserved_fraction: number;
  water_pixels: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "UnavailableBoundary".
 */
export interface UnavailableBoundary {
  boundary_type: "official" | "ftl" | "observed_extent";
  reason: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LakeList".
 */
export interface LakeList {
  available: boolean;
  city_id: string;
  epochs: LakeEpoch[];
  items: LakeSummary[];
  page: PageMeta;
  provenance: Provenance[];
  unavailable_reason: string | null;
}
/**
 * Refill the pixels of one lake that held open water in a past epoch.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LakeRestorationRequest".
 */
export interface LakeRestorationRequest {
  case: "lake_restoration";
  city_id: string;
  epoch_id: string;
  lake_id: string;
}
/**
 * A layer as returned by the API, with availability resolved against files on disk.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "Layer".
 */
export interface Layer {
  available: boolean;
  city_id: string;
  default_visible: boolean;
  description: string;
  group: "basemap" | "overlay";
  id: string;
  identity: "current" | "historical" | "environmental" | "simulated" | "neutral";
  label: string;
  legend: LegendItem[];
  modules: (
    "time-machine" | "what-was-here" | "disappeared" | "invisible-city" | "stories" | "scenarios"
  )[];
  provenance: Provenance[];
  source: LayerSource | null;
  style_layers: string[];
  unavailable_reason: string | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LayerSource".
 */
export interface LayerSource {
  /**
   * `just` recipe that produces this file
   */
  build_recipe?: string;
  kind: "pmtiles-vector" | "pmtiles-raster" | "geojson" | "cog";
  /**
   * Path under data/, served at /tiles for tiles/
   */
  path: string;
}
/**
 * One entry of data/layers.yaml, as authored.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LayerConfig".
 */
export interface LayerConfig {
  city_id: string;
  /**
   * Manifest ids this layer is built from
   */
  dataset_ids: string[];
  default_visible?: boolean;
  description: string;
  group: "basemap" | "overlay";
  id: string;
  identity: "current" | "historical" | "environmental" | "simulated" | "neutral";
  label: string;
  legend?: LegendItem[];
  modules: (
    "time-machine" | "what-was-here" | "disappeared" | "invisible-city" | "stories" | "scenarios"
  )[];
  source?: LayerSource | null;
  /**
   * MapLibre style layer ids this toggle controls
   */
  style_layers?: string[];
  /**
   * Set when the layer is planned but not built in this phase
   */
  unavailable_reason?: string | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "LayerList".
 */
export interface LayerList {
  city_id: string;
  items: Layer[];
}
/**
 * The drivable OSM road graph for one city, or why it is missing.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "NetworkSummary".
 */
export interface NetworkSummary {
  available: boolean;
  caveats?: string[];
  centrality_sources?: number | null;
  /**
   * Overlap of the top 5% of edges between two halves of the source sample
   */
  centrality_stability?: number | null;
  city_id: string;
  edges?: number | null;
  /**
   * Along EPSG:32644 geometry; a two-way road counted once
   */
  length_km?: number | null;
  /**
   * Share of road length in the largest strongly connected part
   */
  main_share?: number | null;
  /**
   * Share of road length with a posted maxspeed in OSM
   */
  maxspeed_tagged_share?: number | null;
  method?: "observed" | "derived" | "simulated";
  nodes?: number | null;
  provenance?: Provenance[];
  speeds?: SpeedClass[];
  strong_components?: number | null;
  unavailable_reason?: string | null;
  weak_components?: number | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "SpeedClass".
 */
export interface SpeedClass {
  label: string;
  road_class: string;
  /**
   * Assumed free-flow speed where no maxspeed is tagged
   */
  speed_kph: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ReachBand".
 */
export interface ReachBand {
  /**
   * Area within the buffer of reached roads, EPSG:32644
   */
  area_km2: number;
  /**
   * GeoJSON (Multi)Polygon in WGS84
   */
  geometry: {
    [k: string]: unknown | undefined;
  } | null;
  minutes: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ReachResult".
 */
export interface ReachResult {
  /**
   * Cumulative, shortest time first
   */
  bands: ReachBand[];
  buffer_m: number;
  caveats: string[];
  city_id: string;
  method?: "observed" | "derived" | "simulated";
  origin: SnappedPoint;
  provenance: Provenance[];
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "SnappedPoint".
 */
export interface SnappedPoint {
  lat: number;
  lon: number;
  /**
   * To the nearest node of the main road network
   */
  snap_distance_m: number;
  snapped_lat: number;
  snapped_lon: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "RestorableEpoch".
 */
export interface RestorableEpoch {
  epoch_id: string;
  label: string;
  /**
   * Observed decrease to the latest epoch, beyond uncertainty
   */
  loss_m2: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "RestorableLake".
 */
export interface RestorableLake {
  epochs: RestorableEpoch[];
  lake_id: string;
  lat: number;
  lon: number;
  name: string;
}
/**
 * Close every mapped road at one place, then drive from origin to destination.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "RoadClosureRequest".
 */
export interface RoadClosureRequest {
  case: "road_closure";
  city_id: string;
  closed_at: LonLat;
  destination: LonLat;
  origin: LonLat;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "RouteResult".
 */
export interface RouteResult {
  caveats: string[];
  city_id: string;
  destination: SnappedPoint;
  /**
   * At posted or assumed speeds; not traffic
   */
  free_flow_s: number;
  /**
   * GeoJSON LineString in WGS84
   */
  geometry: {
    [k: string]: unknown | undefined;
  };
  length_m: number;
  method?: "observed" | "derived" | "simulated";
  origin: SnappedPoint;
  provenance: Provenance[];
  /**
   * Longest named roads on the path, longest first
   */
  via: string[];
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ScenarioCatalog".
 */
export interface ScenarioCatalog {
  cases: ScenarioDefinition[];
  city_id: string;
  /**
   * Lakes whose observed extent fell by more than the shoreline uncertainty
   */
  lakes: RestorableLake[];
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ScenarioDefinition".
 */
export interface ScenarioDefinition {
  assumptions: string[];
  available: boolean;
  case: "road_closure" | "corridor" | "lake_restoration" | "added_green";
  label: string;
  limitations: string[];
  question: string;
  unavailable_reason?: string | null;
}
/**
 * One quantity today and under the scenario. Null means it does not exist there.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ScenarioFigure".
 */
export interface ScenarioFigure {
  difference?: number | null;
  label: string;
  note?: string | null;
  now?: number | null;
  scenario?: number | null;
  unit: "s" | "m" | "m2" | "share";
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ScenarioInput".
 */
export interface ScenarioInput {
  label: string;
  value: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "ScenarioResult".
 */
export interface ScenarioResult {
  assumptions: string[];
  case: "road_closure" | "corridor" | "lake_restoration" | "added_green";
  city_id: string;
  confidence: Confidence;
  /**
   * GeoJSON FeatureCollection in WGS84; properties.kind names each part
   */
  features: {
    [k: string]: unknown | undefined;
  };
  figures: ScenarioFigure[];
  /**
   * Encodes the inputs; GET /api/scenarios/{id} computes them again
   */
  id: string;
  inputs: ScenarioInput[];
  limitations: string[];
  method?: "observed" | "derived" | "simulated";
  provenance: Provenance[];
  statement: string;
  title: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "Story".
 */
export interface Story {
  chapters: StoryChapter[];
  city_id: string;
  dek: string;
  id: string;
  provenance: Provenance[];
  published: string;
  references: StoryReference[];
  title: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "StoryChapter".
 */
export interface StoryChapter {
  camera: StoryCamera;
  /**
   * Lake epoch for ghost outlines
   */
  ghost_epoch?: string | null;
  id: string;
  /**
   * Layer ids this chapter turns on
   */
  layers: string[];
  /**
   * Ward outline to highlight
   */
  outline_area_id?: string | null;
  raster?: StoryRaster | null;
  raster_unavailable_reason?: string | null;
  sentences: StorySentence[];
  title: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "StoryCamera".
 */
export interface StoryCamera {
  /**
   * [west, south, east, north]
   */
  bbox?: number[] | null;
  /**
   * [lon, lat]
   */
  center?: number[] | null;
  zoom?: number | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "StoryRaster".
 */
export interface StoryRaster {
  attribution: string;
  epoch_id: string;
  label: string;
  method: "observed" | "derived" | "simulated";
  series_id: string;
  tile_url: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "StorySentence".
 */
export interface StorySentence {
  available: boolean;
  /**
   * Reference ids, in citation order
   *
   * @minItems 1
   */
  citations: [string, ...string[]];
  /**
   * How its figures came to exist; empty for prose
   */
  methods?: ("observed" | "derived" | "simulated")[];
  /**
   * Null when a figure it needs is not available
   */
  text: string | null;
  unavailable_reason?: string | null;
}
/**
 * A source a sentence cites: a DejaView dataset or a published page.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "StoryReference".
 */
export interface StoryReference {
  /**
   * When the page was last checked
   */
  accessed?: string | null;
  author?: string | null;
  /**
   * Manifest id for dataset sources
   */
  dataset_id?: string | null;
  id: string;
  kind: "dataset" | "web";
  /**
   * Publication date as printed
   */
  published?: string | null;
  publisher?: string | null;
  title: string;
  url?: string | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "StoryList".
 */
export interface StoryList {
  city_id: string;
  items: StorySummary[];
  page: PageMeta;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "StorySummary".
 */
export interface StorySummary {
  chapters: number;
  dek: string;
  id: string;
  published: string;
  title: string;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "Timeline".
 */
export interface Timeline {
  city_id: string;
  series: TimelineSeries[];
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "TimelineSeries".
 */
export interface TimelineSeries {
  available: boolean;
  comparison: "difference" | "side_by_side" | "none";
  /**
   * Why two epochs may or may not be compared
   */
  comparison_note: string;
  dataset_id: string;
  description: string;
  difference: ("water" | "built_up") | null;
  epochs: TimelineEpoch[];
  id: string;
  identity: "current" | "historical" | "environmental" | "simulated" | "neutral";
  label: string;
  legend: LegendItem[];
  provenance: Provenance;
  resolution_m: number;
  unavailable_reason: string | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "TimelineEpoch".
 */
export interface TimelineEpoch {
  available: boolean;
  /**
   * Modelled built-up surface of the study area; null for other series
   */
  built_up_m2?: number | null;
  date_range?: DateRange | null;
  id: string;
  label: string;
  method: "observed" | "derived" | "simulated";
  note?: string | null;
  /**
   * Raster PMTiles path, served at /tiles
   */
  tile_url: string | null;
  year: number;
}
/**
 * A display overlay between two epochs of one series. Counts are of source pixels.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "TimelineDifference".
 */
export interface TimelineDifference {
  caveats: string[];
  /**
   * Image corners as [lon, lat]: top-left, top-right, bottom-right, bottom-left
   */
  coordinates: number[][];
  from_epoch: string;
  /**
   * Only where pixels are equal-area in EPSG:32644
   */
  gained_m2: number | null;
  gained_pixels: number;
  image_url: string;
  legend: LegendItem[];
  lost_m2: number | null;
  lost_pixels: number;
  method: "observed" | "derived" | "simulated";
  pixel_size_m: number;
  provenance: Provenance[];
  series_id: string;
  to_epoch: string;
  unchanged_pixels: number;
  unobserved_pixels: number;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "TimelineEpochConfig".
 */
export interface TimelineEpochConfig {
  /**
   * Band of the source COG, when stacked
   */
  band?: number | null;
  id: string;
  label: string;
  /**
   * Raster PMTiles under data/, served at /tiles
   */
  path: string;
  year: number;
}
/**
 * One entry of data/timeline.yaml, as authored.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "TimelineSeriesConfig".
 */
export interface TimelineSeriesConfig {
  build_recipe?: string;
  city_id: string;
  comparison: "difference" | "side_by_side" | "none";
  comparison_note: string;
  dataset_id: string;
  description: string;
  difference?: ("water" | "built_up") | null;
  epochs: TimelineEpochConfig[];
  id: string;
  identity: "current" | "historical" | "environmental" | "simulated" | "neutral";
  label: string;
  legend: LegendItem[];
  resolution_m: number;
}
/**
 * Land-surface temperature from one clear Landsat scene, city-wide and per OSM ward.
 *
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "UrbanHeatReport".
 */
export interface UrbanHeatReport {
  available: boolean;
  caveats?: string[];
  city_id: string;
  legend?: LegendItem[];
  median_c?: number | null;
  method?: "observed" | "derived" | "simulated";
  p2_c?: number | null;
  p98_c?: number | null;
  pixel_size_m?: number | null;
  provenance?: Provenance[];
  scene?: HeatScene | null;
  unavailable_reason?: string | null;
  /**
   * Median USGS ST_QA uncertainty of the kept pixels
   */
  uncertainty_median_k?: number | null;
  wards?: WardHeat[];
  wards_unavailable_reason?: string | null;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "WardHeat".
 */
export interface WardHeat {
  /**
   * Pixel count times pixel area on the EPSG:32644 grid
   */
  area_km2: number;
  /**
   * WGS84 west, south, east, north
   */
  bbox?: number[] | null;
  /**
   * Ward mean minus the study-area median, same scene
   */
  difference_c?: number | null;
  id: string;
  mean_c?: number | null;
  name: string;
  note?: string | null;
  /**
   * Share of the ward's pixels with a valid LST
   */
  observed_fraction: number;
  reportable: boolean;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "WardFigure".
 */
export interface WardFigure {
  /**
   * Pixel count times pixel area on the EPSG:32644 grid
   */
  area_km2: number;
  /**
   * WGS84 west, south, east, north
   */
  bbox?: number[] | null;
  id: string;
  name: string;
  note?: string | null;
  reportable: boolean;
}
/**
 * This interface was referenced by `DejaViewContracts`'s JSON-Schema
 * via the `definition` "WaterBoundary".
 */
export interface WaterBoundary {
  boundary_type: "official" | "ftl" | "observed_extent";
  city_id: string;
  /**
   * e.g. 'median of 4 scenes, Oct-Dec 2023'; null for vectors
   */
  composite_method?: string | null;
  /**
   * GeoJSON geometry in EPSG:4326
   */
  geometry: {
    [k: string]: unknown | undefined;
  };
  lake_id: string;
  observation_dates?: string[];
  provenance: Provenance;
  season: "pre_monsoon" | "monsoon" | "post_monsoon" | "winter" | "annual" | "unknown";
}
