import { motion } from "framer-motion";
import { useRef, useState, type ReactNode } from "react";
import { Icon } from "../ui/Icon";

/**
 * Bottom sheet with two snap points (fractions of the viewport height).
 * Drag the handle, or press it to switch between snaps.
 */
export function Sheet({
  label,
  snaps = [0.45, 0.92],
  onClose,
  children,
}: {
  label: string;
  snaps?: [number, number];
  onClose: () => void;
  children: ReactNode;
}) {
  const [snap, setSnap] = useState(0);
  const [dragH, setDragH] = useState<number | null>(null);
  const start = useRef<{ y: number; h: number } | null>(null);
  const dragged = useRef(false);
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const height = dragH ?? snaps[snap]! * vh;

  const endDrag = () => {
    if (dragH === null) return;
    const fraction = dragH / vh;
    if (fraction < snaps[0] * 0.6) onClose();
    else setSnap(Math.abs(fraction - snaps[0]) < Math.abs(fraction - snaps[1]) ? 0 : 1);
    setDragH(null);
    start.current = null;
  };

  return (
    <motion.section
      role="dialog"
      aria-label={label}
      initial={{ y: "100%" }}
      animate={{ y: 0 }}
      exit={{ y: "100%" }}
      transition={{ duration: 0.22, ease: "easeOut" }}
      className="panel absolute inset-x-0 bottom-0 z-40 flex flex-col rounded-b-none"
      style={{ height, transition: dragH === null ? "height 200ms ease-out" : "none" }}
    >
      <div className="flex items-center justify-between px-3 pt-1.5">
        <span className="w-8" />
        <button
          type="button"
          aria-label={snap === 0 ? `Expand ${label}` : `Shrink ${label}`}
          className="flex h-6 w-16 touch-none items-center justify-center"
          onClick={() => {
            if (dragged.current) dragged.current = false;
            else setSnap(snap === 0 ? 1 : 0);
          }}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = { y: e.clientY, h: height };
            dragged.current = false;
          }}
          onPointerMove={(e) => {
            if (!start.current) return;
            const dy = e.clientY - start.current.y;
            if (Math.abs(dy) > 4) {
              dragged.current = true;
              setDragH(Math.min(vh * 0.95, Math.max(80, start.current.h - dy)));
            }
          }}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <span className="h-1 w-10 rounded-full bg-ink-3/60" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${label}`}
          className="grid h-8 w-8 place-items-center rounded-md text-ink-2 hover:bg-white/5"
        >
          <Icon name="close" size={16} />
        </button>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-1 pb-6">
        {children}
      </div>
    </motion.section>
  );
}
