"""Urban heat and modelled density, city-wide and per OSM ward.

Reads rasters written by `just systems`: land-surface temperature from one clear Landsat
scene and GHS-POP 2020 residents moved sum-preserving onto the same 30 m EPSG:32644 grid.
Ward figures use pixel centres on that grid, like the change statistics.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

import numpy as np
import rasterio
from numpy.typing import NDArray

from app.geospatial.change import zonal_mean, zonal_sum
from app.geospatial.display import LST_STOPS, POPULATION_STOPS, RampStop
from app.geospatial.heat import MAX_UNCERTAINTY_K
from app.schemas.layer import LegendItem
from app.schemas.systems import (
    DensityReport,
    HeatScene,
    UrbanHeatReport,
    WardDensity,
    WardHeat,
)
from app.services.changes import (
    MIN_OBSERVED_FRACTION,
    MIN_ZONE_PIXELS,
    WARD_KIND,
    areas_key,
    bbox_lonlat,
    ward_zones,
)
from app.services.features import AreaShape, FeatureLookup, FeaturesUnavailableError
from app.services.registry import Registry

LST_DATASET_ID = "dejaview_lst"
POPULATION_DATASET_ID = "ghsl_pop"
POPULATION_YEAR = 2020
BUILD_HINT = "Run `just systems`."


@dataclass(frozen=True)
class SystemsPaths:
    directory: Path
    city_id: str

    @property
    def lst(self) -> Path:
        return self.directory / f"{self.city_id}-lst.tif"

    @property
    def lst_meta(self) -> Path:
        return self.directory / f"{self.city_id}-lst.json"

    @property
    def population_native(self) -> Path:
        return self.directory / f"{self.city_id}-ghs-pop-{POPULATION_YEAR}.tif"

    @property
    def population(self) -> Path:
        return self.directory / f"{self.city_id}-ghs-pop-{POPULATION_YEAR}-utm30.tif"


def systems_paths(data_dir: Path, city_id: str) -> SystemsPaths:
    return SystemsPaths(data_dir / "processed" / "systems", city_id)


@dataclass(frozen=True)
class _Grid:
    values: NDArray[np.float32]
    transform: rasterio.Affine
    crs: str


def _load(path: Path) -> _Grid:
    with rasterio.open(path) as src:
        return _Grid(src.read(1).astype(np.float32), src.transform, src.crs.to_string())


_REPORT_CACHE: dict[tuple[Any, ...], Any] = {}
"""Finished reports, kept in place of the rasters behind them: a report is a few kilobytes and
a raster tens of megabytes. A report without wards is not kept, so the wards appear as soon as
the database answers."""


def _kept[T](key: tuple[Any, ...], areas: list[AreaShape], build: Callable[[], T]) -> T:
    if not areas:
        return build()
    key = (*key, areas_key(areas))
    if key not in _REPORT_CACHE:
        if len(_REPORT_CACHE) >= 8:
            _REPORT_CACHE.clear()
        _REPORT_CACHE[key] = build()
    return _REPORT_CACHE[key]


def _wards(features: FeatureLookup, city_id: str) -> tuple[list[AreaShape], str | None]:
    try:
        areas = features.areas(city_id, WARD_KIND)
    except FeaturesUnavailableError as exc:
        return [], f"Ward figures need the OSM polygons in PostGIS. {exc}"
    if not areas:
        return [], "No OSM ward polygons are loaded. Run `just db-seed`."
    return areas, None


def legend(
    stops: list[RampStop], unit: str, *, first_prefix: str = "", last_suffix: str = ""
) -> list[LegendItem]:
    items = []
    for i, (value, (r, g, b, _)) in enumerate(stops):
        text = f"{value:,.0f}{unit}"
        if i == 0:
            text = f"{first_prefix}{text}"
        if i == len(stops) - 1:
            text = f"{text}{last_suffix}"
        items.append(LegendItem(label=text, color=f"#{r:02X}{g:02X}{b:02X}", shape="fill"))
    return items


HEAT_LEGEND = legend(LST_STOPS, " °C", first_prefix="≤ ", last_suffix=" or more")
DENSITY_LEGEND = legend(POPULATION_STOPS, " per ha", last_suffix=" or more")


def _round_to(value: float, step: float) -> float:
    return float(round(value / step) * step)


# --- urban heat -------------------------------------------------------------------------


def _heat_caveats(scene: HeatScene) -> list[str]:
    d = scene.acquired
    day = f"{d.day} {d:%B %Y}"
    return [
        f"Surface (skin) temperature of roofs, roads, soil and canopy at about "
        f"{scene.local_time} on {day}. Not air temperature, not a daily or seasonal average.",
        "One clear day. Another date can shift every value by several degrees; differences "
        "between wards on the same scene are more robust than the absolute numbers.",
        "The thermal band is observed at 100 m and delivered by USGS on a 30 m grid, so small "
        "parks, tanks and roofs are blurred into their surroundings.",
        f"Pixels flagged as cloud, cloud shadow or cirrus, or with a USGS uncertainty above "
        f"{MAX_UNCERTAINTY_K:.0f} K, are left out.",
        "Wards are OSM polygons, not certified boundaries; their means use pixel centres on "
        "the EPSG:32644 grid.",
    ]


def _heat_unavailable(registry: Registry, city_id: str, reason: str) -> UrbanHeatReport:
    return UrbanHeatReport(
        city_id=city_id,
        available=False,
        unavailable_reason=reason,
        legend=HEAT_LEGEND,
        provenance=[registry.provenance_for(LST_DATASET_ID)],
    )


def urban_heat(registry: Registry, features: FeatureLookup, city_id: str) -> UrbanHeatReport:
    paths = systems_paths(registry.data_dir, city_id)
    if not paths.lst.is_file() or not paths.lst_meta.is_file():
        return _heat_unavailable(
            registry, city_id, f"Surface temperature has not been computed. {BUILD_HINT}"
        )
    areas, reason = _wards(features, city_id)
    files = (paths.lst, paths.lst.stat().st_mtime, paths.lst_meta.stat().st_mtime)
    return _kept(files, areas, lambda: _heat_report(registry, city_id, paths, areas, reason))


def _heat_report(
    registry: Registry,
    city_id: str,
    paths: SystemsPaths,
    areas: list[AreaShape],
    reason: str | None,
) -> UrbanHeatReport:
    meta: dict[str, Any] = json.loads(paths.lst_meta.read_text(encoding="utf-8"))
    scene = HeatScene(
        scene_id=meta["scene_id"],
        platform=meta["platform"],
        acquired=datetime.fromisoformat(meta["acquired"]),
        local_time=meta["local_time"],
        scene_cloud_cover=meta["scene_cloud_cover"],
        observed_fraction=meta["observed_fraction"],
    )
    grid = _load(paths.lst)
    stats = meta["stats"]
    wards: list[WardHeat] = []
    if areas:
        zones = ward_zones(city_id, areas, grid.transform, grid.values.shape)
        n = len(areas)
        valid = np.isfinite(grid.values)
        total = np.bincount(zones.ravel(), minlength=n + 1)
        observed = np.bincount(zones[valid], minlength=n + 1)
        means = zonal_mean(grid.values, zones, n)
        pixel_km2 = abs(grid.transform.a * grid.transform.e) / 1e6
        for i, a in enumerate(areas, start=1):
            count = int(total[i])
            fraction = int(observed[i]) / count if count else 0.0
            base = {
                "id": a.id,
                "name": a.name or f"Unnamed ward {a.id}",
                "bbox": bbox_lonlat(a.geometry, grid.crs),
                "area_km2": round(count * pixel_km2, 3),
                "observed_fraction": round(fraction, 4),
            }
            if count < MIN_ZONE_PIXELS:
                wards.append(
                    WardHeat(**base, reportable=False, note="Too small for 30 m statistics.")
                )
                continue
            if fraction < MIN_OBSERVED_FRACTION:
                wards.append(
                    WardHeat(
                        **base,
                        reportable=False,
                        note=f"Only {fraction:.0%} of pixels were clear on this scene.",
                    )
                )
                continue
            mean = float(means[i])
            wards.append(
                WardHeat(
                    **base,
                    reportable=True,
                    mean_c=round(mean, 1),
                    difference_c=round(mean - stats["median"], 1),
                )
            )
    return UrbanHeatReport(
        city_id=city_id,
        available=True,
        scene=scene,
        pixel_size_m=abs(grid.transform.a),
        p2_c=stats["p2"],
        median_c=stats["median"],
        p98_c=stats["p98"],
        uncertainty_median_k=meta.get("uncertainty_median_k"),
        wards=wards,
        wards_unavailable_reason=reason,
        legend=HEAT_LEGEND,
        caveats=_heat_caveats(scene),
        provenance=[
            registry.provenance_for(LST_DATASET_ID),
            registry.provenance_for("landsat_c2_l2"),
        ],
    )


# --- density ----------------------------------------------------------------------------

DENSITY_CAVEATS = [
    "GHS-POP spreads census-based population totals, extrapolated to 2020, over built-up "
    "surface. It is a model, not a count, and it does not know who lives in any building.",
    "Moved from the 100 m Mollweide grid to the 30 m EPSG:32644 grid with sum-preserving "
    "resampling: totals are unchanged, cell values are smoothed.",
    "Ward figures are rounded to the nearest 100 residents and 100 per km²; the study-area "
    "total to the nearest 1,000.",
    "Wards are OSM polygons, not certified boundaries.",
]


def density(registry: Registry, features: FeatureLookup, city_id: str) -> DensityReport:
    paths = systems_paths(registry.data_dir, city_id)
    provenance = [registry.provenance_for(POPULATION_DATASET_ID)]
    if not paths.population.is_file():
        return DensityReport(
            city_id=city_id,
            available=False,
            unavailable_reason=f"Modelled population has not been ingested. {BUILD_HINT}",
            legend=DENSITY_LEGEND,
            provenance=provenance,
        )
    areas, reason = _wards(features, city_id)
    files = (paths.population, paths.population.stat().st_mtime)
    return _kept(files, areas, lambda: _density_report(registry, city_id, paths, areas, reason))


def _density_report(
    registry: Registry,
    city_id: str,
    paths: SystemsPaths,
    areas: list[AreaShape],
    reason: str | None,
) -> DensityReport:
    provenance = [registry.provenance_for(POPULATION_DATASET_ID)]
    grid = _load(paths.population)
    pixel_km2 = abs(grid.transform.a * grid.transform.e) / 1e6
    zones = (
        ward_zones(city_id, areas, grid.transform, grid.values.shape)
        if areas
        else np.zeros(grid.values.shape, dtype=np.int32)
    )
    n = len(areas)
    sums = zonal_sum(grid.values, zones, n)
    total = np.bincount(zones.ravel(), minlength=n + 1)
    wards: list[WardDensity] = []
    for i, a in enumerate(areas, start=1):
        count = int(total[i])
        area_km2 = count * pixel_km2
        base = {
            "id": a.id,
            "name": a.name or f"Unnamed ward {a.id}",
            "bbox": bbox_lonlat(a.geometry, grid.crs),
            "area_km2": round(area_km2, 3),
        }
        if count < MIN_ZONE_PIXELS:
            wards.append(
                WardDensity(**base, reportable=False, note="Too small for 30 m statistics.")
            )
            continue
        residents = float(sums[i])
        wards.append(
            WardDensity(
                **base,
                reportable=True,
                residents=_round_to(residents, 100),
                per_km2=_round_to(residents / area_km2, 100),
            )
        )
    return DensityReport(
        city_id=city_id,
        available=True,
        epoch_year=POPULATION_YEAR,
        residents=_round_to(float(sums[0]), 1000),
        area_km2=round(grid.values.size * pixel_km2, 1),
        wards=wards,
        wards_unavailable_reason=reason,
        legend=DENSITY_LEGEND,
        caveats=DENSITY_CAVEATS,
        provenance=provenance,
    )
