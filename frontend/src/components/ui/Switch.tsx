import type { LayerIdentity } from "../../types";

const ON: Record<LayerIdentity, string> = {
  current: "bg-present",
  historical: "bg-historical",
  environmental: "bg-environmental",
  simulated: "bg-simulated",
  neutral: "bg-ink-2",
};

export function Switch({
  checked,
  onChange,
  label,
  identity = "neutral",
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  identity?: LayerIdentity;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`hit relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200 ${
        checked ? ON[identity] : "bg-surface-2"
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-bg-0 shadow transition-transform duration-200 ${
          checked ? "translate-x-[18px]" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}
