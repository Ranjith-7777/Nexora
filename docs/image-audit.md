# Stage 4.2 image and metadata audit

The initial live catalogue audit retrieved all 208 approved records over
five pages and validated each against the category specification.

| Check | Observed |
| --- | ---: |
| PC / furnishing records | 100 / 108 |
| Missing descriptions | 0 |
| Invalid category attribute sets | 0 |
| Products without images | 206 |
| Local synthetic images | 2 |
| Placeholder image records | 0 |
| Invalid local files | 0 |

The two images are a single upholstered dining chair and a single dual-fan
graphics card. Both depict the intended category. They are original generated
illustrations for synthetic products. Their decoded pixel hashes differ.
The home-office hero depicts multiple objects and is editorial artwork, so
it is excluded from product embeddings. The 206 photo-unavailable UI states
are placeholders and have no image rows. External URLs are intentionally
unindexed until an owner supplies reviewed image bytes through the managed
upload flow. This prevents arbitrary server-side fetching.

Reproduce the full structured audit after migration with
`docker compose exec -T backend python -m nexora.intelligence.cli audit`.
The JSON lists affected products and classifies known images. Individual
non-synthetic product photos require seller provenance and human catalogue
review. Visual association, near-duplicates, and multiple unrelated objects
cannot be established by file validity alone.

The existing attributes carry model-relevant measurements and interfaces.
Synthetic model names and SKU identifiers are clearly labeled in the
catalogue. No real manufacturer is assigned to these fictional products.
The seed's generic descriptions and very limited photos constrain semantic
and visual evaluation.
