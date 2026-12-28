# Setting up DejaView

Install, build the map data, run the checks. What the project is: [README.md](README.md).

## Requirements

- Node.js 22 LTS and pnpm 10 (`npm install -g pnpm`)
- Python 3.12 and [uv](https://docs.astral.sh/uv/)
- Docker Desktop (PostGIS, osmium and Planetiler run in containers)
- [just](https://github.com/casey/just)

## Run it locally

```sh
cp .env.example .env      # optional; defaults match
just setup                # uv sync + pnpm install + pre-commit hooks
just db-up                # PostGIS on localhost:5433
just db-migrate
just db-seed
just test
just dev                  # API on :8000, web on http://localhost:5173
```

PostGIS listens on **5433**, not 5432, so it does not clash with a local PostgreSQL install.
The API also runs without the database; `/api/health` then reports `database: unavailable`.

## Build the basemap

The map needs an OpenStreetMap vector tile archive, built once on your machine:

```sh
just tiles-basemap
```

This downloads the Geofabrik India Southern Zone extract (about 560 MB, checked against its
MD5), clips it to Hyderabad with osmium, builds `data/tiles/hyderabad.pmtiles` with Planetiler,
writes the city boundary and a search gazetteer, fetches label fonts, and records a run manifest
in `data/runs/`. Until it has run, the app shows an empty map that names this command.

## Build the lake epochs

The Lost Lakes tab needs observed lake extents, built after the basemap:

```sh
just setup-ingest   # STAC and raster libraries (once)
just lakes
```

This streams about 38 post-monsoon Landsat scenes from Microsoft Planetary Computer (free, no
account), composites c. 1990, c. 2005 and c. 2023 water, measures each named OSM lake, downloads
the JRC Global Surface Water occurrence tile, and builds two vector PMTiles with tippecanoe in
Docker. The reference run took about 5 minutes on a fast connection, not counting the first tippecanoe image build. Until it has run, the Lost Lakes tab says so.

## Build the point-inspection rasters

The Any Place tab reads one pixel per dataset at a clicked point. It needs the basemap, the lake
epochs, and:

```sh
just db-migrate
just db-seed    # again after the basemap: loads OSM ward, place, water and park polygons
just rasters
```

`just rasters` downloads twelve GHSL built-up epochs (about 210 MB of zips, cached in
`data/raw/ghsl/`) and clips ESA WorldCover 2020 and 2021 from Planetary Computer into
cloud-optimised GeoTIFFs in `data/processed/rasters/`. Missing rasters are listed in each
answer rather than guessed.

## Build the Time Machine tiles

The Time Machine plays raster epochs on the map. After `just lakes` and `just rasters`:

```sh
just timeline                    # everything
just timeline --only landsat     # or one series: landsat, ghsl, worldcover
```

This composites Landsat true colour from the same scenes behind the lake epochs, renders GHSL
and WorldCover display rasters, and tiles each epoch into a raster PMTiles file in
`data/tiles/` (about 1 MB per Landsat or GHSL epoch, about 25 MB per 10 m WorldCover year). Landsat streams about 72 band files and takes the
longest. Series that have not been built are listed in the panel with the command to run.

## Build the change statistics

Lost Lakes → "Neighbourhoods" compares two lake epochs for the study area and every OSM
ward. After `just lakes` and `just rasters`:

```sh
just indices                     # everything
just indices --only ghsl         # or one part: landsat, ghsl
```

This streams the same Landsat scenes again for median NDVI (about 5 minutes) and resamples
GHSL built-up to 100 m on EPSG:32644 without changing its totals, writing small rasters to
`data/processed/change/`. Ward figures also need PostGIS (`just db-up`, `just db-seed`);
without it only study-area figures are shown.

## Build the City Today layers

City Today and What If? need a road graph and two rasters. After `just tiles-basemap`:

```sh
just graph                       # drivable OSM graph, centrality and road tiles (~25 min, Docker)
just graph-bench                 # optional: route and reach timings on this machine
just systems                     # land-surface temperature and GHS-POP 2020
just systems --only heat         # or one part: heat, population
```

`just graph` writes routing arrays and a summary to `data/processed/network/` and one road
tile archive. `just systems` picks the clearest April–May Landsat 8/9 scene of the latest
year from Microsoft Planetary Computer and downloads the GHS-POP 2020 tile from the JRC
(about 70 MB, resumable). Ward figures need PostGIS, as above.

## Put it online

One Docker image serves the website, the API and the map tiles. It fits Render's free web
service (512 MB) with a free Neon PostGIS database.

1. `uv run --project backend python scripts/pack_data.py` packs the built maps into
   `data/release/`. Upload the archive to a GitHub release and put its address and SHA-256 in
   the `Dockerfile`.
2. Set `DATABASE_URL` to the Neon address and run `just db-migrate` and `just db-seed` once.
3. In Render, create a Blueprint from this repository (`render.yaml`) and enter the same
   `DATABASE_URL`.

## Checks

```sh
just lint     # ruff, pyright, eslint, prettier, tsc, schema and manifest checks
just test     # pytest and vitest
just test-e2e # the built app in a real browser, with no map data
```

## Layout

- `backend/` FastAPI app, Pydantic contracts, confidence rubric, geospatial helpers, tests
- `frontend/` React, MapLibre GL, generated contract types
- `scripts/` downloads, tile builds, schema export, manifest validation
- `data/` tracked registries (`cities.yaml`, `layers.yaml`, `manifest.yaml`) and run manifests;
  raw, processed and tile data are gitignored
