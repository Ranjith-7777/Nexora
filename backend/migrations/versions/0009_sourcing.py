"""Buyer requests, seller bids, accepted compositions and checkout attempts."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0009"
down_revision = "0008"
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


def fk(name, target, **kw):
    return sa.Column(
        name,
        sa.Uuid(),
        sa.ForeignKey(target),
        nullable=kw.get("nullable", False),
        unique=kw.get("unique", False),
    )


def upgrade():
    op.create_table(
        "sourcing_requests",
        *identity(),
        fk("mission_id", "shopping_missions.id"),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("title", sa.String(120), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("invitations", JSONB(), nullable=False),
        sa.Column("requirements", JSONB(), nullable=False),
        sa.Column("state", sa.String(12), nullable=False, server_default="open"),
        sa.CheckConstraint(
            "state IN ('open','accepted','closed')",
            name=op.f("ck_sourcing_requests_state"),
        ),
    )
    op.create_index(
        "ix_sourcing_requests_mission_id", "sourcing_requests", ["mission_id"]
    )
    op.create_table(
        "sourcing_bids",
        *identity(),
        fk("request_id", "sourcing_requests.id"),
        fk("seller_id", "seller_profiles.id"),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("lines", JSONB(), nullable=False),
        sa.Column("state", sa.String(12), nullable=False, server_default="open"),
        sa.CheckConstraint(
            "state IN ('open','withdrawn','accepted')",
            name=op.f("ck_sourcing_bids_state"),
        ),
    )
    op.create_index("ix_sourcing_bids_request_id", "sourcing_bids", ["request_id"])
    op.create_index("ix_sourcing_bids_seller_id", "sourcing_bids", ["seller_id"])
    op.create_table(
        "sourcing_compositions",
        *identity(),
        fk("request_id", "sourcing_requests.id"),
        sa.Column("state", sa.String(16), nullable=False, server_default="quoted"),
        sa.Column("snapshot", JSONB(), nullable=False),
        sa.Column("bundle_version", sa.Integer()),
        fk("checkout_id", "checkouts.id", nullable=True, unique=True),
        sa.CheckConstraint(
            "state IN ('quoted','accepted','purchasing','confirmed','partial','fulfilled','at_risk','compensated','failed')",
            name=op.f("ck_sourcing_compositions_state"),
        ),
    )
    op.create_index(
        "ix_sourcing_compositions_request_id", "sourcing_compositions", ["request_id"]
    )
    op.create_table(
        "sourcing_attempts",
        *identity(),
        fk("composition_id", "sourcing_compositions.id"),
        sa.Column("key", sa.Uuid(), nullable=False),
        sa.Column("request_hash", sa.String(64), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("details", JSONB(), nullable=False),
        sa.UniqueConstraint("composition_id", "key"),
    )
    op.create_index(
        "ix_sourcing_attempts_composition_id", "sourcing_attempts", ["composition_id"]
    )


def downgrade():
    for table in (
        "sourcing_attempts",
        "sourcing_compositions",
        "sourcing_bids",
        "sourcing_requests",
    ):
        op.drop_table(table)
