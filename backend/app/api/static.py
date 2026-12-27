"""How responses travel: compressed JSON, and cached tiles that still answer Range requests."""

from __future__ import annotations

from starlette.middleware.gzip import GZipMiddleware
from starlette.responses import Response
from starlette.staticfiles import StaticFiles
from starlette.types import ASGIApp, Receive, Scope, Send

TILE_CACHE = "public, max-age=3600"
FONT_CACHE = "public, max-age=604800"


class ApiGZipMiddleware:
    """Gzip for /api only. PMTiles are read by byte range and are compressed already;
    compressing a partial response would break the ranges."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app
        self.gzip = GZipMiddleware(app, minimum_size=1024)

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        compress = scope["type"] == "http" and scope["path"].startswith("/api/")
        compress = compress and not scope["path"].endswith(".png")
        await (self.gzip if compress else self.app)(scope, receive, send)


class TileFiles(StaticFiles):
    """Map archives are cached for an hour, because `just` recipes rebuild them under the same
    name; label fonts for a week."""

    async def get_response(self, path: str, scope: Scope) -> Response:
        response = await super().get_response(path, scope)
        if response.status_code in (200, 206, 304):
            font = path.replace("\\", "/").startswith("fonts/")
            response.headers["Cache-Control"] = FONT_CACHE if font else TILE_CACHE
        return response
