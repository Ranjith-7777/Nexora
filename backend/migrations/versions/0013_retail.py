"""Retail features: lists, alerts, reviews, promotions, returns and support."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "notification_preferences",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("orders", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("alerts", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("support", sa.Boolean(), server_default="true", nullable=False),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_notification_preferences_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", name=op.f("pk_notification_preferences")),
    )
    op.create_table(
        "notifications",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("title", sa.String(length=160), nullable=False),
        sa.Column("body", sa.String(length=400), nullable=False),
        sa.Column("link", sa.String(length=200), nullable=True),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_notifications_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_notifications")),
    )
    op.create_index(
        "ix_notifications_user_created",
        "notifications",
        ["user_id", "created_at"],
        unique=False,
    )
    op.create_table(
        "password_recoveries",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("token_hash", sa.String(length=64), nullable=True),
        sa.Column("issued_by", sa.Uuid(), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("used_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(token_hash IS NULL) = (expires_at IS NULL)",
            name=op.f("ck_password_recoveries_link_has_expiry"),
        ),
        sa.ForeignKeyConstraint(
            ["issued_by"],
            ["users.id"],
            name=op.f("fk_password_recoveries_issued_by_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_password_recoveries_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_password_recoveries")),
        sa.UniqueConstraint(
            "token_hash", name=op.f("uq_password_recoveries_token_hash")
        ),
    )
    op.create_index(
        op.f("ix_password_recoveries_issued_by"),
        "password_recoveries",
        ["issued_by"],
        unique=False,
    )
    op.create_index(
        op.f("ix_password_recoveries_user_id"),
        "password_recoveries",
        ["user_id"],
        unique=False,
    )
    op.create_table(
        "promotions",
        sa.Column("code", sa.String(length=24), nullable=False),
        sa.Column("description", sa.String(length=200), nullable=False),
        sa.Column("percent", sa.Integer(), nullable=True),
        sa.Column("amount", sa.Numeric(precision=14, scale=2), nullable=True),
        sa.Column(
            "minimum_subtotal",
            sa.Numeric(precision=14, scale=2),
            server_default="0",
            nullable=False,
        ),
        sa.Column("starts_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ends_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("max_redemptions", sa.Integer(), nullable=True),
        sa.Column("per_customer", sa.Integer(), server_default="1", nullable=False),
        sa.Column("active", sa.Boolean(), server_default="true", nullable=False),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "amount > 0 AND amount <> 'NaN'::numeric", name=op.f("ck_promotions_amount")
        ),
        sa.CheckConstraint(
            "code ~ '^[A-Z0-9]{3,24}$'", name=op.f("ck_promotions_code")
        ),
        sa.CheckConstraint(
            "(percent IS NULL) <> (amount IS NULL)",
            name=op.f("ck_promotions_one_discount_kind"),
        ),
        sa.CheckConstraint("ends_at > starts_at", name=op.f("ck_promotions_window")),
        sa.CheckConstraint(
            "max_redemptions > 0", name=op.f("ck_promotions_max_redemptions")
        ),
        sa.CheckConstraint(
            "minimum_subtotal >= 0", name=op.f("ck_promotions_minimum_subtotal")
        ),
        sa.CheckConstraint("per_customer > 0", name=op.f("ck_promotions_per_customer")),
        sa.CheckConstraint(
            "percent BETWEEN 1 AND 90", name=op.f("ck_promotions_percent")
        ),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
            name=op.f("fk_promotions_created_by_users"),
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_promotions")),
        sa.UniqueConstraint("code", name=op.f("uq_promotions_code")),
    )
    op.create_index(
        op.f("ix_promotions_created_by"), "promotions", ["created_by"], unique=False
    )
    op.create_table(
        "saved_lists",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("name", sa.String(length=80), nullable=False),
        sa.Column("kind", sa.String(length=8), server_default="list", nullable=False),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kind IN ('list', 'setup')", name=op.f("ck_saved_lists_kind")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_saved_lists_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_saved_lists")),
        sa.UniqueConstraint("user_id", "name", name=op.f("uq_saved_lists_user_id")),
    )
    op.create_index(
        op.f("ix_saved_lists_user_id"), "saved_lists", ["user_id"], unique=False
    )
    op.create_table(
        "promotion_redemptions",
        sa.Column("promotion_id", sa.Uuid(), nullable=False),
        sa.Column("checkout_id", sa.Uuid(), nullable=False),
        sa.Column("buyer_id", sa.Uuid(), nullable=False),
        sa.Column("discount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["buyer_id"],
            ["users.id"],
            name=op.f("fk_promotion_redemptions_buyer_id_users"),
        ),
        sa.ForeignKeyConstraint(
            ["checkout_id"],
            ["checkouts.id"],
            name=op.f("fk_promotion_redemptions_checkout_id_checkouts"),
        ),
        sa.ForeignKeyConstraint(
            ["promotion_id"],
            ["promotions.id"],
            name=op.f("fk_promotion_redemptions_promotion_id_promotions"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_promotion_redemptions")),
        sa.UniqueConstraint(
            "checkout_id", name=op.f("uq_promotion_redemptions_checkout_id")
        ),
    )
    op.create_index(
        op.f("ix_promotion_redemptions_buyer_id"),
        "promotion_redemptions",
        ["buyer_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_promotion_redemptions_promotion_id"),
        "promotion_redemptions",
        ["promotion_id"],
        unique=False,
    )
    op.create_table(
        "seller_policies",
        sa.Column("seller_id", sa.Uuid(), nullable=False),
        sa.Column("return_days", sa.Integer(), nullable=True),
        sa.Column("express_fee", sa.Numeric(precision=14, scale=2), nullable=True),
        sa.Column("express_days", sa.Integer(), nullable=True),
        sa.Column(
            "pin_prefixes",
            postgresql.JSONB(none_as_null=True, astext_type=sa.Text()),
            nullable=True,
        ),
        sa.Column("warranty", sa.String(length=300), nullable=True),
        sa.Column("support_note", sa.String(length=300), nullable=True),
        sa.CheckConstraint(
            "express_fee >= 0 AND express_fee <> 'NaN'::numeric",
            name=op.f("ck_seller_policies_express_fee"),
        ),
        sa.CheckConstraint(
            "(express_fee IS NULL) = (express_days IS NULL)",
            name=op.f("ck_seller_policies_express_complete"),
        ),
        sa.CheckConstraint(
            "express_days BETWEEN 1 AND 30",
            name=op.f("ck_seller_policies_express_days"),
        ),
        sa.CheckConstraint(
            "return_days BETWEEN 0 AND 90", name=op.f("ck_seller_policies_return_days")
        ),
        sa.ForeignKeyConstraint(
            ["seller_id"],
            ["seller_profiles.id"],
            name=op.f("fk_seller_policies_seller_id_seller_profiles"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("seller_id", name=op.f("pk_seller_policies")),
    )
    op.create_table(
        "order_events",
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=40), nullable=False),
        sa.Column("actor", sa.String(length=16), nullable=False),
        sa.Column("note", sa.String(length=300), nullable=True),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["order_id"],
            ["orders.id"],
            name=op.f("fk_order_events_order_id_orders"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_order_events")),
    )
    op.create_index(
        "ix_order_events_order_created",
        "order_events",
        ["order_id", "created_at"],
        unique=False,
    )
    op.create_table(
        "product_alerts",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=8), nullable=False),
        sa.Column("target", sa.Numeric(precision=14, scale=2), nullable=True),
        sa.Column("triggered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "(kind = 'price') = (target IS NOT NULL)",
            name=op.f("ck_product_alerts_target"),
        ),
        sa.CheckConstraint(
            "kind IN ('price', 'stock')", name=op.f("ck_product_alerts_kind")
        ),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_product_alerts_product_id_products"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_product_alerts_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_product_alerts")),
        sa.UniqueConstraint(
            "user_id", "product_id", "kind", name=op.f("uq_product_alerts_user_id")
        ),
    )
    op.create_index(
        op.f("ix_product_alerts_product_id"),
        "product_alerts",
        ["product_id"],
        unique=False,
    )
    op.create_table(
        "recent_views",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column(
            "viewed_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_recent_views_product_id_products"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_recent_views_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("user_id", "product_id", name=op.f("pk_recent_views")),
    )
    op.create_index(
        "ix_recent_views_user_viewed",
        "recent_views",
        ["user_id", "viewed_at"],
        unique=False,
    )
    op.create_table(
        "saved_items",
        sa.Column("list_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("quantity", sa.Integer(), server_default="1", nullable=False),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "quantity > 0", name=op.f("ck_saved_items_positive_quantity")
        ),
        sa.ForeignKeyConstraint(
            ["list_id"],
            ["saved_lists.id"],
            name=op.f("fk_saved_items_list_id_saved_lists"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_saved_items_product_id_products"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_saved_items")),
        sa.UniqueConstraint(
            "list_id", "product_id", name=op.f("uq_saved_items_list_id")
        ),
    )
    op.create_index(
        op.f("ix_saved_items_product_id"), "saved_items", ["product_id"], unique=False
    )
    op.create_table(
        "support_tickets",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=True),
        sa.Column("topic", sa.String(length=16), nullable=False),
        sa.Column("subject", sa.String(length=160), nullable=False),
        sa.Column(
            "status", sa.String(length=16), server_default="open", nullable=False
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('open', 'answered', 'closed')",
            name=op.f("ck_support_tickets_status"),
        ),
        sa.CheckConstraint(
            "topic IN ('order', 'delivery', 'return', 'payment', 'product', 'account', 'other')",
            name=op.f("ck_support_tickets_topic"),
        ),
        sa.ForeignKeyConstraint(
            ["order_id"], ["orders.id"], name=op.f("fk_support_tickets_order_id_orders")
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_support_tickets_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_support_tickets")),
    )
    op.create_index(
        op.f("ix_support_tickets_order_id"),
        "support_tickets",
        ["order_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_support_tickets_status"), "support_tickets", ["status"], unique=False
    )
    op.create_index(
        op.f("ix_support_tickets_user_id"), "support_tickets", ["user_id"], unique=False
    )
    op.create_table(
        "support_messages",
        sa.Column("ticket_id", sa.Uuid(), nullable=False),
        sa.Column("author", sa.String(length=16), nullable=False),
        sa.Column("author_id", sa.Uuid(), nullable=True),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "author IN ('customer', 'seller', 'support')",
            name=op.f("ck_support_messages_author"),
        ),
        sa.ForeignKeyConstraint(
            ["author_id"],
            ["users.id"],
            name=op.f("fk_support_messages_author_id_users"),
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["ticket_id"],
            ["support_tickets.id"],
            name=op.f("fk_support_messages_ticket_id_support_tickets"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_support_messages")),
    )
    op.create_index(
        op.f("ix_support_messages_author_id"),
        "support_messages",
        ["author_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_support_messages_ticket_id"),
        "support_messages",
        ["ticket_id"],
        unique=False,
    )
    op.create_table(
        "cart_saved_lines",
        sa.Column("cart_id", sa.Uuid(), nullable=False),
        sa.Column("listing_id", sa.Uuid(), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "quantity > 0", name=op.f("ck_cart_saved_lines_positive_quantity")
        ),
        sa.ForeignKeyConstraint(
            ["cart_id"],
            ["carts.id"],
            name=op.f("fk_cart_saved_lines_cart_id_carts"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["listing_id"],
            ["seller_listings.id"],
            name=op.f("fk_cart_saved_lines_listing_id_seller_listings"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_cart_saved_lines")),
        sa.UniqueConstraint(
            "cart_id", "listing_id", name=op.f("uq_cart_saved_lines_cart_id")
        ),
    )
    op.create_index(
        op.f("ix_cart_saved_lines_listing_id"),
        "cart_saved_lines",
        ["listing_id"],
        unique=False,
    )
    op.create_table(
        "price_snapshots",
        sa.Column("listing_id", sa.Uuid(), nullable=False),
        sa.Column("unit_price", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "unit_price >= 0 AND unit_price <> 'NaN'::numeric",
            name=op.f("ck_price_snapshots_price"),
        ),
        sa.ForeignKeyConstraint(
            ["listing_id"],
            ["seller_listings.id"],
            name=op.f("fk_price_snapshots_listing_id_seller_listings"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_price_snapshots")),
    )
    op.create_index(
        "ix_price_snapshots_listing_created",
        "price_snapshots",
        ["listing_id", "created_at"],
        unique=False,
    )
    op.create_table(
        "product_reviews",
        sa.Column("product_id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("order_item_id", sa.Uuid(), nullable=False),
        sa.Column("rating", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column(
            "status", sa.String(length=16), server_default="published", nullable=False
        ),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "status IN ('published', 'hidden')", name=op.f("ck_product_reviews_status")
        ),
        sa.CheckConstraint(
            "rating BETWEEN 1 AND 5", name=op.f("ck_product_reviews_rating")
        ),
        sa.ForeignKeyConstraint(
            ["order_item_id"],
            ["order_items.id"],
            name=op.f("fk_product_reviews_order_item_id_order_items"),
        ),
        sa.ForeignKeyConstraint(
            ["product_id"],
            ["products.id"],
            name=op.f("fk_product_reviews_product_id_products"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name=op.f("fk_product_reviews_user_id_users"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_product_reviews")),
        sa.UniqueConstraint(
            "product_id", "user_id", name=op.f("uq_product_reviews_product_id")
        ),
    )
    op.create_index(
        op.f("ix_product_reviews_order_item_id"),
        "product_reviews",
        ["order_item_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_product_reviews_user_id"), "product_reviews", ["user_id"], unique=False
    )
    op.create_table(
        "return_requests",
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("order_item_id", sa.Uuid(), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column(
            "status", sa.String(length=16), server_default="requested", nullable=False
        ),
        sa.Column("quantity", sa.Integer(), nullable=False),
        sa.Column("reason", sa.String(length=40), nullable=False),
        sa.Column("details", sa.Text(), nullable=True),
        sa.Column("resolution", sa.String(length=300), nullable=True),
        sa.Column("refund_amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "kind IN ('return', 'replacement')", name=op.f("ck_return_requests_kind")
        ),
        sa.CheckConstraint(
            "refund_amount >= 0 AND refund_amount <> 'NaN'::numeric",
            name=op.f("ck_return_requests_refund_amount"),
        ),
        sa.CheckConstraint(
            "status IN ('requested', 'approved', 'rejected', 'cancelled', 'received', 'refunded', 'replaced')",
            name=op.f("ck_return_requests_status"),
        ),
        sa.CheckConstraint(
            "quantity > 0", name=op.f("ck_return_requests_positive_quantity")
        ),
        sa.ForeignKeyConstraint(
            ["order_id"], ["orders.id"], name=op.f("fk_return_requests_order_id_orders")
        ),
        sa.ForeignKeyConstraint(
            ["order_item_id"],
            ["order_items.id"],
            name=op.f("fk_return_requests_order_item_id_order_items"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_return_requests")),
    )
    op.create_index(
        op.f("ix_return_requests_order_id"),
        "return_requests",
        ["order_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_return_requests_order_item_id"),
        "return_requests",
        ["order_item_id"],
        unique=False,
    )
    op.create_table(
        "checkout_holds",
        sa.Column("checkout_id", sa.Uuid(), nullable=False),
        sa.Column("reservation_id", sa.Uuid(), nullable=False),
        sa.ForeignKeyConstraint(
            ["checkout_id"],
            ["checkouts.id"],
            name=op.f("fk_checkout_holds_checkout_id_checkouts"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["reservation_id"],
            ["inventory_reservations.id"],
            name=op.f("fk_checkout_holds_reservation_id_inventory_reservations"),
        ),
        sa.PrimaryKeyConstraint(
            "checkout_id", "reservation_id", name=op.f("pk_checkout_holds")
        ),
    )
    op.create_table(
        "refunds",
        sa.Column("payment_id", sa.Uuid(), nullable=False),
        sa.Column("return_id", sa.Uuid(), nullable=False),
        sa.Column("amount", sa.Numeric(precision=14, scale=2), nullable=False),
        sa.Column(
            "provider", sa.String(length=32), server_default="simulated", nullable=False
        ),
        sa.Column("reference", sa.String(length=120), nullable=False),
        sa.Column(
            "id", sa.Uuid(), server_default=sa.text("gen_random_uuid()"), nullable=False
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "amount >= 0 AND amount <> 'NaN'::numeric", name=op.f("ck_refunds_amount")
        ),
        sa.CheckConstraint(
            "provider = 'simulated'", name=op.f("ck_refunds_simulated_provider")
        ),
        sa.ForeignKeyConstraint(
            ["payment_id"], ["payments.id"], name=op.f("fk_refunds_payment_id_payments")
        ),
        sa.ForeignKeyConstraint(
            ["return_id"],
            ["return_requests.id"],
            name=op.f("fk_refunds_return_id_return_requests"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_refunds")),
        sa.UniqueConstraint("reference", name=op.f("uq_refunds_reference")),
        sa.UniqueConstraint("return_id", name=op.f("uq_refunds_return_id")),
    )
    op.create_index(
        op.f("ix_refunds_payment_id"), "refunds", ["payment_id"], unique=False
    )
    op.add_column(
        "auth_sessions", sa.Column("device", sa.String(length=160), nullable=True)
    )
    op.add_column(
        "categories",
        sa.Column("hidden", sa.Boolean(), server_default="false", nullable=False),
    )
    op.add_column(
        "orders",
        sa.Column(
            "delivery_option",
            sa.String(length=16),
            server_default="standard",
            nullable=False,
        ),
    )
    op.add_column(
        "orders",
        sa.Column(
            "delivery_charge",
            sa.Numeric(precision=14, scale=2),
            server_default="0",
            nullable=False,
        ),
    )
    op.add_column(
        "orders",
        sa.Column(
            "discount",
            sa.Numeric(precision=14, scale=2),
            server_default="0",
            nullable=False,
        ),
    )
    op.add_column("orders", sa.Column("return_days", sa.Integer(), nullable=True))
    op.drop_constraint(op.f("ck_checkouts_status"), "checkouts")
    op.create_check_constraint(
        op.f("ck_checkouts_status"),
        "checkouts",
        "status IN ('pending', 'succeeded', 'declined', 'cancelled')",
    )
    op.create_check_constraint(
        op.f("ck_orders_discount"),
        "orders",
        "discount >= 0 AND discount <> 'NaN'::numeric",
    )
    op.create_check_constraint(
        op.f("ck_orders_delivery_charge"),
        "orders",
        "delivery_charge >= 0 AND delivery_charge <> 'NaN'::numeric",
    )
    # Price history starts from the prices in force today. Earlier prices were
    # never recorded, so none are written.
    op.execute(
        "INSERT INTO price_snapshots (listing_id, unit_price) "
        "SELECT id, unit_price FROM seller_listings"
    )
    # Only the moment an order was placed is known for older orders.
    op.execute(
        "INSERT INTO order_events (order_id, kind, actor, created_at) "
        "SELECT id, 'placed', 'customer', created_at FROM orders"
    )


def downgrade():
    op.execute("UPDATE checkouts SET status = 'declined' WHERE status = 'cancelled'")
    op.drop_constraint(op.f("ck_checkouts_status"), "checkouts")
    op.create_check_constraint(
        op.f("ck_checkouts_status"),
        "checkouts",
        "status IN ('pending', 'succeeded', 'declined')",
    )
    op.drop_column("orders", "return_days")
    op.drop_column("orders", "discount")
    op.drop_column("orders", "delivery_charge")
    op.drop_column("orders", "delivery_option")
    op.drop_column("categories", "hidden")
    op.drop_column("auth_sessions", "device")
    op.drop_index(op.f("ix_refunds_payment_id"), table_name="refunds")
    op.drop_table("refunds")
    op.drop_table("checkout_holds")
    op.drop_index(
        op.f("ix_return_requests_order_item_id"), table_name="return_requests"
    )
    op.drop_index(op.f("ix_return_requests_order_id"), table_name="return_requests")
    op.drop_table("return_requests")
    op.drop_index(op.f("ix_product_reviews_user_id"), table_name="product_reviews")
    op.drop_index(
        op.f("ix_product_reviews_order_item_id"), table_name="product_reviews"
    )
    op.drop_table("product_reviews")
    op.drop_index("ix_price_snapshots_listing_created", table_name="price_snapshots")
    op.drop_table("price_snapshots")
    op.drop_index(op.f("ix_cart_saved_lines_listing_id"), table_name="cart_saved_lines")
    op.drop_table("cart_saved_lines")
    op.drop_index(op.f("ix_support_messages_ticket_id"), table_name="support_messages")
    op.drop_index(op.f("ix_support_messages_author_id"), table_name="support_messages")
    op.drop_table("support_messages")
    op.drop_index(op.f("ix_support_tickets_user_id"), table_name="support_tickets")
    op.drop_index(op.f("ix_support_tickets_status"), table_name="support_tickets")
    op.drop_index(op.f("ix_support_tickets_order_id"), table_name="support_tickets")
    op.drop_table("support_tickets")
    op.drop_index(op.f("ix_saved_items_product_id"), table_name="saved_items")
    op.drop_table("saved_items")
    op.drop_index("ix_recent_views_user_viewed", table_name="recent_views")
    op.drop_table("recent_views")
    op.drop_index(op.f("ix_product_alerts_product_id"), table_name="product_alerts")
    op.drop_table("product_alerts")
    op.drop_index("ix_order_events_order_created", table_name="order_events")
    op.drop_table("order_events")
    op.drop_table("seller_policies")
    op.drop_index(
        op.f("ix_promotion_redemptions_promotion_id"),
        table_name="promotion_redemptions",
    )
    op.drop_index(
        op.f("ix_promotion_redemptions_buyer_id"), table_name="promotion_redemptions"
    )
    op.drop_table("promotion_redemptions")
    op.drop_index(op.f("ix_saved_lists_user_id"), table_name="saved_lists")
    op.drop_table("saved_lists")
    op.drop_index(op.f("ix_promotions_created_by"), table_name="promotions")
    op.drop_table("promotions")
    op.drop_index(
        op.f("ix_password_recoveries_user_id"), table_name="password_recoveries"
    )
    op.drop_index(
        op.f("ix_password_recoveries_issued_by"), table_name="password_recoveries"
    )
    op.drop_table("password_recoveries")
    op.drop_index("ix_notifications_user_created", table_name="notifications")
    op.drop_table("notifications")
    op.drop_table("notification_preferences")
