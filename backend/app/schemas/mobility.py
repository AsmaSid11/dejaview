from __future__ import annotations

from typing import Any

from pydantic import Field

from app.schemas.common import Contract, Method
from app.schemas.provenance import Provenance


class SpeedClass(Contract):
    road_class: str
    label: str
    speed_kph: float = Field(description="Assumed free-flow speed where no maxspeed is tagged")


class NetworkSummary(Contract):
    """The drivable OSM road graph for one city, or why it is missing."""

    city_id: str
    available: bool
    unavailable_reason: str | None = None
    nodes: int | None = None
    edges: int | None = None
    length_km: float | None = Field(
        default=None, description="Along EPSG:32644 geometry; a two-way road counted once"
    )
    weak_components: int | None = None
    strong_components: int | None = None
    main_share: float | None = Field(
        default=None, description="Share of road length in the largest strongly connected part"
    )
    maxspeed_tagged_share: float | None = Field(
        default=None, description="Share of road length with a posted maxspeed in OSM"
    )
    centrality_sources: int | None = None
    centrality_stability: float | None = Field(
        default=None,
        description="Overlap of the top 5% of edges between two halves of the source sample",
    )
    speeds: list[SpeedClass] = Field(default_factory=list)
    method: Method = "derived"
    caveats: list[str] = Field(default_factory=list)
    provenance: list[Provenance] = Field(default_factory=list)


class SnappedPoint(Contract):
    lon: float
    lat: float
    snapped_lon: float
    snapped_lat: float
    snap_distance_m: float = Field(description="To the nearest node of the main road network")


class RouteResult(Contract):
    city_id: str
    origin: SnappedPoint
    destination: SnappedPoint
    length_m: float
    free_flow_s: float = Field(description="At posted or assumed speeds; not traffic")
    via: list[str] = Field(description="Longest named roads on the path, longest first")
    geometry: dict[str, Any] = Field(description="GeoJSON LineString in WGS84")
    method: Method = "derived"
    caveats: list[str]
    provenance: list[Provenance]


class ReachBand(Contract):
    minutes: int
    area_km2: float = Field(description="Area within the buffer of reached roads, EPSG:32644")
    geometry: dict[str, Any] | None = Field(description="GeoJSON (Multi)Polygon in WGS84")


class ReachResult(Contract):
    city_id: str
    origin: SnappedPoint
    buffer_m: float
    bands: list[ReachBand] = Field(description="Cumulative, shortest time first")
    method: Method = "derived"
    caveats: list[str]
    provenance: list[Provenance]
