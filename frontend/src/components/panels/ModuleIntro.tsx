import type { ModuleDef } from "../../modules/registry";

export function ModuleIntro({ module }: { module: ModuleDef }) {
  return (
    <section aria-labelledby="module-title" className="space-y-2">
      <p className="text-[11px] font-medium tracking-wider text-present uppercase">
        {module.label}
      </p>
      <h1 id="module-title" className="text-[17px] leading-snug font-semibold text-ink-1">
        {module.title}
      </h1>
      <p className="text-[13px] leading-relaxed text-ink-2">{module.intro}</p>
      <p className="border-l-2 border-historical/50 pl-2.5 text-[12px] leading-relaxed text-ink-3">
        {module.status}
      </p>
    </section>
  );
}
