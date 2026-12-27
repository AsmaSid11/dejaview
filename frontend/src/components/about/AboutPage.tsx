import { useEffect, type ReactNode } from "react";
import { Link } from "react-router";
import { useDatasets } from "../../hooks/queries";
import type { DatasetEntry } from "../../types";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-6 space-y-4">
      <h2 id={`${id}-title`} className="text-[20px] font-semibold text-ink-1">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Out({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="text-present underline underline-offset-2"
    >
      {children}
    </a>
  );
}

const METHODS = [
  {
    method: "observed",
    text: "Measured by a sensor or mapped by people: Landsat scenes, OpenStreetMap.",
  },
  {
    method: "derived",
    text: "Computed or modelled from observations: lake areas, built-up surface, free-flow times.",
  },
  {
    method: "simulated",
    text: "Projections and what-ifs. Always violet, always low confidence.",
  },
] as const;

const RULES = [
  "Areas and distances are measured in EPSG:32644, in metres, never on the web map's projection.",
  "Like is compared with like: same kind of boundary, same season, similar resolution. Otherwise no change figure is given, and the reason is.",
  "A lake change smaller than its shoreline uncertainty is reported as no change.",
  "Observed water, Full Tank Level and official boundaries are different lines. They are never measured against each other.",
  "Missing data is shown as missing, with the reason. Nothing is filled in or guessed.",
  "No cause is inferred. A smaller lake is not evidence of encroachment.",
];

const FACTORS: [string, string, string, string][] = [
  ["Source", "Instrument product", "Model or classification", "Prototype"],
  ["Resolution, for a point", "10 m or finer", "Up to 30 m", "Coarser"],
  ["Timing", "In season, 3 or more scenes", "In season, 1 or 2 scenes", "Out of season"],
  ["Clear view", "Under 10% cloud", "10 to 30% cloud", "More, or unknown"],
  ["Observations", "5 or more", "2 to 4", "1"],
  ["Agreement", "Two sources agree", "One source", "Sources disagree"],
];

const HOW: { title: string; text: string }[] = [
  {
    title: "Lakes",
    text: "October to December Landsat scenes from 1990 to 1992, 2004 to 2006 and 2022 to 2024. A pixel is water when its median MNDWI, a green and infrared index, is above zero over at least two clear views. Area is the pixel count times 900 m². Floating weeds read as land.",
  },
  {
    title: "Neighbourhoods",
    text: "Water is compared between any two lake epochs. Greenery is compared only when both come from the same instrument and the same weeks of the year, which no current pair does. Built-up change is the GHSL model compared with itself.",
  },
  {
    title: "A single point",
    text: "One pixel is read from each dataset on its own grid, without resampling, so the value is what the provider published for that cell.",
  },
  {
    title: "Roads",
    text: "Fastest paths on the OpenStreetMap drivable network at posted limits, or an assumed speed for each road class. No traffic, signals or turns.",
  },
  {
    title: "Heat and density",
    text: "Heat is the surface temperature of roofs, roads and soil in one clear Landsat scene, not air temperature. Density is the GHS-POP 2020 model, not a census.",
  },
  {
    title: "Stories",
    text: "Every sentence cites a source. Numbers are computed when the story is opened, never typed in.",
  },
  {
    title: "What If?",
    text: "One thing changes and its direct effect is measured. Traffic, flooding, cooling, cost and land ownership are left out.",
  },
];

function Dataset({ d }: { d: DatasetEntry }) {
  return (
    <li className="space-y-2 rounded-xl border border-white/8 bg-bg-1 p-4">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-[14px] font-medium text-ink-1">
          <Out href={d.url}>{d.name}</Out>
        </h3>
        <MethodBadge method={d.method} />
      </div>
      <p className="text-[13px] text-ink-2">{d.observation}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12.5px]">
        <dt className="text-ink-3">Credit</dt>
        <dd className="text-ink-1">{d.attribution}</dd>
        <dt className="text-ink-3">Licence</dt>
        <dd className="text-ink-2">
          {d.licence_url ? <Out href={d.licence_url}>{d.licence}</Out> : d.licence}
        </dd>
        {d.citation && (
          <>
            <dt className="text-ink-3">Cite</dt>
            <dd className="text-ink-2">{d.citation}</dd>
          </>
        )}
      </dl>
    </li>
  );
}

