import type { CSSProperties } from "react";
import { useMapStore } from "../../store/mapStore";
import type { ChangeReport } from "../../types";

/** Legend and artefact caveat for the change overlay, kept on the map while it is shown. */
export function ChangeMapNote({ report, style }: { report: ChangeReport; style: CSSProperties }) {
  const setChange = useMapStore((s) => s.setChange);
  return (
    <div className="pointer-events-none absolute z-20 flex justify-center px-3" style={style}>
      <div
        role="note"
        aria-label="Change overlay"
        className="panel pointer-events-auto max-w-[min(560px,100%)] px-3 py-2 text-[11px]"
      >
        <div className="flex items-start justify-between gap-3">
          <ul className="flex flex-wrap gap-x-3 gap-y-1">
            {report.overlay_legend.map((item) => (
              <li key={item.label} className="flex items-center gap-1.5 text-ink-1">
                <span
                  aria-hidden
                  className="h-2.5 w-2.5 rounded-sm"
                  style={{ background: item.color }}
                />
                {item.label}
              </li>
            ))}
          </ul>
          <button
            type="button"
            onClick={() => setChange({ overlay: false })}
            className="-mt-0.5 shrink-0 rounded px-1.5 py-0.5 text-ink-3 hover:bg-white/5 hover:text-ink-1"
          >
            Hide
          </button>
        </div>
        <p className="mt-1 leading-snug text-ink-3">
          {report.from_epoch.label} to {report.to_epoch.label}, {report.pixel_size_m} m pixels.
          Scattered single pixels on shorelines and field edges are registration and season
          artefacts, not change.
        </p>
      </div>
    </div>
  );
}
