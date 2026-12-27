"""The City That Could Be: four deterministic what-if cases on data DejaView already has.

Each case changes one thing (a closed road, a new road, a refilled lake, more trees) and
measures what follows directly from it in EPSG:32644. Nothing is forecast: traffic,
drainage, temperature, cost and land ownership are left out and the result says so. Every
result is `simulated` with low confidence.

A scenario's id is its inputs, so nothing is stored and the same id always means the same
question.
"""

from __future__ import annotations

import base64
import binascii
from collections.abc import Iterable, Sequence
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
import shapely
from numpy.typing import NDArray
from pydantic import TypeAdapter, ValidationError
from rasterio.enums import Resampling
from rasterio.features import shapes
from rasterio.transform import from_origin
from rasterio.warp import reproject
from scipy.sparse.csgraph import dijkstra
from shapely.geometry import LineString, Point, mapping, shape
from shapely.geometry.base import BaseGeometry

from app.core.confidence import scenario_confidence
from app.geospatial.lakes import LAND, WATER
from app.geospatial.projection import WGS84, get_transformer, transform_point
from app.schemas.city import City
from app.schemas.common import DateRange
from app.schemas.lakes import LakeComparison, LakeEpoch, LakeSummary
from app.schemas.provenance import Provenance
from app.schemas.scenarios import (
    AddedGreenRequest,
    CorridorRequest,
    LakeRestorationRequest,
    LonLat,
    RestorableEpoch,
    RestorableLake,
    RoadClosureRequest,
    ScenarioCase,
    ScenarioCatalog,
    ScenarioDefinition,
    ScenarioFigure,
    ScenarioInput,
    ScenarioRequest,
    ScenarioResult,
)
from app.services.inspect import WORLDCOVER_CLASSES, WORLDCOVER_ID, inside_city, raster_paths
from app.services.lakes import LakeData, compare_epochs, lake_data
from app.services.mobility import (
    RoadNetwork,
    network_for,
    network_paths,
    network_provenance,
    path_coords,
    path_edges,
    snap,
)
from app.services.registry import Registry

CLOSURE_SNAP_M = 150.0
"""How far a click may be from the road it closes."""
CLOSURE_RADIUS_M = 30.0
"""Roads this close to the closed point are closed too: the other carriageway, for example."""
COVER_CELL_M = 10
COVER_YEAR = 2021
TREE = 10
PLANTABLE = (20, 30, 60)
"""WorldCover shrubland, grassland and bare ground. Cropland is in use, so it is left out."""

FREE_FLOW = (
    "Free-flow driving at posted or assumed speeds. No traffic, signals or turns, and no other "
    "driver changes route."
)
STRAIGHT = (
    "The new road is a straight line between the two nearest junctions, open both ways, and "
    "joins the network only at its ends."
)

CASES: dict[ScenarioCase, tuple[str, str, list[str], list[str]]] = {
    "road_closure": (
        "Close a road",
        "How much longer is one drive if a road is shut?",
        [
            f"Every mapped road within {CLOSURE_RADIUS_M:.0f} m of the closed point is shut, in "
            "both directions, from junction to junction. That includes bridges and side roads.",
            FREE_FLOW,
        ],
        [
            "Traffic pushed onto other roads is not modelled, so a real detour would be slower.",
            "Roads missing or mis-tagged in OpenStreetMap change the answer.",
        ],
    ),
    "corridor": (
        "Add a road",
        "How much shorter is one drive if two places were joined directly?",
        [STRAIGHT, FREE_FLOW],
        [
            "Buildings, lakes, slopes, land ownership and cost are ignored. This is not a proposal "
            "or an alignment.",
            "A new road draws new traffic; that is not modelled.",
        ],
    ),
    "lake_restoration": (
        "Refill a lake",
        "How much water would come back if a lake were its old size again?",
        [
            "Pixels that held open water in the past epoch and were land in the latest one fill "
            "again. Water present today stays.",
            "The past extent is what Landsat observed after the monsoon. It is not the Full Tank "
            "Level or a legal boundary.",
        ],
        [
            "Inflow, depth, drainage and flooding are not modelled.",
            "Water under floating weeds reads as land, and land-cover maps can call the weeds "
            "cropland or grass, so part of the area may still be lake.",
            "What stands on the area now is described, not judged. No cause or encroachment is "
            "inferred.",
        ],
    ),
    "added_green": (
        "Add trees",
        "How much tree cover would open ground nearby allow?",
        [
            "Trees go only on ground that ESA WorldCover 2021 maps as grass, shrubs or bare. "
            "Built-up land, cropland and water are left alone.",
            "The chosen share of that ground becomes tree cover.",
        ],
        [
            "No cooling is estimated: one surface-temperature scene cannot support that.",
            "Ownership, soil, water supply and current use, such as playgrounds, are unknown.",
            "WorldCover is a 10 m model with about 75% global accuracy.",
        ],
    ),
}


