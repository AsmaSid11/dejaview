"""City Stories: structured story files whose every sentence cites a source.

Story files live in `data/stories/<city>/*.yaml`. A sentence is text plus at least one
citation; numbers are not typed into the text but named as figures that the API computes
from DejaView's own outputs (lake epochs, change statistics) on each request. A sentence
whose figure cannot be computed here is returned without text and with the reason, never
with a stale number.

Load-time rules (a file that breaks one is not served, and the test suite fails):
every sentence cites at least one reference of its story; every figure's dataset is among
the sentence's citations; every reference is cited; placeholders and figures match.
"""

from __future__ import annotations

import logging
import string
from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path
from typing import Annotated, Any, Literal

import yaml
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

from app.schemas.changes import AreaChange, ChangeReport
from app.schemas.common import Method, PageMeta
from app.schemas.stories import (
    Story,
    StoryCamera,
    StoryChapter,
    StoryList,
    StoryRaster,
    StoryReference,
    StorySentence,
    StorySummary,
)
from app.schemas.timeline import Timeline
from app.services.changes import ChangeError, change_report
from app.services.features import FeatureLookup
from app.services.lakes import LakeData, comparisons_for, lake_data
from app.services.registry import Registry
from app.services.timeline import resolve_timeline

log = logging.getLogger(__name__)

STORIES_DIR = "stories"
STORIES_MODULE = "stories"
LAKES_ID = "dejaview_lake_epochs"
GHSL_ID = "ghsl_built_s_r2023a"
MINUS = "\u2212"


class StoryError(Exception):
    pass


class _In(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, populate_by_name=True)


Unit = Literal["ha", "km2"]


class LakeAreaFigure(_In):
    """Observed post-monsoon water of one lake in one epoch."""

    kind: Literal["lake_area"]
    lake: str
    epoch: str
    unit: Unit = "ha"


class LakeChangeFigure(_In):
    """Signed change in observed water of one lake between two epochs. Unavailable when the
    change is within the shoreline uncertainty: the lake panel claims no change there."""

    kind: Literal["lake_change"]
    lake: str
    from_: str = Field(alias="from")
    to: str
    unit: Unit = "ha"


class LakeUncertaintyFigure(_In):
    """Shoreline-pixel area of one lake in one epoch: what a one-pixel shift could move."""

    kind: Literal["lake_uncertainty"]
    lake: str
    epoch: str
    unit: Unit = "ha"


class LakeNoChangeFigure(_In):
    """Combined shoreline uncertainty of two epochs, for a sentence saying no change is
    claimed. Unavailable when the change is beyond it, so that sentence cannot go stale."""

    kind: Literal["lake_no_change"]
    lake: str
    from_: str = Field(alias="from")
    to: str
    unit: Unit = "ha"


class WaterAreaFigure(_In):
    """Observed water of the study area or a ward, from the change statistics."""

    kind: Literal["water_area"]
    area: str = "city"
    from_: str = Field(alias="from")
    to: str
    side: Literal["from", "to"]
    unit: Unit = "km2"


class BuiltAreaFigure(_In):
    """GHSL modelled built-up surface of the study area or a ward."""

    kind: Literal["built_area"]
    area: str = "city"
    from_: str = Field(alias="from")
    to: str
    side: Literal["from", "to"]
    unit: Unit = "km2"


class BuiltYearFigure(_In):
    """The GHSL epoch year paired with a lake epoch (GHSL and Landsat epochs differ)."""

    kind: Literal["built_year"]
    from_: str = Field(alias="from")
    to: str
    side: Literal["from", "to"]


Figure = Annotated[
    LakeAreaFigure
    | LakeChangeFigure
    | LakeUncertaintyFigure
    | LakeNoChangeFigure
    | WaterAreaFigure
    | BuiltAreaFigure
    | BuiltYearFigure,
    Field(discriminator="kind"),
]

FIGURE_DATASET: dict[str, str] = {
    "lake_area": LAKES_ID,
    "lake_change": LAKES_ID,
    "lake_uncertainty": LAKES_ID,
    "lake_no_change": LAKES_ID,
    "water_area": LAKES_ID,
    "built_area": GHSL_ID,
    "built_year": GHSL_ID,
}


