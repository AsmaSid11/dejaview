import { useLayers } from "../../hooks/queries";
import type { ModuleDef } from "../../modules/registry";
import { useMapStore } from "../../store/mapStore";
import { ChangePanel, DisappearedViewToggle } from "../change/ChangePanel";
import { GhostEpochPicker, LakePanel } from "../lakes/LakePanel";
import { ScenariosPanel } from "../scenarios/ScenariosPanel";
import { StoriesPanel } from "../stories/StoriesPanel";
import { SystemsPanel, SystemsTabs } from "../systems/SystemsPanel";
import { TimelinePanel } from "../timeline/TimelinePanel";
import { EmptyState } from "../ui/EmptyState";
import { Skeleton } from "../ui/Skeleton";
import { LayerList } from "./LayerList";
import { Legend } from "./Legend";
import { ModuleIntro } from "./ModuleIntro";

/** Shared body of the desktop left dock and the tablet/phone layers sheet. */
export function DockContent({
  module,
  section,
}: {
  module: ModuleDef;
  section: "layers" | "legend" | "both";
}) {
  const { data: layers, isLoading, isError, error, refetch } = useLayers();
  const changeView = useMapStore((s) => s.change.view);
  const reading = useMapStore((s) => s.story.id !== null) && module.id === "stories";

  let body;
  if (isLoading) body = <Skeleton rows={5} />;
  else if (isError || !layers)
    body = (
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
    body = (
      <>
        {section !== "legend" && <LayerList layers={layers} moduleId={module.id} />}
        {section === "both" && <hr className="border-white/5" />}
        {section !== "layers" && (
          <section aria-label="Legend">
            {section === "both" && (
              <h3 className="mb-2 text-[11px] font-medium tracking-wider text-ink-3 uppercase">
                Legend
              </h3>
            )}
            <Legend layers={layers} moduleId={module.id} />
          </section>
        )}
      </>
    );

  return (
    <div className="space-y-6">
      {!(reading && section !== "legend") && <ModuleIntro module={module} />}
      {module.id === "stories" && section !== "legend" && <StoriesPanel />}
      {module.id === "disappeared" && section !== "legend" && (
        <>
          <DisappearedViewToggle />
          {changeView === "areas" ? <ChangePanel /> : <LakePanel />}
        </>
      )}
      {module.id === "time-machine" && section !== "legend" && <TimelinePanel />}
      {module.id === "time-machine" && section !== "legend" && <GhostEpochPicker />}
      {module.id === "scenarios" && section !== "legend" && <ScenariosPanel />}
      {module.id === "invisible-city" && section !== "legend" && (
        <>
          <SystemsTabs />
          <SystemsPanel />
        </>
      )}
      {body}
    </div>
  );
}
