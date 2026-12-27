from __future__ import annotations

from pathlib import Path

import pytest
import yaml

from app.services.registry import Registry, RegistryError
from scripts.ingestion.download import DownloadRefusedError, resolve_entry
from scripts.manifest_validate import validate


def test_tracked_registries_validate(data_dir: Path) -> None:
    assert validate(data_dir) == []


def test_unverified_datasets_are_never_ingested(data_dir: Path) -> None:
    registry = Registry.load(data_dir)
    for ds in registry.manifest.datasets:
        if not ds.verified:
            assert ds.status != "ingested", ds.id


def test_ghsl_projection_epochs_are_simulated(data_dir: Path) -> None:
    ghsl = Registry.load(data_dir).dataset("ghsl_built_s_r2023a")
    assert ghsl is not None
    by_year = {e.year: e.method for e in ghsl.epochs}
    assert by_year[2025] == "simulated"
    assert by_year[2030] == "simulated"
    assert by_year[2020] == "derived"


def test_layer_with_unknown_dataset_is_rejected(data_dir: Path) -> None:
    path = data_dir / "layers.yaml"
    doc = yaml.safe_load(path.read_text(encoding="utf-8"))
    doc["layers"][0]["dataset_ids"] = ["made_up"]
    path.write_text(yaml.safe_dump(doc), encoding="utf-8")
    with pytest.raises(RegistryError, match="unknown dataset"):
        Registry.load(data_dir)


@pytest.mark.parametrize(
    ("dataset_id", "fragment"),
    [
        ("not_in_manifest", "not in data/manifest.yaml"),
        ("hydraa_lakes_ftl", "unverified"),
        ("dynamic_world", "deferred"),
    ],
)
def test_download_refusals(data_dir: Path, dataset_id: str, fragment: str) -> None:
    with pytest.raises(DownloadRefusedError, match=fragment):
        resolve_entry(dataset_id, Registry.load(data_dir))


def test_download_allows_verified_planned(data_dir: Path) -> None:
    entry = resolve_entry("osm_geofabrik_southern_zone", Registry.load(data_dir))
    assert entry.url.endswith(".osm.pbf")
