"""Lake autopsy: observed post-monsoon water extent per lake, compared like with like.

Reads the derived statistics written by `just lakes` (scripts/water/build_lakes.py) and
assembles comparisons with the confidence rubric at request time. Nothing here invents a
value: a missing file, an unobserved epoch or a too-small lake yields an explicit gap.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from itertools import pairwise
from pathlib import Path
from typing import Any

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
    unavailable,
)
from app.schemas.common import DateRange
from app.schemas.confidence import ConfidenceFactors
from app.schemas.lakes import (
    LakeAutopsy,
    LakeComparison,
    LakeEpoch,
    LakeEpochArea,
    LakeSummary,
    UnavailableBoundary,
)
from app.schemas.provenance import Provenance
from app.services.registry import Registry

LANDSAT_ID = "landsat_c2_l2"
LAKE_DATASET_ID = "dejaview_lake_epochs"
OSM_ID = "osm_geofabrik_southern_zone"
MAX_UNOBSERVED_FRACTION = 0.30
"""Above this share of unobserved footprint pixels, an epoch's area is not reported."""

M2_PER_HA = 10_000

CAVEATS = [
    "Observed water extent is what Landsat saw in post-monsoon composites. It is not the "
    "Full Tank Level and not an official boundary, and the three are never compared.",
    "Post-monsoon extent depends on that year's rainfall, drawdown and desilting. A smaller "
    "extent is not evidence of encroachment, and no cause is inferred here.",
    "Only open water is counted. Water under floating vegetation such as water hyacinth, or "
    "very shallow vegetated margins, reads as land, so a smaller extent can mean a weed-covered "
    "surface rather than a smaller lake.",
    "30 m pixels: a one-pixel shift of the shoreline, for example from co-registration "
    "between Landsat 5 and Landsat 8/9, moves the area by up to the stated uncertainty.",
    "The lake footprint is anchored on today's OpenStreetMap outline. A water body that has "
    "vanished entirely and is no longer mapped is visible as a ghost outline but has no "
    "autopsy.",
]

UNAVAILABLE_BOUNDARIES = [
    UnavailableBoundary(
        boundary_type="ftl",
        reason="No openly licensed Full Tank Level geometry has been found "
        "(HYDRAA, NRSC Bhuvan and HMDA layers have no redistribution licence).",
    ),
    UnavailableBoundary(
        boundary_type="official",
        reason="No openly licensed notified lake boundary has been found.",
    ),
]


def lakes_path(data_dir: Path, city_id: str) -> Path:
    return data_dir / "processed" / "lakes" / f"{city_id}-lake-epochs.json"


@lru_cache(maxsize=4)
def _load(path: Path, mtime: float) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def load_lake_stats(data_dir: Path, city_id: str) -> dict[str, Any] | None:
    path = lakes_path(data_dir, city_id)
    if not path.is_file():
        return None
    return _load(path, path.stat().st_mtime)


# --- pure assembly -----------------------------------------------------------------


def epoch_from_raw(raw: dict[str, Any]) -> LakeEpoch:
    dates = sorted(s["date"] for s in raw["scenes"])
    return LakeEpoch(
        id=raw["id"],
        label=raw["label"],
        year_start=raw["years"][0],
        year_end=raw["years"][1],
        months=raw["months"],
        date_range=DateRange(start=date.fromisoformat(dates[0]), end=date.fromisoformat(dates[-1])),
        scene_count=len(raw["scenes"]),
        platforms=sorted({s["platform"] for s in raw["scenes"]}),
        sensor=raw["sensor"],
        resolution_m=raw["resolution_m"],
        method="derived",
    )


