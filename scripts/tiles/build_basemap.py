"""OSM -> PMTiles basemap for one city, plus boundary GeoJSON, gazetteer and glyphs.

    just tiles-basemap
    uv run --project backend python -m scripts.tiles.build_basemap [--city hyderabad] [--refresh]

Steps (each recorded in data/runs/<utc>-osm-basemap.json):
  1. download the Geofabrik extract and verify its MD5
  2. osmium extract to the city bbox
  3. osmium getid + export the city boundary relation to GeoJSON
  4. osmium tags-filter + export named places and water to a gazetteer
  5. Planetiler (custom YAML schema) to PMTiles
  6. download SDF glyph ranges for map labels (SIL Open Font License)
"""

from __future__ import annotations

import argparse
import hashlib
import json
import subprocess
import sys
from pathlib import Path
from typing import Any

import httpx

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.services.registry import Registry  # noqa: E402
from scripts.ingestion.download import download, fetch_text, resolve_entry  # noqa: E402
from scripts.lib.run_manifest import RunManifest  # noqa: E402

DATA = REPO_ROOT / "data"
OSMIUM_IMAGE = "dejaview/osmium:bookworm"
OSMIUM_DOCKERFILE = REPO_ROOT / "docker" / "osmium.Dockerfile"
PLANETILER_IMAGE = (
    "ghcr.io/onthegomap/planetiler@sha256:"
    "e71c0e2cf57020412ba67b27b999513ee73b52ee42510bfe51d9c062798c65a2"
)
SCHEMA = REPO_ROOT / "scripts" / "tiles" / "hyderabad-basemap.yml"
DATASET_ID = "osm_geofabrik_southern_zone"
ATTRIBUTION = "© OpenStreetMap contributors"

GLYPH_BASE = "https://raw.githubusercontent.com/protomaps/basemaps-assets/main/fonts"
GLYPH_FONTS = ("Noto Sans Regular", "Noto Sans Medium")
GLYPH_RANGES = [(start, start + 255) for start in range(0, 8448, 256)]

GAZETTEER_PLACES = {"city", "town", "suburb", "quarter", "neighbourhood", "village", "locality"}


def container_path(path: Path) -> str:
    return "/data/" + path.resolve().relative_to(DATA.resolve()).as_posix()


def docker(image: str, *args: str, entrypoint: str | None = None) -> str:
    cmd = ["docker", "run", "--rm", "-v", f"{DATA.resolve()}:/data"]
    if entrypoint:
        cmd += ["--entrypoint", entrypoint]
    cmd += [image, *args]
    print("$ " + " ".join(cmd))
    result = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8")
    if result.returncode != 0:
        sys.stderr.write(result.stdout[-4000:] + result.stderr[-4000:])
        raise SystemExit(f"Command failed with exit code {result.returncode}")
    return result.stdout


def ensure_osmium_image() -> str:
    inspect = subprocess.run(
        ["docker", "image", "inspect", OSMIUM_IMAGE], capture_output=True, text=True
    )
    if inspect.returncode != 0:
        subprocess.run(
            [
                "docker",
                "build",
                "-f",
                str(OSMIUM_DOCKERFILE),
                "-t",
                OSMIUM_IMAGE,
                str(OSMIUM_DOCKERFILE.parent),
            ],
            check=True,
        )
    return docker(OSMIUM_IMAGE, "--version").splitlines()[0].strip()


def md5_file(path: Path) -> str:
    digest = hashlib.md5()
    with path.open("rb") as fh:
        while chunk := fh.read(1024 * 1024):
            digest.update(chunk)
    return digest.hexdigest()


def fetch_extract(url: str, dest: Path, refresh: bool) -> str:
    expected = fetch_text(url + ".md5").split()[0]
    if dest.exists() and not refresh:
        if md5_file(dest) == expected:
            print(f"Using cached {dest.name} (MD5 matches Geofabrik)")
            return expected
        print(f"Cached {dest.name} is older than Geofabrik's latest; downloading again")
    print(f"Downloading {url}")
    download(url, dest, expected_md5=expected)
    return expected


def snapshot_date(pbf: Path) -> str | None:
    out = docker(
        OSMIUM_IMAGE,
        "fileinfo",
        "-g",
        "header.option.osmosis_replication_timestamp",
        container_path(pbf),
    ).strip()
    return out[:10] if out else None


def osm_ref(unique_id: str) -> str:
    """Map osmium's type_id ids to n/w/r. Areas are `a{2*way}` or `a{2*relation+1}`."""
    if unique_id.startswith("a") and unique_id[1:].isdigit():
        area = int(unique_id[1:])
        return f"r{(area - 1) // 2}" if area % 2 else f"w{area // 2}"
    return unique_id


