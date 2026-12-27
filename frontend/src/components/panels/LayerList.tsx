import { useMapStore } from "../../store/mapStore";
import type { Layer, LayerIdentity, ModuleId } from "../../types";
import { Icon } from "../ui/Icon";
import { Switch } from "../ui/Switch";

const DOT: Record<LayerIdentity, string> = {
  current: "bg-present",
  historical: "bg-historical",
  environmental: "bg-environmental",
  simulated: "bg-simulated",
  neutral: "bg-ink-2",
};

function LayerRow({ layer }: { layer: Layer }) {
  const visible = useMapStore((s) => s.visibility[layer.id] ?? layer.default_visible);
  const setVisible = useMapStore((s) => s.setVisible);
  return (
    <li className="flex items-start gap-3 py-2">
      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${DOT[layer.identity]}`} />
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-medium text-ink-1">{layer.label}</p>
        <p className="text-[12px] leading-snug text-ink-3">{layer.description}</p>
      </div>
      <Switch
        checked={visible}
        onChange={(v) => setVisible(layer.id, v)}
        label={`Show ${layer.label}`}
        identity={layer.identity}
      />
    </li>
  );
}

/** Unavailable layers are text, not disabled switches: there is nothing to turn on. */
function UnavailableRow({ layer }: { layer: Layer }) {
  const blocked = /^blocked/i.test(layer.unavailable_reason ?? "");
  return (
    <li className="py-2" data-testid={`unavailable-${layer.id}`}>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] text-ink-2">{layer.label}</p>
        <span
          className={`shrink-0 text-[10px] font-medium tracking-wider uppercase ${
            blocked ? "text-alert" : "text-ink-3"
          }`}
        >
          {blocked ? "No open licence" : "Not built"}
        </span>
      </div>
      <p className="text-[12px] leading-snug text-ink-3">{layer.unavailable_reason}</p>
    </li>
  );
}

export function LayerList({ layers, moduleId }: { layers: Layer[]; moduleId: ModuleId }) {
  const inModule = layers.filter((l) => l.modules.includes(moduleId));
  const basemap = inModule.filter((l) => l.group === "basemap");
  const overlays = inModule.filter((l) => l.group !== "basemap" && l.available);
  const pending = inModule.filter((l) => l.group !== "basemap" && !l.available);
  const sections = [
    { title: "Today's map (OpenStreetMap)", items: basemap },
    { title: "Extra layers", items: overlays },
  ].filter((s) => s.items.length > 0);

  return (
    <div className="space-y-5">
      {sections.map((section) => (
        <section key={section.title} aria-label={section.title}>
          <h2 className="mb-1 text-[11px] font-medium tracking-wider text-ink-3 uppercase">
            {section.title}
          </h2>
          <ul className="divide-y divide-white/5">
            {section.items.map((layer) =>
              layer.available ? (
                <LayerRow key={layer.id} layer={layer} />
              ) : (
                <UnavailableRow key={layer.id} layer={layer} />
              ),
            )}
          </ul>
        </section>
      ))}
      {pending.length > 0 && (
        <details className="group">
          <summary className="flex cursor-pointer list-none items-center justify-between text-[11px] font-medium tracking-wider text-ink-3 uppercase hover:text-ink-2">
            Not available ({pending.length})
            <Icon
              name="chevronDown"
              size={14}
              className="transition-transform group-open:rotate-180"
            />
          </summary>
          <ul className="mt-1 divide-y divide-white/5">
            {pending.map((layer) => (
              <UnavailableRow key={layer.id} layer={layer} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
