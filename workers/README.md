# Background workers

Nexora runs two independent background workers separately from ASGI using the
same packaged domain code:

- `nexora.twins.worker`: claims durable PostgreSQL queue records, performs
  coalesced versioned projections, retries transient failures with backoff,
  prunes expired no-op processed records, and stops gracefully on `SIGTERM`/`SIGINT`.
  See [the digital twin design](../docs/digital-twin.md).
- `nexora.intelligence.worker`: enabled by `compose.intelligence.yaml` to run
  catalogue embedding indexing and admin-requested reindex scans outside the API
  process, coordinated via PostgreSQL advisory locks.

RabbitMQ remains provisioned for workflows that require broker delivery.