function Datasets() {
  const { data, isLoading, isError } = useDatasets();
  if (isLoading) return <Skeleton rows={6} />;
  if (isError || !data)
    return (
      <p role="alert" className="text-[14px] text-alert">
        The dataset list could not be loaded because the DejaView API is not reachable.
      </p>
    );
  const used = data.filter((d) => d.status === "ingested");
  const closed = data.filter((d) => d.status === "blocked");
  return (
    <>
      <ul className="grid gap-3 md:grid-cols-2">
        {used.map((d) => (
          <Dataset key={d.id} d={d} />
        ))}
      </ul>
      <h3 className="pt-2 text-[15px] font-medium text-ink-1">Looked at, but not used</h3>
      <p className="text-[14px] leading-relaxed text-ink-2">
        No open licence was found for these, so they are named here and left out:
      </p>
      <ul className="list-disc space-y-1 pl-5 text-[14px] text-ink-2">
        {closed.map((d) => (
          <li key={d.id}>{d.name}</li>
        ))}
      </ul>
    </>
  );
}

/** Public methodology and credits. The scoring rules are in backend/app/core/confidence.py. */
export function AboutPage() {
  useEffect(() => {
    document.title = "About the data · DejaView";
  }, []);
  return (
    <div className="scrollbar-thin h-full overflow-y-auto bg-bg-0">
      <main className="mx-auto max-w-4xl space-y-12 px-5 py-10">
        <header className="space-y-4">
          <Link
            to="/"
            className="block w-fit py-1 text-[13px] text-present underline underline-offset-2"
          >
            Back to the map
          </Link>
          <h1 className="text-[30px] leading-tight font-semibold text-ink-1">
            Where every number comes from
          </h1>
          <p className="max-w-2xl text-[15px] leading-relaxed text-ink-2">
            DejaView shows Hyderabad then, now and as it might be, using open data only. This page
            explains how it measures, how sure it is, and who to thank.
          </p>
        </header>

        <Section id="labels" title="Three labels">
          <ul className="grid gap-3 md:grid-cols-3">
            {METHODS.map((m) => (
              <li
                key={m.method}
                className="space-y-2 rounded-xl border border-white/8 bg-bg-1 p-4 text-[13.5px] leading-relaxed text-ink-2"
              >
                <MethodBadge method={m.method} />
                <p>{m.text}</p>
              </li>
            ))}
          </ul>
        </Section>

        <Section id="rules" title="House rules">
          <ul className="list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-ink-2">
            {RULES.map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </Section>

        <Section id="confidence" title="How sure is it?">
          <p className="text-[14px] leading-relaxed text-ink-2">
            Confidence belongs to one finding, never to a place. Six factors score 0 to 2 each. High
            needs at least 9 of 12 and no zero. Medium needs at least 6 and at most one zero.
            Anything else is low, and so is every simulation.
          </p>
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Scoring table">
            <table className="w-full min-w-[560px] text-left text-[13px]">
              <thead className="text-ink-3">
                <tr>
                  {["Factor", "2 points", "1 point", "0 points"].map((h) => (
                    <th key={h} scope="col" className="py-2 pr-4 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {FACTORS.map(([name, ...cells]) => (
                  <tr key={name} className="border-t border-white/8">
                    <th scope="row" className="py-2 pr-4 font-medium text-ink-1">
                      {name}
                    </th>
                    {cells.map((c) => (
                      <td key={c} className="py-2 pr-4 text-ink-2">
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>

        <Section id="methods" title="How each part works">
          <dl className="grid gap-x-8 gap-y-5 md:grid-cols-2">
            {HOW.map((h) => (
              <div key={h.title} className="space-y-1">
                <dt className="text-[14px] font-medium text-ink-1">{h.title}</dt>
                <dd className="text-[13.5px] leading-relaxed text-ink-2">{h.text}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section id="credits" title="Data and credits">
          <Datasets />
        </Section>

        <Section id="licences" title="Licences">
          <ul className="list-disc space-y-2 pl-5 text-[14px] leading-relaxed text-ink-2">
            <li>
              Map data{" "}
              <Out href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</Out>
              . The basemap tiles, search list, ward outlines and road graph are databases derived
              from OpenStreetMap and are available under the same{" "}
              <Out href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL 1.0</Out> licence.
            </li>
            <li>
              Fonts: Geist, Geist Mono and Noto Sans, under the{" "}
              <Out href="https://openfontlicense.org/">SIL Open Font License 1.1</Out>.
            </li>
            <li>DejaView&apos;s own code is MIT licensed. Each dataset keeps its own licence.</li>
          </ul>
        </Section>
      </main>
    </div>
  );
}
