import type { ReactNode } from "react";
import { Icon } from "./Icon";

/** Detail for people who want it, closed for everyone else. */
export function Disclosure({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-t border-white/8">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-[13.5px] text-ink-1 hover:text-present">
        {title}
        <Icon
          name="chevronDown"
          size={16}
          className="text-ink-3 transition-transform group-open:rotate-180"
        />
      </summary>
      <div className="space-y-4 pt-1 pb-4">{children}</div>
    </details>
  );
}
