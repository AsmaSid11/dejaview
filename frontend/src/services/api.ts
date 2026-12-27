import type {
  ChangeReport,
  City,
  CityList,
  DatasetList,
  DensityReport,
  ErrorBody,
  Gazetteer,
  HealthResponse,
  InspectResponse,
  LakeAutopsy,
  NetworkSummary,
  ReachResult,
  RouteResult,
  ScenarioCatalog,
  ScenarioRequest,
  ScenarioResult,
  Story,
  StoryList,
  Timeline,
  TimelineDifference,
  LakeList,
  LayerList,
  UrbanHeatReport,
} from "../types";

export type LngLat = [number, number];
const coord = (v: number) => v.toFixed(6);

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function getJson<T>(path: string, signal?: AbortSignal, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      signal,
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }),
    });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new ApiError(0, "network_error", "The DejaView API is not reachable.");
  }
  if (!response.ok) {
    let body: ErrorBody | null = null;
    try {
      body = (await response.json()) as ErrorBody;
    } catch {
      /* non-JSON error body */
    }
    throw new ApiError(
      response.status,
      body?.error.code ?? `http_${response.status}`,
      body?.error.message ?? `Request failed with HTTP ${response.status}.`,
    );
  }
  return (await response.json()) as T;
}

export const api = {
  health: (s?: AbortSignal) => getJson<HealthResponse>("/api/health", s),
  cities: (s?: AbortSignal) => getJson<CityList>("/api/cities", s),
  city: (id: string, s?: AbortSignal) => getJson<City>(`/api/cities/${id}`, s),
  layers: (id: string, s?: AbortSignal) => getJson<LayerList>(`/api/cities/${id}/layers`, s),
  datasets: (id: string, s?: AbortSignal) =>
    getJson<DatasetList>(`/api/cities/${id}/datasets?limit=100`, s),
  gazetteer: (id: string, s?: AbortSignal) => getJson<Gazetteer>(`/api/cities/${id}/gazetteer`, s),
  lakes: (id: string, offset: number, s?: AbortSignal) =>
    getJson<LakeList>(`/api/cities/${id}/lakes?limit=100&offset=${offset}`, s),
  lake: (id: string, lakeId: string, s?: AbortSignal) =>
    getJson<LakeAutopsy>(`/api/cities/${id}/lakes/${encodeURIComponent(lakeId)}`, s),
  timeline: (id: string, s?: AbortSignal) => getJson<Timeline>(`/api/cities/${id}/timeline`, s),
  difference: (id: string, series: string, from: string, to: string, s?: AbortSignal) =>
    getJson<TimelineDifference>(
      `/api/cities/${id}/timeline/${series}/difference?from=${from}&to=${to}`,
      s,
    ),
  changes: (id: string, from: string, to: string, s?: AbortSignal) =>
    getJson<ChangeReport>(`/api/cities/${id}/changes?from=${from}&to=${to}`, s),
  inspect: (id: string, lat: number, lon: number, s?: AbortSignal) =>
    getJson<InspectResponse>(
      `/api/locations/inspect?city_id=${id}&lat=${lat.toFixed(6)}&lon=${lon.toFixed(6)}`,
      s,
    ),
  network: (id: string, s?: AbortSignal) =>
    getJson<NetworkSummary>(`/api/cities/${id}/mobility`, s),
  route: (id: string, from: LngLat, to: LngLat, s?: AbortSignal) =>
    getJson<RouteResult>(
      `/api/cities/${id}/mobility/route?from_lon=${coord(from[0])}&from_lat=${coord(from[1])}` +
        `&to_lon=${coord(to[0])}&to_lat=${coord(to[1])}`,
      s,
    ),
  reach: (id: string, at: LngLat, minutes: number[], s?: AbortSignal) =>
    getJson<ReachResult>(
      `/api/cities/${id}/mobility/reach?lon=${coord(at[0])}&lat=${coord(at[1])}` +
        minutes.map((m) => `&minutes=${m}`).join(""),
      s,
    ),
  urbanHeat: (id: string, s?: AbortSignal) =>
    getJson<UrbanHeatReport>(`/api/cities/${id}/urban-heat`, s),
  density: (id: string, s?: AbortSignal) => getJson<DensityReport>(`/api/cities/${id}/density`, s),
  stories: (id: string, s?: AbortSignal) =>
    getJson<StoryList>(`/api/cities/${id}/stories?limit=100`, s),
  story: (id: string, storyId: string, s?: AbortSignal) =>
    getJson<Story>(`/api/cities/${id}/stories/${encodeURIComponent(storyId)}`, s),
  scenarios: (id: string, s?: AbortSignal) =>
    getJson<ScenarioCatalog>(`/api/cities/${id}/scenarios`, s),
  runScenario: (request: ScenarioRequest, s?: AbortSignal) =>
    getJson<ScenarioResult>("/api/scenarios/run", s, request),
};
