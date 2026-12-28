"""How responses travel: compressed text, cached tiles that still answer Range requests, and
the built web app when this server delivers it too."""

from __future__ import annotations

from asyncio import Semaphore

from starlette.exceptions import HTTPException
from starlette.middleware.gzip import GZipMiddleware
from starlette.responses import Response
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

TILE_CACHE = "public, max-age=3600"
FONT_CACHE = "public, max-age=604800"
HASHED_CACHE = "public, max-age=31536000, immutable"
PACKED = (".png", ".webp", ".woff2")


class TextGZipMiddleware:
    """Gzip for everything but /tiles. PMTiles are read by byte range and are compressed
    already; compressing a partial response would break the ranges."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.gzip = GZipMiddleware(app, minimum_size=1024)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        compress = scope["type"] == "http" and not scope["path"].startswith("/tiles")
        compress = compress and not scope["path"].endswith(PACKED)
        await (self.gzip if compress else self.app)(scope, receive, send)


class ApiQueue:
    """Answers at most ``limit`` /api requests at a time; the rest wait their turn. On a small
    server many area reports at once would need more memory than there is."""

    def __init__(self, app: ASGIApp, limit: int) -> None:
        self.app = app
        self.turns = Semaphore(limit)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or not scope["path"].startswith("/api/"):
            await self.app(scope, receive, send)
            return
        async with self.turns:
            await self.app(scope, receive, send)


class TileFiles(StaticFiles):
    """Map archives are cached for an hour, because `just` recipes rebuild them under the same
    name; label fonts for a week."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if response.status_code in (200, 206, 304):
            font = path.replace("\\", "/").startswith("fonts/")
            response.headers["Cache-Control"] = FONT_CACHE if font else TILE_CACHE
        return response


class WebApp(StaticFiles):
    """The built frontend. Page addresses such as /about have no file of their own, so they get
    index.html; a missing file or an unknown /api or /tiles address stays a 404."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        name = path.replace("\\", "/")
        try:
            response = await super().get_response(path, scope)
        except HTTPException as exc:
            page = "." not in name.rsplit("/", 1)[-1] and name.split("/")[0] not in ("api", "tiles")
            if exc.status_code != 404 or not page:
                raise
            response = await super().get_response("index.html", scope)
        hashed = name.startswith("assets/") and response.status_code in (200, 206, 304)
        response.headers["Cache-Control"] = HASHED_CACHE if hashed else "no-cache"
        return response
