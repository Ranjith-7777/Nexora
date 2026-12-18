# Background workers

The first independently executable worker is `nexora.twins.worker`.
It claims durable PostgreSQL queue records, performs versioned projections,
and retries transient failures. Compose runs it separately from ASGI using
the same packaged domain code. See [the digital twin design](../docs/digital-twin.md).
RabbitMQ remains provisioned for workflows that require broker delivery.
