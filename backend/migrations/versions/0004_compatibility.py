"""Persist curated product dependencies and private configurations."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None


def identifier():
    return sa.Column(
        "id", sa.Uuid(), primary_key=True, server_default=sa.text("gen_random_uuid()")
    )


def timestamp():
    return sa.Column(
        "created_at",
        sa.DateTime(timezone=True),
        server_default=sa.func.now(),
        nullable=False,
    )


def reference(name, target, *, ondelete="CASCADE", nullable=False):
    return sa.Column(
        name, sa.Uuid(), sa.ForeignKey(target, ondelete=ondelete), nullable=nullable
    )


def upgrade():
    op.create_table(
        "product_relationships",
        identifier(),
        timestamp(),
        reference("source_id", "products.id"),
        reference("target_id", "products.id"),
        sa.Column("kind", sa.String(24), nullable=False),
        sa.Column("explanation", sa.String(500), nullable=False),
        sa.UniqueConstraint("source_id", "target_id", "kind"),
        sa.CheckConstraint(
            "source_id <> target_id",
            name=op.f("ck_product_relationships_distinct_products"),
        ),
        sa.CheckConstraint(
            "kind IN ('depends_on', 'compatible_with', 'incompatible_with', 'requires_accessory', "
            "'optional_accessory', 'alternative_to', 'replaces', 'complements')",
            name=op.f("ck_product_relationships_kind"),
        ),
    )
    op.create_index(
        "ix_product_relationships_source_id", "product_relationships", ["source_id"]
    )
    op.create_index(
        "ix_product_relationships_target_id", "product_relationships", ["target_id"]
    )
    op.create_table(
        "owned_products",
        identifier(),
        timestamp(),
        reference("owner_id", "users.id"),
        reference("product_id", "products.id", ondelete="SET NULL", nullable=True),
        sa.Column("name", sa.String(160), nullable=False),
        sa.Column("category", sa.String(80), nullable=False),
        sa.Column("attributes", JSONB(), nullable=False),
        sa.Column("has_photo", sa.Boolean(), nullable=False, server_default="false"),
        sa.Column("photo", sa.LargeBinary()),
        sa.UniqueConstraint("id", "owner_id"),
    )
    op.create_index("ix_owned_products_owner_id", "owned_products", ["owner_id"])
    op.create_index("ix_owned_products_product_id", "owned_products", ["product_id"])
    op.create_table(
        "compatibility_configurations",
        identifier(),
        timestamp(),
        reference("owner_id", "users.id"),
        sa.Column("name", sa.String(120), nullable=False),
        sa.Column("domain", sa.String(8), nullable=False),
        sa.Column("requirements", JSONB(), nullable=False),
        sa.UniqueConstraint("id", "owner_id"),
        sa.CheckConstraint(
            "domain IN ('pc', 'home')",
            name=op.f("ck_compatibility_configurations_domain"),
        ),
    )
    op.create_index(
        "ix_compatibility_configurations_owner_id",
        "compatibility_configurations",
        ["owner_id"],
    )
    op.create_table(
        "compatibility_configuration_items",
        sa.Column("configuration_id", sa.Uuid(), primary_key=True),
        sa.Column("owned_product_id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), nullable=False),
        sa.Column("placement", JSONB(), nullable=False),
        sa.ForeignKeyConstraint(
            ["configuration_id", "owner_id"],
            [
                "compatibility_configurations.id",
                "compatibility_configurations.owner_id",
            ],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["owned_product_id", "owner_id"],
            ["owned_products.id", "owned_products.owner_id"],
            ondelete="CASCADE",
        ),
    )
    op.create_index(
        "ix_compatibility_configuration_items_owned_product_id",
        "compatibility_configuration_items",
        ["owned_product_id"],
    )


def downgrade():
    op.drop_table("compatibility_configuration_items")
    op.drop_table("compatibility_configurations")
    op.drop_table("owned_products")
    op.drop_table("product_relationships")
