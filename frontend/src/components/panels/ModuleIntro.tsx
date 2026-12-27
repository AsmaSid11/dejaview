import type { ModuleDef } from "../../modules/registry";

export function ModuleIntro({ module }: { module: ModuleDef }) {
  return (
    <section aria-labelledby="module-title" className="space-y-1.5">
      <h1 id="module-title" className="text-[19px] leading-snug font-semibold text-ink-1">
        {module.title}
      </h1>
      <p className="text-[14px] leading-relaxed text-ink-2">{module.intro}</p>
    </section>
  );
}
