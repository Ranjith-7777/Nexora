"""Lightweight in-process and database-backed Prometheus metrics."""

from collections import defaultdict
from threading import Lock

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from nexora.commerce.models import Order
from nexora.intelligence.models import IndexRequest, ProductEmbedding
from nexora.twins.models import TwinJob

LATENCY_BUCKETS_MS = (5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000)


class MetricsRegistry:
    """Thread-safe bounded-cardinality HTTP and operation metrics."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._requests: dict[tuple[str, str, str], int] = defaultdict(int)
        self._failed: dict[tuple[str, str, str], int] = defaultdict(int)
        self._buckets: dict[int | str, int] = {b: 0 for b in LATENCY_BUCKETS_MS}
        self._buckets["+Inf"] = 0
        self._duration_sum_ms: float = 0.0
        self._duration_count: int = 0
        self._checkouts: dict[str, int] = defaultdict(int)

    def observe_http(
        self, method: str, route: str, status_code: int, duration_ms: float
    ) -> None:
        status_class = f"{status_code // 100}xx"
        key = (method.upper(), route, status_class)
        with self._lock:
            self._requests[key] += 1
            if status_code >= 400:
                self._failed[key] += 1
            self._duration_sum_ms += duration_ms
            self._duration_count += 1
            for bound in LATENCY_BUCKETS_MS:
                if duration_ms <= bound:
                    self._buckets[bound] += 1
            self._buckets["+Inf"] += 1

    def observe_checkout(self, outcome: str) -> None:
        with self._lock:
            self._checkouts[outcome] += 1

    def render_prometheus(self, db: Session) -> str:
        lines: list[str] = []
        with self._lock:
            requests = dict(self._requests)
            failed = dict(self._failed)
            buckets = dict(self._buckets)
            duration_sum = self._duration_sum_ms
            duration_count = self._duration_count
            checkouts = dict(self._checkouts)

        lines.append("# HELP nexora_http_requests_total Total HTTP requests handled.")
        lines.append("# TYPE nexora_http_requests_total counter")
        for (method, route, status_class), count in sorted(requests.items()):
            lines.append(
                f'nexora_http_requests_total{{method="{method}",route="{route}",status_class="{status_class}"}} {count}'
            )

        lines.append(
            "# HELP nexora_http_requests_failed_total Total failed HTTP requests (4xx/5xx)."
        )
        lines.append("# TYPE nexora_http_requests_failed_total counter")
        for (method, route, status_class), count in sorted(failed.items()):
            lines.append(
                f'nexora_http_requests_failed_total{{method="{method}",route="{route}",status_class="{status_class}"}} {count}'
            )

        lines.append(
            "# HELP nexora_http_request_duration_ms HTTP request duration in milliseconds."
        )
        lines.append("# TYPE nexora_http_request_duration_ms histogram")
        for bound in (*LATENCY_BUCKETS_MS, "+Inf"):
            lines.append(
                f'nexora_http_request_duration_ms_bucket{{le="{bound}"}} {buckets[bound]}'
            )
        lines.append(f"nexora_http_request_duration_ms_sum {round(duration_sum, 3)}")
        lines.append(f"nexora_http_request_duration_ms_count {duration_count}")

        twin_counts = dict(
            db.execute(
                select(TwinJob.status, func.count()).group_by(TwinJob.status)
            ).all()
        )
        twin_retries = (
            db.scalar(
                select(func.coalesce(func.sum(TwinJob.attempts - 1), 0)).where(
                    TwinJob.attempts > 1
                )
            )
            or 0
        )
        lines.append(
            "# HELP nexora_twin_jobs Current Digital Twin job queue depth by status."
        )
        lines.append("# TYPE nexora_twin_jobs gauge")
        for status in ("pending", "processing", "done", "failed"):
            lines.append(
                f'nexora_twin_jobs{{status="{status}"}} {twin_counts.get(status, 0)}'
            )
        lines.append(
            "# HELP nexora_twin_job_retries_total Total Digital Twin job retry attempts."
        )
        lines.append("# TYPE nexora_twin_job_retries_total gauge")
        lines.append(f"nexora_twin_job_retries_total {int(twin_retries)}")

        embed_counts = db.execute(
            select(
                ProductEmbedding.modality,
                ProductEmbedding.status,
                func.count(),
            ).group_by(ProductEmbedding.modality, ProductEmbedding.status)
        ).all()
        lines.append(
            "# HELP nexora_intelligence_embeddings Product embeddings by modality and status."
        )
        lines.append("# TYPE nexora_intelligence_embeddings gauge")
        for modality, status, count in sorted(embed_counts):
            lines.append(
                f'nexora_intelligence_embeddings{{modality="{modality}",status="{status}"}} {count}'
            )
        pending_reindex = (
            db.scalar(
                select(func.count())
                .select_from(IndexRequest)
                .where(IndexRequest.status == "pending")
            )
            or 0
        )
        lines.append(
            "# HELP nexora_intelligence_reindex_pending Pending catalogue reindex signals."
        )
        lines.append("# TYPE nexora_intelligence_reindex_pending gauge")
        lines.append(f"nexora_intelligence_reindex_pending {int(pending_reindex)}")

        order_counts = db.execute(
            select(Order.status, func.count()).group_by(Order.status)
        ).all()
        lines.append("# HELP nexora_orders_total Orders persisted by status.")
        lines.append("# TYPE nexora_orders_total gauge")
        for status, count in sorted(order_counts):
            lines.append(f'nexora_orders_total{{status="{status}"}} {count}')

        lines.append(
            "# HELP nexora_checkout_operations_total In-process checkout operations by outcome."
        )
        lines.append("# TYPE nexora_checkout_operations_total counter")
        for outcome, count in sorted(checkouts.items()):
            lines.append(
                f'nexora_checkout_operations_total{{outcome="{outcome}"}} {count}'
            )

        return "\n".join(lines) + "\n"