class ScenarioError(Exception):
    def __init__(self, status: int, code: str, message: str) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


# --- ids --------------------------------------------------------------------------------

_REQUEST: TypeAdapter[ScenarioRequest] = TypeAdapter(ScenarioRequest)


def encode_id(request: ScenarioRequest) -> str:
    raw = _REQUEST.dump_json(request)
    return base64.urlsafe_b64encode(raw).decode().rstrip("=")


def decode_id(scenario_id: str) -> ScenarioRequest | None:
    try:
        raw = base64.b64decode(
            scenario_id + "=" * (-len(scenario_id) % 4), altchars=b"-_", validate=True
        )
        return _REQUEST.validate_json(raw)
    except (binascii.Error, ValueError, ValidationError):
        return None


# --- catalogue --------------------------------------------------------------------------


def _lost_water(c: LakeComparison) -> bool:
    return c.change_m2 is not None and c.change_m2 < 0 and not c.within_uncertainty


def restorable_lakes(data: LakeData) -> list[RestorableLake]:
    latest = data.epochs[-1]
    out = []
    for lake in data.lakes:
        epochs = []
        for epoch in data.epochs[:-1]:
            c = compare_epochs(data, lake, epoch.id, latest.id)
            if _lost_water(c):
                assert c.change_m2 is not None
                epochs.append(
                    RestorableEpoch(epoch_id=epoch.id, label=epoch.label, loss_m2=-c.change_m2)
                )
        if epochs:
            out.append(
                RestorableLake(
                    lake_id=lake.id, name=lake.name, lon=lake.lon, lat=lake.lat, epochs=epochs
                )
            )
    return sorted(out, key=lambda x: (x.name, x.lake_id))


def catalog(registry: Registry, city_id: str) -> ScenarioCatalog:
    data = lake_data(registry, city_id)
    lakes = restorable_lakes(data) if data is not None and data.epochs else []
    no_graph = (
        None
        if network_paths(registry.data_dir, city_id).arrays.is_file()
        else "The road graph is not built here. Run `just graph`."
    )
    no_cover = (
        None
        if raster_paths(registry.data_dir, city_id).worldcover[COVER_YEAR].is_file()
        else "ESA WorldCover 2021 is not built here. Run `just rasters`."
    )
    no_lakes = (
        "Lake epochs are not built here. Run `just lakes`."
        if data is None
        else None
        if lakes
        else "No lake shrank by more than the shoreline uncertainty."
    )
    reasons: dict[ScenarioCase, str | None] = {
        "road_closure": no_graph,
        "corridor": no_graph,
        "lake_restoration": no_lakes,
        "added_green": no_cover,
    }
    return ScenarioCatalog(
        city_id=city_id,
        cases=[
            ScenarioDefinition(
                case=case,
                label=label,
                question=question,
                available=reasons[case] is None,
                unavailable_reason=reasons[case],
                assumptions=assumptions,
                limitations=limitations,
            )
            for case, (label, question, assumptions, limitations) in CASES.items()
        ],
        lakes=lakes,
    )


# --- shared -----------------------------------------------------------------------------


