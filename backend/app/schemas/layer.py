from __future__ import annotations

from typing import Literal

from pydantic import Field

from app.schemas.common import Contract, LayerIdentity
from app.schemas.provenance import Provenance

ModuleId = Literal[
    "time-machine", "what-was-here", "disappeared", "invisible-city", "stories", "scenarios"
]
LegendShape = Literal["fill", "line", "dashed-line", "dotted-line", "point", "label"]


class LegendItem(Contract):
    label: str
    color: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    shape: LegendShape


class LayerSource(Contract):
    kind: Literal["pmtiles-vector", "pmtiles-raster", "geojson", "cog"]
    path: str = Field(description="Path under data/, served at /tiles for tiles/")
    build_recipe: str = Field(
        default="tiles-basemap", description="`just` recipe that produces this file"
    )


class LayerConfig(Contract):
    """One entry of data/layers.yaml, as authored."""

    id: str = Field(pattern=r"^[a-z0-9-]+$")
    city_id: str
    label: str
    description: str
    group: Literal["basemap", "overlay"]
    identity: LayerIdentity
    modules: list[ModuleId]
    source: LayerSource | None = None
    style_layers: list[str] = Field(
        default_factory=list, description="MapLibre style layer ids this toggle controls"
    )
    legend: list[LegendItem] = Field(default_factory=list)
    default_visible: bool = True
    dataset_ids: list[str] = Field(description="Manifest ids this layer is built from")
    unavailable_reason: str | None = Field(
        default=None, description="Set when the layer is planned but not built in this phase"
    )


class Layer(Contract):
    """A layer as returned by the API, with availability resolved against files on disk."""

    id: str
    city_id: str
    label: str
    description: str
    group: Literal["basemap", "overlay"]
    identity: LayerIdentity
    modules: list[ModuleId]
    source: LayerSource | None
    style_layers: list[str]
    legend: list[LegendItem]
    default_visible: bool
    available: bool
    unavailable_reason: str | None
    provenance: list[Provenance]
