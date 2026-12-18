"""Add pgvector HNSW and PostgreSQL full-text GIN indexes for retrieval."""

from alembic import op

revision = "0012"
down_revision = "0011"
branch_labels = None
depends_on = None


def upgrade():
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_product_embeddings_vector_hnsw
        ON product_embeddings
        USING hnsw (vector vector_cosine_ops)
        WITH (m = 16, ef_construction = 64)
        WHERE status = 'ready' AND vector IS NOT NULL
        """
    )
    op.execute(
        """
        CREATE INDEX IF NOT EXISTS ix_products_fts_gin
        ON products
        USING gin (to_tsvector('english', name || ' ' || description))
        """
    )


def downgrade():
    op.execute("DROP INDEX IF EXISTS ix_products_fts_gin")
    op.execute("DROP INDEX IF EXISTS ix_product_embeddings_vector_hnsw")
