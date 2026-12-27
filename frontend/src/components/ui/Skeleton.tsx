export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="skeleton h-5 w-9 rounded-full" />
          <div className="skeleton h-3 flex-1 rounded" style={{ maxWidth: `${80 - i * 12}%` }} />
        </div>
      ))}
    </div>
  );
}
