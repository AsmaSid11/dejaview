import type { ReactNode } from "react";
import { useMapStore } from "../../store/mapStore";
import { Command, EmptyState } from "../ui/EmptyState";
import { Icon } from "../ui/Icon";

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center p-6">
      <div className="panel pointer-events-auto w-full max-w-md p-5">{children}</div>
    </div>
  );
}

export function ApiUnreachable({ onRetry, message }: { onRetry: () => void; message?: string }) {
  return (
    <Card>
      <EmptyState
        tone="alert"
        title="The DejaView API is not reachable"
        action={<RetryButton onClick={onRetry} />}
      >
        <p>
          Start it with <Command>just dev</Command> (API on port 8000, web on 5173).
        </p>
        {message && <p className="mt-1 font-mono text-[11px] text-ink-3">{message}</p>}
      </EmptyState>
    </Card>
  );
}

function RetryButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1 text-[12px] text-ink-1 hover:bg-white/5"
    >
      <Icon name="refresh" size={14} /> Try again
    </button>
  );
}

export function MapStatusOverlay({ onRetry }: { onRetry: () => void }) {
  const status = useMapStore((s) => s.basemapStatus);
  const error = useMapStore((s) => s.basemapError);

  if (status === "loading") {
    return (
      <div
        role="progressbar"
        aria-label="Loading basemap"
        className="pointer-events-none absolute inset-x-0 top-0 z-50 h-0.5 overflow-hidden"
      >
        <div className="progress-bar h-full w-1/3 bg-present" />
      </div>
    );
  }
  if (status === "missing") {
    return (
      <Card>
        <EmptyState title="The basemap has not been built on this machine">
          <p>
            Run <Command>just tiles-basemap</Command>. It downloads the OpenStreetMap Southern Zone
            extract from Geofabrik once (about 560 MB), clips it to Hyderabad and writes a PMTiles
            archive. Docker must be running.
          </p>
          <p className="mt-2">
            Panels, search and the data timeline still work without it; they say what is missing.
          </p>
        </EmptyState>
      </Card>
    );
  }
  if (status === "error") {
    return (
      <Card>
        <EmptyState
          tone="alert"
          title="The basemap did not load"
          action={<RetryButton onClick={onRetry} />}
        >
          <p className="font-mono text-[11px]">{error}</p>
        </EmptyState>
      </Card>
    );
  }
  return null;
}