def _geojson(geom: BaseGeometry, crs: str) -> dict[str, Any]:
    tf = get_transformer(crs, WGS84)

    def apply(xy: NDArray[np.float64]) -> NDArray[np.float64]:
        lon, lat = tf.transform(xy[:, 0], xy[:, 1])
        return np.round(np.column_stack([lon, lat]), 6)

    return mapping(shapely.transform(geom, apply))


def _feature(kind: str, geometry: dict[str, Any], **props: Any) -> dict[str, Any]:
    return {"type": "Feature", "properties": {"kind": kind, **props}, "geometry": geometry}


def _point(p: LonLat, label: str) -> dict[str, Any]:
    return _feature("point", {"type": "Point", "coordinates": [p.lon, p.lat]}, label=label)


def _at(p: LonLat) -> str:
    return f"{p.lat:.5f}, {p.lon:.5f}"


def _require_inside(city: City, points: Sequence[LonLat]) -> None:
    for p in points:
        if not inside_city(city, p.lon, p.lat):
            raise ScenarioError(
                422, "outside_city", f"({_at(p)}) is outside the {city.name} study area."
            )


def _result(
    request: ScenarioRequest,
    title: str,
    statement: str,
    inputs: list[tuple[str, str]],
    figures: list[ScenarioFigure],
    features: list[dict[str, Any]],
    provenance: list[Provenance],
    extra_limitations: Sequence[str] = (),
) -> ScenarioResult:
    _, _, assumptions, limitations = CASES[request.case]
    return ScenarioResult(
        id=encode_id(request),
        city_id=request.city_id,
        case=request.case,
        title=title,
        statement=statement,
        assumptions=assumptions,
        inputs=[ScenarioInput(label=label, value=value) for label, value in inputs],
        limitations=[*limitations, *extra_limitations],
        figures=figures,
        features={"type": "FeatureCollection", "features": features},
        confidence=scenario_confidence([p.source_id for p in provenance]),
        provenance=provenance,
    )


def _ha(m2: float) -> str:
    ha = m2 / 1e4
    return f"{ha:,.0f} ha" if ha >= 10 else f"{ha:.1f} ha"


def _minutes(seconds: float) -> str:
    return f"{seconds / 60:.1f} min"


def _tenths(longer_s: float, shorter_s: float) -> int:
    """Difference in tenths of a minute between the two times as printed, so they add up."""
    return round(round(longer_s / 60, 1) * 10 - round(shorter_s / 60, 1) * 10)


# --- roads ------------------------------------------------------------------------------


@dataclass(frozen=True)
class _Drive:
    seconds: float
    metres: float
    coords: NDArray[np.float64]


def _drive(net: RoadNetwork, edges: list[int]) -> _Drive:
    return _Drive(
        float(net.edge_time_s[edges].sum(dtype=np.float64)),
        float(net.edge_length_m[edges].sum(dtype=np.float64)),
        path_coords(net, edges),
    )


def _trip_nodes(
    net: RoadNetwork, city: City, origin: LonLat, destination: LonLat
) -> tuple[int, int]:
    a, _ = snap(net, city, origin.lon, origin.lat)
    b, _ = snap(net, city, destination.lon, destination.lat)
    if a == b:
        raise ScenarioError(422, "same_point", "Start and destination are at the same junction.")
    return a, b


def _shortest(net: RoadNetwork, a: int, b: int) -> _Drive | None:
    _, pred = dijkstra(net.graph, indices=a, return_predecessors=True)
    edges = path_edges(net, pred, a, b)
    return None if edges is None else _drive(net, edges)


def _trip_figures(now: _Drive, then: _Drive | None) -> list[ScenarioFigure]:
    return [
        ScenarioFigure(
            label="Free-flow time",
            unit="s",
            now=round(now.seconds, 1),
            scenario=round(then.seconds, 1) if then else None,
            difference=round(then.seconds - now.seconds, 1) if then else None,
        ),
        ScenarioFigure(
            label="Distance",
            unit="m",
            now=round(now.metres, 1),
            scenario=round(then.metres, 1) if then else None,
            difference=round(then.metres - now.metres, 1) if then else None,
        ),
    ]