def epoch_area(epoch_id: str, pixels: dict[str, Any], pixel_area_m2: float) -> LakeEpochArea:
    footprint = max(int(pixels["footprint"]), 1)
    unobserved_fraction = pixels["unobserved"] / footprint
    area = pixels["water"] * pixel_area_m2
    return LakeEpochArea(
        epoch_id=epoch_id,
        area_m2=None if unobserved_fraction > MAX_UNOBSERVED_FRACTION else area,
        water_pixels=int(pixels["water"]),
        shoreline_uncertainty_m2=pixels["boundary"] * pixel_area_m2,
        unobserved_fraction=round(unobserved_fraction, 4),
        median_clear_observations=float(pixels["median_clear_obs"]),
    )


def _ha(m2: float) -> str:
    return f"{m2 / M2_PER_HA:,.1f} ha"


@dataclass(frozen=True)
class _Side:
    epoch: LakeEpoch
    area: LakeEpochArea


def compare(a: _Side, b: _Side, pixel_area_m2: float) -> LakeComparison:
    """Compare two epochs of observed extent for one lake. Deterministic."""
    ids = [LANDSAT_ID, OSM_ID]

    def gap(reason: str) -> LakeComparison:
        return LakeComparison(
            from_epoch=a.epoch.id,
            to_epoch=b.epoch.id,
            change_m2=None,
            percent_change=None,
            within_uncertainty=False,
            statement=reason,
            confidence=unavailable(reason),
        )

    guard = comparison_guard(
        ComparisonSide(
            LANDSAT_ID,
            a.epoch.sensor,
            a.epoch.resolution_m,
            a.epoch.year_end,
            "derived",
            "observed_extent",
        ),
        ComparisonSide(
            LANDSAT_ID,
            b.epoch.sensor,
            b.epoch.resolution_m,
            b.epoch.year_end,
            "derived",
            "observed_extent",
        ),
    )
    if guard:
        return gap(guard)
    for side in (a, b):
        if side.area.area_m2 is None:
            return gap(
                f"{side.epoch.label}: {side.area.unobserved_fraction:.0%} of the lake footprint "
                "had fewer than two clear observations, so no area is reported."
            )
    area_a, area_b = a.area.area_m2, b.area.area_m2
    assert area_a is not None and area_b is not None

    count = score_observation_count(
        int(min(a.area.median_clear_observations, b.area.median_clear_observations))
    )
    smaller = min(area_a, area_b)
    spatial = score_spatial_resolution(
        "lake_area", pixel_area_fraction=1.0 if smaller <= 0 else pixel_area_m2 / smaller
    )
    factors = (
        None
        if count is None
        else ConfidenceFactors(
            source_quality=score_source_quality("modelled"),
            spatial_resolution=spatial,
            temporal_coverage=score_temporal_coverage(
                [
                    EpochEvidence(True, s.epoch.scene_count, multi_year_composite=True)
                    for s in (a, b)
                ]
            ),
            observation_quality=score_observation_quality(
                max(a.area.unobserved_fraction, b.area.unobserved_fraction), qa_accepted=True
            ),
            observation_count=count,
            source_agreement=1,
        )
    )

    change = area_b - area_a
    uncertainty = a.area.shoreline_uncertainty_m2 + b.area.shoreline_uncertainty_m2
    within = abs(change) <= uncertainty
    percent = round(change / area_a * 100, 1) if not within and spatial > 0 and area_a > 0 else None
    if within:
        statement = (
            f"Observed water extent was {_ha(area_a)} in {a.epoch.label} and {_ha(area_b)} in "
            f"{b.epoch.label}. The difference is within the shoreline uncertainty "
            f"(±{_ha(uncertainty)}), so no change is claimed."
        )
    else:
        direction = "smaller" if change < 0 else "larger"
        pct = f" ({abs(percent):.1f}%)" if percent is not None else ""
        statement = (
            f"Observed post-monsoon water extent was {_ha(area_a)} in {a.epoch.label} and "
            f"{_ha(area_b)} in {b.epoch.label}: {_ha(abs(change))}{pct} {direction}, "
            f"beyond the shoreline uncertainty of ±{_ha(uncertainty)}."
        )
        if percent is None and spatial == 0:
            statement += " The lake is too small at 30 m for a percentage."
    detail = (
        f"{a.epoch.label} {a.epoch.scene_count} scenes, {b.epoch.label} "
        f"{b.epoch.scene_count} scenes; shoreline uncertainty ±{_ha(uncertainty)}"
    )
    confidence = assess(factors, method="derived", dataset_ids=ids, detail=detail)
    return LakeComparison(
        from_epoch=a.epoch.id,
        to_epoch=b.epoch.id,
        change_m2=round(change, 1),
        percent_change=percent,
        within_uncertainty=within,
        statement=statement,
        confidence=confidence,
    )


