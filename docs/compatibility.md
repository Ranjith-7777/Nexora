# Compatibility and personal ownership

Phase 5 stores catalogue relationships at the canonical product level.
PostgreSQL owns the records and uniqueness constraints. NetworkX builds the
public neighbourhood and follows reverse required dependency paths for impact
reports. Dependencies, required and optional accessories, and replacements are
directed. Compatibility, incompatibility, alternatives and aesthetic
complements are symmetric. A required relationship names the exact product
that satisfies it. An alternative or replacement edge can explain a candidate
and the configuration still needs to pass its full validation.

## API

All paths below are under `/api/v1/compatibility`.

| Method and path | Behavior |
| --- | --- |
| `GET /products/{id}/graph?depth=2` | Public graph neighbourhood for approved products. Depth is 1–4 and traversal is capped at 150 nodes. |
| `PUT /relationships`, `DELETE /relationships/{id}` | Administrator maintenance with audit events. A relationship carries source, target, kind and human-readable evidence. |
| `GET/POST /owned`, `PUT/DELETE /owned/{id}` | Customer-owned manual items and snapshots of approved catalogue items. Customers can edit their copied specifications. Removing an item removes its saved memberships. |
| `GET/PUT/DELETE /owned/{id}/photo` | Private JPEG response from validated and re-encoded uploads. Owner-only access and private, no-store caching. |
| `GET/POST /configurations`, `PUT/DELETE /configurations/{id}` | Customer-owned PC and room configurations containing up to 30 owned items. |
| `GET /configurations/{id}/report` | Explicit compatibility status, rule evidence, missing details, soft preferences and reusable items with passing evidence. |
| `POST /configurations/{id}/impact` | Preview removal, attribute changes or catalogue replacement without editing the configuration. Returns affected relationships, items to revalidate, introduced conflicts and passing stocked replacement candidates. |
| `POST /harmony` | Compare two owned or approved catalogue furnishings with component-level scores and available model evidence. |

Write endpoints use the marketplace's same-origin browser controls. Private
queries also scope by customer ID, including requests by administrators.
Configuration membership has composite database foreign keys to both
private tables, preventing associations across buyers.

## PC specification conventions

Use the board's published support list corresponding to the installed BIOS for
`supported_cpu_models`; identify CPUs by their exact `model_name`. Supply
comma-separated lists for supported model names, cabinet board form factors
and cooler sockets. RAM capacity applies to the kit and `modules` records its
stick count. Use counted interface labels such as `nvme:2, sata:4` for the
board's currently usable ports after accounting for shared or occupied lanes.

Use explicitly matching connector names, for example
`atx24:1, eps8:1, pcie8:2`. Assign connector requirements to the component
whose declared requirement is being counted, once per physical connector,
and use `none:0` for components with no direct PSU connector. The PSU capacity
rule applies 20% headroom to declared internal draws. An unknown or malformed
specification returns an unknown result unless another rule establishes a
conflict. The solver does not verify transient load or hardware aspects
outside the implemented rules. Demo PC listings intentionally leave some of
these manufacturer-specific fields empty.

## Room specification conventions

Enter centimetres, with the origin at one room corner. An item's x/y
coordinates are its near-corner position and z is its base height. For fit
and overlap the rule uses axis-aligned rectangular envelopes, with optional
90-degree rotation and clearance extending in the positive directions.
Include a rug under another item as a separate footprint. Door swings,
irregular obstacles and detailed traffic flow are outside this fit model.
Requirements can name mandatory categories, exact attributes or functional
category dependencies. Preferences display separately until explicitly
entered as hard requirements.

## Harmony and recommendations

Harmony normalizes the weighted scores of available features and displays
evidence coverage. It considers palette (30%), material (15%), texture (10%),
style (25%), curated complementary relationships (10%), and image cosine
(10%). Structured features use declared attributes, a small colour vocabulary
and simple equality for style, material and texture. Text cosine is shown
separately as supporting similarity evidence. Mean pairwise image cosine
captures resemblance within the active embedding model. Product photo coverage
is limited and private ownership photos are kept out of the catalogue vector
index. Available features can be sparse and scores express a heuristic
preference, with no role in hard compatibility.

Replacements use currently stocked approved INR offers and the same evaluator
as the configuration report. The endpoint checks up to 100 lower-priced
catalogue matches in the affected category and returns up to 12 passing
candidates, giving priority to an explicit alternative or replacement edge.
Results describe a read-time snapshot. The cart independently checks offers.
