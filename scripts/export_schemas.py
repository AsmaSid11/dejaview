"""Export the Pydantic contracts as one JSON Schema document for the frontend.

    uv run --project backend python scripts/export_schemas.py          # write
    uv run --project backend python scripts/export_schemas.py --check  # fail if stale

TypeScript is generated from this file by `pnpm --filter frontend gen:types`.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from pydantic.json_schema import models_json_schema  # noqa: E402

from app.schemas import EXPORTED_MODELS  # noqa: E402

OUTPUT = REPO_ROOT / "frontend" / "src" / "types" / "generated" / "contracts.schema.json"


def _strip_field_titles(node: Any) -> Any:
    """Field titles make json-schema-to-typescript emit one alias type per field."""
    if isinstance(node, dict):
        out = {k: _strip_field_titles(v) for k, v in node.items()}
        if "properties" in out:
            out["properties"] = {
                name: {k: v for k, v in prop.items() if k != "title"}
                for name, prop in out["properties"].items()
            }
        return out
    if isinstance(node, list):
        return [_strip_field_titles(v) for v in node]
    return node


def build() -> str:
    _, defs = models_json_schema(
        [(m, "serialization") for m in EXPORTED_MODELS], ref_template="#/$defs/{model}"
    )
    defs = _strip_field_titles(defs)
    document = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": "DejaViewContracts",
        "description": "Generated from backend/app/schemas. Do not edit by hand.",
        "type": "object",
        "properties": {m.__name__: {"$ref": f"#/$defs/{m.__name__}"} for m in EXPORTED_MODELS},
        "additionalProperties": False,
        "$defs": defs["$defs"],
    }
    return json.dumps(document, indent=2, sort_keys=True) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="exit 1 if the file is stale")
    args = parser.parse_args()
    content = build()
    if args.check:
        current = OUTPUT.read_text(encoding="utf-8") if OUTPUT.exists() else ""
        if current != content:
            print(f"{OUTPUT.relative_to(REPO_ROOT)} is stale. Run `just schemas`.")
            return 1
        print("JSON Schema export is up to date.")
        return 0
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT.write_text(content, encoding="utf-8")
    print(f"Wrote {OUTPUT.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
