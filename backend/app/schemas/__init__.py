"""Shared data contracts. Mirrored to TypeScript by `just schemas`."""

from app.schemas.api import (
    CityList,
    DatasetList,
    Gazetteer,
    GazetteerEntry,
    HealthResponse,
    LayerList,
)
from app.schemas.city import BBox, Camera, City
from app.schemas.common import DateRange, ErrorBody, ErrorDetail, PageMeta
from app.schemas.confidence import Confidence, ConfidenceFactors
from app.schemas.inspect import (
    HistoricalImagery,
    InspectLocation,
    InspectResponse,
    LandCoverSample,
    NearbyFeature,
    ObservedChange,
)
from app.schemas.layer import Layer, LayerConfig, LayerSource, LegendItem
from app.schemas.manifest import DatasetEntry, DatasetManifest, Epoch
from app.schemas.provenance import Provenance
from app.schemas.water import WaterBoundary

EXPORTED_MODELS = (
    Provenance,
    DateRange,
    Confidence,
    ConfidenceFactors,
    WaterBoundary,
    LandCoverSample,
    NearbyFeature,
    HistoricalImagery,
    ObservedChange,
    InspectLocation,
    InspectResponse,
    BBox,
    Camera,
    City,
    LegendItem,
    LayerSource,
    LayerConfig,
    Layer,
    Epoch,
    DatasetEntry,
    DatasetManifest,
    ErrorDetail,
    ErrorBody,
    PageMeta,
    HealthResponse,
    CityList,
    LayerList,
    DatasetList,
    GazetteerEntry,
    Gazetteer,
)

__all__ = [
    "EXPORTED_MODELS",
    "BBox",
    "Camera",
    "City",
    "CityList",
    "Confidence",
    "ConfidenceFactors",
    "DatasetEntry",
    "DatasetList",
    "DatasetManifest",
    "DateRange",
    "Epoch",
    "ErrorBody",
    "ErrorDetail",
    "Gazetteer",
    "GazetteerEntry",
    "HealthResponse",
    "HistoricalImagery",
    "InspectLocation",
    "InspectResponse",
    "LandCoverSample",
    "Layer",
    "LayerConfig",
    "LayerList",
    "LayerSource",
    "LegendItem",
    "NearbyFeature",
    "ObservedChange",
    "PageMeta",
    "Provenance",
    "WaterBoundary",
]
