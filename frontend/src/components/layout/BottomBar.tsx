import { TimePlayer } from "../timeline/TimePlayer";

/** The Time Machine player. Other tabs leave the space to the map. */
export function BottomBar({ compact }: { compact: boolean }) {
  return (
    <section
      aria-label="Travel through time"
      className="panel absolute right-[var(--inset)] bottom-[var(--inset)] left-[var(--inset)] z-20 flex flex-col justify-center px-4"
      style={{ height: "var(--bottombar-h)" }}
    >
      <TimePlayer compact={compact} />
    </section>
  );
}