def placeholders(text: str) -> set[str]:
    return {name for _, name, _, _ in string.Formatter().parse(text) if name}


class SentenceIn(_In):
    text: str = Field(min_length=1)
    cite: list[str] = Field(min_length=1)
    figures: dict[str, Figure] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _placeholders_match(self) -> SentenceIn:
        named = placeholders(self.text)
        if named != set(self.figures):
            raise ValueError(
                f"placeholders {sorted(named)} do not match figures {sorted(self.figures)} "
                f"in: {self.text!r}"
            )
        return self


class CameraIn(_In):
    center: tuple[float, float]
    zoom: float = Field(ge=0, le=22)
    ward: str | None = Field(default=None, description="Fit to and outline this ward")


class RasterIn(_In):
    series: str
    epoch: str


class ChapterIn(_In):
    id: str
    title: str
    camera: CameraIn
    layers: list[str] = Field(default_factory=list)
    ghost_epoch: str | None = None
    raster: RasterIn | None = None
    sentences: list[SentenceIn] = Field(min_length=1)


class ReferenceIn(_In):
    id: str
    kind: Literal["dataset", "web"]
    dataset: str | None = None
    title: str | None = None
    author: str | None = None
    publisher: str | None = None
    published: str | None = None
    url: str | None = None
    accessed: date | None = None

    @model_validator(mode="after")
    def _complete(self) -> ReferenceIn:
        if self.kind == "dataset" and not self.dataset:
            raise ValueError(f"reference {self.id}: a dataset reference names its dataset")
        if self.kind == "web" and not (
            self.title and self.publisher and self.url and self.accessed
        ):
            raise ValueError(
                f"reference {self.id}: a web reference needs title, publisher, url, accessed"
            )
        return self


class StoryFile(_In):
    id: str
    city_id: str
    title: str
    dek: str
    published: date
    chapters: list[ChapterIn] = Field(min_length=1)
    references: list[ReferenceIn] = Field(min_length=1)

    @model_validator(mode="after")
    def _citations(self) -> StoryFile:
        refs = {r.id: r for r in self.references}
        if len(refs) != len(self.references):
            raise ValueError("reference ids repeat")
        if len({c.id for c in self.chapters}) != len(self.chapters):
            raise ValueError("chapter ids repeat")
        cited: set[str] = set()
        for chapter in self.chapters:
            for sentence in chapter.sentences:
                unknown = [c for c in sentence.cite if c not in refs]
                if unknown:
                    raise ValueError(f"{chapter.id}: cites unknown references {unknown}")
                cited.update(sentence.cite)
                datasets = {refs[c].dataset for c in sentence.cite if refs[c].kind == "dataset"}
                for name, fig in sentence.figures.items():
                    if FIGURE_DATASET[fig.kind] not in datasets:
                        raise ValueError(
                            f"{chapter.id}: figure {name!r} comes from "
                            f"{FIGURE_DATASET[fig.kind]}, which the sentence does not cite"
                        )
        unused = sorted(set(refs) - cited)
        if unused:
            raise ValueError(f"references never cited: {unused}")
        return self


def check_story(story: StoryFile, registry: Registry) -> list[str]:
    """Problems that need the registry: unknown datasets, layers or raster series."""
    problems: list[str] = []
    if registry.city(story.city_id) is None:
        problems.append(f"unknown city {story.city_id}")
    for ref in story.references:
        if ref.kind == "dataset" and registry.dataset(ref.dataset or "") is None:
            problems.append(f"reference {ref.id}: unknown dataset {ref.dataset}")
    layers = {layer.id: layer for layer in registry.layers}
    for chapter in story.chapters:
        for layer_id in chapter.layers:
            layer = layers.get(layer_id)
            if layer is None:
                problems.append(f"{chapter.id}: unknown layer {layer_id}")
            elif STORIES_MODULE not in layer.modules:
                problems.append(f"{chapter.id}: layer {layer_id} is not shown in stories")
    return problems


