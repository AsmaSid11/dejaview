"""Download a dataset listed in data/manifest.yaml.

Refuses anything that is not in the manifest, unverified, or blocked.

    uv run --project backend python -m scripts.ingestion.download <dataset_id> --dry-run
"""

from __future__ import annotations

import argparse
import hashlib
import sys
import time
from pathlib import Path

import httpx

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.schemas.manifest import DatasetEntry  # noqa: E402
from app.services.registry import Registry  # noqa: E402

RAW_DIR = REPO_ROOT / "data" / "raw"
DOWNLOAD_ATTEMPTS = 6


class DownloadRefusedError(RuntimeError):
    pass


def resolve_entry(dataset_id: str, registry: Registry) -> DatasetEntry:
    entry = registry.dataset(dataset_id)
    if entry is None:
        raise DownloadRefusedError(f"'{dataset_id}' is not in data/manifest.yaml")
    if not entry.verified:
        raise DownloadRefusedError(f"'{dataset_id}' is unverified: {entry.verification_note}")
    if entry.status in {"blocked", "deferred", "not_used"}:
        raise DownloadRefusedError(f"'{dataset_id}' has status '{entry.status}'")
    return entry


def _fetch(url: str, tmp: Path) -> None:
    """Append to ``tmp``, resuming with a Range request when the server allows it."""
    done = tmp.stat().st_size if tmp.is_file() else 0
    headers = {"Range": f"bytes={done}-"} if done else {}
    with httpx.stream("GET", url, follow_redirects=True, timeout=60, headers=headers) as response:
        response.raise_for_status()
        if response.status_code != 206:
            done = 0
        total = done + int(response.headers.get("content-length", 0))
        with tmp.open("ab" if done else "wb") as fh:
            for chunk in response.iter_bytes(1024 * 1024):
                fh.write(chunk)
                done += len(chunk)
                if total:
                    print(f"\r  {done / 1e6:,.0f} / {total / 1e6:,.0f} MB", end="", flush=True)


def _md5(path: Path) -> str:
    md5 = hashlib.md5()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            md5.update(chunk)
    return md5.hexdigest()


def download(
    url: str, dest: Path, expected_md5: str | None = None, attempts: int = DOWNLOAD_ATTEMPTS
) -> Path:
    """Stream ``url`` to ``dest``; transport errors resume where they stopped."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    tmp.unlink(missing_ok=True)
    for attempt in range(1, attempts + 1):
        try:
            _fetch(url, tmp)
            break
        except httpx.TransportError as exc:
            if attempt == attempts:
                raise
            print(f"\n  resuming after {type(exc).__name__} ({attempt}/{attempts})")
            time.sleep(2 * attempt)
    print()
    if expected_md5 and _md5(tmp) != expected_md5:
        tmp.unlink(missing_ok=True)
        raise RuntimeError(f"MD5 mismatch for {url}")
    tmp.replace(dest)
    return dest


def fetch_text(url: str) -> str:
    response = httpx.get(url, follow_redirects=True, timeout=30)
    response.raise_for_status()
    return response.text


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("dataset_id")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    registry = Registry.load(REPO_ROOT / "data")
    try:
        entry = resolve_entry(args.dataset_id, registry)
    except DownloadRefusedError as exc:
        print(f"Refused: {exc}")
        return 2
    print(f"{entry.id}: {entry.url}")
    print(f"  licence: {entry.licence}")
    print(f"  attribution: {entry.attribution}")
    if args.dry_run:
        print("  dry run, nothing downloaded")
        return 0
    print("Use the pipeline for this dataset (e.g. `just tiles-basemap`) to download it.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
