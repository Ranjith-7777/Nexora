# Nexora relational database

Phase 2 migrated the original 20 tables below. Phase 3 adds the buyer-scoped
checkout record, submission ownership and review on products, delivery
estimates, and synthetic provenance. See the
[catalogue model](catalogue-model.md) and [inventory transactions](inventory-transactions.md).

```mermaid
erDiagram
    ROLES ||..o{ USERS : assigns
    USERS ||..o{ USER_ADDRESSES : owns
    USERS ||..o{ AUTH_SESSIONS : authenticates
    USERS ||..o| SELLER_PROFILES : applies
    USERS o|..o{ SELLER_PROFILES : approves
    USERS o|..o{ AUDIT_LOGS : acts
    CATEGORIES o|..o{ CATEGORIES : contains
    CATEGORIES ||..o{ PRODUCTS : classifies
    PRODUCTS ||..o{ PRODUCT_VARIANTS : defines
    PRODUCTS ||..o{ PRODUCT_ATTRIBUTES : describes
    PRODUCTS ||..o{ PRODUCT_IMAGES : depicts
    PRODUCT_VARIANTS ||..o{ SELLER_LISTINGS : offered_as
    SELLER_PROFILES ||..o{ SELLER_LISTINGS : publishes
    SELLER_LISTINGS ||--o| INVENTORY : stocks
    INVENTORY ||..o{ INVENTORY_RESERVATIONS : holds
    USERS ||..o{ INVENTORY_RESERVATIONS : requests
    USERS ||..o| CARTS : maintains
    CARTS ||..o{ CART_ITEMS : contains
    SELLER_LISTINGS ||..o{ CART_ITEMS : selected
    USERS ||..o{ ORDERS : places
    USERS ||..o{ CHECKOUTS : attempts
    CHECKOUTS o|..o{ ORDERS : groups
    SELLER_PROFILES ||..o{ ORDERS : fulfills
    ORDERS ||..o{ ORDER_ITEMS : snapshots
    SELLER_LISTINGS ||..o{ ORDER_ITEMS : sourced_from
    ORDERS ||..o{ PAYMENTS : records
    ORDERS ||..o{ SHIPMENTS : tracks

    ROLES {
        varchar name PK
    }
    USERS {
        uuid id PK
        varchar email UK
        text password_hash
        varchar role_name FK
    }
    USER_ADDRESSES {
        uuid id PK
        uuid user_id FK
        varchar country_code
    }
    AUTH_SESSIONS {
        uuid id PK
        uuid user_id FK
        varchar access_hash UK
        varchar refresh_hash UK
        timestamptz access_expires_at
        timestamptz expires_at
        timestamptz revoked_at
    }
    SELLER_PROFILES {
        uuid id PK
        uuid user_id FK, UK
        varchar status
        uuid approved_by FK
    }
    AUDIT_LOGS {
        uuid id PK
        uuid actor_id FK
        varchar action
        uuid subject_id
        jsonb details
    }
    CATEGORIES {
        uuid id PK
        uuid parent_id FK
        varchar slug UK
    }
    PRODUCTS {
        uuid id PK
        uuid category_id FK
        varchar slug UK
    }
    PRODUCTS ||..o{ PRODUCT_EMBEDDINGS : indexes
    PRODUCT_EMBEDDINGS {
        uuid id PK
        uuid product_id FK
        varchar identity
        varchar source_key
        varchar modality
        varchar source_hash
        vector vector
        varchar status
        timestamptz generated_at
    }
    PRODUCT_VARIANTS {
        uuid id PK
        uuid product_id FK
        varchar sku UK
        jsonb options
    }
    PRODUCT_ATTRIBUTES {
        uuid id PK
        uuid product_id FK
        varchar name
        text value
    }
    PRODUCT_IMAGES {
        uuid id PK
        uuid product_id FK
        text url
        int position
    }
    SELLER_LISTINGS {
        uuid id PK
        uuid seller_id FK
        uuid variant_id FK
        numeric unit_price
        varchar currency
    }
    INVENTORY {
        uuid listing_id PK, FK
        int on_hand
    }
    INVENTORY_RESERVATIONS {
        uuid id PK
        uuid listing_id FK
        uuid user_id FK
        int quantity
        timestamptz expires_at
    }
    CARTS {
        uuid id PK
        uuid user_id FK, UK
    }
    CART_ITEMS {
        uuid id PK
        uuid cart_id FK
        uuid listing_id FK
        int quantity
    }
    ORDERS {
        uuid id PK
        uuid buyer_id FK
        uuid seller_id FK
        varchar currency
        jsonb shipping_address
        uuid checkout_id FK
    }
    CHECKOUTS {
        uuid id PK
        uuid buyer_id FK
        uuid idempotency_key
        varchar request_hash
        varchar status
    }
    ORDER_ITEMS {
        uuid id PK
        uuid order_id FK
        uuid listing_id FK
        uuid seller_id FK
        int quantity
        numeric unit_price
        varchar currency FK
    }
    PAYMENTS {
        uuid id PK
        uuid order_id FK
        varchar reference UK
        numeric amount
        varchar currency FK
    }
    SHIPMENTS {
        uuid id PK
        uuid order_id FK
        varchar carrier
        varchar tracking_number
    }
```

