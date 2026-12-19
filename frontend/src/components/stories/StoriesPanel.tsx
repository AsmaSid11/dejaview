import { useEffect, useMemo, useRef } from "react";
import { useStories, useStory } from "../../hooks/queries";
import { prefersReducedMotion } from "../../hooks/useBreakpoint";
import { ApiError } from "../../services/api";
import { useMapStore } from "../../store/mapStore";
import type { Story, StoryChapter, StorySentence } from "../../types";
import { ProvenanceBlock } from "../panels/ProvenanceBlock";
import { EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icon";
import { MethodBadge } from "../ui/MethodBadge";
import { Skeleton } from "../ui/Skeleton";
import {
  activeChapterIndex,
  chapterMethods,
  citationNumbers,
  formatDate,
  orderedReferences,
  referenceLine,
} from "./storyUtils";

/** Reading line as a fraction of the scroll area's height. */
const READING_LINE = 0.35;

function Retry({ onRetry }: { onRetry: () => void }) {
  return (
    <button
      type="button"
      onClick={onRetry}
      className="rounded-md border border-white/10 px-2.5 py-1 text-[12px] text-ink-1 hover:bg-white/5"
    >
      Try again
    </button>
  );
}

export function StoriesPanel() {
  const storyId = useMapStore((s) => s.story.id);
  return storyId ? <StoryReader storyId={storyId} /> : <StoryIndex />;
}

function StoryIndex() {
  const { data, isLoading, isError, error, refetch } = useStories(true);
  const setStory = useMapStore((s) => s.setStory);
  if (isLoading) return <Skeleton rows={4} />;
  if (isError || !data)
    return (
      <EmptyState
        tone="alert"
        title="Stories could not be loaded"
        action={<Retry onRetry={() => refetch()} />}
      >
        {error?.message}
      </EmptyState>
    );
  if (data.items.length === 0)
    return (
      <EmptyState title="No stories published">
        A story ships only when every sentence in it cites a source.
      </EmptyState>
    );
  return (
    <section aria-label="Stories" className="space-y-2">
      {data.items.map((s) => (
        <button
          key={s.id}
          type="button"
          onClick={() => setStory({ id: s.id, chapterId: null })}
          className="block w-full rounded-lg border border-white/5 bg-bg-0/40 p-3 text-left transition-colors hover:border-present/40 hover:bg-white/5"
        >
          <span className="block text-[14px] leading-snug font-semibold text-ink-1">{s.title}</span>
          <span className="mt-1 block text-[12px] leading-relaxed text-ink-2">{s.dek}</span>
          <span className="mt-2 block text-[11px] text-ink-3">
            {s.chapters} {s.chapters === 1 ? "chapter" : "chapters"} · {formatDate(s.published)}
          </span>
        </button>
      ))}
    </section>
  );
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement; p; p = p.parentElement) {
    const overflow = getComputedStyle(p).overflowY;
    if (overflow === "auto" || overflow === "scroll") return p;
  }
  return null;
}

function StoryReader({ storyId }: { storyId: string }) {
  const { data: story, isLoading, isError, error, refetch } = useStory(storyId);
  const setStory = useMapStore((s) => s.setStory);
  const back = () => setStory({ id: null, chapterId: null });

  const backButton = (
    <button
      type="button"
      onClick={back}
      className="inline-flex items-center gap-1 rounded-md py-1 pr-2 text-[12px] text-ink-2 hover:text-ink-1"
    >
      <Icon name="chevronLeft" size={14} />
      All stories
    </button>
  );

  if (isLoading) return <Skeleton rows={6} />;
  if (isError || !story)
    return (
      <div className="space-y-3">
        {backButton}
        {error instanceof ApiError && error.status === 404 ? (
          <EmptyState title="This story is not published">
            It may have been withdrawn because a source could not be confirmed.
          </EmptyState>
        ) : (
          <EmptyState
            tone="alert"
            title="The story could not be loaded"
            action={<Retry onRetry={() => refetch()} />}
          >
            {error?.message}
          </EmptyState>
        )}
      </div>
    );
  return (
    <div className="space-y-5">
      {backButton}
      <StoryBody story={story} />
    </div>
  );
}