def edges_near(net: RoadNetwork, x: float, y: float, radius_m: float) -> dict[int, float]:
    """Edges passing within ``radius_m`` of a projected point, with their distance."""
    reach = radius_m + 25.0  # samples along an edge are at most 25 m apart
    xy = net.sample_xy
    near = np.flatnonzero((np.abs(xy[:, 0] - x) <= reach) & (np.abs(xy[:, 1] - y) <= reach))
    edges = np.unique(np.searchsorted(net.sample_offsets, near, side="right") - 1)
    point = Point(x, y)
    found = {int(e): float(LineString(net.line(int(e))).distance(point)) for e in edges}
    return {e: d for e, d in found.items() if d <= radius_m}


def _road_names(names: Iterable[str]) -> str:
    """Distinct names; OSM spells some roads two ways, such as "Road No 12" and "Road No. 12"."""
    distinct = {n.replace(".", "").casefold(): n for n in sorted(names, reverse=True)}
    return ", ".join(sorted(distinct.values())) or "an unnamed road"


def road_closure(registry: Registry, city: City, request: RoadClosureRequest) -> ScenarioResult:
    _require_inside(city, [request.closed_at, request.origin, request.destination])
    net = network_for(registry, city.id)
    crs = city.projected_crs
    x, y = transform_point(request.closed_at.lon, request.closed_at.lat, WGS84, crs)
    candidates = edges_near(net, x, y, CLOSURE_SNAP_M)
    if not candidates:
        raise ScenarioError(
            422, "no_road_nearby", f"No public road within {CLOSURE_SNAP_M:.0f} m of the closure."
        )
    line = LineString(net.line(min(candidates, key=lambda e: (candidates[e], e))))
    at = line.interpolate(line.project(Point(x, y)))
    closed = np.array(sorted(edges_near(net, at.x, at.y, CLOSURE_RADIUS_M)), dtype=np.int64)
    a, b = _trip_nodes(net, city, request.origin, request.destination)
    now = _shortest(net, a, b)
    if now is None:
        raise ScenarioError(422, "no_route", "No drivable route joins these two points today.")
    then = _shortest(net.without(closed), a, b)

    road = _road_names(str(net.names[net.edge_name[e]]) for e in closed if net.edge_name[e] >= 0)
    if then is None:
        statement = f"With {road} closed here, no drivable route is left for this trip."
    elif (extra := _tenths(then.seconds, now.seconds)) < 1:
        statement = f"Closing {road} here does not slow this trip: a route as fast avoids it."
    else:
        statement = (
            f"Closing {road} here adds {extra / 10:.1f} min to this trip: "
            f"{_minutes(then.seconds)} instead of {_minutes(now.seconds)}, on empty roads."
        )
    lines = shapely.union_all([LineString(net.line(int(e))) for e in closed])
    features = [
        _feature("route_now", _geojson(LineString(now.coords), crs)),
        *([_feature("route_scenario", _geojson(LineString(then.coords), crs))] if then else []),
        _feature("closed", _geojson(lines, crs)),
        _point(request.origin, "Start"),
        _point(request.destination, "Destination"),
    ]
    return _result(
        request,
        "Road closed",
        statement,
        [
            ("Closed", f"{road}, near {_at(request.closed_at)}"),
            ("Start", _at(request.origin)),
            ("Destination", _at(request.destination)),
        ],
        _trip_figures(now, then),
        features,
        network_provenance(registry),
    )


