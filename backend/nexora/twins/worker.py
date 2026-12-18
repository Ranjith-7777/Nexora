"""Run the durable twin worker separately from ASGI."""

import argparse
import logging
from pathlib import Path
from threading import Event

from sqlalchemy.orm import sessionmaker

from nexora.core.config import Settings
from nexora.core.logging import configure_logging
from nexora.core.worker import install_signal_handlers, touch_heartbeat
from nexora.db.session import database_engine
from nexora.identity.service import prune_sessions
from nexora.twins.service import consume_one, enqueue_clock, prune_processed

logger = logging.getLogger(__name__)
HEARTBEAT = Path("/tmp/nexora-twin-heartbeat")


def run(
    factory,
    once: bool = False,
    *,
    stop_event: Event | None = None,
    heartbeat_path: Path = HEARTBEAT,
    prune_every: int = 60,
):
    stop = stop_event or Event()
    if not once:
        touch_heartbeat(heartbeat_path)
    iterations = 0
    while not stop.is_set():
        try:
            with factory.begin() as db:
                enqueue_clock(db)
            count = 0
            for _ in range(100):
                if stop.is_set():
                    break
                with factory.begin() as db:
                    processed = consume_one(db)
                if not processed:
                    break
                count += 1
                if not once:
                    touch_heartbeat(heartbeat_path)
            if count:
                logger.info("Processed %s twin queue records", count)
            iterations += 1
            if prune_every > 0 and iterations % prune_every == 0 and not stop.is_set():
                with factory.begin() as db:
                    pruned = prune_processed(db)
                    pruned_sessions = prune_sessions(db)
                if pruned:
                    logger.info("Pruned %s processed twin queue records", pruned)
                if pruned_sessions:
                    logger.info(
                        "Pruned %s expired or revoked auth sessions", pruned_sessions
                    )
            if once:
                return
            touch_heartbeat(heartbeat_path)
        except Exception as error:
            logger.error("Twin worker iteration failed (%s)", type(error).__name__)
            if once:
                raise
        stop.wait(1)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    settings = Settings()
    if settings.db_url is None:
        raise SystemExit("Configure PostgreSQL")
    configure_logging(settings.log_level)
    stop_event = Event()
    install_signal_handlers(stop_event, "twin worker")
    engine = database_engine(settings.db_url, statement_timeout_ms=30_000)
    try:
        logger.info("Starting Nexora twin worker in %s", settings.environment)
        run(sessionmaker(engine), once=args.once, stop_event=stop_event)
    finally:
        engine.dispose()
        logger.info("Twin worker stopped")


if __name__ == "__main__":
    main()
