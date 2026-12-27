from __future__ import annotations

import numpy as np
import pytest
import rasterio
from rasterio.io import MemoryFile
from rasterio.transform import from_origin
from shapely.geometry import LineString, Point, box

from app.geospatial.projection import (
    HYDERABAD_UTM,
    WGS84,
    area_m2,
    length_m,
    transform_geometry,
    transform_point,
)
from app.geospatial.raster import sample_point
from app.geospatial.vector import (
    buffer_m,
    intersection_area_m2,
    nearest_feature,
    point_in_polygon,
)

# Charminar, used only as a fixed test coordinate.
HYD_LON, HYD_LAT = 78.4747, 17.3616


def utm_square(side_m: float, x0: float = 230_000.0, y0: float = 1_920_000.0):
    """A square built in EPSG:32644, returned in EPSG:4326."""
    return transform_geometry(box(x0, y0, x0 + side_m, y0 + side_m), HYDERABAD_UTM, WGS84)


def test_known_square_area_is_one_square_kilometre() -> None:
    assert area_m2(utm_square(1000)) == pytest.approx(1_000_000, rel=1e-6)


def test_known_square_perimeter() -> None:
    assert length_m(utm_square(1000).exterior) == pytest.approx(4000, rel=1e-6)


def test_known_line_length() -> None:
    line = transform_geometry(
        LineString([(230_000, 1_920_000), (233_000, 1_924_000)]), HYDERABAD_UTM, WGS84
    )
    assert length_m(line) == pytest.approx(5000, rel=1e-6)


def test_area_refuses_geographic_crs() -> None:
    with pytest.raises(ValueError, match="not a projected CRS"):
        area_m2(utm_square(1000), projected_crs="EPSG:4326")


def test_hyderabad_point_round_trip() -> None:
    x, y = transform_point(HYD_LON, HYD_LAT, WGS84, HYDERABAD_UTM)
    lon, lat = transform_point(x, y, HYDERABAD_UTM, WGS84)
    assert lon == pytest.approx(HYD_LON, abs=1e-6)
    assert lat == pytest.approx(HYD_LAT, abs=1e-6)
    # Hyderabad is west of the zone 44 central meridian (81E): easting below 500 km.
    assert 100_000 < x < 500_000


def test_point_in_polygon() -> None:
    poly = box(78.4, 17.3, 78.5, 17.4)
    assert point_in_polygon(78.45, 17.35, poly)
    assert point_in_polygon(78.4, 17.35, poly)  # boundary counts as inside
    assert not point_in_polygon(78.6, 17.35, poly)


def test_nearest_feature_distance_in_metres() -> None:
    x0, y0 = 230_000.0, 1_920_000.0
    origin = transform_geometry(Point(x0, y0), HYDERABAD_UTM, WGS84)
    near = transform_geometry(Point(x0 + 300, y0), HYDERABAD_UTM, WGS84)
    far = transform_geometry(Point(x0 + 900, y0), HYDERABAD_UTM, WGS84)
    result = nearest_feature(origin.x, origin.y, [far, near])
    assert result is not None
    assert result.index == 1
    assert result.distance_m == pytest.approx(300, abs=1e-3)
    assert nearest_feature(origin.x, origin.y, [far, near], max_distance_m=100) is None
    assert nearest_feature(origin.x, origin.y, []) is None


def test_buffer_in_metres() -> None:
    point = transform_geometry(Point(230_000, 1_920_000), HYDERABAD_UTM, WGS84)
    circle = buffer_m(point, 100)
    assert area_m2(circle) == pytest.approx(np.pi * 100**2, rel=0.01)


def test_intersection_area() -> None:
    a = utm_square(1000)
    b = utm_square(1000, x0=230_500.0)
    assert intersection_area_m2(a, b) == pytest.approx(500_000, rel=1e-6)


@pytest.fixture
def tiny_raster():
    """2x2 raster in EPSG:32644, 100 m pixels, top-left at (230000, 1920200).
    Values: [[1, 2], [3, nodata]]."""
    data = np.array([[1, 2], [3, -9999]], dtype="float32")
    profile = {
        "driver": "GTiff",
        "width": 2,
        "height": 2,
        "count": 1,
        "dtype": "float32",
        "crs": HYDERABAD_UTM,
        "transform": from_origin(230_000, 1_920_200, 100, 100),
        "nodata": -9999,
    }
    with MemoryFile() as memfile:
        with memfile.open(**profile) as dst:
            dst.write(data, 1)
        with memfile.open() as src:
            yield src


def _lonlat(x: float, y: float) -> tuple[float, float]:
    return transform_point(x, y, HYDERABAD_UTM, WGS84)


def test_raster_sample_values(tiny_raster: rasterio.DatasetReader) -> None:
    assert sample_point(tiny_raster, *_lonlat(230_050, 1_920_150)).value == 1
    assert sample_point(tiny_raster, *_lonlat(230_150, 1_920_150)).value == 2
    assert sample_point(tiny_raster, *_lonlat(230_050, 1_920_050)).value == 3


def test_raster_sample_nodata(tiny_raster: rasterio.DatasetReader) -> None:
    sample = sample_point(tiny_raster, *_lonlat(230_150, 1_920_050))
    assert sample.status == "nodata"
    assert sample.value is None


def test_raster_sample_outside(tiny_raster: rasterio.DatasetReader) -> None:
    sample = sample_point(tiny_raster, *_lonlat(231_000, 1_921_000))
    assert sample.status == "outside"
