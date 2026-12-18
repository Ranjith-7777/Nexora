"""Versioned canonical text and image vectors."""

import sqlalchemy as sa
from alembic import op
from pgvector.sqlalchemy import Vector

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("CREATE EXTENSION IF NOT EXISTS vector")
    op.add_column("products", sa.Column("manufacturer", sa.String(120), nullable=True))
    op.add_column("products", sa.Column("model_name", sa.String(120), nullable=True))
    op.execute(
        "UPDATE products SET manufacturer = 'Nexora Demo (fictional)', model_name = (SELECT min(sku) FROM product_variants WHERE product_id = products.id) WHERE synthetic"
    )
    op.add_column(
        "product_images", sa.Column("content", sa.LargeBinary(), nullable=True)
    )
    op.create_table(
        "product_embeddings",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "product_id",
            sa.Uuid(),
            sa.ForeignKey("products.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("identity", sa.String(300), nullable=False),
        sa.Column("source_key", sa.String(64), nullable=False),
        sa.Column("modality", sa.String(8), nullable=False),
        sa.Column("source_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("vector", Vector(512), nullable=True),
        sa.Column(
            "generated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("failure", sa.String(120), nullable=True),
        sa.UniqueConstraint(
            "product_id",
            "identity",
            "source_key",
            name="uq_product_embeddings_product_id",
        ),
        sa.CheckConstraint(
            "modality IN ('text', 'image')", name=op.f("ck_product_embeddings_modality")
        ),
        sa.CheckConstraint(
            "status IN ('ready', 'failed', 'stale')",
            name=op.f("ck_product_embeddings_status"),
        ),
        sa.CheckConstraint(
            "(status <> 'ready') OR vector IS NOT NULL",
            name=op.f("ck_product_embeddings_ready_vector"),
        ),
    )
    op.create_index(
        "ix_product_embeddings_product_id", "product_embeddings", ["product_id"]
    )
    op.create_index(
        "ix_product_embeddings_identity", "product_embeddings", ["identity"]
    )


def downgrade():
    op.drop_column("products", "model_name")
    op.drop_column("products", "manufacturer")
    op.drop_table("product_embeddings")
    op.drop_column("product_images", "content")