def corridor(registry: Registry, city: City, request: CorridorRequest) -> ScenarioResult:
    _require_inside(city, [request.start, request.end, request.origin, request.destination])
    net = network_for(registry, city.id)
    crs = city.projected_crs
    p, _ = snap(net, city, request.start.lon, request.start.lat)
    q, _ = snap(net, city, request.end.lon, request.end.lat)
    if p == q:
        raise ScenarioError(422, "same_point", "The new road starts and ends at one junction.")
    a, b = _trip_nodes(net, city, request.origin, request.destination)
    new = LineString([net.node_xy[p], net.node_xy[q]])
    new_s = new.length / (request.speed_kph / 3.6)

    # One extra link is used at most once by a shortest path, so three searches are exact.
    dist, pred = dijkstra(net.graph, indices=[a, p, q], return_predecessors=True)
    edges = path_edges(net, pred[0], a, b)
    if edges is None:
        raise ScenarioError(422, "no_route", "No drivable route joins these two points today.")
    now = _drive(net, edges)
    options = [
        (float(dist[0, p] + new_s + dist[2, b]), p, q, 2),
        (float(dist[0, q] + new_s + dist[1, b]), q, p, 1),
    ]
    best, enter, leave, row = min(options)
    used = best < float(dist[0, b])
    then = now
    if used:
        before = path_edges(net, pred[0], a, enter) or []
        after = path_edges(net, pred[row], leave, b) or []
        coords = [path_coords(net, before)] if before else []
        coords.append(net.node_xy[[enter, leave]])
        coords += [path_coords(net, after)] if after else []
        driven = net.edge_length_m[[*before, *after]].sum(dtype=np.float64)
        then = _Drive(best, float(driven) + new.length, np.concatenate(coords))
    saved = _tenths(now.seconds, then.seconds)
    statement = (
        f"A direct {new.length / 1000:.1f} km road at {request.speed_kph} km/h would cut this trip "
        f"by {saved / 10:.1f} min, from {_minutes(now.seconds)} to "
        f"{_minutes(then.seconds)}, on empty roads."
        if saved >= 1
        else f"This trip would not gain from the new road: today's {_minutes(now.seconds)} route "
        "is already as fast."
    )
    features = [
        _feature("route_now", _geojson(LineString(now.coords), crs)),
        *([_feature("route_scenario", _geojson(LineString(then.coords), crs))] if used else []),
        _feature("corridor", _geojson(new, crs)),
        _point(request.origin, "Start"),
        _point(request.destination, "Destination"),
    ]
    return _result(
        request,
        "Road added",
        statement,
        [
            ("New road", f"{_at(request.start)} to {_at(request.end)}"),
            ("Speed", f"{request.speed_kph} km/h"),
            ("Start", _at(request.origin)),
            ("Destination", _at(request.destination)),
        ],
        [
            *_trip_figures(now, then),
            ScenarioFigure(label="New road length", unit="m", scenario=round(new.length, 1)),
        ],
        features,
        network_provenance(registry),
    )


# --- land cover -------------------------------------------------------------------------


def _cover(
    path: Path, crs: str, transform: rasterio.Affine, size: tuple[int, int]
) -> NDArray[np.uint8]:
    """WorldCover classes on a 10 m projected grid by nearest cell; 0 where there are none."""
    out = np.zeros(size, dtype=np.uint8)
    with rasterio.open(path) as src:
        reproject(
            rasterio.band(src, 1),
            out,
            dst_transform=transform,
            dst_crs=crs,
            dst_nodata=0,
            resampling=Resampling.nearest,
        )
    return out


def _cover_provenance(registry: Registry) -> Provenance:
    year = DateRange(start=date(COVER_YEAR, 1, 1), end=date(COVER_YEAR, 12, 31))
    return registry.provenance_for(WORLDCOVER_ID).model_copy(
        update={"observation_date": None, "date_range": year}
    )


def _polygons(mask: NDArray[np.bool_], transform: rasterio.Affine) -> BaseGeometry:
    found = shapes(mask.astype(np.uint8), mask=mask, transform=transform)
    return shapely.union_all([shape(g) for g, _ in found])


# --- lakes ------------------------------------------------------------------------------


def _lake_and_epoch(data: LakeData, lake_id: str, epoch_id: str) -> tuple[LakeSummary, LakeEpoch]:
    lake = next((item for item in data.lakes if item.id == lake_id), None)
    if lake is None:
        raise ScenarioError(404, "lake_not_found", f"No lake with id '{lake_id}'.")
    epoch = next((e for e in data.epochs[:-1] if e.id == epoch_id), None)
    if epoch is None:
        raise ScenarioError(404, "epoch_not_found", f"No past lake epoch '{epoch_id}'.")
    return lake, epoch


