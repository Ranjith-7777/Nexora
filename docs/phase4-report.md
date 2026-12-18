# Phase 4 implementation report

This report records the verified scope and completion gate.

The original results below are preserved for comparison. The subsequent
[retrieval hardening report](retrieval-hardening.md) adds 53 synthetic
illustrations, a revised ranker, and independent text and visual cohorts.

## Acceptance audit

Phase 4 passed its functional gate. The proposed 85% Precision@5 quality target
was missed for natural-language retrieval.

| Capability | Status | Verification |
| --- | --- | --- |
| OpenCLIP | COMPLETE AND VERIFIED | The CPU runtime loaded the SHA-256-verified OpenAI QuickGELU checkpoint. |
| Image and text embeddings | COMPLETE AND VERIFIED | Pytest checked normalized 512-element vectors in both modalities with the real model. |
| pgvector | COMPLETE AND VERIFIED | Migration 0003 and Alembic drift check passed. Real retrieval queried persisted vectors in PostgreSQL. |
| Product indexing | COMPLETE AND VERIFIED | The live scan generated 208 text and 2 photo vectors and reused all 210 on the next scan. Edit tests verified that only the affected source regenerates. |
| Text semantic search | COMPLETE AND VERIFIED | The real-model backend and browser tests retrieved persisted catalogue products. |
| Image similarity | COMPLETE AND VERIFIED | The held-out workspace chair retrieved the indexed catalogue chair. |
| Image and text composition | COMPLETE AND VERIFIED | Both score and embedding fusion were evaluated. The browser exercised image and text together. |
| Metadata and attributes | COMPLETE AND VERIFIED | Tests and evaluated queries exercised category, price, dimension, and exact attributes with zero measured hard-filter violations. |
| Hybrid ranking | COMPLETE AND VERIFIED | Weighted hybrid and reciprocal rank fusion were evaluated separately against keyword and semantic retrieval. |
| Visual intent shopping | COMPLETE AND VERIFIED | The browser followed a visual result to the persisted product, added its listing, and reached simulated checkout. |
| Environment-aware discovery | COMPLETE AND VERIFIED | The real detector found a chair in the workspace scene and the crop retrieved a catalogue chair. This verifies the supported detection and filtering scope. |
| Upload handling | COMPLETE AND VERIFIED | Tested decoding, validation, path-safe storage, moderation and administrative authorization. Private search references are ephemeral. |
| Frontend integration | COMPLETE AND VERIFIED | Five Playwright tests passed against Compose with intelligence enabled, including the conventional marketplace regressions. |
| Evaluation and benchmarks | COMPLETE AND VERIFIED | The reproducible labelled suite ran against a disposable PostgreSQL database with the actual model. |

The Python suite passed 27 tests with the real model enabled. Ruff, ESLint,
Prettier, TypeScript and the production build passed. The intelligence Compose
overlay started five healthy services and its migration job exited successfully.

## Measured retrieval

The benchmark contains 121 records, with 19 reserved for tuning and 102 for
evaluation. Latencies are retrieval call measurements on the local CPU and
database, in milliseconds. The semantic keyword cohort includes cold model
initialization in its p95.

| Evaluation cohort and method | Queries | Precision@5 | Recall@5 | p50 ms | p95 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Category keyword, conventional | 19 | 1.000 | 0.477 | 10.22 | 34.82 |
| Natural language, conventional | 57 | 0.000 | 0.000 | 9.09 | 16.66 |
| Natural language, semantic | 57 | 0.358 | 0.178 | 44.00 | 130.34 |
| Natural language, weighted hybrid | 57 | 0.481 | 0.237 | 44.29 | 139.35 |
| Natural language, reciprocal rank fusion | 57 | 0.481 | 0.239 | 43.89 | 126.51 |
| Constrained, weighted hybrid | 23 | 0.426 | 0.490 | 26.40 | 53.92 |
| Held-out image | 1 | 0.200 | 1.000 | 83.92 | 83.92 |
| Held-out image and text, score fusion | 1 | 0.200 | 1.000 | 155.57 | 155.57 |
| Held-out image and text, embedding fusion | 1 | 0.200 | 1.000 | 77.21 | 77.21 |
| Held-out scene crop | 1 | 0.200 | 1.000 | 57.87 | 57.87 |

The held-out cases use one reference scene and each returns one relevant
eligible item. Precision@5 divides by five even when fewer products qualify.
All evaluated methods had zero measured hard-constraint violations. Model load
took 14.69 s and initial indexing took 9.06 s, with 879.64 MiB process RSS at
the end of the indexing command.

## Implementation

The Phase 3 catalogue, seller, cart, simulated checkout and order workflows
remain the commerce foundation. Discovery is a dedicated route sharing the
existing session system and product pages. The Phase 4 migration adds
canonical embedding rows and managed product photo bytes. Structured
manufacturer/model fields preserve real seller-supplied values and explicitly
label the synthetic demo manufacturer.

New repository components are `backend/nexora/intelligence/` (model,
preprocessing, image audit, indexing, schemas, retrieval, scene, API,
maintenance and benchmark), `frontend/src/IntelligencePage.tsx`,
`frontend/e2e/intelligence.spec.ts`, `infra/benchmark-intelligence.ps1`,
`compose.intelligence.yaml` and migration `0003_intelligence.py`.
The editable database diagram and the [API and architecture guide](intelligence.md)
describe keys, model identity, ownership, endpoints and data flow.

## Evidence files

- [Image audit data](image-audit-data.json) and [manual audit](image-audit.md).
- [Keyword baseline and judgments](benchmark-keyword.json).
- [Real-model results and judgments](benchmark-results.json).
- [Index timing and process memory](embedding-generation.json).
- [Scene evaluation](scene-evaluation.json).
- [Python dependency audit](python-dependency-audit.json) and
  [normalized Torch package audit](python-torch-audit.json).
- [Progress and actual checks](../PROGRESS.md).

## Known limitations

- 206 of 208 initial products have no individual indexed photo. The two
  supported visual assets are synthetic and the held-out workspace scene is
  intentionally separate from product imagery. This supports functional
  visual verification, but not a generalizable visual quality claim.
- Ground truth uses category membership and persisted hard constraints.
  It lacks independent shoppers' graded product-level preference judgments.
  Rephrased queries are related. Model rankings should not be interpreted
  as exact compatibility or satisfaction of relative aesthetic requests.
- Scene detection has only a narrow mapping of COCO categories. User
  correction and explicit dimensions remain necessary.
- The application performs exact vector retrieval within the eligible
  subset. Images at arbitrary URLs stay outside the vector index. Future
  photographic coverage and larger-catalogue performance tests are needed.

## Reproduction

Run the [README](../README.md) setup and the commands in
[intelligence.md](intelligence.md). On Windows, the isolated real benchmark
and backend tests can also run using the local CPU virtual environment.

```powershell
.\.venv\Scripts\python.exe -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.13.0 torchvision==0.28.0
.\.venv\Scripts\python.exe -m pip install -e './backend[dev,intelligence]'
$env:HF_HOME = Join-Path (Get-Location) '.model-cache/hf'
$env:NEXORA_REAL_MODEL_TESTS = '1'
powershell -NoProfile -ExecutionPolicy Bypass -File infra/test-backend.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File infra/benchmark-intelligence.ps1
```

The full benchmark uses a new disposable PostgreSQL database, preserving
the development database and existing orders. The optional Docker overlay
enables the periodic indexing process in the running marketplace. Set
`NEXORA_E2E_INTELLIGENCE=1` and invoke `infra/test-marketplace.ps1` after
building the intelligence image for browser model integration tests.
