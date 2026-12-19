import type {
  ChangeReport,
  City,
  CityList,
  DatasetList,
  ErrorBody,
  Gazetteer,
  HealthResponse,
  InspectResponse,
  LakeAutopsy,
  Timeline,
  TimelineDifference,
  LakeList,
  LayerList,
} from "../types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { signal, headers: { Accept: "application/json" } });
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
};
