import argparse
import json
from time import perf_counter

from sqlalchemy.orm import sessionmaker

from nexora.core.config import Settings
from nexora.db.session import database_engine
from nexora.intelligence.audit import audit_catalogue
from nexora.intelligence.model import OpenClipEncoder
from nexora.intelligence.pipeline import index_catalogue


def main():
    parser = argparse.ArgumentParser(description="Nexora intelligence maintenance")
    parser.add_argument("command", choices=["audit", "index", "status"])
    args = parser.parse_args()
    settings = Settings()
    if settings.db_url is None:
        raise SystemExit("Configure PostgreSQL")
    engine = database_engine(settings.db_url)
    factory = sessionmaker(engine)
    try:
        if args.command == "audit":
            with factory() as db:
                print(
                    json.dumps(audit_catalogue(db, settings.catalogue_images), indent=2)
                )
        elif args.command == "index":
            start = perf_counter()
            encoder = OpenClipEncoder(settings)
            identity = encoder.identity
            load_seconds = perf_counter() - start
            index_start = perf_counter()
            counts = index_catalogue(factory, encoder, settings)
            import psutil

            print(
                json.dumps(
                    {
                        "identity": identity,
                        "counts": counts,
                        "load_seconds": round(load_seconds, 2),
                        "index_seconds": round(perf_counter() - index_start, 2),
                        "seconds": round(perf_counter() - start, 2),
                        "process_rss_mb": round(
                            psutil.Process().memory_info().rss / 1024**2, 2
                        ),
                    }
                )
            )
        else:
            print(json.dumps(OpenClipEncoder(settings).status()))
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