def write_boundary(geojson_seq: Path, relation_id: int, out: Path, snapshot: str | None) -> None:
    wanted = f"r{relation_id}"
    feature: dict[str, Any] | None = None
    for line in geojson_seq.read_text(encoding="utf-8").splitlines():
        line = line.strip().lstrip("\x1e")
        if not line:
            continue
        candidate = json.loads(line)
        if osm_ref(candidate.get("id", "")) == wanted and candidate["geometry"]["type"] in {
            "Polygon",
            "MultiPolygon",
        }:
            feature = candidate
            break
    if feature is None:
        raise SystemExit(f"Relation {relation_id} did not assemble into a polygon")
    props = feature.get("properties", {})
    feature["properties"] = {
        "name": props.get("name"),
        "admin_level": props.get("admin_level"),
        "osm_id": wanted,
        "source": "OpenStreetMap",
        "attribution": ATTRIBUTION,
        "snapshot_date": snapshot,
    }
    out.write_text(
        json.dumps({"type": "FeatureCollection", "features": [feature]}), encoding="utf-8"
    )


def write_gazetteer(geojson_seq: Path, bbox: tuple[float, float, float, float], out: Path) -> int:
    from shapely.geometry import shape

    west, south, east, north = bbox
    items: dict[tuple[str, str], dict[str, Any]] = {}
    for line in geojson_seq.read_text(encoding="utf-8").splitlines():
        line = line.strip().lstrip("\x1e")
        if not line:
            continue
        feat = json.loads(line)
        props = feat.get("properties", {})
        name = props.get("name:en") or props.get("name")
        if not name or feat.get("geometry") is None:
            continue
        if props.get("place") in GAZETTEER_PLACES:
            kind = f"place={props['place']}"
        elif (
            props.get("natural") == "water"
            or props.get("water")
            or props.get("landuse")
            in {
                "reservoir",
                "basin",
            }
        ):
            kind = "natural=water"
        elif props.get("boundary") == "administrative" and props.get("admin_level") in {
            "8",
            "9",
            "10",
        }:
            kind = f"boundary=administrative ({props['admin_level']})"
        else:
            continue
        point = shape(feat["geometry"]).representative_point()
        if not (west <= point.x <= east and south <= point.y <= north):
            continue
        key = (name.casefold(), kind)
        if key in items:
            continue
        items[key] = {
            "name": name,
            "kind": kind,
            "lon": round(point.x, 6),
            "lat": round(point.y, 6),
            "osm_id": osm_ref(feat.get("id", "")),
        }
    ordered = sorted(items.values(), key=lambda i: (i["name"].casefold(), i["kind"]))
    out.write_text(json.dumps({"items": ordered}, ensure_ascii=False), encoding="utf-8")
    return len(ordered)


