import { AnimatePresence, motion } from "framer-motion";
import type { ModuleDef } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { DockContent } from "../panels/DockContent";
import { Icon, type IconName } from "../ui/Icon";

function RailButton({
  icon,
  label,
  active,
  onClick,
}: {
  icon: IconName;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={onClick}
      className={`grid h-9 w-9 place-items-center rounded-lg transition-colors ${
        active ? "bg-white/8 text-present" : "text-ink-2 hover:bg-white/5 hover:text-ink-1"
      }`}
    >
      <Icon name={icon} />
    </button>
  );
}

export function LeftDock({ module }: { module: ModuleDef }) {
  const open = useMapStore((s) => s.leftDockOpen);
  const section = useMapStore((s) => s.leftSection);
  const setLeftDock = useMapStore((s) => s.setLeftDock);

  const pick = (next: "layers" | "legend") => setLeftDock(!(open && section === next), next);

  return (
    <aside
      aria-label="Module and layers"
      className="absolute left-[var(--inset)] z-20 flex gap-2"
      style={{
        top: "calc(var(--topbar-h) + var(--inset) * 2)",
        bottom: "calc(var(--bottombar-h) + var(--inset) * 2)",
      }}
    >
      <div className="panel flex w-[var(--rail-w)] flex-col items-center gap-1 py-1.5">
        <RailButton
          icon="layers"
          label="Layers"
          active={open && section === "layers"}
          onClick={() => pick("layers")}
        />
        <RailButton
          icon="legend"
          label="Legend"
          active={open && section === "legend"}
          onClick={() => pick("legend")}
        />
        <div className="mt-auto">
          <RailButton
            icon={open ? "chevronLeft" : "chevronRight"}
            label={open ? "Collapse panel" : "Expand panel"}
            active={false}
            onClick={() => setLeftDock(!open)}
          />
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="dock"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2, ease: "easeOut" }}
            className="panel scrollbar-thin w-[var(--dock-left-w)] overflow-y-auto overscroll-contain p-4"
          >
            <DockContent module={module} section={section} />
          </motion.div>
        )}
      </AnimatePresence>
    </aside>
  );
}
