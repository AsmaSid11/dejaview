import { useDatasets, useLayers } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { formatLatLon } from "../../utils/coords";
import { scaleBar } from "../../utils/scale";
import type { ModuleId } from "../../types";
import { AvailabilityStrip } from "../timeline/AvailabilityStrip";
import { TimelineControls } from "../timeline/TimelineControls";
import { Icon } from "../ui/Icon";

function Readout() {
  const pointer = useMapStore((s) => s.pointer);
  const camera = useMapStore((s) => s.camera);
  const format = useMapStore((s) => s.coordFormat);
  const at = pointer ?? camera;
  return (
    <p className="font-mono text-[11px] whitespace-nowrap text-ink-2" aria-live="off">
      <span className="mr-1.5 text-ink-3">{pointer ? "Cursor" : "Centre"}</span>
      {formatLatLon(at.lat, at.lon, format)}
    </p>
  );
}

function ScaleBar() {
  const camera = useMapStore((s) => s.camera);
  const { widthPx, label } = scaleBar(camera.lat, camera.zoom);
  return (
    <div className="flex items-end gap-1.5" aria-label={`Scale: ${label}`}>
      <span
        className="h-1.5 border-x border-b border-ink-2"
        style={{ width: widthPx }}
        aria-hidden="true"
      />
      <span className="font-mono text-[11px] leading-none text-ink-2">{label}</span>
    </div>
  );
}

function ActiveLayerChips({ moduleId }: { moduleId: ModuleId }) {
  const { data: layers = [] } = useLayers();
  const visibility = useMapStore((s) => s.visibility);
  const setVisible = useMapStore((s) => s.setVisible);
  const active = layers.filter(
    (l) => l.available && l.modules.includes(moduleId) && (visibility[l.id] ?? l.default_visible),
  );
  return (
    <ul
      className="scrollbar-thin flex min-w-0 gap-1.5 overflow-x-auto"
      aria-label="Layers on the map"
    >
      {active.map((l) => (
        <li key={l.id}>
          <button
            type="button"
            onClick={() => setVisible(l.id, false)}
            aria-label={`Hide ${l.label}`}
            className="group inline-flex items-center gap-1 rounded-full border border-white/10 px-2 py-0.5 text-[11px] whitespace-nowrap text-ink-2 hover:border-white/20 hover:text-ink-1"
          >
            {l.label}
            <Icon name="close" size={10} className="opacity-50 group-hover:opacity-100" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function BottomBar({ compact, moduleId }: { compact: boolean; moduleId: ModuleId }) {
  const { data: datasets, isLoading } = useDatasets();
  const timeMachine = moduleId === "time-machine";
  return (
    <footer
      className="panel absolute right-[var(--inset)] bottom-[var(--inset)] left-[var(--inset)] z-20 flex flex-col justify-between px-3 pt-2 pb-1.5"
      style={{ height: "var(--bottombar-h)" }}
    >
      <div className="scrollbar-thin min-h-0 overflow-x-auto overflow-y-hidden">
        <div style={{ minWidth: compact ? 480 : 0 }}>
          {isLoading || !datasets ? (
            <div className="skeleton h-8 rounded" aria-hidden="true" />
          ) : (
            <AvailabilityStrip datasets={datasets} compact={compact} pickable={timeMachine} />
          )}
        </div>
      </div>
      <div className="flex min-w-0 items-center gap-4 overflow-hidden border-t border-white/5 pt-1.5">
        {timeMachine && <TimelineControls />}
        <Readout />
        <ScaleBar />
        {!compact && (
          <div className="ml-auto min-w-0">
            <ActiveLayerChips moduleId={moduleId} />
          </div>
        )}
      </div>
    </footer>
  );
}
