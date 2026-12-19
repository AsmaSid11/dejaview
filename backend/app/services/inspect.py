"""Point inspection: what each ingested dataset says about one location.

Every sample is the value of one source pixel (no resampling). Confidence is scored per
finding with the rubric in app.core.confidence; the per-product factor choices are listed in
docs/METHODOLOGY.md ("Point samples"). Anything that cannot be answered is said plainly in
``unavailable`` rather than estimated.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date
from pathlib import Path

import rasterio

from app.core.confidence import (
    ComparisonSide,
    EpochEvidence,
    assess,
    comparison_guard,
    score_observation_count,
    score_observation_quality,
    score_source_quality,
    score_spatial_resolution,
    score_temporal_coverage,
)
from app.geospatial.raster import RasterSample, sample_point
from app.schemas.city import City
from app.schemas.common import DateRange, Method
from app.schemas.confidence import ConfidenceFactors
from app.schemas.inspect import (
    InspectLocation,
    InspectResponse,
    LandCoverSample,
    NearbyFeature,
    ObservedChange,
)
from app.schemas.manifest import Epoch
from app.schemas.provenance import Provenance
from app.services.features import FeatureLookup, FeaturesUnavailableError
from app.services.lakes import LANDSAT_ID, OSM_ID, LakeData, lake_data
from app.services.registry import Registry

GHSL_BUILT_S_ID = "ghsl_built_s_r2023a"
GHSL_AGE_ID = "ghsl_age_r2025a"
WORLDCOVER_ID = "esa_worldcover"
JRC_ID = "jrc_gsw"

NEARBY_RADIUS_M = 1_000.0
NEARBY_LIMIT = 6
GHSL_CELL_M2 = 10_000.0
GHSL_CHANGE_MIN_M2 = 1_000.0
"""A built-up change under 10% of the 100 m cell is not reported."""
GHSL_CHANGE_YEARS = (1990, 2020)
"""Both are years without an interpolation note in the manifest."""
JRC_RANGE = DateRange(start=date(1984, 3, 16), end=date(2024, 12, 31))

WORLDCOVER_CLASSES = {
    10: "Tree cover",
    20: "Shrubland",
    30: "Grassland",
    40: "Cropland",
    50: "Built-up",
    60: "Bare or sparse vegetation",
    70: "Snow and ice",
    80: "Permanent water bodies",
    90: "Herbaceous wetland",
    95: "Mangroves",
    100: "Moss and lichen",
}

ALWAYS_UNAVAILABLE = [
    "Full Tank Level and notified lake boundaries: no openly licensed source has been found.",
    "Age of the built stock (GHS-AGE R2025A): not ingested; it is only distributed as a "
    "661 MB global archive.",
    "Historical imagery tiles are not served yet.",
    "ESA WorldCover 2020 and 2021 use different algorithms, so their difference is not "
    "reported as a land-cover change.",
]


@dataclass(frozen=True)
class RasterPaths:
    ghsl_built_s: Path
    worldcover: dict[int, Path]
    worldcover_quality: dict[int, Path]
    jrc_occurrence: Path
    lakes_dir: Path
    city_id: str

    def lake_water(self, epoch_id: str) -> Path:
        return self.lakes_dir / f"{self.city_id}-{epoch_id}-water.tif"

    def lake_clear(self, epoch_id: str) -> Path:
        return self.lakes_dir / f"{self.city_id}-{epoch_id}-clear.tif"


def raster_paths(data_dir: Path, city_id: str) -> RasterPaths:
    rasters = data_dir / "processed" / "rasters"
    lakes = data_dir / "processed" / "lakes"
    return RasterPaths(
        ghsl_built_s=rasters / f"{city_id}-ghsl-built-s.tif",
        worldcover={y: rasters / f"{city_id}-worldcover-{y}.tif" for y in (2020, 2021)},
        worldcover_quality={
            y: rasters / f"{city_id}-worldcover-{y}-quality.tif" for y in (2020, 2021)
        },
        jrc_occurrence=lakes / f"{city_id}-jrc-occurrence.tif",
        lakes_dir=lakes,
        city_id=city_id,
    )


def _sample(path: Path, lon: float, lat: float, band: int = 1) -> RasterSample | None:
    """None when the raster has not been built."""
    if not path.is_file():
        return None
    with rasterio.open(path) as src:
        return sample_point(src, lon, lat, band)


def _year_range(year: int) -> DateRange:
    return DateRange(start=date(year, 1, 1), end=date(year, 12, 31))


def _with_range(p: Provenance, date_range: DateRange, method: Method | None = None) -> Provenance:
    update: dict[str, object] = {"observation_date": None, "date_range": date_range}
    if method is not None:
        update["method"] = method
    return p.model_copy(update=update)


def _min_factors(a: ConfidenceFactors, b: ConfidenceFactors) -> ConfidenceFactors:
    return ConfidenceFactors(
        **{k: min(getattr(a, k), getattr(b, k)) for k in ConfidenceFactors.model_fields}
    )


# --- ESA WorldCover -----------------------------------------------------------------


def worldcover_samples(
    registry: Registry, paths: RasterPaths, lon: float, lat: float
) -> tuple[list[LandCoverSample], list[str]]:
    entry = registry.dataset(WORLDCOVER_ID)
    if entry is None:
        return [], []
    base = registry.provenance_for(WORLDCOVER_ID)
    samples: list[LandCoverSample] = []
    missing: list[str] = []
    for epoch in entry.epochs:
        year = epoch.year
        s = _sample(paths.worldcover[year], lon, lat)
        if s is None:
            missing.append(f"ESA WorldCover {epoch.label}: not built here. Run `just rasters`.")
            continue
        if s.status != "ok" or s.value is None:
            missing.append(f"ESA WorldCover {epoch.label}: no class at this point.")
            continue
        code = int(s.value)
        obs = _sample(paths.worldcover_quality[year], lon, lat, band=2)
        invalid = _sample(paths.worldcover_quality[year], lon, lat, band=3)
        obs_n = int(obs.value) if obs and obs.status == "ok" and obs.value is not None else None
        invalid_pct = (
            float(invalid.value)
            if invalid and invalid.status == "ok" and invalid.value is not None
            else None
        )
        count = score_observation_count(obs_n) if obs_n is not None else None
        factors = (
            None
            if count is None or invalid_pct is None
            else ConfidenceFactors(
                source_quality=score_source_quality("modelled"),
                spatial_resolution=score_spatial_resolution("land_cover_point", 10),
                temporal_coverage=1,
                observation_quality=score_observation_quality(invalid_pct / 100, qa_accepted=True),
                observation_count=count,
                source_agreement=1,
            )
        )
        detail = (
            f"{obs_n} Sentinel-2 observations, {invalid_pct:.0f}% discarded as cloud or shadow "
            "(60 m quality grid); annual composite, global accuracy about 75%"
            if factors
            else None
        )
        samples.append(
            LandCoverSample(
                classification=WORLDCOVER_CLASSES.get(code, f"Class {code}"),
                epoch_label=f"WorldCover {epoch.label}",
                provenance=_with_range(base, _year_range(year)),
                confidence=assess(
                    factors, method="derived", dataset_ids=[WORLDCOVER_ID], detail=detail
                ),
            )
        )
    return samples, missing


# --- GHS-BUILT-S --------------------------------------------------------------------


def _ghsl_factors(epoch: Epoch) -> ConfidenceFactors:
    return ConfidenceFactors(
        source_quality=score_source_quality("modelled"),
        spatial_resolution=score_spatial_resolution("built_up_area", 100),
        temporal_coverage=0 if epoch.note and "Interpolated" in epoch.note else 1,
        observation_quality=1,
        observation_count=1,
        source_agreement=1,
    )


def ghsl_samples(
    registry: Registry, paths: RasterPaths, lon: float, lat: float
) -> tuple[list[LandCoverSample], dict[int, float], list[str]]:
    entry = registry.dataset(GHSL_BUILT_S_ID)
    if entry is None:
        return [], {}, []
    if not paths.ghsl_built_s.is_file():
        return [], {}, ["Built-up surface (GHS-BUILT-S): not built here. Run `just rasters`."]
    base = registry.provenance_for(GHSL_BUILT_S_ID)
    samples: list[LandCoverSample] = []
    values: dict[int, float] = {}
    with rasterio.open(paths.ghsl_built_s) as src:
        if src.count != len(entry.epochs):
            return [], {}, ["Built-up surface raster is out of date. Run `just rasters`."]
        for band, epoch in enumerate(entry.epochs, start=1):
            s = sample_point(src, lon, lat, band)
            if s.status != "ok" or s.value is None:
                return [], {}, ["Built-up surface (GHS-BUILT-S): no value at this point."]
            values[epoch.year] = s.value
            detail = epoch.note or "Satellite anchor epoch"
            samples.append(
                LandCoverSample(
                    classification=f"{s.value / GHSL_CELL_M2:.0%} of the 100 m cell built up",
                    value=round(s.value, 1),
                    unit="m² built-up surface per 100 m cell",
                    epoch_label=epoch.label,
                    provenance=_with_range(base, _year_range(epoch.year), epoch.method),
                    confidence=assess(
                        _ghsl_factors(epoch),
                        method=epoch.method,
                        dataset_ids=[GHSL_BUILT_S_ID],
                        detail=f"Modelled 100 m product. {detail}",
                    ),
                )
            )
    return samples, values, []


def ghsl_change(registry: Registry, values: dict[int, float]) -> ObservedChange | None:
    entry = registry.dataset(GHSL_BUILT_S_ID)
    y0, y1 = GHSL_CHANGE_YEARS
    if entry is None or y0 not in values or y1 not in values:
        return None
    e0, e1 = (next(e for e in entry.epochs if e.year == y) for y in (y0, y1))
    delta = values[y1] - values[y0]
    if abs(delta) < GHSL_CHANGE_MIN_M2:
        return None
    guard = comparison_guard(
        ComparisonSide(GHSL_BUILT_S_ID, "ghsl", 100, y0, e0.method),
        ComparisonSide(GHSL_BUILT_S_ID, "ghsl", 100, y1, e1.method),
    )
    direction = "rose" if delta > 0 else "fell"
    base = registry.provenance_for(GHSL_BUILT_S_ID)
    return ObservedChange(
        description=(
            f"Modelled built-up surface in this 100 m cell {direction} from "
            f"{values[y0]:,.0f} m² to {values[y1]:,.0f} m² between {y0} and {y1}."
        ),
        method="derived",
        from_label=str(y0),
        to_label=str(y1),
        provenance=[_with_range(base, DateRange(start=date(y0, 1, 1), end=date(y1, 12, 31)))],
        confidence=assess(
            _min_factors(_ghsl_factors(e0), _ghsl_factors(e1)),
            method="derived",
            dataset_ids=[GHSL_BUILT_S_ID],
            guard_reason=guard,
            detail="Same product and grid at both dates; a 100 m model cannot see one building",
        ),
    )


# --- observed water epochs -------------------------------------------------------------


@dataclass(frozen=True)
class _WaterPixel:
    label: str
    is_water: bool
    factors: ConfidenceFactors


def water_samples(
    lakes: LakeData | None, paths: RasterPaths, lon: float, lat: float
) -> tuple[list[LandCoverSample], list[_WaterPixel], list[str]]:
    if lakes is None:
        return [], [], ["Observed water epochs: not built here. Run `just lakes`."]
    provenance = lakes.provenance[0]
    samples: list[LandCoverSample] = []
    pixels: list[_WaterPixel] = []
    missing: list[str] = []
    for epoch in lakes.epochs:
        s = _sample(paths.lake_water(epoch.id), lon, lat)
        clear = _sample(paths.lake_clear(epoch.id), lon, lat)
        if s is None or clear is None:
            missing.append(f"Observed water {epoch.label}: not built here. Run `just lakes`.")
            continue
        if s.status != "ok" or s.value is None or s.value == 255:
            missing.append(
                f"Observed water {epoch.label}: fewer than two clear Landsat observations here."
            )
            continue
        n_clear = int(clear.value or 0)
        count = score_observation_count(n_clear)
        if count is None:
            missing.append(f"Observed water {epoch.label}: no clear observation here.")
            continue
        factors = ConfidenceFactors(
            source_quality=score_source_quality("modelled"),
            spatial_resolution=score_spatial_resolution("land_cover_point", 30),
            temporal_coverage=score_temporal_coverage(
                [EpochEvidence(True, epoch.scene_count, multi_year_composite=True)]
            ),
            observation_quality=score_observation_quality(
                max(0.0, 1 - n_clear / max(epoch.scene_count, 1)), qa_accepted=True
            ),
            observation_count=count,
            source_agreement=1,
        )
        is_water = s.value == 1
        label = f"{epoch.label} (Oct–Dec {epoch.year_start}–{epoch.year_end})"
        pixels.append(_WaterPixel(epoch.label, is_water, factors))
        samples.append(
            LandCoverSample(
                classification="Open water" if is_water else "No open water",
                epoch_label=label,
                provenance=provenance.model_copy(update={"date_range": epoch.date_range}),
                confidence=assess(
                    factors,
                    method="derived",
                    dataset_ids=[LANDSAT_ID],
                    detail=(
                        f"{n_clear} of {epoch.scene_count} post-monsoon scenes clear at this 30 m "
                        "pixel; median MNDWI above 0 counts as open water"
                    ),
                ),
            )
        )
    return samples, pixels, missing


def water_change(lakes: LakeData, pixels: list[_WaterPixel]) -> ObservedChange | None:
    if len(pixels) < 2:
        return None
    first, last = pixels[0], pixels[-1]
    if first.is_water == last.is_water:
        return None
    if first.is_water:
        text = (
            f"Open water at this 30 m pixel in {first.label}; no open water in {last.label}. "
            "Floating vegetation and seasonal drawdown also read as no open water."
        )
    else:
        text = f"No open water at this 30 m pixel in {first.label}; open water in {last.label}."
    return ObservedChange(
        description=text,
        method="derived",
        from_label=first.label,
        to_label=last.label,
        provenance=[lakes.provenance[0]],
        confidence=assess(
            _min_factors(first.factors, last.factors),
            method="derived",
            dataset_ids=[LANDSAT_ID],
            detail="Same sensor family, season window and 30 m grid at both dates",
        ),
    )


# --- JRC occurrence ---------------------------------------------------------------------


def jrc_sample(
    registry: Registry, paths: RasterPaths, lon: float, lat: float
) -> tuple[LandCoverSample | None, list[str]]:
    s = _sample(paths.jrc_occurrence, lon, lat)
    if s is None:
        return None, ["Surface water occurrence (JRC): not built here. Run `just lakes`."]
    if s.status != "ok" or s.value is None or s.value == 255:
        return None, ["Surface water occurrence (JRC): no value at this point."]
    pct = int(s.value)
    factors = ConfidenceFactors(
        source_quality=score_source_quality("modelled"),
        spatial_resolution=score_spatial_resolution("land_cover_point", 30),
        temporal_coverage=2,
        observation_quality=1,
        observation_count=1,
        source_agreement=1,
    )
    return (
        LandCoverSample(
            classification=(
                "Never detected as water" if pct == 0 else f"Water in {pct}% of valid observations"
            ),
            value=float(pct),
            unit="% of valid observations",
            epoch_label="1984–2024 (JRC occurrence)",
            provenance=_with_range(registry.provenance_for(JRC_ID), JRC_RANGE),
            confidence=assess(
                factors,
                method="derived",
                dataset_ids=[JRC_ID],
                detail="A 40-year frequency, not an extent at any date",
            ),
        ),
        [],
    )


# --- OSM polygons -------------------------------------------------------------------------


def location_and_nearby(
    registry: Registry,
    city: City,
    lakes: LakeData | None,
    features: FeatureLookup | None,
    lon: float,
    lat: float,
) -> tuple[InspectLocation, list[NearbyFeature], list[str]]:
    plain = InspectLocation(lat=lat, lon=lon)
    if features is None:
        return plain, [], ["Ward, place name and nearby water need PostGIS."]
    try:
        containing = features.containing(city.id, lon, lat)
        water = features.nearby_water(city.id, lon, lat, NEARBY_RADIUS_M, NEARBY_LIMIT)
    except FeaturesUnavailableError as exc:
        return plain, [], [f"Ward, place name and nearby water: {exc}"]

    osm = registry.provenance_for(OSM_ID)
    ward = next((h for h in containing if h.kind == "ward" and h.name), None)
    place = next((h for h in containing if h.kind == "place" and h.name), None)
    named = next((h for h in containing if h.kind in {"water", "park"} and h.name), None)
    area = ward or place
    neighbourhood = area.name if area else None
    location = InspectLocation(
        lat=lat,
        lon=lon,
        neighbourhood=neighbourhood,
        name=named.name if named else None,
        provenance=osm if (neighbourhood or named) else None,
    )

    by_id = {lake.id: lake for lake in lakes.lakes} if lakes else {}
    lake_prov = lakes.provenance[0] if lakes else None
    nearby: list[NearbyFeature] = []
    for hit in water:
        lake = by_id.get(hit.id)
        if lake is not None and lake_prov is not None:
            nearby.append(
                NearbyFeature(
                    feature_id=hit.id,
                    kind="lake",
                    name=lake.name,
                    distance_m=round(hit.distance_m, 1),
                    boundary_type="observed_extent",
                    area_then_m2=lake.areas[0].area_m2,
                    area_now_m2=lake.areas[-1].area_m2,
                    provenance=lake_prov,
                )
            )
        else:
            nearby.append(
                NearbyFeature(
                    feature_id=hit.id,
                    kind="water",
                    name=hit.name,
                    distance_m=round(hit.distance_m, 1),
                    provenance=osm,
                )
            )
    return location, nearby, []


# --- assembly -------------------------------------------------------------------------------


def inside_city(city: City, lon: float, lat: float) -> bool:
    b = city.bbox
    return b.west <= lon <= b.east and b.south <= lat <= b.north


def inspect_point(
    registry: Registry,
    city: City,
    lon: float,
    lat: float,
    features: FeatureLookup | None,
    paths: RasterPaths | None = None,
) -> InspectResponse:
    paths = paths or raster_paths(registry.data_dir, city.id)
    lakes = lake_data(registry, city.id)

    location, nearby, unavailable = location_and_nearby(registry, city, lakes, features, lon, lat)
    water, water_pixels, missing = water_samples(lakes, paths, lon, lat)
    unavailable += missing
    jrc, missing = jrc_sample(registry, paths, lon, lat)
    unavailable += missing
    cover, missing = worldcover_samples(registry, paths, lon, lat)
    unavailable += missing
    built, built_values, missing = ghsl_samples(registry, paths, lon, lat)
    unavailable += missing

    changes = [
        c
        for c in (
            water_change(lakes, water_pixels) if lakes else None,
            ghsl_change(registry, built_values),
        )
        if c is not None
    ]
    return InspectResponse(
        city_id=city.id,
        location=location,
        samples=[*water, *([jrc] if jrc else []), *cover, *built],
        nearby_features=nearby,
        observed_changes=changes,
        unavailable=unavailable + ALWAYS_UNAVAILABLE,
    )
