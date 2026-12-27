import { useId, useMemo, useRef, useState } from "react";
import { useGazetteer } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import type { GazetteerEntry } from "../../types";
import { useMapInstance } from "../map/mapContext";
import { Icon } from "../ui/Icon";
import { searchGazetteer, zoomForKind } from "./gazetteer";

export function GazetteerSearch({
  placeholder = "Search places and lakes",
}: {
  placeholder?: string;
}) {
  const { data, isLoading, isError } = useGazetteer();
  const { map } = useMapInstance();
  const select = useMapStore((s) => s.select);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const results = useMemo(() => searchGazetteer(data?.items ?? [], query), [data, query]);

  if (isLoading) return <div className="skeleton h-9 w-full rounded-lg" aria-hidden="true" />;
  if (isError)
    return (
      <p className="truncate text-[12px] text-ink-3">Search could not load. Reload to retry.</p>
    );
  if (!data?.available) {
    return (
      <p className="truncate text-[12px] text-ink-3" title={data?.unavailable_reason ?? undefined}>
        Search needs the local gazetteer. Run <code className="text-ink-2">just tiles-basemap</code>
        .
      </p>
    );
  }

  const choose = (item: GazetteerEntry) => {
    setQuery(item.name);
    setOpen(false);
    inputRef.current?.blur();
    map?.flyTo({ center: [item.lon, item.lat], zoom: zoomForKind(item.kind), essential: true });
    select({
      kind: "place",
      lngLat: [item.lon, item.lat],
      name: item.name,
      placeKind: item.kind,
      osmId: item.osm_id,
      provenance: data.provenance ? [data.provenance] : [],
    });
  };

  const showList = open && query.trim().length >= 2;

  return (
    <div className="relative w-full">
      <label htmlFor={`${listId}-input`} className="sr-only">
        Search places and lakes in Hyderabad
      </label>
      <Icon
        name="search"
        size={16}
        className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-ink-3"
      />
      <input
        id={`${listId}-input`}
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && results[cursor] ? `${listId}-${cursor}` : undefined}
        placeholder={placeholder}
        autoComplete="off"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setCursor(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setCursor((c) => Math.min(c + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setCursor((c) => Math.max(c - 1, 0));
          } else if (e.key === "Enter" && results[cursor]) {
            e.preventDefault();
            choose(results[cursor]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
        className="h-9 w-full rounded-lg border border-white/10 bg-bg-0/60 pr-3 pl-8 text-[13px] text-ink-1 placeholder:text-ink-3 focus:border-present/50 focus:outline-none"
      />
      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="panel absolute top-full right-0 z-50 mt-1.5 max-h-80 w-[max(100%,18rem)] overflow-y-auto p-1"
        >
          {results.length === 0 ? (
            <li className="px-2.5 py-2 text-[12px] text-ink-3">
              No named place in the local gazetteer matches “{query.trim()}”.
            </li>
          ) : (
            results.map((item, i) => (
              <li
                key={`${item.osm_id}-${item.kind}`}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === cursor}
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(item);
                }}
                onMouseEnter={() => setCursor(i)}
                className={`flex cursor-pointer items-baseline justify-between gap-3 rounded-md px-2.5 py-1.5 ${
                  i === cursor ? "bg-white/5" : ""
                }`}
              >
                <span className="truncate text-[13px] text-ink-1">{item.name}</span>
                <span className="shrink-0 font-mono text-[10px] text-ink-3">{item.kind}</span>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
