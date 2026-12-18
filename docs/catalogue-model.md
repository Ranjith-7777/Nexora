# Marketplace catalogue data model

`categories → products → product_variants` holds shared catalogue data.
`seller_listings` associates an approved seller with one variant. A single
variant can have any number of independently priced offers, each with its
own inventory, on/off state, and 1–60-day delivery estimate. INR is the
active Phase 3 selling currency.

A product stores its submitting seller, review state, and synthetic flag.
Products are visible to customers after approval. A submitting seller
controls their own product image URLs and image order. Other sellers can
reference approved variants and edit only their own listings. An admin
reviews the shared canonical record and can remove it from public browsing
by archiving it. Orders keep product name, SKU, unit price, and address
snapshots for historical accuracy.

Category definitions live in
[`specifications.py`](../backend/nexora/catalog/specifications.py).
The API exposes the domain and field definitions for all 19 category groups.
Submissions must supply exactly those fields. Positive numeric values are
normalized to decimal text with up to three fractional places. Measurement
units appear in field names. Text values are trimmed and bounded. Attributes
remain filterable canonical key/value rows. The PC schema records facts
such as sockets, memory, dimensions, and rated power for later compatibility
work. Furnishings use dimension, material, colour, style, texture, and
category-specific facts.

Run `seed-marketplace` in development to insert 100 PC products, 108 home
products, 5 synthetic sellers, and 312 offers. Synthetic sellers are approved
fixtures with randomly generated inaccessible credentials. The seeder avoids
rewriting existing stock or offer prices on rerun. Its products explicitly
declare synthetic provenance. The ash chair and dual-fan graphics card use
original generated illustrative photos. Other demo products display a
photo-unavailable placeholder. The original generated home-office cover is
editorial imagery for the marketplace.
