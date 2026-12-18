# Inventory and simulated checkout transactions

Physical stock is `inventory.on_hand`. Reserved stock sums active holds whose
expiry is in the future. Available stock is the difference. Public offers
show availability. The seller inventory view also shows on-hand and
reserved quantities.

## Locking and state

- Checkout serializes requests for a buyer on the cart row, then locks
  referenced listing rows in UUID order. It reads catalogue publication
  under shared locks and compares the submitted quote to the current lines,
  quantities, prices, and delivery days.
- Allocation locks inventory rows in UUID order, expires old active holds,
  and rereads live reservations before inserting new holds. Seller adjustments
  acquire the listing lock and inventory lock before setting physical stock.
  Adjustments below outstanding reservations return a conflict. The same
  lock order applies to a cancellation that restores multiple listings.
  [PostgreSQL row locks](https://www.postgresql.org/docs/16/explicit-locking.html#LOCKING-ROWS)
- Expired holds stop reducing availability immediately. The next locked
  inventory operation records them as expired. Active reservations expire
  after ten minutes. These are short-lived checkout holds, and Phase 3 does
  not reserve items simply by adding them to the cart.
- A simulated decline releases holds and commits only the checkout attempt
  and reservation history. A successful attempt decrements stock, records
  consumed holds, groups items into a seller order per vendor, writes
  simulated payment and shipment records, and clears the cart in one
  transaction. Unexpected failures roll back that transaction.
- Buyer-scoped idempotency records are committed in the same transaction as
  checkout. The record stores a hash of the payload and the outcome. The
  cart lock makes concurrent requests with the same key observe the committed
  attempt before checking the now-empty cart.
- Cancellation locks the order first and only permits a confirmed order.
  Stock is restored from its order-line quantities, the simulated payment
  is reversed, and pending shipment records are cancelled. Shipped orders
  cannot be cancelled in Phase 3.

The inventory service separates lock, reservation, settlement, and adjustment
operations. Future stock-change publication can capture committed results at
that boundary using the planned transactional outbox. A distributed payment
or recovery workflow will need its own durable transaction coordinator.
