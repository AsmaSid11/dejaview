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

export const useGazetteer = () =>
  useQuery({
    queryKey: ["gazetteer", CITY_ID],
    queryFn: ({ signal }) => api.gazetteer(CITY_ID, signal),
    staleTime: Infinity,
  });
