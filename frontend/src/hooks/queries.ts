import { useQuery } from "@tanstack/react-query";
import { ApiError, api, type LngLat } from "../services/api";
import type { ScenarioRequest } from "../types";

export const CITY_ID = "hyderabad";

export const useHealth = () =>
  useQuery({ queryKey: ["health"], queryFn: ({ signal }) => api.health(signal) });

export const useCity = () =>
  useQuery({ queryKey: ["city", CITY_ID], queryFn: ({ signal }) => api.city(CITY_ID, signal) });

export const useLayers = () =>
  useQuery({
    queryKey: ["layers", CITY_ID],
    queryFn: ({ signal }) => api.layers(CITY_ID, signal),
    select: (data) => data.items,
  });

export const useDatasets = () =>
  useQuery({
    queryKey: ["datasets", CITY_ID],
    queryFn: ({ signal }) => api.datasets(CITY_ID, signal),
    select: (data) => data.items,
  });

export const useLakes = () =>
  useQuery({
    queryKey: ["lakes", CITY_ID],
    queryFn: async ({ signal }) => {
      const first = await api.lakes(CITY_ID, 0, signal);
      const items = [...first.items];
      while (items.length < first.page.total) {
        const next = await api.lakes(CITY_ID, items.length, signal);
        if (next.items.length === 0) break;
        items.push(...next.items);
      }
      return { ...first, items };
    },
  });

/** Autopsy for a lake id (an OSM ref such as `w123`); only fetched for known lakes. */
export const useLakeAutopsy = (lakeId: string | null) =>
  useQuery({
    queryKey: ["lake", CITY_ID, lakeId],
    queryFn: ({ signal }) => api.lake(CITY_ID, lakeId!, signal),
    enabled: lakeId !== null,
  });

/** Point inspection; coordinates are rounded to ~1 m so tiny pointer jitter reuses the cache. */
export const useInspect = (point: { lat: number; lon: number } | null) => {
  const lat = point ? Number(point.lat.toFixed(5)) : null;
  const lon = point ? Number(point.lon.toFixed(5)) : null;
  return useQuery({
    queryKey: ["inspect", CITY_ID, lat, lon],
    queryFn: ({ signal }) => api.inspect(CITY_ID, lat!, lon!, signal),
    enabled: lat !== null && lon !== null,
    retry: (count, err) => !(err instanceof ApiError && err.status === 422) && count < 2,
  });
};

export const useTimeline = () =>
  useQuery({
    queryKey: ["timeline", CITY_ID],
    queryFn: ({ signal }) => api.timeline(CITY_ID, signal),
  });

/** Difference overlay metadata; only for two different epochs of one series. */
export const useDifference = (series: string | null, from: string | null, to: string | null) =>
  useQuery({
    queryKey: ["difference", CITY_ID, series, from, to],
    queryFn: ({ signal }) => api.difference(CITY_ID, series!, from!, to!, signal),
    enabled: !!series && !!from && !!to && from !== to,
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });

/** Change statistics between two lake epochs; `from` must be the earlier one. */
export const useChanges = (from: string | null, to: string | null) =>
  useQuery({
    queryKey: ["changes", CITY_ID, from, to],
    queryFn: ({ signal }) => api.changes(CITY_ID, from!, to!, signal),
    enabled: !!from && !!to && from !== to,
    staleTime: 5 * 60_000,
    retry: (count, err) => !(err instanceof ApiError && err.status < 500) && count < 2,
  });

const noRetryOnClientError = (count: number, err: Error) =>
  !(err instanceof ApiError && err.status < 500) && count < 2;

export const useNetwork = (enabled: boolean) =>
  useQuery({
    queryKey: ["network", CITY_ID],
    queryFn: ({ signal }) => api.network(CITY_ID, signal),
    enabled,
  });

export const useRoute = (from: LngLat | null, to: LngLat | null) =>
  useQuery({
    queryKey: ["route", CITY_ID, from, to],
    queryFn: ({ signal }) => api.route(CITY_ID, from!, to!, signal),
    enabled: !!from && !!to,
    staleTime: Infinity,
    retry: noRetryOnClientError,
  });

export const useReach = (at: LngLat | null, minutes: number[]) =>
  useQuery({
    queryKey: ["reach", CITY_ID, at, minutes],
    queryFn: ({ signal }) => api.reach(CITY_ID, at!, minutes, signal),
    enabled: !!at,
    staleTime: Infinity,
    retry: noRetryOnClientError,
  });

export const useUrbanHeat = (enabled: boolean) =>
  useQuery({
    queryKey: ["urban-heat", CITY_ID],
    queryFn: ({ signal }) => api.urbanHeat(CITY_ID, signal),
    enabled,
    staleTime: 5 * 60_000,
  });

export const useDensity = (enabled: boolean) =>
  useQuery({
    queryKey: ["density", CITY_ID],
    queryFn: ({ signal }) => api.density(CITY_ID, signal),
    enabled,
    staleTime: 5 * 60_000,
  });

export const useStories = (enabled: boolean) =>
  useQuery({
    queryKey: ["stories", CITY_ID],
    queryFn: ({ signal }) => api.stories(CITY_ID, signal),
    enabled,
  });

export const useStory = (storyId: string | null) =>
  useQuery({
    queryKey: ["story", CITY_ID, storyId],
    queryFn: ({ signal }) => api.story(CITY_ID, storyId!, signal),
    enabled: storyId !== null,
    staleTime: 5 * 60_000,
    retry: noRetryOnClientError,
  });

export const useScenarioCatalog = (enabled: boolean) =>
  useQuery({
    queryKey: ["scenarios", CITY_ID],
    queryFn: ({ signal }) => api.scenarios(CITY_ID, signal),
    enabled,
  });

/** A scenario is a pure function of its inputs, so the request is the cache key. */
export const useScenarioRun = (request: ScenarioRequest | null) =>
  useQuery({
    queryKey: ["scenario", request],
    queryFn: ({ signal }) => api.runScenario(request!, signal),
    enabled: request !== null,
    staleTime: Infinity,
    retry: noRetryOnClientError,
  });

export const useGazetteer = () =>
  useQuery({
    queryKey: ["gazetteer", CITY_ID],
    queryFn: ({ signal }) => api.gazetteer(CITY_ID, signal),
    staleTime: Infinity,
  });
