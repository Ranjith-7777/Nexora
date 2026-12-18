"""Durable mission projection queue and historical shopping twins."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0006"
down_revision = "0005"
branch_labels = None
depends_on = None

# Database triggers cover every committed mutation, including existing commerce
# code paths and changes made by another application process.
TRIGGERS = {
    "mission_events": "mission",
    "seller_listings": "global",
    "inventory": "global",
    "inventory_reservations": "global",
    "products": "global",
    "product_attributes": "global",
    "product_relationships": "global",
    "seller_profiles": "global",
    "owned_products": "owner",
    "compatibility_configurations": "owner",
    "compatibility_configuration_items": "owner",
}


def upgrade():
    op.create_table(
        "twin_jobs",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("mission_id", sa.Uuid(), nullable=False),
        sa.Column("source_key", sa.String(120), nullable=False),
        sa.Column("source_kind", sa.String(80), nullable=False),
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column(
            "available_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("processed_at", sa.DateTime(timezone=True)),
        sa.Column("error_kind", sa.String(80)),
        sa.UniqueConstraint("mission_id", "source_key"),
        sa.CheckConstraint(
            "status IN ('pending', 'processed', 'failed')",
            name=op.f("ck_twin_jobs_status"),
        ),
        sa.CheckConstraint("attempts >= 0", name=op.f("ck_twin_jobs_attempts")),
    )
    op.create_index("ix_twin_jobs_mission_id", "twin_jobs", ["mission_id"])
    op.create_index(
        "ix_twin_jobs_status_available_at", "twin_jobs", ["status", "available_at"]
    )
    op.create_table(
        "twin_revisions",
        sa.Column(
            "id",
            sa.Uuid(),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "mission_id",
            sa.Uuid(),
            sa.ForeignKey("shopping_missions.id"),
            nullable=False,
        ),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("source_kind", sa.String(80), nullable=False),
        sa.Column(
            "source_job_id",
            sa.Uuid(),
            sa.ForeignKey("twin_jobs.id"),
            nullable=False,
            unique=True,
        ),
        sa.Column("digest", sa.String(64), nullable=False),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.UniqueConstraint("mission_id", "number"),
    )
    op.create_index("ix_twin_revisions_mission_id", "twin_revisions", ["mission_id"])
    op.execute("""
        CREATE FUNCTION nexora_enqueue_twin() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE
            row_data jsonb;
            source text;
            event_key text;
        BEGIN
            IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
            IF TG_OP = 'DELETE' THEN row_data := to_jsonb(OLD);
            ELSE row_data := to_jsonb(NEW); END IF;
            source := TG_TABLE_NAME || '.' || lower(TG_OP);
            event_key := gen_random_uuid()::text;
            IF TG_ARGV[0] = 'mission' THEN
                INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                VALUES ((row_data->>'mission_id')::uuid, 'mission:' || (row_data->>'id'), row_data->>'kind')
                ON CONFLICT DO NOTHING;
            ELSE
                INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                SELECT id, event_key, source FROM shopping_missions
                WHERE state NOT IN ('CANCELLED','FULFILLED')
                  AND (TG_ARGV[0] <> 'owner' OR owner_id = (row_data->>'owner_id')::uuid);
            END IF;
            RETURN NULL;
        END $$;
    """)
    for table, scope in TRIGGERS.items():
        op.execute(
            f"CREATE TRIGGER twin_notify AFTER INSERT OR UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE FUNCTION nexora_enqueue_twin('{scope}')"
        )
    op.execute("""
        INSERT INTO twin_jobs(mission_id, source_key, source_kind)
        SELECT id, 'initial:0006', 'InitialProjection' FROM shopping_missions
    """)


def downgrade():
    for table in TRIGGERS:
        op.execute(f"DROP TRIGGER twin_notify ON {table}")
    op.execute("DROP FUNCTION nexora_enqueue_twin()")
    op.drop_table("twin_revisions")
    op.drop_table("twin_jobs")
