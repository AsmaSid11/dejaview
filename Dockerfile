# One image that serves the website, the API and the map tiles.
# The map data comes from a release in the public dejaview-data repository, packed with
# `scripts/pack_data.py`.

FROM node:22-slim AS web
WORKDIR /src
RUN npm install -g pnpm@10.34.10
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY frontend/package.json frontend/
RUN pnpm install --frozen-lockfile
COPY frontend frontend
RUN pnpm --filter frontend build

FROM python:3.12-slim AS data
ARG DATA_URL=https://github.com/AsmaSid11/dejaview-data/releases/download/v1/dejaview-data.tar.gz
ARG DATA_SHA256=21330bf6ed25d866bc3ebda8030894f88bebbc2451883504bdbdbcf67e0216e3
RUN python -c "import sys, urllib.request; urllib.request.urlretrieve(sys.argv[1], '/tmp/d.tgz')" "$DATA_URL" \
  && echo "$DATA_SHA256  /tmp/d.tgz" | sha256sum -c - \
  && mkdir /data && tar -xzf /tmp/d.tgz -C /data --no-same-owner && rm /tmp/d.tgz

FROM python:3.12-slim
# rasterio's wheel needs the system expat library.
RUN apt-get update && apt-get install -y --no-install-recommends libexpat1 \
  && rm -rf /var/lib/apt/lists/* && pip install --no-cache-dir uv && useradd --create-home app
WORKDIR /srv/backend
COPY backend/pyproject.toml backend/uv.lock ./
RUN uv sync --locked --no-default-groups --no-install-project --no-cache
COPY --from=data /data /srv/data
COPY data /srv/data
COPY backend/app app
COPY --from=web /src/frontend/dist /srv/web
# For a 512 MB server: malloc hands freed memory back at once (367 MB in use after every
# feature, against 518 MB without), a 32 MB raster cache, no BLAS thread pool.
ENV PATH=/srv/backend/.venv/bin:$PATH \
  PYTHONUNBUFFERED=1 \
  DEJAVIEW_WEB_DIR=/srv/web \
  DEJAVIEW_DB_TIMEOUT_S=10 \
  DEJAVIEW_API_CONCURRENCY=1 \
  DEJAVIEW_PRELOAD_ROADS=1 \
  MALLOC_ARENA_MAX=2 \
  MALLOC_TRIM_THRESHOLD_=131072 \
  MALLOC_MMAP_THRESHOLD_=131072 \
  GDAL_CACHEMAX=32 \
  OPENBLAS_NUM_THREADS=1
RUN python -m compileall -q app
USER app
EXPOSE 8000
CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
