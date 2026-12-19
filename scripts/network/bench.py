"""Time routing and reach on the full built road graph, as the API runs them.

    just graph-bench
    uv run --project backend --group network python -m scripts.network.bench [--routes N]

Origins and destinations are main-component junctions drawn with a fixed seed, so runs
on the same graph are comparable. Prints load time, p50/p95/max per call and peak process
memory as JSON. Numbers describe this machine only.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "backend"))

from app.geospatial.projection import WGS84, get_transformer  # noqa: E402
from app.services import mobility  # noqa: E402
from app.services.registry import Registry  # noqa: E402

DATA = REPO_ROOT / "data"
CITY_ID = "hyderabad"
SEED = 20261219
REACH_MINUTES = (5, 10, 15)


def peak_memory_mb() -> float:
    if sys.platform == "win32":
        import ctypes
        from ctypes import wintypes

        class Counters(ctypes.Structure):
            _fields_ = [
                ("cb", wintypes.DWORD),
                ("PageFaultCount", wintypes.DWORD),
                ("PeakWorkingSetSize", ctypes.c_size_t),
                ("WorkingSetSize", ctypes.c_size_t),
                ("QuotaPeakPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPagedPoolUsage", ctypes.c_size_t),
                ("QuotaPeakNonPagedPoolUsage", ctypes.c_size_t),
                ("QuotaNonPagedPoolUsage", ctypes.c_size_t),
                ("PagefileUsage", ctypes.c_size_t),
                ("PeakPagefileUsage", ctypes.c_size_t),
            ]

        counters = Counters()
        counters.cb = ctypes.sizeof(Counters)
        current = ctypes.windll.kernel32.GetCurrentProcess
        current.restype = wintypes.HANDLE
        info = ctypes.windll.psapi.GetProcessMemoryInfo
        info.argtypes = [wintypes.HANDLE, ctypes.POINTER(Counters), wintypes.DWORD]
        if not info(current(), ctypes.byref(counters), counters.cb):
            raise ctypes.WinError()
        return counters.PeakWorkingSetSize / 2**20
    import resource

    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return peak / 2**20 if sys.platform == "darwin" else peak / 2**10


def stats(seconds: list[float]) -> dict[str, float]:
    ms = np.array(seconds) * 1000
    return {
        "n": len(seconds),
        "p50_ms": round(float(np.percentile(ms, 50)), 1),
        "p95_ms": round(float(np.percentile(ms, 95)), 1),
        "max_ms": round(float(ms.max()), 1),
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Time routing and reach on the built graph.")
    parser.add_argument("--routes", type=int, default=60)
    parser.add_argument("--reaches", type=int, default=20)
    args = parser.parse_args()

    registry = Registry.load(DATA)
    city = registry.city(CITY_ID)
    assert city is not None
    t0 = time.perf_counter()
    net = mobility.network_for(registry, CITY_ID)
    load_s = time.perf_counter() - t0

    rng = np.random.default_rng(SEED)
    to_lonlat = get_transformer(city.projected_crs, WGS84)

    def points(n: int) -> list[tuple[float, float]]:
        nodes = net.main_nodes[rng.choice(len(net.main_nodes), n, replace=False)]
        x, y = net.node_xy[nodes].T
        lon, lat = to_lonlat.transform(x, y)
        return list(zip(np.asarray(lon).tolist(), np.asarray(lat).tolist(), strict=True))

    route_s: list[float] = []
    lengths_km: list[float] = []
    for a, b in zip(points(args.routes), points(args.routes), strict=True):
        t0 = time.perf_counter()
        try:
            result = mobility.route(registry, city, a, b)
        except mobility.MobilityError:
            continue
        route_s.append(time.perf_counter() - t0)
        lengths_km.append(result.length_m / 1000)

    reach_s: list[float] = []
    for origin in points(args.reaches):
        t0 = time.perf_counter()
        mobility.reach(registry, city, origin, REACH_MINUTES)
        reach_s.append(time.perf_counter() - t0)

    report = {
        "nodes": int(net.node_xy.shape[0]),
        "main_nodes": len(net.main_nodes),
        "load_s": round(load_s, 2),
        "route": {**stats(route_s), "median_length_km": round(float(np.median(lengths_km)), 1)},
        "reach_5_10_15_min": stats(reach_s),
        "peak_memory_mb": round(peak_memory_mb()),
        "seed": SEED,
    }
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
