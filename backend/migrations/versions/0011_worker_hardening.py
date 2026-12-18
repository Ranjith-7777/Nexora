"""Scope twin triggers to affected missions, index processed jobs, and queue reindex signals."""

import sqlalchemy as sa
from alembic import op

revision = "0011"
down_revision = "0010"
branch_labels = None
depends_on = None

NEW_TRIGGERS = {
    "mission_events": "mission",
    "seller_listings": "listing",
    "inventory": "inventory",
    "inventory_reservations": "reservation",
    "products": "product",
    "product_attributes": "product_attr",
    "product_relationships": "relationship",
    "seller_profiles": "seller",
    "owned_products": "owner",
    "compatibility_configurations": "owner",
    "compatibility_configuration_items": "owner",
}

OLD_TRIGGERS = {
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
    op.create_index(
        "ix_twin_jobs_status_processed_at", "twin_jobs", ["status", "processed_at"]
    )
    op.create_table(
        "intelligence_index_requests",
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
        sa.Column("status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("processed_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint(
            "status IN ('pending', 'processed')",
            name=op.f("ck_intelligence_index_requests_status"),
        ),
    )
    op.create_index(
        "uq_intelligence_index_requests_pending",
        "intelligence_index_requests",
        ["status"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )

    op.execute("""
        CREATE OR REPLACE FUNCTION nexora_enqueue_twin() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE
            row_data jsonb;
            source text;
            event_key text;
            v_cat text;
            v_pid uuid;
            v_lid uuid;
            v_cat2 text;
            v_pid2 uuid;
            v_seller uuid;
        BEGIN
            IF TG_OP = 'UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN
                RETURN NEW;
            END IF;
            IF TG_OP = 'DELETE' THEN
                row_data := to_jsonb(OLD);
            ELSE
                row_data := to_jsonb(NEW);
            END IF;
            source := TG_TABLE_NAME || '.' || lower(TG_OP);
            event_key := gen_random_uuid()::text;

            IF TG_ARGV[0] = 'mission' THEN
                INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                VALUES (
                    (row_data->>'mission_id')::uuid,
                    'mission:' || (row_data->>'id'),
                    row_data->>'kind'
                )
                ON CONFLICT DO NOTHING;
            ELSIF TG_ARGV[0] = 'owner' THEN
                INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                SELECT id, event_key, source
                FROM shopping_missions
                WHERE state NOT IN ('CANCELLED', 'FULFILLED')
                  AND owner_id = (row_data->>'owner_id')::uuid;
            ELSIF TG_ARGV[0] = 'listing' THEN
                v_lid := (row_data->>'id')::uuid;
                SELECT c.slug, p.id INTO v_cat, v_pid
                FROM product_variants pv
                JOIN products p ON p.id = pv.product_id
                JOIN categories c ON c.id = p.category_id
                WHERE pv.id = (row_data->>'variant_id')::uuid;

                IF v_cat IS NOT NULL THEN
                    INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                    SELECT m.id, event_key, source
                    FROM shopping_missions m
                    WHERE m.state NOT IN ('CANCELLED', 'FULFILLED')
                      AND (
                        EXISTS (
                          SELECT 1
                          FROM jsonb_array_elements(COALESCE(m.requirements->'slots', '[]'::jsonb)) s
                          WHERE s->>'category' = v_cat
                             OR s->>'product_id' = v_pid::text
                             OR s->>'listing_id' = v_lid::text
                        )
                        OR (
                          m.requirements->>'configuration_id' IS NOT NULL
                          AND EXISTS (
                            SELECT 1
                            FROM compatibility_configuration_items cci
                            JOIN owned_products op ON op.id = cci.owned_product_id
                            WHERE cci.configuration_id = (m.requirements->>'configuration_id')::uuid
                              AND (op.category = v_cat OR op.product_id = v_pid)
                          )
                        )
                      );
                END IF;
            ELSIF TG_ARGV[0] IN ('inventory', 'reservation') THEN
                v_lid := (row_data->>'listing_id')::uuid;
                SELECT c.slug, p.id INTO v_cat, v_pid
                FROM seller_listings sl
                JOIN product_variants pv ON pv.id = sl.variant_id
                JOIN products p ON p.id = pv.product_id
                JOIN categories c ON c.id = p.category_id
                WHERE sl.id = v_lid;

                INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                SELECT m.id, event_key, source
                FROM shopping_missions m
                WHERE m.state NOT IN ('CANCELLED', 'FULFILLED')
                  AND (
                    (TG_ARGV[0] = 'reservation' AND m.owner_id = (row_data->>'user_id')::uuid)
                    OR (
                      v_cat IS NOT NULL AND (
                        EXISTS (
                          SELECT 1
                          FROM jsonb_array_elements(COALESCE(m.requirements->'slots', '[]'::jsonb)) s
                          WHERE s->>'category' = v_cat
                             OR s->>'product_id' = v_pid::text
                             OR s->>'listing_id' = v_lid::text
                        )
                        OR (
                          m.requirements->>'configuration_id' IS NOT NULL
                          AND EXISTS (
                            SELECT 1
                            FROM compatibility_configuration_items cci
                            JOIN owned_products op ON op.id = cci.owned_product_id
                            WHERE cci.configuration_id = (m.requirements->>'configuration_id')::uuid
                              AND (op.category = v_cat OR op.product_id = v_pid)
                          )
                        )
                      )
                    )
                  );
            ELSIF TG_ARGV[0] IN ('product', 'product_attr') THEN
                IF TG_ARGV[0] = 'product' THEN
                    v_pid := (row_data->>'id')::uuid;
                    SELECT c.slug INTO v_cat
                    FROM categories c
                    WHERE c.id = (row_data->>'category_id')::uuid;
                ELSE
                    v_pid := (row_data->>'product_id')::uuid;
                    SELECT c.slug INTO v_cat
                    FROM products p
                    JOIN categories c ON c.id = p.category_id
                    WHERE p.id = v_pid;
                END IF;

                IF v_cat IS NOT NULL THEN
                    INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                    SELECT m.id, event_key, source
                    FROM shopping_missions m
                    WHERE m.state NOT IN ('CANCELLED', 'FULFILLED')
                      AND (
                        EXISTS (
                          SELECT 1
                          FROM jsonb_array_elements(COALESCE(m.requirements->'slots', '[]'::jsonb)) s
                          WHERE s->>'category' = v_cat OR s->>'product_id' = v_pid::text
                        )
                        OR (
                          m.requirements->>'configuration_id' IS NOT NULL
                          AND EXISTS (
                            SELECT 1
                            FROM compatibility_configuration_items cci
                            JOIN owned_products op ON op.id = cci.owned_product_id
                            WHERE cci.configuration_id = (m.requirements->>'configuration_id')::uuid
                              AND (op.category = v_cat OR op.product_id = v_pid)
                          )
                        )
                      );
                END IF;
            ELSIF TG_ARGV[0] = 'relationship' THEN
                v_pid := (row_data->>'source_id')::uuid;
                v_pid2 := (row_data->>'target_id')::uuid;
                SELECT c.slug INTO v_cat FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = v_pid;
                SELECT c.slug INTO v_cat2 FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = v_pid2;

                INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                SELECT m.id, event_key, source
                FROM shopping_missions m
                WHERE m.state NOT IN ('CANCELLED', 'FULFILLED')
                  AND (
                    EXISTS (
                      SELECT 1
                      FROM jsonb_array_elements(COALESCE(m.requirements->'slots', '[]'::jsonb)) s
                      WHERE (v_cat IS NOT NULL AND s->>'category' = v_cat)
                         OR (v_cat2 IS NOT NULL AND s->>'category' = v_cat2)
                         OR s->>'product_id' = v_pid::text
                         OR s->>'product_id' = v_pid2::text
                    )
                    OR (
                      m.requirements->>'configuration_id' IS NOT NULL
                      AND EXISTS (
                        SELECT 1
                        FROM compatibility_configuration_items cci
                        JOIN owned_products op ON op.id = cci.owned_product_id
                        WHERE cci.configuration_id = (m.requirements->>'configuration_id')::uuid
                          AND (
                            op.product_id IN (v_pid, v_pid2)
                            OR (v_cat IS NOT NULL AND op.category = v_cat)
                            OR (v_cat2 IS NOT NULL AND op.category = v_cat2)
                          )
                      )
                    )
                  );
            ELSIF TG_ARGV[0] = 'seller' THEN
                v_seller := (row_data->>'id')::uuid;
                INSERT INTO twin_jobs(mission_id, source_key, source_kind)
                SELECT m.id, event_key, source
                FROM shopping_missions m
                WHERE m.state NOT IN ('CANCELLED', 'FULFILLED')
                  AND (
                    COALESCE(m.requirements->'allowed_seller_ids', '[]'::jsonb) @> to_jsonb(ARRAY[v_seller::text])
                    OR EXISTS (
                      SELECT 1
                      FROM seller_listings sl
                      JOIN product_variants pv ON pv.id = sl.variant_id
                      JOIN products p ON p.id = pv.product_id
                      JOIN categories c ON c.id = p.category_id
                      WHERE sl.seller_id = v_seller
                        AND EXISTS (
                          SELECT 1
                          FROM jsonb_array_elements(COALESCE(m.requirements->'slots', '[]'::jsonb)) s
                          WHERE s->>'category' = c.slug OR s->>'product_id' = p.id::text OR s->>'listing_id' = sl.id::text
                        )
                    )
                    OR EXISTS (
                      SELECT 1
                      FROM orders o
                      JOIN mission_purchases mp ON mp.checkout_id = o.checkout_id
                      WHERE mp.mission_id = m.id AND o.seller_id = v_seller
                    )
                  );
            END IF;
            RETURN NULL;
        END $$;
    """)
    for table, scope in NEW_TRIGGERS.items():
        op.execute(f"DROP TRIGGER twin_notify ON {table}")
        op.execute(
            f"CREATE TRIGGER twin_notify AFTER INSERT OR UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE FUNCTION nexora_enqueue_twin('{scope}')"
        )


def downgrade():
    op.execute("""
        CREATE OR REPLACE FUNCTION nexora_enqueue_twin() RETURNS trigger LANGUAGE plpgsql AS $$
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
    for table, scope in OLD_TRIGGERS.items():
        op.execute(f"DROP TRIGGER twin_notify ON {table}")
        op.execute(
            f"CREATE TRIGGER twin_notify AFTER INSERT OR UPDATE OR DELETE ON {table} FOR EACH ROW EXECUTE FUNCTION nexora_enqueue_twin('{scope}')"
        )
    op.drop_table("intelligence_index_requests")
    op.drop_index("ix_twin_jobs_status_processed_at", table_name="twin_jobs")
