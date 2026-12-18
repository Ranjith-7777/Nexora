# Shopping Digital Twin

Revision 0006 installs the PostgreSQL transactional queue and immutable
twin revisions. Database triggers enqueue mission events, marketplace
inventory/reservation/offer/catalogue changes and owner-specific
configuration changes in the original transaction. A failed transaction
therefore publishes no queue record. Marketplace changes currently fan out
to active missions; private changes target the owning customer's missions.

The independent Compose twin worker polls the queue using lock-skipping
claims, locks a mission, then reads current authoritative state. It commits
the resulting revision and processed queue status together. Duplicate and
out-of-order notifications re-read current state and identical snapshot
hashes avoid duplicate revisions. Failed processing rolls back the
projection savepoint, records a bounded exponential retry and retains
exhausted jobs for inspection. A per-minute clock observation covers
reservation expiry and deadline crossing even without a marketplace write.
The worker's heartbeat reports process liveness to Compose.

An observation records the selected plan, requirements, owned and committed
components, live offers and quantities, budget, order milestones, the
dependency relationships, compatibility findings and detected risks.
Committed purchases retain their planned specifications and are exempt from
stock and price risk checks. The current inventory may still be displayed
for reference. The historical twin reflects observations at processing
time; rapid source events may collapse into an identical observation.
Exact mission event replay remains available via the Time Machine.

Customers access `/api/v1/missions/{id}/twin`, individual
`/twin/revisions/{number}`, and `/twin/compare?previous=1&current=2`.
All use existing mission ownership. The UI polls live state and exposes
historical revisions, compatibility and dependency evidence, an interactive
PC component view, and measured room footprints with clearance outlines.
Room dimensions originate from the saved configuration or explicit inputs.

The queue is PostgreSQL-backed to avoid a database-to-broker publication
gap. RabbitMQ remains available for later asynchronous integrations.
Run the worker locally with `python -m nexora.twins.worker` or through Compose.
