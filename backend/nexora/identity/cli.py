import argparse
from getpass import getpass

from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from nexora.catalog.demo import seed_demo
from nexora.catalog.models import Category, Product, ProductVariant
from nexora.compatibility.demo import seed_links
from nexora.core.config import Settings
from nexora.db.session import database_engine
from nexora.identity.models import RoleName
from nexora.identity.schemas import Registration
from nexora.identity.service import create_user, prune_sessions


def create_admin(db: Session, email: str, display_name: str) -> None:
    password = getpass("New administrator password: ")
    if password != getpass("Confirm password: "):
        raise SystemExit("Passwords did not match")
    try:
        data = Registration(email=email, display_name=display_name, password=password)
    except ValidationError:
        raise SystemExit(
            "Provide a valid email, name, and a password of 12 to 128 characters"
        ) from None
    if create_user(db, data, RoleName.ADMIN) is None:
        raise SystemExit("This email is already assigned to an account")


def seed_catalog(db: Session) -> None:
    samples = (
        (
            "workstations",
            "Workstations",
            "studio-chassis",
            "Studio Chassis",
            "NX-STUDIO-CASE",
        ),
        (
            "furnishing",
            "Furnishing",
            "ash-side-table",
            "Ash Side Table",
            "NX-ASH-TABLE",
        ),
    )
    for category_slug, category_name, product_slug, product_name, sku in samples:
        db.execute(
            insert(Category)
            .values(slug=category_slug, name=category_name)
            .on_conflict_do_nothing(index_elements=[Category.slug])
        )
        category_id = db.scalar(
            select(Category.id).where(Category.slug == category_slug)
        )
        db.execute(
            insert(Product)
            .values(
                category_id=category_id,
                slug=product_slug,
                name=product_name,
                description="Development catalog sample.",
            )
            .on_conflict_do_nothing(index_elements=[Product.slug])
        )
        product_id = db.scalar(select(Product.id).where(Product.slug == product_slug))
        db.execute(
            insert(ProductVariant)
            .values(product_id=product_id, sku=sku, name="Standard")
            .on_conflict_do_nothing(index_elements=[ProductVariant.sku])
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Nexora database administration")
    commands = parser.add_subparsers(dest="command", required=True)
    admin = commands.add_parser("create-admin", help="Create a new administrator")
    admin.add_argument("email")
    admin.add_argument("--name", required=True)
    commands.add_parser("seed-dev", help="Insert sample catalog rows for development")
    commands.add_parser(
        "seed-marketplace", help="Insert the synthetic marketplace catalogue"
    )
    prune = commands.add_parser(
        "prune-sessions", help="Delete expired and old revoked sessions"
    )
    prune.add_argument("--retention-hours", type=int, default=24)
    prune.add_argument("--batch-limit", type=int, default=500)
    args = parser.parse_args()

    settings = Settings()
    if (
        args.command in {"seed-dev", "seed-marketplace"}
        and settings.environment != "development"
    ):
        raise SystemExit("Development seed data requires the development environment")
    url = settings.db_url
    if url is None:
        raise SystemExit("Configure the database before running this command")

    engine = database_engine(url)
    try:
        with Session(engine) as db, db.begin():
            if args.command == "create-admin":
                create_admin(db, args.email, args.name)
            elif args.command == "seed-dev":
                seed_catalog(db)
            elif args.command == "prune-sessions":
                deleted = prune_sessions(
                    db,
                    revoked_retention_hours=args.retention_hours,
                    batch_limit=args.batch_limit,
                )
                print(f"Pruned {deleted} expired or revoked sessions.")
            else:
                counts = seed_demo(db)
                seed_links(db)
                print(
                    f"Demo catalogue includes {counts['pc']} PC products, {counts['home']} furnishing products and {counts['sellers']} sellers."
                )
    finally:
        engine.dispose()


if __name__ == "__main__":
    main()
