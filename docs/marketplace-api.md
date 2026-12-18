# Phase 3 marketplace API

Use the live [OpenAPI explorer](http://127.0.0.1:8000/docs) for request payloads.
All paths below are relative to `/api/v1`. Authenticated mutations use the
existing session cookies, exact browser Origin, and `X-Nexora-Request: 1`.
Validation errors use 422, inaccessible owned resources use 404, and price,
stock, transition, or idempotency conflicts use 409.

| Audience | Operations |
| --- | --- |
| Public | `GET /catalog/categories`, `GET /catalog/products`, `GET /catalog/products/{slug}`. |
| Signed in | `GET /cart`, `PUT` or `DELETE /cart/items/{listing_id}`, `POST /checkout`, `GET /orders`, `GET /orders/{id}`, `POST /orders/{id}/cancel`. |
| Approved seller | `GET /seller/catalog`, `POST /seller/products`, `PUT /seller/products/{id}/images`, `POST /seller/listings`, `PUT /seller/listings/{id}`, `PUT /seller/listings/{id}/inventory`, `GET /seller/orders`, `GET /seller/orders/{id}`, `POST /seller/orders/{id}/transition`. |
| Admin | `GET /admin/marketplace`, `GET /admin/catalog`, `PUT /admin/catalog/{id}/review`, plus the existing seller approval routes. |

## Catalogue and offers

Search matches product names, descriptions, and SKUs. Filter by `q`,
`domain=pc|home`, `category`, `minimum`, `maximum`, and `available=true`.
For category attributes, repeat `attribute=name:value` for each comparison.
Values use case-insensitive exact matching after category normalization.
Choose `sort=relevance|newest|price_asc|price_desc`, `page` from 1, and a
`size` from 1 through 48. Price, availability, and the minimum shown price
are evaluated on the same qualifying seller offers.

Each submission creates one canonical product and an initial SKU. Listings
reference this existing variant and specify `unit_price`, `delivery_days`,
and initial `stock`. Switch a listing off with `active: false`.
Stock adjustments set the absolute on-hand quantity. Product photos accept
public HTTPS URLs with alt text and display in submission order. Photo changes
by the product owner return the product to review. An admin can approve,
reject, or archive from the catalogue review.

## Cart, checkout, and orders

Cart item PUT sets a listing quantity. DELETE removes that line. The cart
returns current prices, availability, estimated delivery, subtotals, explicit
zero simulated delivery and tax, and a `quote` fingerprint. Money fields in
commerce responses use fixed-point decimal strings in INR.

Send the cart's current `quote`, a saved `address_id`, a client-generated
UUID `idempotency_key`, and `simulation: "success"` or `"failure"` to
`POST /checkout`. A 200 response returns the attempt ID, `succeeded` or
`declined`, and the seller-order IDs. Replaying the identical request with
the same buyer and key returns the same result. A new attempt after a
confirmed decline needs a new key. Quote conflicts require a fresh cart
review before submission.

Customer and seller order lists accept a `page` parameter. Both can cancel
their own confirmed order. A seller can ship their own confirmed order with
`{"action":"ship","carrier":"...","tracking_number":"..."}` and then use
`{"action":"deliver"}` to complete the shipment. Addresses, prices, and
delivery estimates are captured at purchase. Payments and shipment updates
are simulated records.
