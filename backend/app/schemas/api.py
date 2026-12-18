from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.schemas.city import City
from app.schemas.common import Contract, PageMeta
from app.schemas.layer import Layer
from app.schemas.manifest import DatasetEntry
from app.schemas.provenance import Provenance


class HealthResponse(Contract):
    status: Literal["ok"]
    version: str
    database: Literal["ok", "unavailable"]
    database_detail: str | None = None
    basemap_archive: Literal["present", "missing"]


class CityList(Contract):
    items: list[City]
    page: PageMeta


class LayerList(Contract):
    city_id: str
    items: list[Layer]


class DatasetList(Contract):
    items: list[DatasetEntry]
    page: PageMeta


class GazetteerEntry(Contract):
    name: str
    kind: str = Field(description="OSM tag summary, e.g. 'place=suburb' or 'natural=water'")
    lon: float
    lat: float
    osm_id: str


class Gazetteer(Contract):
    city_id: str
    available: bool
    unavailable_reason: str | None
    items: list[GazetteerEntry]
    provenance: Provenance | None
