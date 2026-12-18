# Background workers

Add the Celery application and the worker entry point here with the first
durable background workflow. Run workers separately from ASGI and package
them with the same domain code as the API. Tasks call public application
services and use the database as the authoritative state.

Start with a durable RabbitMQ queue, bounded retries, an idempotency key per
operation, and explicit handling for exhausted retries. Phase 1 provisions the
broker without publishing tasks or running workers.