def _lake_footprint(
    labels: NDArray[np.integer], data: LakeData, lake: LakeSummary
) -> NDArray[np.bool_]:
    """This lake's pixels. `just lakes` lists lakes in label order but leaves out those with
    no pixels, so the nth listed lake is the nth label that occurs in the raster."""
    present = np.unique(labels[labels > 0])
    position = data.lakes.index(lake)
    if len(present) == len(data.lakes):
        inside = labels == present[position]
        raw = data.raw["lakes"][position]["epochs"][data.epochs[-1].id]["footprint"]
        if int(inside.sum()) == raw:
            return inside
    raise ScenarioError(
        500, "footprint_mismatch", "Lake footprints and statistics differ. Run `just lakes`."
    )


def lake_restoration(
    registry: Registry, city: City, request: LakeRestorationRequest
) -> ScenarioResult:
    data = lake_data(registry, city.id)
    paths = raster_paths(registry.data_dir, city.id)
    footprints = paths.lakes_dir / f"{city.id}-lake-footprints.tif"
    if data is None or not footprints.is_file():
        raise ScenarioError(
            404, "lakes_not_built", "Lake epochs are not built here. Run `just lakes`."
        )
    lake, epoch = _lake_and_epoch(data, request.lake_id, request.epoch_id)
    latest = data.epochs[-1]
    comparison = compare_epochs(data, lake, epoch.id, latest.id)
    if not _lost_water(comparison):
        raise ScenarioError(
            422,
            "no_measured_loss",
            f"There is no measured loss to restore. {comparison.statement}",
        )

    with rasterio.open(footprints) as src:
        inside = _lake_footprint(src.read(1), data, lake)
        transform, crs = src.transform, src.crs.to_string()
    with rasterio.open(paths.lake_water(epoch.id)) as src:
        past = src.read(1)
    with rasterio.open(paths.lake_water(latest.id)) as src:
        now = src.read(1)
    refilled = inside & (past == WATER) & (now == LAND)
    today = inside & (now == WATER)
    pixel = data.pixel_area_m2
    added_m2 = float(refilled.sum() * pixel)
    today_m2 = float(today.sum() * pixel)
    areas = {a.epoch_id: a for a in lake.areas}
    margin = areas[epoch.id].shoreline_uncertainty_m2 + areas[latest.id].shoreline_uncertainty_m2

    figures = [
        ScenarioFigure(
            label="Open water",
            unit="m2",
            now=today_m2,
            scenario=today_m2 + added_m2,
            difference=added_m2,
            note=f"Shoreline uncertainty of the two epochs together: ±{_ha(margin)}.",
        )
    ]
    provenance = list(data.provenance)
    extra: list[str] = []
    cover_path = paths.worldcover[COVER_YEAR]
    if cover_path.is_file():
        rows, cols = np.nonzero(refilled)
        r0, r1 = int(rows.min()), int(rows.max()) + 1
        c0, c1 = int(cols.min()), int(cols.max()) + 1
        k = round(transform.a / COVER_CELL_M)
        fine = np.repeat(np.repeat(refilled[r0:r1, c0:c1], k, axis=0), k, axis=1)
        west, north = transform @ (c0, r0)
        grid = from_origin(west, north, COVER_CELL_M, COVER_CELL_M)
        cover = _cover(cover_path, crs, grid, (fine.shape[0], fine.shape[1]))[fine]
        codes, counts = np.unique(cover[cover > 0], return_counts=True)
        for code, count in sorted(zip(codes, counts, strict=True), key=lambda c: -int(c[1])):
            share = float(count) / fine.sum()
            if share >= 0.01:
                name = WORLDCOVER_CLASSES.get(int(code), f"Class {code}")
                figures.append(
                    ScenarioFigure(
                        label=f"Refilled area now mapped as {name.lower()}",
                        unit="share",
                        now=round(share, 3),
                    )
                )
        provenance.append(_cover_provenance(registry))
    else:
        extra.append("What covers the area now is not shown: run `just rasters`.")

    statement = (
        f"Refilling {lake.name} to where Landsat saw water in {epoch.label} would add "
        f"{_ha(added_m2)} of open water to the {_ha(today_m2)} seen in {latest.label}."
    )
    features = [_feature("area_added", _geojson(_polygons(refilled, transform), crs))]
    if today.any():
        features.insert(0, _feature("area_now", _geojson(_polygons(today, transform), crs)))
    return _result(
        request,
        f"{lake.name} refilled",
        statement,
        [("Lake", lake.name), ("Past extent", epoch.label), ("Compared with", latest.label)],
        figures,
        features,
        provenance,
        extra,
    )