def stories_dir(data_dir: Path, city_id: str) -> Path:
    return data_dir / STORIES_DIR / city_id


@dataclass(frozen=True)
class LoadedStories:
    stories: tuple[StoryFile, ...]
    errors: tuple[str, ...]


_cache: dict[Path, tuple[tuple[tuple[str, float], ...], LoadedStories]] = {}


def load_stories(registry: Registry, city_id: str) -> LoadedStories:
    folder = stories_dir(registry.data_dir, city_id)
    files = sorted(folder.glob("*.yaml")) if folder.is_dir() else []
    key = tuple((f.name, f.stat().st_mtime) for f in files)
    cached = _cache.get(folder)
    if cached is not None and cached[0] == key:
        return cached[1]
    loaded = _load(registry, files)
    _cache[folder] = (key, loaded)
    return loaded


def _load(registry: Registry, files: list[Path]) -> LoadedStories:
    stories: list[StoryFile] = []
    errors: list[str] = []
    for path in files:
        try:
            story = StoryFile.model_validate(yaml.safe_load(path.read_text(encoding="utf-8")))
        except (ValidationError, yaml.YAMLError) as exc:
            errors.append(f"{path.name}: {exc}")
            continue
        problems = check_story(story, registry)
        if story.id != path.stem:
            problems.append(f"id {story.id} does not match the file name")
        if problems:
            errors.extend(f"{path.name}: {p}" for p in problems)
            continue
        stories.append(story)
    for error in errors:
        log.warning("story not served: %s", error)
    return LoadedStories(tuple(stories), tuple(errors))


def story_list(registry: Registry, city_id: str, limit: int, offset: int) -> StoryList:
    by_title = sorted(load_stories(registry, city_id).stories, key=lambda s: s.title)
    stories = sorted(by_title, key=lambda s: s.published, reverse=True)
    return StoryList(
        city_id=city_id,
        items=[
            StorySummary(
                id=s.id, title=s.title, dek=s.dek, published=s.published, chapters=len(s.chapters)
            )
            for s in stories[offset : offset + limit]
        ],
        page=PageMeta(limit=limit, offset=offset, total=len(stories)),
    )


# --- figures -----------------------------------------------------------------------------


class FigureUnavailableError(Exception):
    """A figure that cannot be computed on this machine; the message says why."""


def format_area(m2: float, unit: Unit, signed: bool = False) -> str:
    value = m2 / (1e4 if unit == "ha" else 1e6)
    if unit == "ha":
        text = f"{abs(value):,.0f}" if abs(value) >= 10 else f"{abs(value):.1f}"
        text += " ha"
    else:
        text = f"{abs(value):,.1f} km²"
    if signed:
        return ("+" if value > 0 else MINUS if value < 0 else "±") + text
    return text if value >= 0 else MINUS + text


@dataclass
class _Context:
    registry: Registry
    features: FeatureLookup
    city_id: str
    _lakes: LakeData | None = None
    _reports: dict[tuple[str, str], ChangeReport | ChangeError] = field(default_factory=dict)
    _timeline: Timeline | None = None

    def lakes(self) -> LakeData:
        if self._lakes is None:
            self._lakes = lake_data(self.registry, self.city_id)
        if self._lakes is None:
            raise FigureUnavailableError("Lake epochs are not built here. Run `just lakes`.")
        return self._lakes

    def report(self, from_id: str, to_id: str) -> ChangeReport:
        key = (from_id, to_id)
        if key not in self._reports:
            try:
                self._reports[key] = change_report(
                    self.registry, self.features, self.city_id, from_id, to_id
                )
            except ChangeError as exc:
                self._reports[key] = exc
        result = self._reports[key]
        if isinstance(result, ChangeError):
            raise FigureUnavailableError(result.message)
        return result

    def area(self, from_id: str, to_id: str, area_id: str) -> AreaChange:
        report = self.report(from_id, to_id)
        if area_id == "city":
            return report.city
        area = next((a for a in report.areas if a.id == area_id), None)
        if area is None:
            raise FigureUnavailableError(
                report.areas_unavailable_reason or f"No ward {area_id} is loaded."
            )
        if not area.reportable:
            raise FigureUnavailableError(
                area.note or f"{area.name} is not reportable for this pair."
            )
        return area

    def ward_area(self, area_id: str) -> AreaChange:
        epochs = self.lakes().epochs
        return self.area(epochs[0].id, epochs[-1].id, area_id)

    def timeline(self) -> Timeline:
        if self._timeline is None:
            self._timeline = resolve_timeline(self.registry, self.city_id)
        return self._timeline


