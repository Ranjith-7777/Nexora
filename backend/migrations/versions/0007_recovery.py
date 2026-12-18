"""Versioned disruption recovery and explicit approval."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007"
down_revision = "0006"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "recovery_proposals",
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
        sa.Column("basis", sa.String(64), nullable=False),
        sa.Column("twin_revision", sa.Integer(), nullable=False),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.Column("approved_alternative", sa.Integer()),
        sa.Column("applied_version", sa.Integer()),
        sa.Column("idempotency_key", sa.Uuid()),
        sa.Column("checkout_id", sa.Uuid(), sa.ForeignKey("checkouts.id"), unique=True),
        sa.UniqueConstraint("mission_id", "number"),
        sa.UniqueConstraint(
            "mission_id", "basis", name="uq_recovery_proposals_mission_basis"
        ),
        sa.CheckConstraint(
            "state IN ('proposed','unavailable','approved','rejected','applied','stale')",
            name=op.f("ck_recovery_proposals_state"),
        ),
    )
    op.create_index(
        "ix_recovery_proposals_mission_id", "recovery_proposals", ["mission_id"]
    )


def downgrade():
    op.drop_table("recovery_proposals")
