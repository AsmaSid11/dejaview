import { useQuery } from "@tanstack/react-query";
import { api } from "../services/api";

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

export const useGazetteer = () =>
  useQuery({
    queryKey: ["gazetteer", CITY_ID],
    queryFn: ({ signal }) => api.gazetteer(CITY_ID, signal),
    staleTime: Infinity,
  });