def _lake_area(ctx: _Context, lake_id: str, epoch_id: str):
    data = ctx.lakes()
    lake = next((item for item in data.lakes if item.id == lake_id), None)
    if lake is None:
        raise FigureUnavailableError(f"No lake {lake_id} in the lake epochs.")
    area = next((a for a in lake.areas if a.epoch_id == epoch_id), None)
    if area is None:
        raise FigureUnavailableError(f"No epoch {epoch_id} in the lake epochs.")
    return data, lake, area


def _lake_change(
    ctx: _Context, fig: LakeChangeFigure | LakeNoChangeFigure
) -> tuple[str, float, bool]:
    """Lake name, change in m² and whether it is within the shoreline uncertainty."""
    data, lake, _ = _lake_area(ctx, fig.lake, fig.from_)
    comparison = next(
        (
            c
            for c in comparisons_for(lake, data.epochs, data.pixel_area_m2)
            if c.from_epoch == fig.from_ and c.to_epoch == fig.to
        ),
        None,
    )
    if comparison is None or comparison.change_m2 is None:
        raise FigureUnavailableError(f"{lake.name} cannot be compared between these epochs.")
    return lake.name, comparison.change_m2, comparison.within_uncertainty


def resolve_figure(ctx: _Context, fig: Figure) -> str:
    match fig:
        case LakeAreaFigure():
            data, lake, area = _lake_area(ctx, fig.lake, fig.epoch)
            if area.area_m2 is None:
                label = next(e.label for e in data.epochs if e.id == fig.epoch)
                raise FigureUnavailableError(
                    f"Too much of {lake.name} was unobserved in {label} to measure."
                )
            return format_area(area.area_m2, fig.unit)
        case LakeUncertaintyFigure():
            _, _, area = _lake_area(ctx, fig.lake, fig.epoch)
            return format_area(area.shoreline_uncertainty_m2, fig.unit)
        case LakeChangeFigure():
            name, change, within = _lake_change(ctx, fig)
            if within:
                raise FigureUnavailableError(
                    f"The difference for {name} is within the shoreline uncertainty, "
                    "so no change is claimed."
                )
            return format_area(change, fig.unit, signed=True)
        case LakeNoChangeFigure():
            name, _, within = _lake_change(ctx, fig)
            if not within:
                raise FigureUnavailableError(
                    f"The difference for {name} is beyond the shoreline uncertainty."
                )
            uncertainty = sum(
                _lake_area(ctx, fig.lake, epoch)[2].shoreline_uncertainty_m2
                for epoch in (fig.from_, fig.to)
            )
            return format_area(uncertainty, fig.unit)
        case WaterAreaFigure():
            area = ctx.area(fig.from_, fig.to, fig.area)
            water = next((c for c in area.classes if c.class_id == "water"), None)
            if water is None:
                raise FigureUnavailableError("Water is not compared for this pair.")
            return format_area(water.before_m2 if fig.side == "from" else water.after_m2, fig.unit)
        case BuiltAreaFigure():
            built = ctx.area(fig.from_, fig.to, fig.area).built_up
            if built is None:
                raise FigureUnavailableError(
                    "GHSL built-up is not available for this pair. Run `just indices`."
                )
            return format_area(built.from_m2 if fig.side == "from" else built.to_m2, fig.unit)
        case BuiltYearFigure():
            built = ctx.area(fig.from_, fig.to, "city").built_up
            if built is None:
                raise FigureUnavailableError(
                    "GHSL built-up is not available for this pair. Run `just indices`."
                )
            return str(built.from_year if fig.side == "from" else built.to_year)


