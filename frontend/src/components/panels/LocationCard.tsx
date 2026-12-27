import { useInspect, useLakes } from "../../hooks/queries";
import { useMapStore, type Selection } from "../../store/mapStore";
import { formatLatLon } from "../../utils/coords";
import { AreaSentences } from "../change/AreaSentences";
import { areaName } from "../change/changeUtils";
import { useChangeReport } from "../change/useChangeReport";
import { InspectPanel } from "../inspect/InspectPanel";
import { askedPoint } from "../inspect/inspectUtils";
import { placeName } from "../inspect/placeWords";
import { LakeAutopsy } from "../lakes/LakeAutopsy";
import { lakeIdForSelection } from "../lakes/lakeUtils";
import { ConfidenceChip } from "../ui/ConfidenceChip";
import { Icon } from "../ui/Icon";
import { ProvenanceBlock } from "./ProvenanceBlock";

const HIDDEN_TAGS = new Set(["name", "name_en", "osm_type", "rank"]);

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

/** Coordinates, map tags and the map's own source, shown inside "How do we know?". */
function MapFacts({ selection, source }: { selection: Selection; source: boolean }) {
  const format = useMapStore((s) => s.coordFormat);
  const [lon, lat] = selection.lngLat;
  const tags =
    selection.kind === "feature"
      ? Object.entries(selection.tags).filter(([k]) => !HIDDEN_TAGS.has(k))
      : [];
  const link = osmUrl(selection);
  return (
    <div className="space-y-2 text-[12.5px]">
      <h3 className="text-[13px] font-medium text-ink-1">This spot on the map</h3>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-ink-3">Coordinates</dt>
        <dd className="text-ink-2">{formatLatLon(lat, lon, format)}</dd>
        {tags.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-3">{k.replace(/_/g, " ")}</dt>
            <dd className="text-ink-2">{v}</dd>
          </div>
        ))}
      </dl>
      {link && (
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 text-present hover:underline"
        >
          View on OpenStreetMap <Icon name="external" size={12} />
        </a>
      )}
      {source && selection.kind !== "point" && <ProvenanceBlock items={selection.provenance} />}
    </div>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/_/g, " ");

export function LocationCard({
  selection,
  onClose,
}: {
  selection: Selection;
  onClose?: () => void;
}) {
  const lakes = useLakes();
  const lakeId = lakeIdForSelection(selection);
  const isLake = !!lakeId && !!lakes.data?.items.some((l) => l.id === lakeId);
  // Wait for the lake list, so a lake does not first show the answer for a single spot.
  const waiting = !!lakeId && lakes.isLoading;
  const point = askedPoint(selection);
  const { data } = useInspect(isLake || waiting ? null : point);

  // Wards share their OSM id with the change report, so a searched ward gets figures for all of it.
  const wards = useChangeReport(selection.kind === "place" && !isLake && !waiting).report.data;
  const ward =
    selection.kind === "place" ? wards?.areas.find((a) => a.id === selection.osmId) : undefined;

  const spot = placeName(data?.location);
  const name = selection.kind === "point" ? null : selection.name;
  const title = ward ? areaName(ward).title : (name ?? spot.title);
  const above = isLake
    ? "Lake"
    : selection.kind === "place"
      ? ward
        ? areaName(ward).ward
        : selection.placeKind.includes("=")
          ? "Area"
          : capital(selection.placeKind)
      : name
        ? spot.title === name
          ? spot.above
          : spot.title
        : spot.above;
  const unmeasuredWater =
    !isLake && !waiting && selection.kind === "feature" && selection.layerId === "water";
  const facts = (
    <>
      {ward && wards && (
        <div className="space-y-2">
          <h3 className="text-[13px] font-medium text-ink-1">The whole neighbourhood</h3>
          {ward.confidence && <ConfidenceChip confidence={ward.confidence} />}
          <ProvenanceBlock items={wards.provenance} />
        </div>
      )}
      <MapFacts selection={selection} source={!isLake} />
    </>
  );

  return (
    <article className="space-y-3" aria-labelledby="location-title">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          {above && <p className="text-[12.5px] text-ink-3">{above}</p>}
          <h2 id="location-title" className="text-[17px] leading-snug font-semibold text-ink-1">
            {title}
          </h2>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close location details"
            className="hit relative rounded-md p-1.5 text-ink-2 hover:bg-white/5 hover:text-ink-1"
          >
            <Icon name="close" />
          </button>
        )}
      </header>

      {isLake && lakeId && <LakeAutopsy lakeId={lakeId} facts={facts} />}
      {ward && wards && (
        <section aria-label="The whole neighbourhood" className="border-b border-white/8 pb-3">
          <AreaSentences area={ward} report={wards} />
        </section>
      )}
      {selection.kind === "place" && !isLake && !waiting && (
        <p className="text-[12.5px] text-ink-3">
          {ward ? "The spot at its centre:" : "This looks only at the centre of this place:"}
        </p>
      )}
      {!isLake && !waiting && (
        // Remounted per spot, so the chosen year does not carry over.
        <InspectPanel key={`${point.lat},${point.lon}`} point={point} facts={facts} />
      )}
      {unmeasuredWater && lakes.data && (
        <p className="text-[12.5px] leading-relaxed text-ink-3">
          {lakes.data.available ? (
            "We have no size history for this water: only named lakes of 2 hectares or more are measured."
          ) : (
            <>
              Past water has not been measured on this computer. Run{" "}
              <code className="font-mono text-ink-2">just lakes</code>.
            </>
          )}
        </p>
      )}
    </article>
  );
}
