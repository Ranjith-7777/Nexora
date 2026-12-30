"""Drain the twin queue from API requests when no worker process is running.

Jobs are claimed with ``SKIP LOCKED``, so this is safe next to other instances
and next to the real worker.
"""

import logging
from threading import Lock
from time import monotonic

from fastapi import Request
from sqlalchemy.orm import Session, sessionmaker

from nexora.identity.service import prune_sessions
from nexora.twins.service import consume_one, enqueue_clock, prune_processed

logger = logging.getLogger(__name__)

MISSIONS = "/api/v1/missions"
AUTH = "/api/v1/auth"


class InlineTwinWorker:
    def __init__(
        self,
        factory: sessionmaker[Session],
        *,
        budget_seconds: float = 4.0,
        read_interval_seconds: float = 1.0,
        prune_every: int = 100,
    ):
        self.factory = factory
        self.budget_seconds = budget_seconds
        self.read_interval_seconds = read_interval_seconds
        self.prune_every = prune_every
        self.drains = 0
        self.last_drain = float("-inf")
        self.lock = Lock()

    def before(self, request: Request) -> bool:
        """Mission pages poll, so a read is the moment to bring the twin up to date."""
        return (
            request.method == "GET"
            and request.url.path.startswith(MISSIONS)
            and "nexora_access" in request.cookies
            and monotonic() - self.last_drain >= self.read_interval_seconds
        )

    def after(self, request: Request, status_code: int) -> bool:
        """A successful change may have queued an event for a mission."""
        return (
            request.method not in {"GET", "HEAD", "OPTIONS"}
            and status_code < 400
            and not request.url.path.startswith(AUTH)
        )

    def drain(self) -> int:
        # One drain per process is enough; the holder will see the new jobs too.
        if not self.lock.acquire(blocking=False):
            return 0
        count = 0
        deadline = monotonic() + self.budget_seconds
        try:
            with self.factory.begin() as db:
                enqueue_clock(db)
            while monotonic() < deadline:
                with self.factory.begin() as db:
                    if not consume_one(db):
                        break
                count += 1
            self.drains += 1
            if self.drains % self.prune_every == 0:
                with self.factory.begin() as db:
                    prune_processed(db)
                    prune_sessions(db)
        except Exception as error:
            # The request itself succeeded; the job stays queued for the next one.
            logger.error("Inline twin drain failed (%s)", type(error).__name__)
        finally:
            self.last_drain = monotonic()
            self.lock.release()
        return count
