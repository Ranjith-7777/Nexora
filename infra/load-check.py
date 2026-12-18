"""Measure read-only HTTP performance against a running local Nexora stack."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from math import ceil
from statistics import median
from time import perf_counter
from urllib.request import urlopen


def request(origin, path):
    started = perf_counter()
    try:
        with urlopen(f"{origin}{path}", timeout=20) as response:
            json.load(response)
            status = response.status
    except Exception as error:
        status = getattr(error, "code", type(error).__name__)
    return status, (perf_counter() - started) * 1000


def measure(origin, path, workers, count):
    started = perf_counter()
    with ThreadPoolExecutor(max_workers=workers) as pool:
        observations = list(pool.map(lambda _: request(origin, path), range(count)))
    duration = perf_counter() - started
    times = sorted(latency for _, latency in observations)
    statuses = {}
    for status, _ in observations:
        key = str(status)
        statuses[key] = statuses.get(key, 0) + 1
    return {
        "path": path,
        "concurrency": workers,
        "requests": count,
        "statuses": statuses,
        "requests_per_second": round(count / duration, 2),
        "p50_ms": round(median(times), 2),
        "p95_ms": round(times[ceil(len(times) * 0.95) - 1], 2),
        "max_ms": round(times[-1], 2),
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--origin", default="http://127.0.0.1:5173")
    parser.add_argument("--requests", type=int, default=80)
    args = parser.parse_args()
    if args.requests < 1:
        parser.error("requests must be positive")
    origin = args.origin.rstrip("/")
    paths = (
        "/api/v1/ready",
        "/api/v1/catalog/products?category=chairs&size=16",
        "/api/v1/intelligence/status",
    )
    results = []
    for path in paths:
        request(origin, path)  # Warm the application and connection pool.
        for workers in (1, 4, 8, 16):
            results.append(measure(origin, path, workers, args.requests))
    print(
        json.dumps(
            {
                "scope": "local read-only HTTP workload through nginx",
                "results": results,
            },
            indent=2,
        )
    )
    return int(any(row["statuses"].get("200", 0) != args.requests for row in results))


if __name__ == "__main__":
    raise SystemExit(main())
