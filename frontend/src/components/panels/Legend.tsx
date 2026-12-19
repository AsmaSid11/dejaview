import { useMapStore } from "../../store/mapStore";
import type { Layer, LegendItem, ModuleId } from "../../types";
import { MethodBadge } from "../ui/MethodBadge";

function Swatch({ item }: { item: LegendItem }) {
  const c = item.color;
  switch (item.shape) {
    case "fill":
      return (
        <span className="h-3.5 w-5 rounded-sm border border-white/15" style={{ background: c }} />
      );
    case "line":
      return <span className="h-0.5 w-5 rounded" style={{ background: c }} />;
    case "dashed-line":
      return <span className="h-0 w-5 border-t-2 border-dashed" style={{ borderColor: c }} />;
    case "dotted-line":
      return <span className="h-0 w-5 border-t-2 border-dotted" style={{ borderColor: c }} />;
    case "point":
      return <span className="mx-1.5 h-2.5 w-2.5 rounded-full" style={{ background: c }} />;
    case "label":
      return (
        <span className="w-5 text-center text-[11px] font-medium" style={{ color: c }}>
          Aa
        </span>
      );
  }
}

export function Legend({ layers, moduleId }: { layers: Layer[]; moduleId: ModuleId }) {
  const visibility = useMapStore((s) => s.visibility);
  const shown = layers.filter(
    (l) => l.available && l.modules.includes(moduleId) && (visibility[l.id] ?? l.default_visible),
  );

  if (shown.length === 0) {
    return <p className="text-[13px] text-ink-2">No layers are switched on.</p>;
  }

  return (
    <ul className="space-y-4">
      {shown.map((layer) => {
        const p = layer.provenance[0];
        return (
          <li key={layer.id}>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <p className="text-[13px] font-medium text-ink-1">{layer.label}</p>
              {p && <MethodBadge method={p.method} />}
            </div>
            <ul className="space-y-1">
              {layer.legend.map((item) => (
                <li key={item.label} className="flex items-center gap-2.5 text-[12px] text-ink-2">
                  <span className="flex w-5 items-center justify-center">
                    <Swatch item={item} />
                  </span>
                  {item.label}
                </li>
              ))}
            </ul>
            {p && (
              <p className="mt-1.5 text-[11px] text-ink-3">
                {p.dataset_name}
                {p.observation_date ? ` · snapshot ${p.observation_date}` : " · date not recorded"}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
