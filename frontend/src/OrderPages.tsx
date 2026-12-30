import { useRef, useState, type FormEvent } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api, errorMessage, type Address } from "./api";
import { Loading, Pagination } from "./CatalogPages";
import {
  inr,
  useRemote,
  type Cart,
  type CartLine,
  type Order,
  type PageResult,
} from "./commerce";
import { Badge, EmptyState, Feedback, Field } from "./forms";

function PriceSummary({ cart }: { cart: Cart }) {
  return (
    <div>
      <div className="receipt-slot" />
      <div className="mx-1 overflow-hidden">
        <div className="receipt">
          <div className="flex w-full items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-ink">Order summary</h2>
            <Badge tone="neutral">Simulated</Badge>
          </div>
          <dl className="spec-list w-full">
            <div>
              <dt className="text-soft">Items subtotal</dt>
              <dd>{inr(cart.subtotal)}</dd>
            </div>
            <div>
              <dt className="text-soft">Simulated delivery</dt>
              <dd>{inr(cart.delivery_charge)}</dd>
            </div>
            <div>
              <dt className="text-soft">Simulated tax</dt>
              <dd>{inr(cart.tax)}</dd>
            </div>
            <div className="total">
              <dt>Total</dt>
              <dd>{inr(cart.total)}</dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}

function CartItem({
  line,
  disabled,
  change,
}: {
  line: CartLine;
  disabled: boolean;
  change: (id: string, quantity?: number) => Promise<void>;
}) {
  return (
    <article className="panel">
      <div className="flex w-full flex-wrap items-start justify-between gap-3">
        <div>
          <Link className="text-link" to={`/shop/${line.product_slug}`}>
            {line.name}
          </Link>
          <p className="mt-1 text-sm text-soft">
            {line.seller} · {line.delivery_days} delivery days
          </p>
        </div>
        <strong>{inr(line.subtotal)}</strong>
      </div>
      <p className="text-sm">
        {inr(line.unit_price)} each{" "}
        {!line.can_buy && (
          <strong className="text-danger">
            · Unavailable at this quantity
          </strong>
        )}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <form
          className="flex items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void change(
              line.id,
              Number(new FormData(event.currentTarget).get("quantity")),
            );
          }}
        >
          <Field
            label="Quantity"
            className="max-w-20"
            name="quantity"
            type="number"
            min="1"
            max="999"
            defaultValue={line.quantity}
            required
          />
          <button className="secondary" disabled={disabled}>
            Update
          </button>
        </form>
        <button
          className="secondary"
          disabled={disabled}
          onClick={() => void change(line.id)}
        >
          Remove
        </button>
        <Link className="text-link" to={`/shop/${line.product_slug}`}>
          Compare sellers
        </Link>
      </div>
    </article>
  );
}

