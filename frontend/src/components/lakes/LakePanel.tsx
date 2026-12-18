import { useMemo, useState } from "react";
import { useLakes } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import type { LakeSummary } from "../../types";
import { useMapInstance } from "../map/mapContext";
import { Command, EmptyState } from "../ui/EmptyState";
import { Skeleton } from "../ui/Skeleton";
import { areaFor, changeDirection, epochSpan, formatHa, overallChange } from "./lakeUtils";

type SortKey = "size" | "change" | "name";

export function GhostEpochPicker() {
  const { data } = useLakes();
  const ghostEpoch = useMapStore((s) => s.ghostEpoch);
  const setGhostEpoch = useMapStore((s) => s.setGhostEpoch);
  const past = (data?.epochs ?? []).slice(0, -1);
  if (past.length === 0) return null;
  const current = ghostEpoch ?? past[0]!.id;
  return (
    <fieldset>
      <legend className="mb-1.5 text-[11px] font-medium tracking-wider text-ink-3 uppercase">
        Ghost outline epoch
      </legend>
      <div className="flex gap-1 rounded-lg bg-bg-0/50 p-1" role="radiogroup">
        {past.map((e) => (
          <button
            key={e.id}
            type="button"
            role="radio"
            aria-checked={current === e.id}
            onClick={() => setGhostEpoch(e.id)}
            title={`${epochSpan(e)}, ${e.scene_count} scenes`}
            className={`min-h-8 flex-1 rounded-md px-2 text-[12px] ${
              current === e.id ? "bg-historical/15 text-historical" : "text-ink-2 hover:bg-white/5"
            }`}
          >
            {e.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function LakePanel() {
  const { data, isLoading, isError, error } = useLakes();
  const { map } = useMapInstance();
  const select = useMapStore((s) => s.select);
  const [sort, setSort] = useState<SortKey>("size");

  const epochs = useMemo(() => data?.epochs ?? [], [data]);
  const lakes = useMemo(() => {
    const items = [...(data?.items ?? [])];
    const first = epochs[0]?.id;
    const size = (l: LakeSummary) => (first ? (areaFor(l, first)?.area_m2 ?? 0) : 0);
    if (sort === "size") items.sort((a, b) => size(b) - size(a));
    if (sort === "name") items.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === "change")
      items.sort(
        (a, b) => (overallChange(a, epochs) ?? Infinity) - (overallChange(b, epochs) ?? Infinity),
      );
    return items;
  }, [data, epochs, sort]);

  if (isLoading) return <Skeleton rows={4} />;
  if (isError)
    return (
      <EmptyState tone="alert" title="Lakes could not be loaded">
        {error?.message}
      </EmptyState>
    );
  if (!data?.available)
    return (
      <EmptyState title="Lake epochs are not built on this machine">
        Run <Command>just lakes</Command> to compute post-monsoon water extent for c. 1990, c. 2005
        and c. 2023 from Landsat. It streams about 1 GB from Planetary Computer.
      </EmptyState>
    );

  const first = epochs[0];
  const last = epochs[epochs.length - 1];
  const open = (lake: LakeSummary) => {
    map?.flyTo({ center: [lake.lon, lake.lat], zoom: 14.5, essential: true });
    select({
      kind: "place",
      lngLat: [lake.lon, lake.lat],
      name: lake.name,
      placeKind: "lake (OpenStreetMap outline)",
      osmId: lake.id,
      provenance: data.provenance,
    });
  };

  return (
    <section aria-label="Lakes" className="space-y-4">
      <GhostEpochPicker />
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-medium tracking-wider text-ink-3 uppercase">
          Lakes ({lakes.length})
        </h3>
        <label className="flex items-center gap-1.5 text-[11px] text-ink-3">
          Sort
          <select
            value={sort}
            onChange={(e) => setSort(e.target.value as SortKey)}
            className="rounded-md border border-white/10 bg-bg-1 px-1.5 py-1 text-[12px] text-ink-1"
          >
            <option value="size">Largest {first?.label}</option>
            <option value="change">Largest decrease</option>
            <option value="name">Name</option>
          </select>
        </label>
      </div>
      <ul className="-mx-2 space-y-0.5">
        {lakes.map((lake) => {
          const a = first ? areaFor(lake, first.id)?.area_m2 : null;
          const b = last ? areaFor(lake, last.id)?.area_m2 : null;
          const direction = changeDirection(lake, epochs);
          return (
            <li key={lake.id}>
              <button
                type="button"
                onClick={() => open(lake)}
                className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left hover:bg-white/5"
              >
                <span className="min-w-0 truncate text-[13px] text-ink-1">{lake.name}</span>
                <span className="shrink-0 font-mono text-[11px] text-ink-3">
                  {a != null ? formatHa(a) : "—"} → {b != null ? formatHa(b) : "—"}
                  {direction !== null && (
                    <span
                      className={
                        direction < 0
                          ? "text-historical"
                          : direction > 0
                            ? "text-present"
                            : "text-ink-3"
                      }
                      title={
                        direction === 0
                          ? "Within the shoreline uncertainty"
                          : direction < 0
                            ? "Smaller, beyond the shoreline uncertainty"
                            : "Larger, beyond the shoreline uncertainty"
                      }
                    >
                      {" "}
                      {direction < 0 ? "▼" : direction > 0 ? "▲" : "≈"}
                    </span>
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-[11px] leading-relaxed text-ink-3">
        Areas are observed post-monsoon water extent ({first?.label} to {last?.label}), not Full
        Tank Level. ▼ ▲ mark changes beyond the shoreline uncertainty, ≈ marks changes within it.
        Open a lake for the figures and their confidence.
      </p>
    </section>
  );
}
