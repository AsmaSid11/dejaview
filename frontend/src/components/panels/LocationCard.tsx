import { useLakes } from "../../hooks/queries";
import { useMapStore, type Selection } from "../../store/mapStore";
import { LakeAutopsy } from "../lakes/LakeAutopsy";
import { lakeIdForSelection } from "../lakes/lakeUtils";
import type { Layer, ModuleId } from "../../types";
import { formatLatLon } from "../../utils/coords";
import { Icon } from "../ui/Icon";
import { ProvenanceBlock } from "./ProvenanceBlock";

const HIDDEN_TAGS = new Set(["name", "name_en", "osm_type", "rank"]);

function title(selection: Selection): string {
  if (selection.kind === "point") return "Dropped pin";
  if (selection.kind === "place") return selection.name;
  return selection.name ?? `Unnamed ${selection.layerLabel.toLowerCase()} feature`;
}

function subtitle(selection: Selection): string {
  if (selection.kind === "point") return "Coordinates";
  if (selection.kind === "place") return `Gazetteer · ${selection.placeKind}`;
  return selection.layerLabel;
}

const OSM_TYPES: Record<string, string> = { n: "node", w: "way", r: "relation" };

/** Link to the OSM object; gazetteer ids look like `w123`, tile features carry osm_type. */
function osmUrl(selection: Selection): string | null {
  if (selection.kind === "feature") {
    const type = selection.tags.osm_type;
    if (!type || selection.featureId === null) return null;
    return `https://www.openstreetmap.org/${type}/${selection.featureId}`;
  }
  if (selection.kind === "place") {
    const match = /^([nwr])(\d+)$/.exec(selection.osmId);
    if (!match) return null;
    return `https://www.openstreetmap.org/${OSM_TYPES[match[1]!]}/${match[2]}`;
  }
  return null;
}

export function LocationCard({
  selection,
  layers,
  moduleId,
  onClose,
}: {
  selection: Selection;
  layers: Layer[];
  moduleId: ModuleId;
  onClose?: () => void;
}) {
  const format = useMapStore((s) => s.coordFormat);
  const [lon, lat] = selection.lngLat;
  const pending = layers.filter((l) => !l.available && l.modules.includes(moduleId));
  const tags =
    selection.kind === "feature"
      ? Object.entries(selection.tags).filter(([k]) => !HIDDEN_TAGS.has(k))
      : [];
  const osmLink = osmUrl(selection);
  const lakes = useLakes();
  const lakeId = lakeIdForSelection(selection);
  const isLake = !!lakeId && !!lakes.data?.items.some((l) => l.id === lakeId);
  const isWater =
    selection.kind === "feature" ? selection.layerId === "water" : selection.kind === "place";

  return (
    <article className="space-y-4" aria-labelledby="location-title">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-medium tracking-wider text-ink-3 uppercase">
            {subtitle(selection)}
          </p>
          <h2 id="location-title" className="truncate text-lg font-semibold text-ink-1">
            {title(selection)}
          </h2>
          <p className="font-mono text-[12px] text-ink-2">{formatLatLon(lat, lon, format)}</p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location details"
            className="rounded-md p-1.5 text-ink-2 hover:bg-white/5 hover:text-ink-1"
          >
            <Icon name="close" />
          </button>
        )}
      </header>

      {tags.length > 0 && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
          {tags.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-ink-3">{k.replace(/_/g, " ")}</dt>
              <dd className="font-mono text-ink-2">{v}</dd>
            </div>
          ))}
        </dl>
      )}

      {osmLink && (
        <a
          href={osmLink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-[12px] text-present hover:underline"
        >
          View on OpenStreetMap <Icon name="external" size={12} />
        </a>
      )}

      {selection.kind === "point" && (
        <p className="text-[13px] leading-relaxed text-ink-2">
          No OpenStreetMap feature is drawn here. What land cover and water each dataset recorded at
          this point arrives with point inspection in Phase 3.
        </p>
      )}

      {isLake && lakeId && <LakeAutopsy lakeId={lakeId} />}
      {!isLake && selection.kind === "feature" && isWater && lakes.data?.available && (
        <p className="text-[12px] leading-relaxed text-ink-3">
          No lake autopsy for this feature: only named OpenStreetMap water bodies of at least 2 ha
          are measured.
        </p>
      )}
      {!isLake && isWater && lakes.data && !lakes.data.available && (
        <p className="text-[12px] leading-relaxed text-ink-3">
          Past water extent is not built on this machine. Run{" "}
          <code className="font-mono text-ink-2">just lakes</code> for the lake autopsy.
        </p>
      )}

      {selection.kind !== "point" && !isLake && (
        <section aria-label="Source">
          <h3 className="mb-2 text-[11px] font-medium tracking-wider text-ink-3 uppercase">
            Source
          </h3>
          <ProvenanceBlock items={selection.provenance} />
        </section>
      )}

      {pending.length > 0 && (
        <section aria-label="Not available at this point yet">
          <h3 className="mb-1 text-[11px] font-medium tracking-wider text-ink-3 uppercase">
            Not available here yet
          </h3>
          <ul className="space-y-1 text-[12px] text-ink-3">
            {pending.map((l) => (
              <li key={l.id}>
                <span className="text-ink-2">{l.label}.</span> {l.unavailable_reason}
              </li>
            ))}
          </ul>
        </section>
      )}
    </article>
  );
}
