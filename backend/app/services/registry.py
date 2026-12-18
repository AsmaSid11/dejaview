"""Read-only access to the tracked YAML registries in data/."""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date
from pathlib import Path
from typing import Any

import yaml
from pydantic import TypeAdapter

from app.schemas.api import Gazetteer, GazetteerEntry
from app.schemas.city import City
from app.schemas.common import DateRange
from app.schemas.layer import Layer, LayerConfig
from app.schemas.manifest import DatasetEntry, DatasetManifest
from app.schemas.provenance import Provenance


class RegistryError(RuntimeError):
    pass


def _load_yaml(path: Path) -> Any:
    if not path.exists():
        raise RegistryError(f"Missing registry file: {path}")
    with path.open(encoding="utf-8-sig") as fh:
        return yaml.safe_load(fh)


@dataclass(frozen=True)
class Registry:
    data_dir: Path
    cities: tuple[City, ...]
    manifest: DatasetManifest
    layers: tuple[LayerConfig, ...]

    @classmethod
    def load(cls, data_dir: Path) -> Registry:
        cities = TypeAdapter(list[City]).validate_python(
            _load_yaml(data_dir / "cities.yaml")["cities"]
        )
        manifest = DatasetManifest.model_validate(_load_yaml(data_dir / "manifest.yaml"))
        layers = TypeAdapter(list[LayerConfig]).validate_python(
            _load_yaml(data_dir / "layers.yaml")["layers"]
        )
        registry = cls(data_dir, tuple(cities), manifest, tuple(layers))
        registry.check_integrity()
        return registry

    # --- integrity ---------------------------------------------------------------

    def check_integrity(self) -> None:
        dataset_ids = [d.id for d in self.manifest.datasets]
        if len(dataset_ids) != len(set(dataset_ids)):
            raise RegistryError("Duplicate dataset id in manifest.yaml")
        city_ids = {c.id for c in self.cities}
        layer_ids: set[str] = set()
        for layer in self.layers:
            if layer.id in layer_ids:
                raise RegistryError(f"Duplicate layer id {layer.id}")
            layer_ids.add(layer.id)
            if layer.city_id not in city_ids:
                raise RegistryError(f"Layer {layer.id} references unknown city {layer.city_id}")
            for ds in layer.dataset_ids:
                if ds not in dataset_ids:
                    raise RegistryError(f"Layer {layer.id} references unknown dataset {ds}")
            if layer.source is None and layer.unavailable_reason is None:
                raise RegistryError(f"Layer {layer.id} has no source and no unavailable_reason")
            if layer.source is not None and not layer.legend:
                raise RegistryError(f"Layer {layer.id} has a source but no legend")

    # --- lookups -----------------------------------------------------------------

    def city(self, city_id: str) -> City | None:
        return next((c for c in self.cities if c.id == city_id), None)

    def dataset(self, dataset_id: str) -> DatasetEntry | None:
        return next((d for d in self.manifest.datasets if d.id == dataset_id), None)

    def datasets_for_city(self, city_id: str) -> list[DatasetEntry]:
        return [d for d in self.manifest.datasets if city_id in d.city_ids]

    def file_exists(self, relative: str) -> bool:
        return (self.data_dir / relative).is_file()

    def provenance_for(self, dataset_id: str) -> Provenance:
        ds = self.dataset(dataset_id)
        if ds is None:
            raise RegistryError(f"Unknown dataset {dataset_id}")
        date_range = self._produced_range(ds.id)
        return Provenance(
            source_id=ds.id,
            dataset_name=ds.name,
            provider=ds.provider,
            url=ds.url,
            licence=ds.licence,
            attribution=ds.attribution,
            observation_date=None if date_range else self._latest_run_date(ds.id),
            date_range=date_range,
            resolution_m=ds.resolution_m,
            method=ds.method,
            processing="; ".join(ds.processing_steps),
            limitations=list(ds.limitations),
            prototype=False,
        )

    def _runs(self) -> list[dict[str, Any]]:
        runs_dir = self.data_dir / "runs"
        if not runs_dir.is_dir():
            return []
        runs = []
        for path in sorted(runs_dir.glob("*.json")):
            try:
                runs.append(json.loads(path.read_text(encoding="utf-8")))
            except (OSError, json.JSONDecodeError):
                continue
        return runs

    def _produced_range(self, dataset_id: str) -> DateRange | None:
        """Observation range of the newest run that built this derived dataset."""
        found: DateRange | None = None
        for run in self._runs():
            for item in run.get("produces", []):
                if item.get("dataset_id") == dataset_id and item.get("date_range"):
                    found = DateRange.model_validate(item["date_range"])
        return found

    def _latest_run_date(self, dataset_id: str) -> date | None:
        """Snapshot date of the newest run manifest that consumed this dataset."""
        newest: date | None = None
        for run in self._runs():
            for item in run.get("inputs", []):
                if item.get("source_id") == dataset_id and item.get("snapshot_date"):
                    snap = date.fromisoformat(item["snapshot_date"])
                    newest = snap if newest is None or snap > newest else newest
        return newest

    def resolve_layers(self, city_id: str) -> list[Layer]:
        resolved: list[Layer] = []
        for cfg in self.layers:
            if cfg.city_id != city_id:
                continue
            available = cfg.unavailable_reason is None and cfg.source is not None
            reason = cfg.unavailable_reason
            if available and cfg.source is not None and not self.file_exists(cfg.source.path):
                available = False
                reason = (
                    f"{cfg.source.path} has not been built on this machine. "
                    f"Run `just {cfg.source.build_recipe}`."
                )
            resolved.append(
                Layer(
                    id=cfg.id,
                    city_id=cfg.city_id,
                    label=cfg.label,
                    description=cfg.description,
                    group=cfg.group,
                    identity=cfg.identity,
                    modules=cfg.modules,
                    source=cfg.source,
                    style_layers=cfg.style_layers,
                    legend=cfg.legend,
                    default_visible=cfg.default_visible,
                    available=available,
                    unavailable_reason=None if available else reason,
                    provenance=[self.provenance_for(d) for d in cfg.dataset_ids],
                )
            )
        return resolved

    def gazetteer(self, city_id: str) -> Gazetteer:
        path = self.data_dir / "tiles" / f"{city_id}-gazetteer.json"
        if not path.is_file():
            return Gazetteer(
                city_id=city_id,
                available=False,
                unavailable_reason=(
                    "The local gazetteer has not been built. Run `just tiles-basemap`."
                ),
                items=[],
                provenance=None,
            )
        raw = json.loads(path.read_text(encoding="utf-8"))
        items = TypeAdapter(list[GazetteerEntry]).validate_python(raw["items"])
        return Gazetteer(
            city_id=city_id,
            available=True,
            unavailable_reason=None,
            items=items,
            provenance=self.provenance_for("osm_geofabrik_southern_zone"),
        )
