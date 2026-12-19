import { describe, expect, it } from "vitest";
import type { Story, StoryChapter, StorySentence } from "../../types";
import {
  activeChapterIndex,
  chapterMethods,
  citationNumbers,
  formatDate,
  orderedReferences,
  referenceLine,
} from "./storyUtils";

const sentence = (
  citations: [string, ...string[]],
  over: Partial<StorySentence> = {},
): StorySentence => ({
  text: "A claim.",
  available: true,
  unavailable_reason: null,
  citations,
  methods: [],
  ...over,
});

const chapter = (id: string, sentences: StorySentence[]): StoryChapter => ({
  id,
  title: id,
  camera: { center: [78.47, 17.42], zoom: 12, bbox: null },
  layers: [],
  ghost_epoch: null,
  outline_area_id: null,
  raster: null,
  raster_unavailable_reason: null,
  sentences,
});

const story: Story = {
  id: "s",
  city_id: "hyderabad",
  title: "S",
  dek: "D",
  published: "2026-12-19",
  chapters: [
    chapter("a", [sentence(["web"]), sentence(["lakes", "web"])]),
    chapter("b", [sentence(["ghsl"])]),
  ],
  references: [
    { id: "ghsl", kind: "dataset", title: "GHSL", publisher: "JRC", dataset_id: "ghsl" },
    { id: "lakes", kind: "dataset", title: "Lakes", publisher: "DejaView", dataset_id: "l" },
    {
      id: "web",
      kind: "web",
      title: "Page",
      author: "A. Writer",
      publisher: "The Paper",
      published: "27 September 2018",
      url: "https://example.org",
      accessed: "2026-12-19",
    },
  ],
  provenance: [],
};

describe("citationNumbers", () => {
  it("numbers references in order of first citation", () => {
    const numbers = citationNumbers(story);
    expect([...numbers.entries()]).toEqual([
      ["web", 1],
      ["lakes", 2],
      ["ghsl", 3],
    ]);
    expect(orderedReferences(story, numbers).map((r) => r.id)).toEqual(["web", "lakes", "ghsl"]);
  });
});

describe("activeChapterIndex", () => {
  it("picks the last chapter whose top passed the line", () => {
    expect(activeChapterIndex([0, 300, 700], 200, false)).toBe(0);
    expect(activeChapterIndex([-400, 150, 600], 200, false)).toBe(1);
    expect(activeChapterIndex([-900, -500, -100], 200, false)).toBe(2);
  });
  it("defaults to the first chapter and jumps to the last at the end", () => {
    expect(activeChapterIndex([250, 600], 200, false)).toBe(0);
    expect(activeChapterIndex([-200, 400], 200, true)).toBe(1);
    expect(activeChapterIndex([], 200, false)).toBe(-1);
  });
});

describe("chapterMethods", () => {
  it("counts only figures that were shown", () => {
    const c = chapter("c", [
      sentence(["lakes"], { methods: ["derived"] }),
      sentence(["lakes"], { available: false, text: null, methods: ["observed"] }),
    ]);
    expect(chapterMethods(c)).toEqual(["derived"]);
  });
});

describe("reference text", () => {
  it("formats dates and reference lines", () => {
    expect(formatDate("2026-12-19")).toBe("19 December 2026");
    expect(referenceLine(story.references[2]!)).toBe(
      "A. Writer, The Paper, 27 September 2018. Accessed 19 December 2026.",
    );
    expect(referenceLine(story.references[0]!)).toBe(
      "JRC. Dataset; credit and licence under Sources.",
    );
  });
});
