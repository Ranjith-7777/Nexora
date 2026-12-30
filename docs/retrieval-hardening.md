# Retrieval hardening and expanded visual evaluation

The original labelled catalogue cohort produced 48.1% Precision@5 for weighted
hybrid text retrieval. Of its 57 natural-language queries, 33 missed at rank
one and 16 had no relevant result in the first five. Repeated misses clustered
around motherboards, computer cabinets, chairs, wardrobes and shelves. The
legacy keyword search attempted to match the entire natural-language phrase.
For hybrid search, one overlap score treated shared words in generic synthetic
descriptions much like category-specific product terms. Ten constrained
queries returned no items, consistent with sparse eligible stock under their
price or attribute restrictions.

The new ranking adds PostgreSQL English full-text evidence, a soft signal for
recognized product names and synonyms, and exact structured attribute boosts.
It keeps dense OpenCLIP evidence, preserves the older methods for comparison,
and never promotes ineligible inventory. Explicit category, availability,
price, dimensions and exact attribute filters are applied before either
retrieval signal can rank a candidate. Attribute recognition is deliberately
limited to supported vocabulary and suppresses the boost when the request
contains an explicit exclusion. Image and composed search preserve their
image-vector and text-vector comparisons, with optional additional soft
signals for combined search.

## Catalogue images

Every demo product has its own picture. `frontend/tools/studio.ts` builds the
product from the same procedural 3D model the home page uses
(`frontend/src/three/models.ts`) and photographs it on a plain stage, so
cabinet doors, sofa seats, table shape, card length, colour and material come
from that SKU's structured data. Two products also keep their earlier photo,
which gives 210 images for 208 products. The pictures are labelled as
illustrations and do not claim to show real merchandise.

The measurements below were taken with the previous set of 55 flatter
illustrations. They have not been repeated with the new pictures.

Generate the assets with `frontend/tools/render-demo.mjs` (its header has the
command; `REFERENCE=1` makes the separate query views); seed and index
using the process in [the intelligence guide](intelligence.md). Ingestion uses
an explicit SKU-to-path mapping with safe decoding, normalized pixel hashes
and per-product deduplication. Re-seeding the same catalogue leaves existing
rows in place. An updated local image changes its content hash and only the
changed image vector is refreshed. Reference renders are stored separately
and excluded from the index.

## Before and after

The original labelled text cohort is retained. The refreshed old and new
methods were also tested against the same current data. Independently authored
functional paraphrases were reported separately. Visual development views
use a different SKU split from the held-out views. Each held-out visual query
uses a separately generated angle and lighting for the same underlying
synthetic SKU. The original-coverage comparison restricts eligible image
vectors to the two old assets while keeping the new query labels.

| Cohort and method | Queries | Precision@5 | Recall@5 | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Historical natural-language hybrid | 57 | .4807 | .2374 | 44.29 | 139.35 |
| Current natural-language cohort, prior hybrid | 57 | .4737 | .2341 | 51.32 | 143.87 |
| Current natural-language cohort, adaptive | 57 | .9474 | .4553 | 53.75 | 134.74 |
| Independent functional paraphrases, prior hybrid | 19 | .2316 | .1195 | 64.41 | 173.26 |
| Independent functional paraphrases, adaptive | 19 | .2421 | .1243 | 68.64 | 178.04 |
| Constrained queries, prior hybrid | 23 | .4261 | .4900 | 33.74 | 47.59 |
| Constrained queries, adaptive | 23 | .4261 | .4900 | 31.18 | 55.57 |
| Held-out image, original coverage | 18 | .0000 | .0000 | 61.45 | 172.27 |
| Held-out image, expanded coverage | 18 | .2000 | 1.0000 | 62.90 | 137.41 |
| Held-out composed, original coverage | 18 | .0000 | .0000 | 91.41 | 217.94 |
| Held-out composed, adaptive on expanded coverage | 18 | .2000 | 1.0000 | 93.96 | 221.39 |

Measured hard-filter violations were zero throughout. Precision@5 has a
ceiling of 0.20 on the held-out visual cohort because exactly one canonical
SKU is labelled relevant for each query. Recall@5 of 1.00 on those synthetic
views does not establish photographic or style generalization. The 85%
proposed Precision@5 target was exceeded on the established category-term
cohort and remains unmet on the independent paraphrases. The benchmark labels
do not establish shopper preferences or exact product relevance outside the
visual SKU cases.

See the [expanded raw results](benchmark-results-expanded.json) and
[embedding generation metrics](embedding-generation-expanded.json).
