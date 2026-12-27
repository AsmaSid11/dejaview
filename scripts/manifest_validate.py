"""Validate data/*.yaml registries and every data/runs/*.json manifest.

uv run --project backend python scripts/manifest_validate.py
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.services.registry import Registry, RegistryError  # noqa: E402

REQUIRED_RUN_KEYS = {
    "schema_version",
    "run_id",
    "pipeline",
    "status",
    "started_at",
    "finished_at",
    "command",
    "parameters",
    "software",
    "inputs",
    "outputs",
    "attribution",
}


def validate(data_dir: Path) -> list[str]:
    problems: list[str] = []
    try:
        registry = Registry.load(data_dir)
    except (RegistryError, ValueError) as exc:
        return [f"registry: {exc}"]

    for ds in registry.manifest.datasets:
        if ds.status == "ingested" and not ds.verified:
            problems.append(f"{ds.id}: ingested but not verified")
    for layer in registry.layers:
        for ds_id in layer.dataset_ids:
            ds = registry.dataset(ds_id)
            if layer.source is not None and ds is not None and not ds.verified:
                problems.append(f"layer {layer.id} has a source built from unverified {ds_id}")

    for path in sorted((data_dir / "runs").glob("*.json")):
        try:
            run = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            problems.append(f"{path.name}: invalid JSON ({exc})")
            continue
        missing = REQUIRED_RUN_KEYS - run.keys()
        if missing:
            problems.append(f"{path.name}: missing keys {sorted(missing)}")
        for item in run.get("inputs", []) + run.get("outputs", []):
            if len(item.get("sha256", "")) != 64:
                problems.append(f"{path.name}: {item.get('path')} lacks a SHA-256")
        if not run.get("attribution"):
            problems.append(f"{path.name}: no attribution recorded")
    return problems


def main() -> int:
    problems = validate(REPO_ROOT / "data")
    if problems:
        print("Manifest validation failed:")
        for p in problems:
            print(f"  - {p}")
        return 1
    print("data/ registries and run manifests are valid.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
