# Phase 4 intelligence architecture

The intelligence module shares the FastAPI process and canonical PostgreSQL
catalogue. It owns decoding, text preparation, model adapters, index
maintenance, vector retrieval, ranking and benchmark logic. HTTP handlers
orchestrate these services and retain identity authorization.

```mermaid
flowchart LR
    UI[Discovery page] --> API[Versioned intelligence API]
    API --> Q[Validated query and hard filters]
    Q --> E[OpenCLIP text and image encoder]
    Q --> D[SSDLite scene detector]
    E --> R[Exact pgvector retrieval]
    D --> Q
    R --> F[Filter and rank eligible canonical products]
    F --> Offers[Existing seller offers and product pages]
    Worker[Periodic catalogue index job] --> E
    Worker --> R
```

## Models

Default OpenCLIP configuration uses OpenAI ViT-B/32 with QuickGELU,
512-dimensional normalized vectors, evaluation transforms, float32 CPU
inference with four threads and optional configured CUDA device for a
compatible host installation. The actual checkpoint SHA-256, model name,
pretrained tag, OpenCLIP package version and preprocessing version make up
the stored model identity. The OpenAI reference code is MIT licensed and the
model card documents research use and evaluation limitations.
[License](https://github.com/openai/CLIP/blob/main/LICENSE) ·
[Model card](https://github.com/openai/CLIP/blob/main/model-card.md)

The scene adapter evaluates Torchvision SSDLite320 MobileNetV3 Large
COCO_V1. It was chosen for CPU efficiency and the available COCO classes
instead of assuming a YOLO checkpoint recognizes e-commerce categories.
It maps chair, couch, bed, dining table, tv, mouse and keyboard to relevant
catalogue categories. A TV prediction is a candidate monitor category and
requires user confirmation. It has no supported GPU, CPU, rug or wardrobe
class. Bounding boxes use normalized coordinates and support manual
correction. Colour is a coarse quantized crop estimate, including possible
background pixels. Dimensions and material cannot be inferred reliably.
[Torchvision detector](https://docs.pytorch.org/vision/main/models/generated/torchvision.models.detection.ssdlite320_mobilenet_v3_large.html)

The model stack is optional. The default Docker stack retains lightweight
keyword search. The intelligence Compose overlay installs CPU PyTorch,
Torchvision and OpenCLIP, mounting a repository-local ignored model cache.
A single periodic thread processes approved catalogue records in batches.
It runs at startup and every minute, can be prompted by the administrator
route, and retries failed rows on the next pass. The maintenance CLI offers
explicit indexing. At this catalogue size, a separate broker and worker
would duplicate expensive model memory. A product row lock serializes
concurrent index or edit operations; each eight-product batch commits
separately. Metadata and image edits invalidate current rows and require
catalogue approval before indexing. Existing compatible hashes are reused.

## Search and ranking

The shared catalogue statement first enforces approved products, active
stocked INR offers, domain, category, explicit price and attribute filters.
Dimension minimums use recorded structured dimensions. Exact cosine search
in PostgreSQL groups multiple images per product by maximum similarity.
Text search blends semantic cosine and token-set overlap at 80/20.
Composed search defaults to weighted image cosine and text-to-image cosine,
with configurable image weight. An optional normalized embedding-level
fusion is provided for comparison. Image-only and composed searches require
a valid indexed image. No visual search matches placeholder records.
Responses report raw cosine values, token overlap and satisfied constraints.
These numbers are not calibrated probabilities.

At 208 products, exact scans provide deterministic complete candidates.
Introduce HNSW or IVFFlat only after a larger measured catalogue makes
latency or database CPU significant. Comparative refinements are soft;
provide explicit price and dimension constraints.

## Security and privacy

Uploads accept JPEG, PNG and WebP after decoding, reject animation, cap
bytes and pixels, normalize EXIF orientation and discard metadata on seller
photo storage. Catalogued uploads are stored as managed binary images with
seller authorization and admin review. Remote HTTPS image URLs continue
to display conventionally; the intelligence server never downloads them.
Only mapped local synthetic assets or managed decoded product photos are
eligible. This avoids unsafe URL fetches and placeholder contamination.
The API ignores upload filenames, checks request size before multipart
parsing and limits concurrent inference attempts. Reference imagery is
decoded in temporary memory and discarded after the request. Managed seller
catalogue photos are persistent until removed. Model failures yield 503;
conventional search and checkout operate independently.

## API

All versioned paths use the existing `/api/v1` prefix and CSRF header/origin
rules. Text POST accepts `query`, `method`, category/domain, min/max price,
attributes, minimum dimensions, page/size and sort. Image POST accepts
multipart `image` and a JSON string `filters` containing the same fields,
optional query, image weight, fusion and normalized crop. Scene POST accepts
multipart `image` and returns detected objects. Use the detected crop in
an image request for per-object retrieval.

| Path | Method | Purpose |
| --- | --- | --- |
| /intelligence/status | GET | Model state and embedding counts |
| /intelligence/text | POST | Semantic or hybrid text search |
| /intelligence/image | POST | Visual and composed retrieval |
| /intelligence/scene | POST | Object detections and crop data |
| /admin/intelligence/reindex | POST | Request an immediate index pass |
| /seller/products/{id}/description | PUT | Edit seller-owned metadata, invalidate old vectors |
| /seller/products/{id}/upload-image | POST | Managed reviewed product photo |
| /seller/products/{id}/images/{image_id} | DELETE | Delete seller-owned managed photo |
| /catalog/images/{image_id} | GET | Approved photo or pending admin review |

## Reproduction

```powershell
docker compose -f compose.yaml -f compose.intelligence.yaml up --build -d --wait
docker compose exec -T backend python -m nexora.intelligence.cli audit
docker compose exec -T backend python -m nexora.intelligence.cli index
docker compose exec -T backend python -m nexora.intelligence.benchmark --dataset-only
docker compose exec -T backend python -m nexora.intelligence.benchmark
```

The benchmark records category-level relevance for all nineteen product
types, independent held-out workspace image crops, a scene detection case
and price-constrained queries. The first natural-language phrasing per
category is reserved for tuning. See the evaluation output and progress
record for the actual observed measurements.