def _sentence(
    ctx: _Context, sentence: SentenceIn, method_of: Callable[[str], Method]
) -> StorySentence:
    values: dict[str, Any] = {}
    try:
        for name, fig in sentence.figures.items():
            values[name] = resolve_figure(ctx, fig)
    except FigureUnavailableError as exc:
        return StorySentence(
            text=None, available=False, unavailable_reason=str(exc), citations=sentence.cite
        )
    methods: list[Method] = sorted(
        {method_of(FIGURE_DATASET[f.kind]) for f in sentence.figures.values()}
    )
    return StorySentence(
        text=sentence.text.format_map(values),
        available=True,
        citations=sentence.cite,
        methods=methods,
    )


def _raster(ctx: _Context, raster: RasterIn) -> tuple[StoryRaster | None, str | None]:
    series = next((s for s in ctx.timeline().series if s.id == raster.series), None)
    if series is None:
        return None, f"No timeline series {raster.series}."
    epoch = next((e for e in series.epochs if e.id == raster.epoch), None)
    if epoch is None or not epoch.available or epoch.tile_url is None:
        return (
            None,
            series.unavailable_reason or f"{series.label} {raster.epoch} is not built here.",
        )
    return (
        StoryRaster(
            series_id=series.id,
            epoch_id=epoch.id,
            label=f"{series.label}, {epoch.label}",
            tile_url=epoch.tile_url,
            method=epoch.method,
            attribution=series.provenance.attribution,
        ),
        None,
    )


def _chapter(ctx: _Context, chapter: ChapterIn, method_of: Callable[[str], Method]) -> StoryChapter:
    camera = StoryCamera(center=list(chapter.camera.center), zoom=chapter.camera.zoom)
    outline = None
    if chapter.camera.ward:
        try:
            ward = ctx.ward_area(chapter.camera.ward)
            camera = StoryCamera(
                center=list(chapter.camera.center), zoom=chapter.camera.zoom, bbox=ward.bbox
            )
            outline = ward.id
        except FigureUnavailableError:
            pass
    raster, raster_reason = _raster(ctx, chapter.raster) if chapter.raster else (None, None)
    return StoryChapter(
        id=chapter.id,
        title=chapter.title,
        camera=camera,
        layers=chapter.layers,
        ghost_epoch=chapter.ghost_epoch,
        outline_area_id=outline,
        raster=raster,
        raster_unavailable_reason=raster_reason,
        sentences=[_sentence(ctx, s, method_of) for s in chapter.sentences],
    )


def _reference(registry: Registry, ref: ReferenceIn) -> StoryReference:
    if ref.kind == "dataset":
        ds = registry.dataset(ref.dataset or "")
        assert ds is not None
        return StoryReference(
            id=ref.id,
            kind="dataset",
            title=ds.name,
            publisher=ds.provider,
            url=ds.url,
            dataset_id=ds.id,
        )
    return StoryReference(
        id=ref.id,
        kind="web",
        title=ref.title or "",
        author=ref.author,
        publisher=ref.publisher,
        published=ref.published,
        url=ref.url,
        accessed=ref.accessed,
    )


def story(registry: Registry, features: FeatureLookup, city_id: str, story_id: str) -> Story | None:
    found = next((s for s in load_stories(registry, city_id).stories if s.id == story_id), None)
    if found is None:
        return None
    ctx = _Context(registry, features, city_id)

    def method_of(dataset_id: str) -> Method:
        ds = registry.dataset(dataset_id)
        return ds.method if ds is not None else "derived"

    datasets = [r.dataset for r in found.references if r.kind == "dataset" and r.dataset]
    return Story(
        id=found.id,
        city_id=city_id,
        title=found.title,
        dek=found.dek,
        published=found.published,
        chapters=[_chapter(ctx, c, method_of) for c in found.chapters],
        references=[_reference(registry, r) for r in found.references],
        provenance=[registry.provenance_for(d) for d in datasets],
    )
