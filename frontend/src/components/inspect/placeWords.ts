import type { InspectResponse, LandCoverSample } from "../../types";
import { yearsOf } from "../lakes/lakeWords";
import { groupSamples } from "./inspectUtils";

const CELL_M2 = 10_000;

/** Share of the 100 m square covered by buildings. */
export const builtShare = (s: LandCoverSample) => Math.min(1, (s.value ?? 0) / CELL_M2);

export const isProjection = (s: LandCoverSample) => s.provenance.method === "simulated";

/** Between two satellite images, so worked out rather than seen. */
export const isEstimate = (s: LandCoverSample) =>
  !isProjection(s) && s.confidence.factors?.temporal_coverage === 0;

/** Years backed by a satellite image; the only ones a sentence may rest on. */
export const seenYears = (built: LandCoverSample[]) =>
  built.filter((s) => !isProjection(s) && !isEstimate(s) && s.value != null);

const COVER: Record<string, string> = {
  "Built-up": "buildings and roads",
  "Tree cover": "trees",
  Shrubland: "shrubs",
  Grassland: "grass",
  Cropland: "crops",
  "Bare / sparse vegetation": "bare ground",
  "Permanent water bodies": "water",
  "Herbaceous wetland": "wetland",
};

const pct = (share: number) => `${Math.round(share * 100)}%`;

/** How building here went, in one sentence; null when the map does not cover the spot. */
export function builtSentence(built: LandCoverSample[]): string | null {
  const seen = seenYears(built);
  const first = seen[0];
  const last = seen[seen.length - 1];
  if (!first || !last) return null;
  const [a, b] = [builtShare(first), builtShare(last)];
  const most = Math.max(...seen.map(builtShare));
  if (most < 0.02)
    return `No buildings found here, from ${first.epoch_label} to ${last.epoch_label}.`;
  if (b >= 0.2 && a < 0.05) {
    const by = seen.find((s) => builtShare(s) >= Math.max(0.2, b / 2))!;
    const before = seen.slice(0, seen.indexOf(by)).findLast((s) => builtShare(s) < 0.05)!;
    return `Almost no buildings in ${before.epoch_label}. Built up by ${by.epoch_label}.`;
  }
  if (a >= 0.2 && Math.abs(b - a) < 0.1) return `Already built up in ${first.epoch_label}.`;
  if (a < 0.02 && b >= 0.05)
    return `Almost no buildings in ${first.epoch_label}. By ${last.epoch_label}, about ${pct(b)} was covered by them.`;
  if (b - a >= 0.05)
    return `More built up since ${first.epoch_label}: from ${pct(a)} to ${pct(b)} covered by buildings.`;
  if (a - b >= 0.05)
    return `Fewer buildings now: from ${pct(a)} covered in ${first.epoch_label} to ${pct(b)} in ${last.epoch_label}.`;
  return `Only a few buildings, and little change since ${first.epoch_label}.`;
}

type Water = "always" | "gone" | "new" | "never" | "mixed" | "unknown";

function waterState(water: LandCoverSample[]): Water {
  if (water.length < 2) return "unknown";
  const wet = water.map((s) => s.classification === "Open water");
  if (wet.every(Boolean)) return "always";
  if (!wet.some(Boolean)) return "never";
  const [first, last] = [wet[0], wet[wet.length - 1]];
  if (first && !last) return "gone";
  if (!first && last) return "new";
  return "mixed";
}

const years = (s: LandCoverSample) =>
  s.provenance.date_range
    ? yearsOf({ date_range: s.provenance.date_range })
    : s.epoch_label.replace(/ \(.*/, "");

export interface PlaceWords {
  headline: string;
  lines: string[];
  /** Worth drawing: some building was found in at least one year. */
  showBuilt: boolean;
}

/** The answer for one clicked spot. Every clause comes from a sample; gaps are said out loud. */
export function placeWords(data: InspectResponse): PlaceWords {
  const g = groupSamples(data.samples ?? []);
  const built = builtSentence(g.built);
  const showBuilt = g.built.some((s) => builtShare(s) >= 0.02);
  const water = waterState(g.water);
  const from = g.water[0] ? years(g.water[0]) : "";
  const to = g.water.length ? years(g.water[g.water.length - 1]!) : "";

  const wet: Partial<Record<Water, string>> = {
    always: `Open water, in ${from} and still in ${to}.`,
    gone: `There was open water here in ${from}. None was seen in ${to}.`,
    new: `Open water in ${to}. None was seen here in ${from}.`,
    mixed: "Sometimes open water, sometimes not.",
  };
  const headline = wet[water] ?? built ?? "We can't tell what was here.";

  const lines: string[] = [];
  if (wet[water]) {
    if (water === "gone")
      lines.push("It may be dry, covered by water plants, or gone. A satellite can't tell which.");
    if (built && showBuilt) lines.push(built);
  }
  const share = g.jrc[0]?.value;
  if (water === "never" && share != null && share >= 5)
    lines.push(`Water has been seen here at times: ${Math.round(share)}% of the time since 1984.`);
  const cover = g.cover[g.cover.length - 1];
  const year = cover && /\d{4}/.exec(cover.epoch_label)?.[0];
  if (cover && year)
    lines.push(
      `The ${year} land map shows ${COVER[cover.classification] ?? cover.classification.toLowerCase()} here.`,
    );
  if (built === null && headline !== "We can't tell what was here.")
    lines.push("We can't tell how much was built here.");
  if (water === "unknown" && built !== null)
    lines.push("We can't tell whether there used to be water here.");
  return { headline, lines, showBuilt };
}

/** Title for a clicked spot: the named place it is in, else its ward. */
export function placeName(location: InspectResponse["location"] | undefined): {
  title: string;
  above: string | null;
} {
  const ward = /^(Ward \d+)\s+(.+)$/.exec(location?.neighbourhood ?? "");
  const area = ward?.[2] ?? location?.neighbourhood ?? null;
  if (location?.name) return { title: location.name, above: area };
  if (area) return { title: area, above: ward?.[1] ?? null };
  return { title: "This spot", above: null };
}
