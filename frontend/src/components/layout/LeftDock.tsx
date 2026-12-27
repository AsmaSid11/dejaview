import type { ModuleDef } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { DockContent } from "../panels/DockContent";
import { Icon } from "../ui/Icon";

export function LeftDock({ module }: { module: ModuleDef }) {
  const open = useMapStore((s) => s.leftDockOpen);
  const setLeftDock = useMapStore((s) => s.setLeftDock);

  return (
    <aside
      aria-label="Details"
      className="pointer-events-none absolute left-[var(--inset)] z-20 flex items-start"
      style={{
        top: "calc(var(--topbar-h) + var(--inset) * 2)",
        bottom: "calc(var(--bottombar-h) + var(--inset) * 2)",
      }}
    >
      {open ? (
        <div className="panel pointer-events-auto flex max-h-full w-[var(--dock-left-w)] flex-col">
          <button
            type="button"
            aria-label="Hide panel"
            title="Hide panel"
            onClick={() => setLeftDock(false)}
            className="absolute top-2.5 right-2.5 z-10 grid h-8 w-8 place-items-center rounded-lg text-ink-3 hover:bg-white/5 hover:text-ink-1"
          >
            <Icon name="chevronLeft" />
          </button>
          <div className="scrollbar-thin min-h-0 overflow-y-auto overscroll-contain p-4 [&_h1]:pr-9">
            <DockContent module={module} />
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setLeftDock(true)}
          className="panel pointer-events-auto flex h-11 items-center gap-1.5 px-3 text-[13px] text-ink-1 hover:text-present"
        >
          Show panel
          <Icon name="chevronRight" size={16} />
        </button>
      )}
    </aside>
  );
}
