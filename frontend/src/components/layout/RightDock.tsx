import { AnimatePresence, motion } from "framer-motion";
import { useLayers } from "../../hooks/queries";
import type { ModuleDef } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { LocationCard } from "../panels/LocationCard";

export function RightDock({ module }: { module: ModuleDef }) {
  const selection = useMapStore((s) => s.selection);
  const select = useMapStore((s) => s.select);
  const { data: layers = [] } = useLayers();

  return (
    <AnimatePresence>
      {selection && (
        <motion.aside
          key="right-dock"
          aria-label="Location details"
          initial={{ opacity: 0, x: 16 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: 16 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="panel scrollbar-thin absolute right-[var(--inset)] z-20 w-[var(--dock-right-w)] overflow-y-auto overscroll-contain p-4"
          style={{
            top: "calc(var(--topbar-h) + var(--inset) * 2)",
            maxHeight: "calc(100% - var(--topbar-h) - var(--bottombar-h) - var(--inset) * 4)",
          }}
        >
          <LocationCard
            selection={selection}
            layers={layers}
            moduleId={module.id}
            onClose={() => select(null)}
          />
        </motion.aside>
      )}
    </AnimatePresence>
  );
}
