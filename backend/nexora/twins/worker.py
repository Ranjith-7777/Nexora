"""Run the durable twin worker separately from ASGI."""

import argparse
import logging
from pathlib import Path
from time import sleep

from sqlalchemy.orm import sessionmaker

from nexora.core.config import Settings
from nexora.db.session import database_engine
from nexora.twins.service import consume_one, enqueue_clock

logger = logging.getLogger(__name__)
HEARTBEAT = Path("/tmp/nexora-twin-heartbeat")


def run(factory, once=False):
    while True:
        try:
            with factory.begin() as db:
                enqueue_clock(db)
            count = 0
            for _ in range(100):
                with factory.begin() as db:
                    processed = consume_one(db)
                if not processed:
                    break
                count += 1
            if count:
                logger.info("Processed %s twin queue records", count)
            if once:
                return
            HEARTBEAT.touch()
        except Exception as error:
            logger.error("Twin worker iteration failed (%s)", type(error).__name__)
            if once:
                raise
        sleep(1)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    settings = Settings()
    if settings.db_url is None:
        raise SystemExit("Configure PostgreSQL")
    logging.basicConfig(level=settings.log_level)
    engine = database_engine(settings.db_url)
    try:
        run(sessionmaker(engine), once=args.once)
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
