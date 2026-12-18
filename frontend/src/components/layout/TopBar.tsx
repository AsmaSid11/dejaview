import { Link, NavLink } from "react-router";
import type { Breakpoint } from "../../hooks/useBreakpoint";
import { MODULES, type ModuleDef } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { Icon } from "../ui/Icon";
import { GazetteerSearch } from "./GazetteerSearch";
import { SettingsMenu } from "./SettingsMenu";

function Wordmark({ variant }: { variant: "full" | "name" | "mark" }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2" aria-label="DejaView home">
      <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="11" fill="none" stroke="#52D6E8" strokeWidth="2" />
        <circle
          cx="16"
          cy="16"
          r="5.5"
          fill="none"
          stroke="#E7AD65"
          strokeWidth="2"
          strokeDasharray="3 2.5"
        />
      </svg>
      {variant !== "mark" && (
        <span className="flex flex-col leading-none">
          <span className="text-[15px] font-semibold tracking-tight text-ink-1">DejaView</span>
          {variant === "full" && (
            <span className="mt-0.5 text-[10px] text-ink-3">
              You’ve seen this place before. Just not like this.
            </span>
          )}
        </span>
      )}
    </Link>
  );
}

export function ModuleNav({
  onNavigate,
  vertical = false,
}: {
  onNavigate?: () => void;
  vertical?: boolean;
}) {
  return (
    <nav aria-label="Modules">
      <ul className={vertical ? "space-y-1" : "flex gap-0.5"}>
        {MODULES.map((m) => (
          <li key={m.id}>
            <NavLink
              to={m.path}
              end
              onClick={onNavigate}
              className={({ isActive }) =>
                `block rounded-md px-2.5 py-1.5 text-[13px] whitespace-nowrap transition-colors ${
                  vertical ? "py-2.5 text-[15px]" : ""
                } ${isActive ? "bg-white/8 text-ink-1" : "text-ink-2 hover:text-ink-1"}`
              }
            >
              {m.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function TopBar({ breakpoint, module }: { breakpoint: Breakpoint; module: ModuleDef }) {
  const setSheet = useMapStore((s) => s.setSheet);
  const sheet = useMapStore((s) => s.sheet);
  const desktop = breakpoint === "desktop";
  const phone = breakpoint === "phone";

  return (
    <header
      className={`panel absolute top-[var(--inset)] right-[var(--inset)] left-[var(--inset)] z-30 flex items-center ${
        phone ? "gap-1 px-1.5" : "gap-3 px-3"
      }`}
      style={{ height: "var(--topbar-h)" }}
    >
      {!desktop && (
        <button
          type="button"
          aria-label="Layers and legend"
          aria-expanded={sheet === "layers"}
          onClick={() => setSheet(sheet === "layers" ? "none" : "layers")}
          className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-ink-2 hover:bg-white/5 hover:text-ink-1"
        >
          <Icon name="layers" />
        </button>
      )}
      <Wordmark variant={desktop ? "full" : phone ? "mark" : "name"} />
      {phone ? (
        <button
          type="button"
          onClick={() => setSheet(sheet === "modules" ? "none" : "modules")}
          aria-expanded={sheet === "modules"}
          aria-label={`Module: ${module.label}. Change module`}
          className="flex h-11 shrink-0 items-center gap-1 rounded-md px-2 text-[13px] text-ink-1 hover:bg-white/5"
        >
          {module.label}
          <Icon name="chevronDown" size={14} />
        </button>
      ) : (
        <div className={`scrollbar-thin min-w-0 overflow-x-auto ${desktop ? "" : "flex-1"}`}>
          <ModuleNav />
        </div>
      )}
      <div className={`ml-auto min-w-0 ${desktop ? "w-80" : phone ? "flex-1" : "w-52 shrink-0"}`}>
        <GazetteerSearch placeholder={phone ? "Search" : undefined} />
      </div>
      <SettingsMenu />
    </header>
  );
}
