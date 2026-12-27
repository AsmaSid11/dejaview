from __future__ import annotations

from pydantic import Field, model_validator

from app.schemas.common import Contract


class BBox(Contract):
    west: float = Field(ge=-180, le=180)
    south: float = Field(ge=-90, le=90)
    east: float = Field(ge=-180, le=180)
    north: float = Field(ge=-90, le=90)

    @model_validator(mode="after")
    def _ordered(self) -> BBox:
        if self.east <= self.west or self.north <= self.south:
            raise ValueError("bbox must have west < east and south < north")
        return self


class Camera(Contract):
    lon: float = Field(ge=-180, le=180)
    lat: float = Field(ge=-90, le=90)
    zoom: float = Field(ge=0, le=22)
    bearing: float = 0
    pitch: float = Field(default=0, ge=0, le=85)


class City(Contract):
    id: str = Field(pattern=r"^[a-z0-9-]+$")
    name: str
    country: str
    region: str
    projected_crs: str = Field(description="CRS used for every area and distance, e.g. EPSG:32644")
    camera: Camera
    bbox: BBox
    bbox_status: str = Field(description="Why this bbox, and whether it is provisional")
    boundary_osm_relation: int | None = None
    boundary_note: str
    basemap_archive: str = Field(description="Path of the basemap PMTiles under data/tiles/")
