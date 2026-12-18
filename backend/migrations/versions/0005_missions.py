"""Version shopping requirements, plans and mission-linked checkouts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0005"
down_revision = "0004"
branch_labels = None
depends_on = None


def identity():
    return (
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
    )


def reference(column, target, *, unique=False):
    return sa.Column(
        column, sa.Uuid(), sa.ForeignKey(target), nullable=False, unique=unique
    )


def upgrade():
    op.create_table(
        "shopping_missions",
        *identity(),
        reference("owner_id", "users.id"),
        sa.Column("title", sa.String(160), nullable=False),
        sa.Column("domain", sa.String(8), nullable=False),
        sa.Column("intent", sa.Text(), nullable=False),
        sa.Column("budget", sa.Numeric(14, 2), nullable=False),
        sa.Column("deadline", sa.Date(), nullable=False),
        sa.Column("state", sa.String(24), nullable=False, server_default="DRAFT"),
        sa.Column("revision", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("approved_version", sa.Integer()),
        sa.Column("requirements", JSONB(), nullable=False),
        sa.Column("reference", JSONB()),
        sa.CheckConstraint(
            "domain IN ('pc', 'home')", name=op.f("ck_shopping_missions_domain")
        ),
        sa.CheckConstraint(
            "budget >= 0 AND budget <> 'NaN'::numeric",
            name=op.f("ck_shopping_missions_budget"),
        ),
        sa.CheckConstraint(
            "state IN ('DRAFT', 'PLANNING', 'AWAITING_APPROVAL', 'APPROVED', 'PURCHASING', "
            "'PARTIALLY_FULFILLED', 'FULFILLED', 'AT_RISK', 'CANCELLED', 'FAILED')",
            name=op.f("ck_shopping_missions_state"),
        ),
    )
    op.create_index("ix_shopping_missions_owner_id", "shopping_missions", ["owner_id"])
    op.create_table(
        "mission_bundle_versions",
        *identity(),
        reference("mission_id", "shopping_missions.id"),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("generation", sa.Uuid(), nullable=False),
        sa.Column("reason", sa.String(300), nullable=False),
        sa.Column("solver_status", sa.String(20), nullable=False),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.UniqueConstraint("mission_id", "number"),
    )
    op.create_index(
        "ix_mission_bundle_versions_mission_id",
        "mission_bundle_versions",
        ["mission_id"],
    )
    op.create_table(
        "mission_events",
        *identity(),
        reference("mission_id", "shopping_missions.id"),
        sa.Column("kind", sa.String(48), nullable=False),
        sa.Column("dedupe_key", sa.String(180)),
        sa.Column("sequence", sa.Integer(), nullable=False),
        sa.Column("details", JSONB(), nullable=False),
        sa.UniqueConstraint("mission_id", "dedupe_key"),
        sa.UniqueConstraint("mission_id", "sequence", name="uq_mission_event_sequence"),
    )
    op.create_index("ix_mission_events_mission_id", "mission_events", ["mission_id"])
    op.create_table(
        "mission_purchases",
        *identity(),
        reference("mission_id", "shopping_missions.id"),
        reference("checkout_id", "checkouts.id", unique=True),
        sa.Column("idempotency_key", sa.Uuid(), nullable=False),
        sa.Column("bundle_version", sa.Integer(), nullable=False),
        sa.UniqueConstraint("mission_id", "idempotency_key"),
    )
    op.create_index(
        "ix_mission_purchases_mission_id", "mission_purchases", ["mission_id"]
    )


def downgrade():
    for table in (
        "mission_purchases",
        "mission_events",
        "mission_bundle_versions",
        "shopping_missions",
    ):
        op.drop_table(table)
