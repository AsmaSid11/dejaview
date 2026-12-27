import { lazy, Suspense } from "react";
import { Link } from "react-router";
import { useLayers } from "../../hooks/queries";
import type { ModuleDef } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { GrowthCard } from "../timeline/GrowthCard";
import { Disclosure } from "../ui/Disclosure";
import { ErrorBoundary } from "../ui/ErrorBoundary";
import { EmptyState } from "../ui/EmptyState";
import { Skeleton } from "../ui/Skeleton";
import { LayerList } from "./LayerList";
import { Legend } from "./Legend";
import { ModuleIntro } from "./ModuleIntro";

const ChangePanel = lazy(() =>
  import("../change/ChangePanel").then((m) => ({ default: m.ChangePanel })),
);
const DisappearedViewToggle = lazy(() =>
  import("../change/ChangePanel").then((m) => ({ default: m.DisappearedViewToggle })),
);

const LakePanel = lazy(() => import("../lakes/LakePanel").then((m) => ({ default: m.LakePanel })));

const ScenariosPanel = lazy(() =>
  import("../scenarios/ScenariosPanel").then((m) => ({ default: m.ScenariosPanel })),
);

const StoriesPanel = lazy(() =>
  import("../stories/StoriesPanel").then((m) => ({ default: m.StoriesPanel })),
);

const SystemsPanel = lazy(() =>
  import("../systems/SystemsPanel").then((m) => ({ default: m.SystemsPanel })),
);
const SystemsTabs = lazy(() =>
  import("../systems/SystemsPanel").then((m) => ({ default: m.SystemsTabs })),
);

const CompareYears = lazy(() =>
  import("../timeline/TimelinePanel").then((m) => ({ default: m.CompareYears })),
);
const TimelineSources = lazy(() =>
  import("../timeline/TimelinePanel").then((m) => ({ default: m.TimelineSources })),
);

/** Shared body of the desktop panel and the tablet and phone sheet: the answer first, then what
 *  the map can show, then how we know. */
export function DockContent({ module, sheet = false }: { module: ModuleDef; sheet?: boolean }) {
  const { data: layers, isLoading, isError, error, refetch } = useLayers();
  const changeView = useMapStore((s) => s.change.view);
  const reading = useMapStore((s) => s.story.id !== null) && module.id === "stories";
  const timeMachine = module.id === "time-machine";

  let layerList;
  if (isLoading) layerList = <Skeleton rows={5} />;
  else if (isError || !layers)
    layerList = (
      <EmptyState
        tone="alert"
        title="Layers could not be loaded"
        action={
          <button
            type="button"
            onClick={() => refetch()}
            className="rounded-md border border-white/10 px-2.5 py-1 text-[12px] text-ink-1 hover:bg-white/5"
          >
            Try again
          </button>
        }
      >
        {error?.message}
      </EmptyState>
    );
  else
    layerList = (
      <>
        <LayerList layers={layers} moduleId={module.id} />
        <section aria-label="Legend">
          <h2 className="mb-2 text-[13px] font-medium text-ink-1">What the colours mean</h2>
          <Legend layers={layers} moduleId={module.id} />
        </section>
      </>
    );

  return (
    <div className="space-y-5">
      {/* On small screens the Time Machine headline is already on the map. */}
      {timeMachine ? !sheet && <GrowthCard /> : !reading && <ModuleIntro module={module} />}
      <ErrorBoundary what="This panel" resetKey={module.id}>
        <Suspense fallback={<Skeleton rows={4} />}>
          <div className="space-y-6 empty:hidden">
            {module.id === "stories" && <StoriesPanel />}
            {module.id === "disappeared" && (
              <>
                <DisappearedViewToggle />
                {changeView === "areas" ? <ChangePanel /> : <LakePanel />}
              </>
            )}
            {module.id === "scenarios" && <ScenariosPanel />}
            {module.id === "invisible-city" && (
              <>
                <SystemsTabs />
                <SystemsPanel />
              </>
            )}
          </div>
          <div>
            {timeMachine && <CompareYears />}
            <Disclosure title="Map layers">{layerList}</Disclosure>
            <Disclosure title="How do we know?">
              <p className="text-[13px] leading-relaxed text-ink-2">{module.status}</p>
              {timeMachine && <TimelineSources />}
              <Link to="/about" className="text-[13px] text-present underline underline-offset-2">
                All sources and methods
              </Link>
            </Disclosure>
          </div>
        </Suspense>
      </ErrorBoundary>
    </div>
  );
}
