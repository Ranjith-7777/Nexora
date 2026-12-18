# Programmable shopping contracts

A customer creates an immutable typed policy version for a private mission.
Supported predicates are maximum unit price for an approved offer, an
active customer reservation of a stated quantity, delivery date, additional
spending cap, and preferred manufacturer for a requirement. Contradictory
manufacturer requirements for the same slot are rejected. Rules are data
and have no arbitrary code execution.

Authorization binds an unexpired draft to the exact currently approved
bundle, spending limit, expiry, and optionally the customer's delivery
address. An explicit confirmation is required. Authorization of a new
version revokes the previous active version. The customer can revoke a
draft or authorized policy. The worker expires policies when their time
limit passes.

The twin worker evaluates authorized policies following relevant committed
events or a scheduled clock observation. Dry-run uses the same rule
evaluator without creating events or purchases. Execution repeats
compatibility, stock, deadline, price and budget checks, and uses the existing
mission checkout with a deterministic idempotency key. A successful
simulated purchase and the execution record commit together. A waiting or
blocked decision and notification appear in the mission event history;
there is no external notification service.

The contract is bound to a specific approved offer snapshot. A price
change or product substitution requires fresh plan approval rather than
automatically altering an approved quote. An existing reservation can
serve as a predicate; the checkout independently obtains its required
stock in the normal transaction.

Ownership-protected APIs under `/api/v1/missions/{id}/contracts` support
listing, creating, `/{version}/dry-run`, `/{version}/authorize`,
and `/{version}/revoke`. The mission workspace links to the contract editor,
rule simulation, and execution history. Revision 0008 adds contract
versions and evaluations.
