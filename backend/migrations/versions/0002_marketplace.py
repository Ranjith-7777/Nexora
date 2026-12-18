"""Marketplace review, delivery estimates and checkout idempotency."""

import sqlalchemy as sa
from alembic import op

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "seller_profiles",
        sa.Column("synthetic", sa.Boolean(), server_default="false", nullable=False),
    )
    op.drop_constraint(
        op.f("ck_seller_profiles_approval_state"), "seller_profiles", type_="check"
    )
    op.create_check_constraint(
        op.f("ck_seller_profiles_approval_state"),
        "seller_profiles",
        "(status = 'pending' AND approved_at IS NULL AND approved_by IS NULL) OR "
        "(status = 'approved' AND approved_at IS NOT NULL AND (approved_by IS NOT NULL OR synthetic))",
    )
    op.add_column("products", sa.Column("owner_id", sa.Uuid(), nullable=True))
    op.add_column(
        "products",
        sa.Column("status", sa.String(16), server_default="pending", nullable=False),
    )
    op.add_column(
        "products",
        sa.Column("synthetic", sa.Boolean(), server_default="false", nullable=False),
    )
    op.create_foreign_key(
        "fk_products_owner_id_seller_profiles",
        "products",
        "seller_profiles",
        ["owner_id"],
        ["id"],
    )
    op.create_index("ix_products_owner_id", "products", ["owner_id"])
    op.create_index("ix_products_status", "products", ["status"])
    op.create_check_constraint(
        op.f("ck_products_review_status"),
        "products",
        "status IN ('pending', 'approved', 'rejected', 'archived')",
    )
    op.add_column(
        "seller_listings",
        sa.Column("delivery_days", sa.Integer(), server_default="5", nullable=False),
    )
    op.create_check_constraint(
        op.f("ck_seller_listings_delivery_days"),
        "seller_listings",
        "delivery_days BETWEEN 1 AND 60",
    )
    op.drop_constraint(
        op.f("ck_inventory_reservations_state"), "inventory_reservations", type_="check"
    )
    op.create_check_constraint(
        op.f("ck_inventory_reservations_state"),
        "inventory_reservations",
        "state IN ('active', 'released', 'consumed', 'expired')",
    )
    op.create_table(
        "checkouts",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("buyer_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("idempotency_key", sa.Uuid(), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), server_default="pending", nullable=False),
        sa.UniqueConstraint(
            "buyer_id", "idempotency_key", name="uq_checkouts_buyer_id"
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'succeeded', 'declined')",
            name=op.f("ck_checkouts_status"),
        ),
    )
    op.add_column("orders", sa.Column("checkout_id", sa.Uuid(), nullable=True))
    op.add_column("orders", sa.Column("delivery_days", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_orders_checkout_id_checkouts",
        "orders",
        "checkouts",
        ["checkout_id"],
        ["id"],
    )
    op.create_index("ix_orders_checkout_id", "orders", ["checkout_id"])
    op.drop_constraint(op.f("ck_orders_status"), "orders", type_="check")
    op.create_check_constraint(
        op.f("ck_orders_status"),
        "orders",
        "status IN ('pending', 'confirmed', 'shipped', 'cancelled', 'fulfilled')",
    )


def downgrade():
    op.execute("UPDATE orders SET status = 'confirmed' WHERE status = 'shipped'")
    op.drop_constraint(op.f("ck_orders_status"), "orders", type_="check")
    op.create_check_constraint(
        op.f("ck_orders_status"),
        "orders",
        "status IN ('pending', 'confirmed', 'cancelled', 'fulfilled')",
    )
    op.drop_index("ix_orders_checkout_id", table_name="orders")
    op.drop_constraint("fk_orders_checkout_id_checkouts", "orders", type_="foreignkey")
    op.drop_column("orders", "delivery_days")
    op.drop_column("orders", "checkout_id")
    op.drop_table("checkouts")
    op.execute(
        "UPDATE inventory_reservations SET state = 'released' WHERE state = 'expired'"
    )
    op.drop_constraint(
        op.f("ck_inventory_reservations_state"), "inventory_reservations", type_="check"
    )
    op.create_check_constraint(
        op.f("ck_inventory_reservations_state"),
        "inventory_reservations",
        "state IN ('active', 'released', 'consumed')",
    )
    op.drop_column("seller_listings", "delivery_days")
    op.drop_index("ix_products_status", table_name="products")
    op.drop_index("ix_products_owner_id", table_name="products")
    op.drop_constraint(
        "fk_products_owner_id_seller_profiles", "products", type_="foreignkey"
    )
    op.drop_column("products", "synthetic")
    op.drop_column("products", "status")
    op.drop_column("products", "owner_id")
    op.execute(
        "UPDATE seller_profiles SET approved_by = user_id WHERE synthetic AND status = 'approved' AND approved_by IS NULL"
    )
    op.drop_constraint(
        op.f("ck_seller_profiles_approval_state"), "seller_profiles", type_="check"
    )
    op.create_check_constraint(
        op.f("ck_seller_profiles_approval_state"),
        "seller_profiles",
        "(status = 'pending' AND approved_at IS NULL AND approved_by IS NULL) OR "
        "(status = 'approved' AND approved_at IS NOT NULL AND approved_by IS NOT NULL)",
    )
    op.drop_column("seller_profiles", "synthetic")
