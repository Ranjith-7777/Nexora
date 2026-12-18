from decimal import Decimal

import pytest
from alembic import command
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from tests.conftest import alembic_config


def test_fresh_migration_upgrade_check_downgrade_and_reupgrade(test_engine):
    with test_engine.connect() as connection:
        config = alembic_config(connection)
        command.upgrade(config, "head")
        command.upgrade(config, "head")
        command.check(config)
        assert (
            connection.scalar(text("SELECT version_num FROM alembic_version")) == "0005"
        )
        assert set(connection.scalars(text("SELECT name FROM roles"))) == {
            "ADMIN",
            "CUSTOMER",
            "SELLER",
        }
        assert len(inspect(connection).get_table_names()) == 31
        connection.commit()
        command.downgrade(config, "base")
        assert inspect(connection).get_table_names() == ["alembic_version"]
        connection.commit()
        command.upgrade(config, "head")
        assert (
            connection.scalar(text("SELECT version_num FROM alembic_version")) == "0005"
        )


def test_marketplace_constraints_and_historical_price(test_engine):
    with test_engine.connect() as connection:
        command.upgrade(alembic_config(connection), "head")
    with test_engine.begin() as db:
        for prefix, role in (
            ("buyer", "CUSTOMER"),
            ("seller", "SELLER"),
            ("other", "SELLER"),
            ("admin", "ADMIN"),
        ):
            db.execute(
                text(
                    "INSERT INTO users (email, display_name, password_hash, role_name) "
                    "VALUES (:email, :name, 'test-fixture', :role)"
                ),
                {"email": f"{prefix}@example.com", "name": prefix, "role": role},
            )
        db.execute(
            text(
                "INSERT INTO seller_profiles (user_id, business_name, description, status, approved_at, approved_by) "
                "SELECT id, display_name, '', 'approved', now(), "
                "(SELECT id FROM users WHERE role_name = 'ADMIN') FROM users WHERE role_name = 'SELLER'"
            )
        )
        db.execute(
            text(
                "INSERT INTO categories (slug, name) VALUES ('computers', 'Computers')"
            )
        )
        db.execute(
            text(
                "INSERT INTO products (category_id, slug, name, description) "
                "SELECT id, 'case', 'Case', '' FROM categories"
            )
        )
        db.execute(
            text(
                "INSERT INTO product_variants (product_id, sku, name) SELECT id, 'CASE', 'Standard' FROM products"
            )
        )
        db.execute(
            text(
                "INSERT INTO seller_listings (seller_id, variant_id, unit_price, currency) "
                "SELECT seller_profiles.id, product_variants.id, "
                "CASE WHEN business_name = 'seller' THEN 10.25 ELSE 13.10 END, 'INR' "
                "FROM seller_profiles CROSS JOIN product_variants"
            )
        )
        assert list(
            db.scalars(
                text("SELECT unit_price FROM seller_listings ORDER BY unit_price")
            )
        ) == [Decimal("10.25"), Decimal("13.10")]
        db.execute(
            text(
                "INSERT INTO orders (buyer_id, seller_id, currency, shipping_address) "
                "SELECT users.id, seller_profiles.id, 'INR', '{}' FROM users CROSS JOIN seller_profiles "
                "WHERE role_name = 'CUSTOMER' AND business_name = 'seller'"
            )
        )
        db.execute(
            text(
                "INSERT INTO order_items (order_id, listing_id, seller_id, product_name, variant_sku, "
                "quantity, unit_price, currency) "
                "SELECT orders.id, seller_listings.id, orders.seller_id, 'Case', 'CASE', 1, unit_price, orders.currency "
                "FROM orders JOIN seller_listings ON orders.seller_id = seller_listings.seller_id"
            )
        )
        db.execute(text("UPDATE seller_listings SET unit_price = 20.75"))
        assert db.scalar(text("SELECT unit_price FROM order_items")) == Decimal("10.25")
        invalid = [
            "UPDATE seller_listings SET unit_price = -1",
            "UPDATE seller_listings SET unit_price = 'NaN'",
            "INSERT INTO inventory (listing_id, on_hand) SELECT id, -1 FROM seller_listings",
            "INSERT INTO seller_listings (seller_id, variant_id, unit_price, currency) "
            "SELECT seller_id, variant_id, 1, 'INR' FROM seller_listings",
            "UPDATE order_items SET quantity = 0",
            "UPDATE order_items SET currency = 'USD'",
            "UPDATE order_items SET listing_id = (SELECT id FROM seller_listings "
            "WHERE seller_id <> order_items.seller_id)",
            "UPDATE users SET role_name = 'ROOT'",
        ]
        for statement in invalid:
            with pytest.raises(IntegrityError), db.begin_nested():
                db.execute(text(statement))