# --- trees ------------------------------------------------------------------------------


def added_green(registry: Registry, city: City, request: AddedGreenRequest) -> ScenarioResult:
    _require_inside(city, [request.center])
    path = raster_paths(registry.data_dir, city.id).worldcover[COVER_YEAR]
    if not path.is_file():
        raise ScenarioError(
            404, "cover_not_built", "ESA WorldCover 2021 is not built here. Run `just rasters`."
        )
    crs = city.projected_crs
    x, y = transform_point(request.center.lon, request.center.lat, WGS84, crs)
    half = int(np.ceil(request.radius_m / COVER_CELL_M))
    size = 2 * half
    grid = from_origin(x - half * COVER_CELL_M, y + half * COVER_CELL_M, COVER_CELL_M, COVER_CELL_M)
    offset = (np.arange(size) - half + 0.5) * COVER_CELL_M
    circle = np.hypot(offset[None, :], offset[:, None]) <= request.radius_m
    cover = _cover(path, crs, grid, (size, size))
    mapped = circle & (cover > 0)
    if not mapped.any():
        raise ScenarioError(422, "no_land_cover", "WorldCover has no land cover at this place.")
    cell = float(COVER_CELL_M**2)
    total = float(mapped.sum()) * cell
    trees = float((mapped & (cover == TREE)).sum()) * cell
    open_ground = mapped & np.isin(cover, PLANTABLE)
    open_m2 = float(open_ground.sum()) * cell
    added = open_m2 * request.share_percent / 100
    statement = (
        f"Trees on {request.share_percent}% of the open ground within {request.radius_m} m would "
        f"add {_ha(added)}, taking tree cover from {trees / total:.0%} to "
        f"{(trees + added) / total:.0%} of the circle."
        if open_m2
        else f"WorldCover maps no grass, shrubs or bare ground within {request.radius_m} m, so "
        "this scenario adds nothing here."
    )
    zone = Point(x, y).buffer(request.radius_m)
    features = [_feature("zone", _geojson(zone, crs))]
    if open_m2:
        features.append(_feature("open_ground", _geojson(_polygons(open_ground, grid), crs)))
    return _result(
        request,
        "Trees added",
        statement,
        [
            ("Centre", _at(request.center)),
            ("Radius", f"{request.radius_m} m"),
            ("Share of open ground planted", f"{request.share_percent}%"),
        ],
        [
            ScenarioFigure(
                label="Tree cover",
                unit="m2",
                now=trees,
                scenario=trees + added,
                difference=added,
            ),
            ScenarioFigure(
                label="Tree share of the circle",
                unit="share",
                now=round(trees / total, 4),
                scenario=round((trees + added) / total, 4),
                difference=round(added / total, 4),
            ),
            ScenarioFigure(
                label="Open ground available",
                unit="m2",
                now=open_m2,
                scenario=open_m2 - added,
                difference=-added,
            ),
        ],
        features,
        [_cover_provenance(registry)],
        ["The map shows all the open ground, not which part would be planted."],
    )


def run_scenario(registry: Registry, city: City, request: ScenarioRequest) -> ScenarioResult:
    match request:
        case RoadClosureRequest():
            return road_closure(registry, city, request)
        case CorridorRequest():
            return corridor(registry, city, request)
        case LakeRestorationRequest():
            return lake_restoration(registry, city, request)
        case AddedGreenRequest():
            return added_green(registry, city, request)
