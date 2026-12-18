import type { ReactNode } from "react";

export function EmptyState({
  title,
  children,
  action,
  tone = "neutral",
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  tone?: "neutral" | "alert";
}) {
  return (
    <div role={tone === "alert" ? "alert" : "status"} className="space-y-2">
      <p className={`text-sm font-medium ${tone === "alert" ? "text-alert" : "text-ink-1"}`}>
        {title}
      </p>
      {children && <div className="text-[13px] leading-relaxed text-ink-2">{children}</div>}
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

export function Command({ children }: { children: string }) {
  return (
    <code className="rounded bg-bg-0/80 px-1.5 py-0.5 font-mono text-[12px] text-present">
      {children}
    </code>
  );
}