function StoryBody({ story }: { story: Story }) {
  const chapterId = useMapStore((s) => s.story.chapterId);
  const setStory = useMapStore((s) => s.setStory);
  const numbers = useMemo(() => citationNumbers(story), [story]);
  const references = useMemo(() => orderedReferences(story, numbers), [story, numbers]);
  const rootRef = useRef<HTMLDivElement>(null);
  const sections = useRef(new Map<string, HTMLElement>());
  const refItems = useRef(new Map<string, HTMLElement>());
  const activeId = chapterId ?? story.chapters[0]?.id ?? null;

  useEffect(() => {
    const scroller = scrollParent(rootRef.current);
    if (!scroller) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const top = scroller.getBoundingClientRect().top;
      const tops = story.chapters.map(
        (c) => (sections.current.get(c.id)?.getBoundingClientRect().top ?? Infinity) - top,
      );
      const atEnd = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4;
      const index = activeChapterIndex(tops, scroller.clientHeight * READING_LINE, atEnd);
      const id = story.chapters[index]?.id ?? null;
      if (id && id !== useMapStore.getState().story.chapterId) setStory({ chapterId: id });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [story, setStory]);

  const behavior: ScrollBehavior = prefersReducedMotion() ? "auto" : "smooth";
  const goTo = (chapter: StoryChapter) => {
    setStory({ chapterId: chapter.id });
    sections.current.get(chapter.id)?.scrollIntoView({ behavior, block: "start" });
  };
  const showReference = (id: string) =>
    refItems.current.get(id)?.scrollIntoView({ behavior, block: "nearest" });

  return (
    <article ref={rootRef} aria-labelledby="story-title" className="space-y-6">
      <header className="space-y-2">
        <p className="text-[11px] font-medium tracking-wider text-present uppercase">Story</p>
        <h2 id="story-title" className="text-[18px] leading-snug font-semibold text-ink-1">
          {story.title}
        </h2>
        <p className="text-[13px] leading-relaxed text-ink-2">{story.dek}</p>
        <p className="text-[11px] text-ink-3">Published {formatDate(story.published)}</p>
      </header>

      {story.chapters.map((chapter, i) => (
        <ChapterSection
          key={chapter.id}
          chapter={chapter}
          index={i}
          active={chapter.id === activeId}
          numbers={numbers}
          register={(el) => {
            if (el) sections.current.set(chapter.id, el);
            else sections.current.delete(chapter.id);
          }}
          onActivate={() => goTo(chapter)}
          onCite={showReference}
        />
      ))}

      <section aria-labelledby="story-references" className="space-y-2">
        <h3
          id="story-references"
          className="text-[11px] font-medium tracking-wider text-ink-3 uppercase"
        >
          References
        </h3>
        <ol className="space-y-2">
          {references.map((r) => (
            <li
              key={r.id}
              ref={(el) => {
                if (el) refItems.current.set(r.id, el);
                else refItems.current.delete(r.id);
              }}
              className="grid grid-cols-[1.25rem_1fr] gap-x-1 text-[12px] leading-relaxed"
            >
              <span className="font-mono text-ink-3">{r.n}.</span>
              <span>
                {r.url ? (
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-ink-1 hover:text-present"
                  >
                    {r.title}
                    <Icon name="external" size={11} />
                  </a>
                ) : (
                  <span className="text-ink-1">{r.title}</span>
                )}
                <span className="block text-ink-3">{referenceLine(r)}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      {story.provenance.length > 0 && (
        <details className="text-[12px]">
          <summary className="cursor-pointer text-ink-3 hover:text-ink-2">
            Sources ({story.provenance.length})
          </summary>
          <div className="mt-2">
            <ProvenanceBlock items={story.provenance} />
          </div>
        </details>
      )}
    </article>
  );
}

function ChapterSection({
  chapter,
  index,
  active,
  numbers,
  register,
  onActivate,
  onCite,
}: {
  chapter: StoryChapter;
  index: number;
  active: boolean;
  numbers: Map<string, number>;
  register: (el: HTMLElement | null) => void;
  onActivate: () => void;
  onCite: (id: string) => void;
}) {
  const methods = chapterMethods(chapter);
  const headingId = `chapter-${chapter.id}`;
  return (
    <section
      ref={register}
      aria-labelledby={headingId}
      aria-current={active ? "step" : undefined}
      className={`scroll-mt-2 space-y-2 border-l-2 pl-3 transition-opacity duration-200 ${
        active ? "border-present opacity-100" : "border-white/10 opacity-60"
      }`}
    >
      <h3 id={headingId}>
        <button
          type="button"
          onClick={onActivate}
          className="text-left text-[14px] leading-snug font-semibold text-ink-1 hover:text-present"
        >
          <span className="mr-1.5 font-mono text-[11px] text-ink-3">{index + 1}</span>
          {chapter.title}
        </button>
      </h3>
      <p className="text-[13px] leading-relaxed text-ink-2">
        {chapter.sentences.map((s, i) => (
          <Sentence key={i} sentence={s} numbers={numbers} onCite={onCite} />
        ))}
      </p>
      {(chapter.raster || chapter.raster_unavailable_reason || methods.length > 0) && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-3">
          {methods.map((m) => (
            <MethodBadge key={m} method={m} />
          ))}
          {chapter.raster && <span>Map: {chapter.raster.label}</span>}
          {!chapter.raster && chapter.raster_unavailable_reason && (
            <span>Map imagery not built here. {chapter.raster_unavailable_reason}</span>
          )}
        </div>
      )}
    </section>
  );
}

function Sentence({
  sentence,
  numbers,
  onCite,
}: {
  sentence: StorySentence;
  numbers: Map<string, number>;
  onCite: (id: string) => void;
}) {
  const cites = (
    <sup className="ml-0.5 whitespace-nowrap">
      {sentence.citations.map((id, i) => (
        <button
          key={id}
          type="button"
          onClick={() => onCite(id)}
          aria-label={`Reference ${numbers.get(id)}`}
          className="px-px font-mono text-[10px] text-present hover:underline"
        >
          {numbers.get(id)}
          {i < sentence.citations.length - 1 ? "," : ""}
        </button>
      ))}
    </sup>
  );
  if (!sentence.available)
    return (
      <span className="text-ink-3 italic">
        [A figure here is not available: {sentence.unavailable_reason}]{cites}{" "}
      </span>
    );
  return (
    <span>
      {sentence.text}
      {cites}{" "}
    </span>
  );
}
