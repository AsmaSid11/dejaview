# DejaView task runner. Recipes only call uv, pnpm, docker and python scripts,
# so the same commands work in PowerShell and POSIX shells.
set windows-shell := ["powershell.exe", "-NoLogo", "-NoProfile", "-Command"]

py := "uv run --project backend python"

default:
    @just --list

# Install Python and Node dependencies and git hooks
setup:
    uv sync --directory backend
    pnpm install
    uv run --project backend pre-commit install

# Extra Python packages for STAC/raster ingestion (later phases)
setup-ingest:
    uv sync --directory backend --group ingest --group network

# Start PostGIS (host port 5433) and wait until healthy
db-up:
    docker compose up -d --wait db

db-down:
    docker compose down

db-migrate:
    uv run --directory backend alembic upgrade head

db-seed:
    {{py}} scripts/db_seed.py

# Run API (port 8000) and web (port 5173) together
dev:
    {{py}} scripts/dev.py

api:
    uv run --directory backend uvicorn app.main:app --reload --port 8000

web:
    pnpm --filter frontend dev

# Export Pydantic contracts to JSON Schema and TypeScript
schemas:
    {{py}} scripts/export_schemas.py
    pnpm --filter frontend gen:types

schemas-check:
    {{py}} scripts/export_schemas.py --check
    pnpm --filter frontend gen:types:check

manifest-validate:
    {{py}} scripts/manifest_validate.py

test:
    uv run --directory backend pytest -q
    pnpm --filter frontend test

# Browser tests on the production build, with no map data. Uses Edge on Windows; elsewhere run
# `pnpm --filter frontend exec playwright install chromium` once.
test-e2e:
    pnpm --filter frontend test:e2e

lint:
    uv run --directory backend ruff check . ../scripts
    uv run --directory backend ruff format --check . ../scripts
    uv run --directory backend pyright
    pnpm --filter frontend lint
    just schemas-check
    just manifest-validate

# Print what a download would fetch without fetching it
download-dry-run dataset_id:
    {{py}} -m scripts.ingestion.download {{dataset_id}} --dry-run

# OSM -> PMTiles basemap, boundary, gazetteer and glyphs (downloads ~560 MB once)
tiles-basemap:
    {{py}} -m scripts.tiles.build_basemap

# Post-monsoon observed water epochs (Landsat via Planetary Computer), lake statistics and
# JRC occurrence tiles. Needs `just setup-ingest` and `just tiles-basemap`; streams ~1 GB.
lakes:
    uv run --project backend --group ingest python -u -m scripts.water.build_lakes

# Point-inspection rasters: GHS-BUILT-S 1975-2030 (~200 MB of tiles) and ESA WorldCover
# 2020/2021 windows, clipped in their native grids. Needs `just setup-ingest`.
rasters:
    uv run --project backend --group ingest python -u -m scripts.rasters.build_inspect

# Time Machine raster PMTiles: Landsat true colour per lake epoch, GHSL and WorldCover.
# Needs `just lakes` and `just rasters`.
timeline *args:
    uv run --project backend --group ingest python -u -m scripts.imagery.build_timeline {{args}}

# Change rasters: NDVI/NDWI medians per lake epoch (same scenes) and GHSL resampled
# sum-preserving to a 100 m EPSG:32644 grid. Needs `just lakes` and `just rasters`.
indices *args:
    uv run --project backend --group ingest python -u -m scripts.change.build_indices {{args}}

# Drivable OSM road graph: routing arrays, components, sampled centrality and road tiles.
# Needs `just tiles-basemap` and Docker; about 25 minutes.
graph:
    uv run --project backend --group network python -u -m scripts.network.build_graph

# Route and reach timings and peak memory on the built graph, as the API runs them.
graph-bench *args:
    uv run --project backend --group network python -u -m scripts.network.bench {{args}}

# Invisible City rasters: land-surface temperature from one clear April-May Landsat 8/9
# scene and GHS-POP 2020 modelled residents (~71 MB tile). Needs `just setup-ingest`.
systems *args:
    uv run --project backend --group ingest python -u -m scripts.systems.build_systems {{args}}
