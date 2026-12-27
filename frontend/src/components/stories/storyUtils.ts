import type { Story, StoryChapter, StoryRaster, StoryReference, StorySentence } from "../../types";

type Method = NonNullable<StorySentence["methods"]>[number];

/** Reference ids numbered by first citation, so the list reads in the order the text cites. */
export function citationNumbers(story: Story): Map<string, number> {
  const numbers = new Map<string, number>();
  for (const chapter of story.chapters)
    for (const sentence of chapter.sentences)
      for (const id of sentence.citations) if (!numbers.has(id)) numbers.set(id, numbers.size + 1);
  return numbers;
}

export function orderedReferences(
  story: Story,
  numbers: Map<string, number>,
): (StoryReference & { n: number })[] {
  return story.references
    .filter((r) => numbers.has(r.id))
    .map((r) => ({ ...r, n: numbers.get(r.id)! }))
    .sort((a, b) => a.n - b.n);
}

/**
 * The chapter whose top has scrolled past the reading line (pixels from the top of the
 * scroll area); the last chapter once the reader reaches the end, since it may be too short
 * to cross the line.
 */
export function activeChapterIndex(tops: number[], line: number, atEnd: boolean): number {
  if (tops.length === 0) return -1;
  if (atEnd) return tops.length - 1;
  let index = 0;
  tops.forEach((top, i) => {
    if (top <= line) index = i;
  });
  return index;
}

/** Methods behind the figures actually shown in a chapter. */
export function chapterMethods(chapter: StoryChapter): Method[] {
  const set = new Set<Method>();
  for (const s of chapter.sentences) if (s.available) for (const m of s.methods ?? []) set.add(m);
  return [...set].sort();
}

export function formatDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The line under a reference title: who, where, when, and when it was checked. */
export function referenceLine(ref: StoryReference): string {
  if (ref.kind === "dataset")
    return `${ref.publisher ? `${ref.publisher}. ` : ""}Dataset; credit and licence under Sources.`;
  const parts = [ref.author, ref.publisher, ref.published].filter(Boolean).join(", ");
  return ref.accessed ? `${parts}. Accessed ${formatDate(ref.accessed)}.` : `${parts}.`;
}

/** What the picture behind a chapter shows, in the words of the Time Machine. */
export function rasterWords(r: Pick<StoryRaster, "series_id" | "epoch_id" | "label">): string {
  const year = /\d{4}/.exec(r.epoch_id)?.[0];
  if (!year) return r.label;
  if (r.series_id === "ghsl-built-up") return `land covered by buildings in ${year}, in gold.`;
  if (r.series_id === "landsat-true-colour") return `a satellite photo from around ${year}.`;
  return r.label;
}