def fetch_glyphs(fonts_dir: Path) -> int:
    count = 0
    with httpx.Client(timeout=30, follow_redirects=True) as client:
        for font in GLYPH_FONTS:
            target = fonts_dir / font
            target.mkdir(parents=True, exist_ok=True)
            for start, end in GLYPH_RANGES:
                path = target / f"{start}-{end}.pbf"
                if path.exists() and path.stat().st_size > 0:
                    count += 1
                    continue
                response = client.get(f"{GLYPH_BASE}/{font}/{start}-{end}.pbf")
                response.raise_for_status()
                path.write_bytes(response.content)
                count += 1
    return count


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--city", default="hyderabad")
    parser.add_argument("--refresh", action="store_true", help="re-download the OSM extract")
    parser.add_argument("--maxzoom", type=int, default=15)
    args = parser.parse_args()

    registry = Registry.load(DATA)
    city = registry.city(args.city)
    if city is None:
        raise SystemExit(f"Unknown city {args.city}")
    entry = resolve_entry(DATASET_ID, registry)
    bbox = (city.bbox.west, city.bbox.south, city.bbox.east, city.bbox.north)
    bbox_arg = ",".join(f"{v:g}" for v in bbox)

    raw_pbf = DATA / "raw" / "osm" / "southern-zone-latest.osm.pbf"
    work = DATA / "processed" / "osm"
    tiles = DATA / "tiles"
    work.mkdir(parents=True, exist_ok=True)
    tiles.mkdir(parents=True, exist_ok=True)
    city_pbf = work / f"{city.id}.osm.pbf"
    boundary_pbf = work / f"{city.id}-boundary.osm.pbf"
    boundary_seq = work / f"{city.id}-boundary.geojsonseq"
    gaz_pbf = work / f"{city.id}-gazetteer.osm.pbf"
    gaz_seq = work / f"{city.id}-gazetteer.geojsonseq"
    pmtiles = DATA / city.basemap_archive
    boundary_out = tiles / f"{city.id}-boundary.geojson"
    gazetteer_out = tiles / f"{city.id}-gazetteer.json"

    run = RunManifest(
        pipeline="osm-basemap",
        command=sys.argv,
        parameters={
            "city_id": city.id,
            "bbox": list(bbox),
            "bbox_status": city.bbox_status,
            "boundary_osm_relation": city.boundary_osm_relation,
            "maxzoom": args.maxzoom,
            "minzoom": 0,
            "schema": SCHEMA.relative_to(REPO_ROOT).as_posix(),
            "glyph_fonts": list(GLYPH_FONTS),
            "glyph_ranges": f"0-{GLYPH_RANGES[-1][1]}",
        },
        attribution=[ATTRIBUTION],
    )

    print("1/6 OSM extract")
    md5 = fetch_extract(entry.url, raw_pbf, args.refresh)
    run.tools["osmium"] = ensure_osmium_image()
    snapshot = snapshot_date(raw_pbf)
    run.notes.append(f"Geofabrik MD5 {md5}")

    print("2/6 Clip to bbox")
    docker(
        OSMIUM_IMAGE,
        "extract",
        "-b",
        bbox_arg,
        "--strategy",
        "smart",
        "--overwrite",
        "-o",
        container_path(city_pbf),
        container_path(raw_pbf),
    )

    print("3/6 City boundary")
    if city.boundary_osm_relation is not None:
        docker(
            OSMIUM_IMAGE,
            "getid",
            "-r",
            "--overwrite",
            "-o",
            container_path(boundary_pbf),
            container_path(raw_pbf),
            f"r{city.boundary_osm_relation}",
        )
        docker(
            OSMIUM_IMAGE,
            "export",
            "--overwrite",
            "-f",
            "geojsonseq",
            "--add-unique-id=type_id",
            "--geometry-types=polygon",
            "-o",
            container_path(boundary_seq),
            container_path(boundary_pbf),
        )
        write_boundary(boundary_seq, city.boundary_osm_relation, boundary_out, snapshot)

    print("4/6 Gazetteer")
    docker(
        OSMIUM_IMAGE,
        "tags-filter",
        "--overwrite",
        "-o",
        container_path(gaz_pbf),
        container_path(city_pbf),
        "n/place",
        "wr/place",
        "nwr/natural=water",
        "wr/landuse=reservoir,basin",
        "r/boundary=administrative",
    )
    docker(
        OSMIUM_IMAGE,
        "export",
        "--overwrite",
        "-f",
        "geojsonseq",
        "--add-unique-id=type_id",
        "-o",
        container_path(gaz_seq),
        container_path(gaz_pbf),
    )
    gazetteer_count = write_gazetteer(gaz_seq, bbox, gazetteer_out)
    run.notes.append(f"Gazetteer entries: {gazetteer_count}")

    print("5/6 Planetiler -> PMTiles")
    schema_in_data = DATA / "processed" / "planetiler" / SCHEMA.name
    schema_in_data.parent.mkdir(parents=True, exist_ok=True)
    schema_in_data.write_bytes(SCHEMA.read_bytes())
    log = docker(
        PLANETILER_IMAGE,
        container_path(schema_in_data),
        f"--output={container_path(pmtiles)}",
        "--force",
        f"--bounds={bbox_arg}",
        f"--maxzoom={args.maxzoom}",
        "--minzoom=0",
        f"--tmpdir={container_path(DATA / 'processed' / 'planetiler' / 'tmp')}",
    )
    version_line = next((ln for ln in log.splitlines() if "Planetiler" in ln), "")
    run.tools["planetiler"] = f"{PLANETILER_IMAGE} {version_line.strip()[:120]}"

    print("6/6 Glyphs")
    glyphs = fetch_glyphs(tiles / "fonts")
    run.notes.append(
        f"{glyphs} glyph range files from protomaps/basemaps-assets (Noto Sans, OFL-1.1)"
    )

    run.add_input(raw_pbf, source_id=DATASET_ID, url=entry.url, snapshot_date=snapshot)
    run.add_input(SCHEMA)
    run.add_output(city_pbf)
    run.add_output(pmtiles)
    if boundary_out.exists():
        run.add_output(boundary_out)
    run.add_output(gazetteer_out)
    path = run.write()
    print(f"Done. Run manifest: {path.relative_to(REPO_ROOT)}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