def summary(raw_lake: dict[str, Any], epochs: list[LakeEpoch], pixel_area_m2: float) -> LakeSummary:
    return LakeSummary(
        id=raw_lake["id"],
        name=raw_lake["name"],
        osm_id=raw_lake["osm_id"],
        lon=raw_lake["lon"],
        lat=raw_lake["lat"],
        osm_area_m2=raw_lake["osm_area_m2"],
        areas=[epoch_area(e.id, raw_lake["epochs"][e.id], pixel_area_m2) for e in epochs],
    )


def comparisons_for(
    lake: LakeSummary, epochs: list[LakeEpoch], pixel_area_m2: float
) -> list[LakeComparison]:
    sides = [_Side(e, a) for e, a in zip(epochs, lake.areas, strict=True)]
    pairs = list(pairwise(sides))
    if len(sides) > 2:
        pairs.append((sides[0], sides[-1]))
    return [compare(x, y, pixel_area_m2) for x, y in pairs]


# --- registry-backed ---------------------------------------------------------------


def epochs_provenance(
    registry: Registry, raw: dict[str, Any], epochs: list[LakeEpoch]
) -> Provenance:
    base = registry.provenance_for(LAKE_DATASET_ID)
    return base.model_copy(
        update={
            "observation_date": None,
            "date_range": DateRange(
                start=min(e.date_range.start for e in epochs),
                end=max(e.date_range.end for e in epochs),
            ),
            "processing": raw["processing"],
        }
    )


@dataclass(frozen=True)
class LakeData:
    raw: dict[str, Any]
    epochs: list[LakeEpoch]
    lakes: list[LakeSummary]
    provenance: list[Provenance]

    @property
    def pixel_area_m2(self) -> float:
        return float(self.raw["pixel_area_m2"])


def lake_data(registry: Registry, city_id: str) -> LakeData | None:
    raw = load_lake_stats(registry.data_dir, city_id)
    if raw is None:
        return None
    epochs = [epoch_from_raw(e) for e in raw["epochs"]]
    pixel_area = float(raw["pixel_area_m2"])
    lakes = [summary(lake, epochs, pixel_area) for lake in raw["lakes"]]
    provenance = [epochs_provenance(registry, raw, epochs), registry.provenance_for(OSM_ID)]
    return LakeData(raw=raw, epochs=epochs, lakes=lakes, provenance=provenance)


def compare_epochs(data: LakeData, lake: LakeSummary, from_id: str, to_id: str) -> LakeComparison:
    """Compare any two epochs of one lake, not only the pairs an autopsy lists."""
    sides = {e.id: _Side(e, a) for e, a in zip(data.epochs, lake.areas, strict=True)}
    return compare(sides[from_id], sides[to_id], data.pixel_area_m2)


def autopsy(data: LakeData, city_id: str, lake_id: str) -> LakeAutopsy | None:
    lake = next((item for item in data.lakes if item.id == lake_id), None)
    if lake is None:
        return None
    return LakeAutopsy(
        city_id=city_id,
        lake=lake,
        boundary_type="observed_extent",
        epochs=data.epochs,
        comparisons=comparisons_for(lake, data.epochs, data.pixel_area_m2),
        unavailable_boundaries=UNAVAILABLE_BOUNDARIES,
        caveats=CAVEATS,
        methodology=data.raw["processing"],
        provenance=data.provenance,
    )
