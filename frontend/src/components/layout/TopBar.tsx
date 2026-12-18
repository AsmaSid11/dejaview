import { Link, NavLink } from "react-router";
import type { Breakpoint } from "../../hooks/useBreakpoint";
import { MODULES, type ModuleDef } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { Icon } from "../ui/Icon";
import { GazetteerSearch } from "./GazetteerSearch";
import { SettingsMenu } from "./SettingsMenu";

function Wordmark() {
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
      <span className="text-[15px] font-semibold tracking-tight text-ink-1">DejaView</span>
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
                  isActive ? "bg-white/8 text-ink-1" : "text-ink-2 hover:text-ink-1"
                }`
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
          className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-2 hover:bg-white/5 hover:text-ink-1"
        >
          <Icon name="layers" />
        </button>
      )}
      {!phone && <Wordmark />}
      {desktop ? (
        <ModuleNav />
      ) : (
        <button
          type="button"
          onClick={() => setSheet(sheet === "modules" ? "none" : "modules")}
          aria-expanded={sheet === "modules"}
          className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1.5 text-[13px] text-ink-1 hover:bg-white/5"
        >
          {module.label}
          <Icon name="chevronDown" size={14} />
        </button>
      )}
      <div className={`ml-auto min-w-0 ${desktop ? "w-80" : "flex-1"}`}>
        <GazetteerSearch placeholder={phone ? "Search" : undefined} />
      </div>
      <SettingsMenu />
    </header>
  );
}
