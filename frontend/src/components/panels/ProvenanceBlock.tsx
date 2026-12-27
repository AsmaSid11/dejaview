import type { Provenance } from "../../types";
import { Icon } from "../ui/Icon";
import { MethodBadge } from "../ui/MethodBadge";

function dateText(p: Provenance): string {
  if (p.observation_date) return p.observation_date;
  if (p.date_range)
    return p.date_range.start === p.date_range.end
      ? p.date_range.start
      : `${p.date_range.start} to ${p.date_range.end}`;
  return "Not recorded";
}

export function ProvenanceBlock({ items }: { items: Provenance[] }) {
  if (items.length === 0) {
    return <p className="text-[12px] text-ink-3">No provenance recorded for this item.</p>;
  }
  return (
    <div className="space-y-3">
      {items.map((p) => {
        const limitations = p.limitations ?? [];
        return (
          <div
            key={p.source_id}
            className="rounded-lg border border-white/5 bg-bg-0/40 p-3"
            aria-label={`Source: ${p.dataset_name}`}
          >
            <div className="mb-2 flex items-start justify-between gap-2">
              <a
                href={p.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[13px] font-medium text-ink-1 hover:text-present"
              >
                {p.dataset_name}
                <Icon name="external" size={12} />
              </a>
              <MethodBadge method={p.method} />
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
              <dt className="text-ink-3">Provider</dt>
              <dd className="text-ink-2">{p.provider}</dd>
              <dt className="text-ink-3">Date</dt>
              <dd className="font-mono text-ink-2">{dateText(p)}</dd>
              <dt className="text-ink-3">Resolution</dt>
              <dd className="text-ink-2">
                {p.resolution_m ? `${p.resolution_m} m` : "Vector, mapping scale varies"}
              </dd>
              <dt className="text-ink-3">Licence</dt>
              <dd className="text-ink-2">{p.licence}</dd>
              <dt className="text-ink-3">Credit</dt>
              <dd className="text-ink-2">{p.attribution}</dd>
            </dl>
            {limitations.length > 0 && (
              <details className="mt-2 text-[12px]">
                <summary className="cursor-pointer text-ink-3 hover:text-ink-2">
                  Limitations ({limitations.length})
                </summary>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-ink-2">
                  {limitations.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              </details>
            )}
            {p.prototype && (
              <p className="mt-2 text-[11px] text-historical">
                Prototype method. Treat as indicative.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