## Keys, amounts, and history

- PostgreSQL generates UUIDs for entity IDs. Roles use stable string keys and
  inventory uses the listing ID as its one-to-one key. Database timestamps use
  `timestamptz` and application database connections use UTC.
- Product variants are shared catalog SKUs. A seller listing associates one
  seller with one variant and sets its own price and currency. Variant and
  seller lookups have indexes. Product attributes, image positions, cart lines,
  and shipment tracking references have parent-scoped unique constraints.
- Money uses PostgreSQL `NUMERIC(14,2)` and Python `Decimal`. Checks reject
  negative or NaN amounts, nonpositive line and reservation quantities, and
  negative stock. Currency columns use uppercase three-letter codes. Validate
  supported currencies and their minor units before checkout API exposure.
- An order belongs to one seller. Order items copy the price, currency, SKU,
  and product name, and the order copies its shipping address. Updating a
  listing or a buyer address leaves these snapshots intact. Composite foreign
  keys enforce that order items reference the order's seller and currency,
  that listings belong to that seller, and that payments use the order's
  currency. Historical rows retain their referenced catalog records.
- Foreign keys and owner indexes support scoped queries. Audit events retain a
  nullable actor and a polymorphic subject ID, so history can outlive users
  and sessions. Audit entries contain identifiers and actions. Credential
  fields and private address data stay out of audit details.
- The stock reservation check is row-local. A later service must lock the
  inventory row or use a conditional update before allocating stock. The
  category constraint prevents a direct self-parent. Enforce longer cycle
  prevention when category editing arrives.

## Persistence

Alembic owns schema changes. Revision `0001` seeds the three roles and
`0002` adds marketplace state. Revision `0003` adds pgvector embeddings and
managed catalogue photos. Revision `0004` adds catalogue relationships,
owned items and private configurations. The configuration membership table
uses composite foreign keys to require the same owner on both sides.
Revision `0005` adds shopping missions, immutable plan versions, sequenced
mission events, and checkout links. The history projection reads these
existing records without adding a schema revision.
Revision `0006` adds the twin queue and immutable observations, and revision
`0007` adds versioned recovery proposals and explicit application records.
Compose waits for healthy PostgreSQL, runs the revisions in
its `migrate` job, then starts the API. SQLAlchemy uses a pre-ping connection
pool. A request gets one transaction, commits before the HTTP response is
sent, and rolls back on an error.

Run integration tests using a disposable `nexora_test` PostgreSQL container.
Each test creates a uniquely named schema and points its connection pool at
that schema. The suite exercises upgrade, schema comparison, downgrade and
re-upgrade there. Use a forward revision for changes to an existing
environment. The base downgrade removes the Phase 2 tables and their data.

## Future migrations

| Extension | Planned ownership and keys |
| --- | --- |
| Shopping contracts | Versioned policy attached to a mission and buyer approval record. Keep spending authority and expiry explicit. |
| Digital twin events | Append-only mission/event sequence with deduplication and a versioned projection, scoped to a buyer. |
| Transaction recovery | Durable vendor-specific recovery steps and compensation attempts alongside the checkout aggregate and a transactional outbox. |

Use the future migration that owns each workflow to introduce its write tables,
indexes, and retention policy.
