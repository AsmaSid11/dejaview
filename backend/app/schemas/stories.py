from __future__ import annotations

from datetime import date
from typing import Literal

from pydantic import Field

from app.schemas.common import Contract, Method, PageMeta
from app.schemas.provenance import Provenance


class StoryReference(Contract):
    """A source a sentence cites: a DejaView dataset or a published page."""

    id: str
    kind: Literal["dataset", "web"]
    title: str
    author: str | None = None
    publisher: str | None = None
    published: str | None = Field(default=None, description="Publication date as printed")
    url: str | None = None
    accessed: date | None = Field(default=None, description="When the page was last checked")
    dataset_id: str | None = Field(default=None, description="Manifest id for dataset sources")


class StorySentence(Contract):
    text: str | None = Field(description="Null when a figure it needs is not available")
    available: bool
    unavailable_reason: str | None = None
    citations: list[str] = Field(min_length=1, description="Reference ids, in citation order")
    methods: list[Method] = Field(
        default_factory=list, description="How its figures came to exist; empty for prose"
    )


class StoryCamera(Contract):
    center: list[float] | None = Field(default=None, description="[lon, lat]")
    zoom: float | None = None
    bbox: list[float] | None = Field(default=None, description="[west, south, east, north]")


class StoryRaster(Contract):
    series_id: str
    epoch_id: str
    label: str
    tile_url: str
    method: Method
    attribution: str


class StoryChapter(Contract):
    id: str
    title: str
    camera: StoryCamera
    layers: list[str] = Field(description="Layer ids this chapter turns on")
    ghost_epoch: str | None = Field(default=None, description="Lake epoch for ghost outlines")
    outline_area_id: str | None = Field(default=None, description="Ward outline to highlight")
    raster: StoryRaster | None = None
    raster_unavailable_reason: str | None = None
    sentences: list[StorySentence]


class StorySummary(Contract):
    id: str
    title: str
    dek: str
    published: date
    chapters: int


class StoryList(Contract):
    city_id: str
    items: list[StorySummary]
    page: PageMeta


class Story(Contract):
    id: str
    city_id: str
    title: str
    dek: str
    published: date
    chapters: list[StoryChapter]
    references: list[StoryReference]
    provenance: list[Provenance]
