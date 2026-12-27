import { useState } from "react";
import { useLakes } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { Command, EmptyState } from "../ui/EmptyState";
import { Skeleton } from "../ui/Skeleton";
import { LakeRow } from "./LakeRow";
import { GROUP_COLOUR, GROUPS, lakesIn, yearsOf, type LakeGroup } from "./lakeWords";
import { useOpenLake } from "./useOpenLake";

const SHORT_LIST = 7;

/** Which past shoreline the dashed gold line on the map shows. */
function OldShorelinePicker() {
  const { data } = useLakes();
  const ghostEpoch = useMapStore((s) => s.ghostEpoch);
  const setGhostEpoch = useMapStore((s) => s.setGhostEpoch);
  const past = (data?.epochs ?? []).slice(0, -1);
  if (past.length === 0) return null;
  const current = ghostEpoch ?? past[0]!.id;
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] text-ink-2">Gold lines show the water in</legend>
      <div className="flex gap-1 rounded-lg bg-bg-0/50 p-1" role="radiogroup">
        {past.map((e) => (
          <button
            key={e.id}
            type="button"
            role="radio"
            aria-checked={current === e.id}
            onClick={() => setGhostEpoch(e.id)}
            className={`min-h-9 pointer-coarse:min-h-11 flex-1 rounded-md px-2 text-[13px] ${
              current === e.id ? "bg-historical/15 text-historical" : "text-ink-2 hover:bg-white/5"
            }`}
          >
            {yearsOf(e)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

export function LakePanel() {
  const { data, isLoading, isError, error } = useLakes();
  const openLake = useOpenLake();
  const [group, setGroup] = useState<LakeGroup>("less");
  const [query, setQuery] = useState("");
  const [all, setAll] = useState(false);

  if (isLoading) return <Skeleton rows={4} />;
  if (isError)
    return (
      <EmptyState tone="alert" title="Lakes could not be loaded">
        {error?.message}
      </EmptyState>
    );
  if (!data?.available)
    return (
      <EmptyState title="The lakes have not been measured on this computer">
        Run <Command>just lakes</Command>. It reads about 1 GB of Landsat images from the internet.
      </EmptyState>
    );

  const { epochs, items } = data;
  const first = epochs[0];
  const last = epochs[epochs.length - 1];
  if (!first || !last) return null;
  const groups = GROUPS.map((g) => ({ ...g, lakes: lakesIn(items, g.id, epochs) }));
  const q = query.trim().toLocaleLowerCase();
  const matches = q
    ? items
        .filter((l) => l.name.toLocaleLowerCase().includes(q))
        .sort((a, b) => a.name.localeCompare(b.name))
    : (groups.find((g) => g.id === group)?.lakes ?? []);
  const shown = all ? matches : matches.slice(0, SHORT_LIST);

  return (
    <section aria-label="Lakes" className="space-y-4">
      <p className="text-[14px] leading-relaxed text-ink-2">
        We measured the water in {items.length} lakes from space, in {yearsOf(first)} and again in{" "}
        {yearsOf(last)}.
      </p>
      <div className="flex gap-1.5" role="group" aria-label="Choose lakes by what happened">
        {groups
          .filter((g) => g.lakes.length > 0)
          .map((g) => {
            const on = !q && g.id === group;
            return (
              <button
                key={g.id}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  setGroup(g.id);
                  setQuery("");
                  setAll(false);
                }}
                className={`flex-1 rounded-lg border px-2 py-2 text-left ${
                  on ? "border-white/25 bg-white/10" : "border-white/8 hover:bg-white/5"
                }`}
              >
                <span
                  className={`block text-[24px] leading-none font-semibold ${GROUP_COLOUR[g.id]}`}
                >
                  {g.lakes.length}
                </span>
                <span className="mt-1 block text-[12px] leading-tight text-ink-2">{g.label}</span>
              </button>
            );
          })}
      </div>
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setAll(false);
        }}
        placeholder="Find a lake by name"
        aria-label="Find a lake by name"
        className="min-h-10 pointer-coarse:min-h-11 w-full rounded-md border border-white/10 bg-bg-1 px-3 text-[14px] text-ink-1 placeholder:text-ink-3"
      />
      <div>
        <ul className="-mx-2">
          {shown.map((lake) => (
            <li key={lake.id}>
              <LakeRow lake={lake} epochs={epochs} onOpen={() => openLake(lake, data.provenance)} />
            </li>
          ))}
        </ul>
        {matches.length === 0 && (
          <p className="text-[13px] text-ink-2">
            No measured lake has that name. Only named lakes of 2 hectares or more are measured.
          </p>
        )}
        {matches.length > SHORT_LIST && (
          <button
            type="button"
            onClick={() => setAll(!all)}
            className="min-h-11 text-[13px] text-present hover:underline"
          >
            {all ? "Show fewer" : `Show all ${matches.length}`}
          </button>
        )}
      </div>
      <OldShorelinePicker />
      <p className="text-[12.5px] leading-relaxed text-ink-3">
        A lake that is gone from today&rsquo;s map cannot be counted here, and nothing before{" "}
        {first.date_range.start.slice(0, 4)} was measured. So the real losses may be larger.
      </p>
    </section>
  );
}