export function CartPage() {
  const request = useRemote<Cart>("/cart");
  const [updated, setUpdated] = useState<Cart>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const cart = updated ?? request.data;

  async function change(id: string, quantity?: number) {
    setBusy(true);
    setError("");
    try {
      setUpdated(
        await api<Cart>(
          `/cart/items/${id}`,
          quantity === undefined ? "DELETE" : "PUT",
          quantity === undefined ? undefined : { quantity },
        ),
      );
    } catch (failure) {
      setError(errorMessage(failure));
      setUpdated(undefined);
      request.reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="py-8 sm:py-10">
      <h1 className="nx-page-title mb-6 lg:mb-20">Shopping cart</h1>
      <Feedback error={error} />
      {!cart ? (
        <Loading error={request.error} retry={request.reload} />
      ) : !cart.lines.length ? (
        <EmptyState
          title="Your cart is empty"
          description="Browse the marketplace or try AI Discovery to find compatible products."
          action={
            <Link className="action" to="/shop">
              Browse marketplace
            </Link>
          }
        />
      ) : (
        <div className="detail-layout">
          <div className="grid gap-3">
            {cart.lines.map((line) => (
              <CartItem
                key={`${line.id}-${line.quantity}`}
                line={line}
                disabled={busy}
                change={change}
              />
            ))}
          </div>
          <div>
            <PriceSummary cart={cart} />
            {cart.checkout_available ? (
              <Link className="action mt-4" to="/checkout">
                Continue to checkout
              </Link>
            ) : (
              <p className="mt-4 text-sm text-danger">
                Update or remove unavailable items to continue.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function CheckoutPage() {
  const cart = useRemote<Cart>("/cart");
  const addresses = useRemote<Address[]>("/account/addresses");
  const navigate = useNavigate();
  const attempt = useRef<{ request: string; key: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cart.data?.checkout_available) return;
    const form = Object.fromEntries(new FormData(event.currentTarget));
    const fields = { ...form, quote: cart.data.quote };
    const signature = JSON.stringify(fields);
    if (attempt.current?.request !== signature)
      attempt.current = { request: signature, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const receipt = await api<{ status: string; order_ids: string[] }>(
        "/checkout",
        "POST",
        {
          ...fields,
          idempotency_key: attempt.current.key,
        },
      );
      attempt.current = null;
      if (receipt.status === "declined") {
        setError(
          "The simulated payment was declined. Your cart is still available.",
        );
        cart.reload();
      } else {
        navigate(
          receipt.order_ids.length === 1
            ? `/orders/${receipt.order_ids[0]}`
            : "/orders",
          { replace: true },
        );
      }
    } catch (failure) {
      setError(errorMessage(failure));
      cart.reload();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="py-8 sm:py-10">
      <h1 className="nx-page-title mb-6 lg:mb-20">Simulated checkout</h1>
      <Feedback error={error} />
      {!cart.data || !addresses.data ? (
        <Loading
          error={cart.error ?? addresses.error}
          retry={() => {
            cart.reload();
            addresses.reload();
          }}
        />
      ) : (
        <div className="detail-layout">
          <div>
            {!cart.data.checkout_available ? (
              <div className="panel">
                <p>Review your cart before checking out.</p>
                <Link className="text-link" to="/cart">
                  Review cart
                </Link>
              </div>
            ) : !addresses.data.length ? (
              <div className="panel">
                <p>Add a delivery address to continue.</p>
                <Link className="action" to="/account">
                  Manage addresses
                </Link>
              </div>
            ) : (
              <form className="panel" onSubmit={(event) => void submit(event)}>
                <h2 className="text-xl font-bold text-ink">
                  Delivery and payment
                </h2>
                <label className="field">
                  Delivery address
                  <select name="address_id" required>
                    {addresses.data.map((address) => (
                      <option key={address.id} value={address.id}>
                        {address.recipient}, {address.line1}, {address.city}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Payment simulation
                  <select name="simulation">
                    <option value="success">Simulate success</option>
                    <option value="failure">Simulate decline</option>
                  </select>
                </label>
                <p className="text-sm text-soft">No money will be collected.</p>
                <button className="action" disabled={busy}>
                  {busy ? "Submitting…" : "Place simulated order"}
                </button>
              </form>
            )}
          </div>
          <div>
            <PriceSummary cart={cart.data} />
            <ul className="mt-4 space-y-2 text-sm">
              {cart.data.lines.map((line) => (
                <li key={line.id}>
                  {line.quantity} × {line.name} · {line.seller}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

export function OrdersPage({ seller = false }: { seller?: boolean }) {
  const [params, setParams] = useSearchParams();
  const base = seller ? "/seller/orders" : "/orders";
  const result = useRemote<PageResult<Order>>(
    `${base}?page=${params.get("page") ?? "1"}`,
  );
  return (
    <section className="py-8 sm:py-10">
      <h1 className="nx-page-title mb-6 lg:mb-20">
        {seller ? "Seller orders" : "Your orders"}
      </h1>
      {!result.data ? (
        <Loading error={result.error} retry={result.reload} />
      ) : (
        <>
          {!result.data.items.length && (
            <EmptyState
              title="No orders yet"
              description="Orders will appear here after simulated checkout."
            />
          )}
          <div className="grid gap-3">
            {result.data.items.map((order) => (
              <article key={order.id} className="offer-row">
                <div>
                  <Link
                    className="text-link font-semibold"
                    to={`${base}/${order.id}`}
                  >
                    Order {order.id.slice(0, 8).toUpperCase()}
                  </Link>
                  <p className="mt-1 text-sm text-soft">
                    {order.items.map((item) => item.name).join(", ")}
                  </p>
                </div>
                <Badge
                  tone={
                    order.status === "delivered"
                      ? "success"
                      : order.status === "cancelled"
                        ? "danger"
                        : "accent"
                  }
                >
                  <span className="capitalize">{order.status}</span>
                </Badge>
                <strong className="nx-num text-ink">{inr(order.total)}</strong>
              </article>
            ))}
          </div>
          <Pagination
            {...result.data}
            change={(page) => setParams({ page: String(page) })}
          />
        </>
      )}
    </section>
  );
}

export function OrderPage({ seller = false }: { seller?: boolean }) {
  const { orderId } = useParams();
  const base = seller ? "/seller/orders" : "/orders";
  const path = `${base}/${encodeURIComponent(orderId ?? "")}`;
  const result = useRemote<Order>(path);
  const [updated, setUpdated] = useState<Order>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const order = updated?.id === orderId ? updated : result.data;
  async function action(name: string, extras?: object) {
    setBusy(true);
    setError("");
    try {
      setUpdated(
        await api<Order>(
          `${path}/${seller ? "transition" : "cancel"}`,
          "POST",
          seller ? { action: name, ...extras } : undefined,
        ),
      );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  if (!order) return <Loading error={result.error} retry={result.reload} />;
  return (
    <section className="py-10">
      <Link className="text-link" to={base}>
        Back to orders
      </Link>
      <h1 className="nx-page-title my-5 lg:mb-10">
        Order {order.id.slice(0, 8).toUpperCase()}
      </h1>
      <Feedback error={error} />
      <div className="detail-layout">
        <div className="panel">
          <p className="capitalize font-semibold">Status: {order.status}</p>
          <p>
            {order.seller} ·{" "}
            {new Date(order.created_at).toLocaleDateString("en-IN")}
          </p>
          <ul className="spec-list w-full">
            {order.items.map((item, index) => (
              <li key={`${item.sku}-${index}`}>
                <span>
                  {item.quantity} × {item.name}
                </span>
                <strong>{inr(item.subtotal)}</strong>
              </li>
            ))}
          </ul>
          <strong>Total {inr(order.total)}</strong>
          {order.payments.map((payment) => (
            <p className="text-sm" key={payment.reference}>
              Simulated payment: {payment.status}
            </p>
          ))}
          {order.status === "confirmed" && (
            <button
              className="secondary"
              disabled={busy}
              onClick={() => void action("cancel")}
            >
              Cancel order
            </button>
          )}
        </div>
        <div className="panel">
          <h2 className="text-xl font-bold text-ink">Delivery and tracking</h2>
          <address className="not-italic">
            {[
              "recipient",
              "line1",
              "line2",
              "city",
              "region",
              "postal_code",
              "country_code",
            ]
              .map((key) => order.shipping_address[key])
              .filter(Boolean)
              .join(", ")}
          </address>
          {order.delivery_days && order.status !== "cancelled" && (
            <p>Estimated delivery: {order.delivery_days} days</p>
          )}
          {order.shipments.map((shipment, index) => (
            <p key={index}>
              {shipment.status === "cancelled"
                ? "Shipment cancelled"
                : shipment.carrier && shipment.tracking_number
                  ? `${shipment.carrier} · ${shipment.tracking_number}`
                  : "Tracking will appear after dispatch"}
            </p>
          ))}
          {seller && order.status === "confirmed" && (
            <form
              className="grid w-full gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void action(
                  "ship",
                  Object.fromEntries(new FormData(event.currentTarget)),
                );
              }}
            >
              <Field label="Carrier" name="carrier" required maxLength={80} />
              <Field
                label="Tracking number"
                name="tracking_number"
                required
                maxLength={120}
              />
              <button className="action" disabled={busy}>
                Mark shipped
              </button>
            </form>
          )}
          {seller && order.status === "shipped" && (
            <button
              className="action"
              disabled={busy}
              onClick={() => void action("deliver")}
            >
              Mark delivered
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
