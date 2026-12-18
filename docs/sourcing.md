# Seller requests and coordinated simulated checkout

A customer publishes the explicit requirements of an editable mission under a
public title and expiry. The customer can invite approved sellers or allow
discovery. Seller views contain the published requirements, budget and dates.
Customer identity, address, private configuration and competing bids are
excluded. An invited seller can offer one existing listing per requirement and
withdraw an open bid. Several lines in one bid form a seller bundle offer.

## Workflow

1. Open **Seller requests** on a mission and publish a request.
2. Approved sellers open **Buyer requests**, select their own eligible listings
   and specify an expiry. The quote captures price and delivery at submission.
3. The customer selects bids. CP-SAT considers only the offered listings and
   eligible owned products, with the original compatibility, budget, vendor and
   deadline constraints. A changed, withdrawn or expired quote is rejected.
4. The customer explicitly accepts a composition. This versions and approves the
   mission plan and closes discovery for that request.
5. Select a delivery address and execute the coordinated simulated checkout.
   Ordinary mission checkout and automatically purchasing contracts cannot bypass
   this path. Notify contracts remain available.
6. Independently fulfill seller orders. The composition tracks confirmed,
   partially fulfilled, fulfilled, at-risk and compensated states. The customer
   can compensate eligible confirmed orders, releasing reservations and reversing
   simulated payments. Shipped or fulfilled orders retain their recorded state.

## Transaction boundaries

Migration 0009 stores requests, bids, compositions and attempts. Each attempt
has a buyer-provided key and request hash. Retransmission of the same key returns
its recorded result; a new key permits at most three attempts per accepted
composition. The mission lock serializes checkout attempts, and commerce's
inventory row locks revalidate the outstanding quote before reservations.
Declined payments produce a durable failed attempt and release the budget.

Nexora is a modular monolith. Reservations, orders, payments and the attempt
ledger commit in one local PostgreSQL transaction. Subsequent cancellation is
an explicit compensation operation, with order-level events and reconciliation.
The twin worker also reconciles linked compositions. A future deployment with
external sellers or payment systems would require independent durable messages
and compensating actions across service boundaries.

## API

All routes use `/api/v1`; mutations require the existing browser-origin and
request-header check. Customer routes enforce mission ownership. Seller routes
require an approved seller profile.

| Method and path | Purpose |
| --- | --- |
| GET, POST `/missions/{mission_id}/sourcing` | List or publish requests |
| GET `/sourcing/sellers` | Approved seller invitation list |
| GET `/sourcing/{request_id}` | Customer bids and composition ledger |
| POST `/sourcing/{request_id}/close` | Close an open request |
| POST `/sourcing/{request_id}/compose` | Optimize selected bid IDs |
| POST `/sourcing/{request_id}/compositions/{id}/accept` | Explicit approval |
| POST `/sourcing/{request_id}/compositions/{id}/purchase` | Idempotent simulated attempt |
| POST `/sourcing/{request_id}/compositions/{id}/compensate` | Explicit cancellation and reconciliation |
| GET `/seller/sourcing` | Discover available requests and own bid history |
| GET `/seller/sourcing/{request_id}` | Published requirements and own bids |
| POST `/seller/sourcing/{request_id}/bids` | Submit seller listing quotes |
| POST `/seller/sourcing/{request_id}/bids/{id}/withdraw` | Withdraw own open bid |

Interactive request schemas and response examples can be inspected through the
running application's `/docs` path at the direct API origin.
