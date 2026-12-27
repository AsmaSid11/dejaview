import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { useLayers } from "../../hooks/queries";
import { useMapStore } from "../../store/mapStore";
import { Icon } from "../ui/Icon";
import { Switch } from "../ui/Switch";

function showAttribution() {
  const attrib = document.querySelector<HTMLElement>(".maplibregl-ctrl-attrib");
  if (!attrib) return;
  attrib.classList.add("maplibregl-compact-show");
  attrib.querySelector<HTMLElement>("a")?.focus();
}

export function SettingsMenu() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { data: layers = [] } = useLayers();
  const labels = layers.find((l) => l.id === "labels");
  const labelsOn = useMapStore((s) =>
    labels ? (s.visibility[labels.id] ?? labels.default_visible) : false,
  );
  const setVisible = useMapStore((s) => s.setVisible);
  const format = useMapStore((s) => s.coordFormat);
  const setFormat = useMapStore((s) => s.setCoordFormat);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        aria-label="Map settings"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        className="grid h-9 w-9 place-items-center rounded-lg text-ink-2 hover:bg-white/5 hover:text-ink-1"
      >
        <Icon name="settings" />
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Map settings"
          className="panel absolute top-full right-0 z-50 mt-2 w-72 space-y-4 p-4"
        >
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-[13px] text-ink-1">Place and water names</p>
              {labels && !labels.available && (
                <p className="text-[11px] text-ink-3">{labels.unavailable_reason}</p>
              )}
            </div>
            {labels?.available && (
              <Switch
                checked={labelsOn}
                onChange={(v) => setVisible(labels.id, v)}
                label="Show place and water names"
              />
            )}
          </div>

          <fieldset>
            <legend className="mb-1.5 text-[13px] text-ink-1">Coordinate format</legend>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-bg-0/60 p-1">
              {(
                [
                  ["decimal", "Decimal"],
                  ["dms", "Deg Min Sec"],
                ] as const
              ).map(([value, label]) => (
                <label
                  key={value}
                  className={`cursor-pointer rounded-md px-2 py-1 text-center text-[12px] has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-present ${
                    format === value ? "bg-surface-2 text-ink-1" : "text-ink-2 hover:text-ink-1"
                  }`}
                >
                  <input
                    type="radio"
                    name="coord-format"
                    value={value}
                    checked={format === value}
                    onChange={() => setFormat(value)}
                    className="sr-only"
                  />
                  {label}
                </label>
              ))}
            </div>
          </fieldset>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              showAttribution();
            }}
            className="flex w-full items-center justify-between text-[13px] text-ink-2 hover:text-ink-1"
          >
            Show map data credits
            <Icon name="info" size={16} />
          </button>
          <Link
            to="/about"
            className="flex w-full items-center justify-between text-[13px] text-ink-2 hover:text-ink-1"
          >
            About the data and methods
            <Icon name="chevronRight" size={16} />
          </Link>
        </div>
      )}
    </div>
  );
}
