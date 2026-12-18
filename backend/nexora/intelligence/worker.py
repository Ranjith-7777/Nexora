"""Run catalogue embedding indexing separately from ASGI."""

import argparse
import logging
from pathlib import Path
from threading import Event
from time import monotonic

from sqlalchemy.orm import sessionmaker

from nexora.core.config import Settings
from nexora.core.logging import configure_logging
from nexora.core.worker import install_signal_handlers, touch_heartbeat
from nexora.db.session import database_engine
from nexora.intelligence.model import OpenClipEncoder
from nexora.intelligence.pipeline import consume_reindex, index_catalogue

logger = logging.getLogger(__name__)
HEARTBEAT = Path("/tmp/nexora-index-heartbeat")


def run(
    factory,
    encoder,
    settings: Settings,
    once: bool = False,
    *,
    stop_event: Event | None = None,
    heartbeat_path: Path = HEARTBEAT,
    scan_interval: float = 60.0,
) -> None:
    stop = stop_event or Event()
    if not settings.intelligence_enabled:
        logger.info("Intelligence disabled; indexing worker exiting")
        return
    if not once:
        touch_heartbeat(heartbeat_path)
    last_scan = 0.0
    while not stop.is_set():
        try:
            with factory.begin() as db:
                requested = consume_reindex(db)
            due = last_scan == 0.0 or (monotonic() - last_scan) >= scan_interval
            if requested or due or once:
                counts = index_catalogue(
                    factory,
                    encoder,
                    settings,
                    on_batch=None if once else lambda: touch_heartbeat(heartbeat_path),
                )
                last_scan = monotonic()
                logger.info("Catalogue embedding scan: %s", counts)
            if once:
                return
            touch_heartbeat(heartbeat_path)
        except Exception as error:
            logger.error("Catalogue embedding scan failed (%s)", type(error).__name__)
            if once:
                raise
        stop.wait(2)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    settings = Settings()
    if settings.db_url is None:
        raise SystemExit("Configure PostgreSQL")
    configure_logging(settings.log_level)
    stop_event = Event()
    install_signal_handlers(stop_event, "intelligence worker")
    engine = database_engine(settings.db_url, statement_timeout_ms=60_000)
    try:
        logger.info("Starting Nexora intelligence worker in %s", settings.environment)
        run(
            sessionmaker(engine, expire_on_commit=False),
            OpenClipEncoder(settings),
            settings,
            once=args.once,
            stop_event=stop_event,
        )
    finally:
        engine.dispose()
        logger.info("Intelligence worker stopped")


if __name__ == "__main__":
    main()
