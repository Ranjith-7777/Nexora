import { useState, type FormEvent } from "react";
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { addressText } from "./AddressForm";
import { api, errorMessage, type AddressFields } from "./api";
import {
  day,
  inr,
  plural,
  price,
  useRemote,
  type Order,
  type PageResult,
  type ReturnRequest,
} from "./commerce";
import { CordTimeline } from "./cord";
import {
  Badge,
  ConfirmDialog,
  EmptyState,
  Feedback,
  Field,
  type BadgeTone,
} from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Sheet } from "./overlay";
import { Loading, Pagination } from "./products";
import { useShopper } from "./shopper";

export type OrderView = "customer" | "seller" | "admin";
const bases: Record<OrderView, string> = {
  customer: "/orders",
  seller: "/seller/orders",
  admin: "/admin/orders",
};
const states: Record<string, [string, BadgeTone]> = {
  pending: ["Waiting for payment", "warning"],
  confirmed: ["Confirmed", "accent"],
  shipped: ["Shipped", "accent"],
  fulfilled: ["Delivered", "success"],
  cancelled: ["Cancelled", "danger"],
};
export const shortId = (id: string) => id.slice(0, 8).toUpperCase();

export function OrderBadge({ status }: { status: string }) {
  const [label, tone] = states[status] ?? [status, "neutral"];
  return <Badge tone={tone}>{label}</Badge>;
}

const eventNames: Record<string, string> = {
  placed: "Order placed",
  confirmed: "Payment confirmed",
  payment_confirmed: "Payment confirmed",
  payment_failed: "Payment failed",
  shipped: "Shipped",
  delivered: "Delivered",
  cancelled: "Cancelled",
  return_requested: "Return requested",
  return_withdrawn: "Request withdrawn",
  return_approved: "Return approved",
  return_rejected: "Return declined",
  return_received: "Returned item received",
  return_refunded: "Refunded (simulated)",
  replacement_requested: "Replacement requested",
  replacement_approved: "Replacement approved",
  replacement_rejected: "Replacement declined",
  replacement_received: "Returned item received",
  replacement_replaced: "Replacement shipped",
};
const eventName = (kind: string) =>
  eventNames[kind] ??
  kind.charAt(0).toUpperCase() + kind.slice(1).replaceAll("_", " ");

const reasons = {
  damaged: "It arrived damaged",
  wrong_item: "It is the wrong item",
  does_not_fit: "It does not fit",
  not_as_described: "It is not as described",
  changed_mind: "I changed my mind",
};
const returnStates: Record<string, string> = {
  requested: "Waiting for the seller",
  approved: "Approved. Send the item back.",
  rejected: "Declined",
  received: "The seller has the item",
  refunded: "Refunded (simulated)",
  replaced: "Replacement sent",
  cancelled: "Withdrawn",
};

export function OrdersPage({ view = "customer" }: { view?: OrderView }) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const base = bases[view];
  useMeta({ title: view === "customer" ? "Your orders" : "Orders" });
  const query = new URLSearchParams({ page: params.get("page") ?? "1" });
  if (view === "admin")
    for (const key of ["status", "open_returns"])
      if (params.get(key)) query.set(key, params.get(key)!);
  const result = useRemote<PageResult<Order>>(`${base}?${query}`);
  const placed = (location.state?.placed as string[] | undefined) ?? [];
  const confirmed = result.data?.items.filter(
    (order) => placed.includes(order.id) && order.status !== "cancelled",
  );
  return (
    <section className="orders-page">
      <h1 className="nx-page-title mb-6">
        {view === "seller"
          ? "Seller orders"
          : view === "admin"
            ? "Orders and returns"
            : "Your orders"}
      </h1>
      {confirmed && confirmed.length > 0 && (
        <p className="placed" role="status">
          <span className="seal">
            <Icon name="check" size={30} />
          </span>
          <strong>
            {plural(confirmed.length, "simulated order")} placed, one for each
            seller.
          </strong>
        </p>
      )}
      {view === "admin" && (
        <div className="mb-6 flex flex-wrap items-end gap-4">
          <label className="field max-w-60">
            Status
            <select
              value={params.get("status") ?? ""}
              onChange={(event) =>
                setParams({
                  ...(event.target.value && { status: event.target.value }),
                  ...(params.get("open_returns") && { open_returns: "true" }),
                })
              }
            >
              <option value="">Any status</option>
              {Object.entries(states).map(([key, [label]]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="switch">
            <input
              type="checkbox"
              checked={params.get("open_returns") === "true"}
              onChange={(event) =>
                setParams({
                  ...(params.get("status") && {
                    status: params.get("status")!,
                  }),
                  ...(event.target.checked && { open_returns: "true" }),
                })
              }
            />
            With an open return
          </label>
        </div>
      )}
      {!result.data ? (
        <Loading error={result.error} retry={result.reload} />
      ) : !result.data.items.length ? (
        <EmptyState
          title="No orders here"
          description={
            view === "customer"
              ? "Orders appear here after checkout."
              : "Orders that need you will appear here."
          }
          action={
            view === "customer" ? (
              <Link className="action" to="/shop">
                Go to the shop
              </Link>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="order-list">
            {result.data.items.map((order) => (
              <li key={order.id}>
                <Link to={`${base}/${order.id}`}>
                  <span className="min-w-0">
                    <strong>
                      {order.items.map((item) => item.name).join(", ")}
                    </strong>
                    <small>
                      Order {shortId(order.id)}, {day(order.created_at)},{" "}
                      {order.seller}
                    </small>
                  </span>
                  <span className="flex flex-wrap gap-2">
                    <OrderBadge status={order.status} />
                    {order.returns.some((entry) =>
                      ["requested", "approved", "received"].includes(
                        entry.status,
                      ),
                    ) && <Badge tone="warning">Return open</Badge>}
                  </span>
                  <span className="nx-num font-bold">{inr(order.total)}</span>
                  <Icon name="right" />
                </Link>
              </li>
            ))}
          </ul>
          <Pagination
            {...result.data}
            change={(page) => {
              const next = new URLSearchParams(params);
              next.set("page", String(page));
              setParams(next);
            }}
          />
        </>
      )}
    </section>
  );
}

function ahead(order: Order) {
  if (order.status === "cancelled" || order.status === "fulfilled") return [];
  const rest = [];
  if (order.status === "pending")
    rest.push({ key: "a-pay", title: "Payment confirmed", ahead: true });
  if (order.status !== "shipped")
    rest.push({ key: "a-ship", title: "Shipped", ahead: true });
  rest.push({
    key: "a-done",
    title: "Delivered",
    ahead: true,
    text: order.delivery_days
      ? `Expected within ${plural(order.delivery_days, "day")} of the order`
      : undefined,
  });
  return rest;
}

function ReturnForm({
  order,
  close,
  update,
}: {
  order: Order;
  close: () => void;
  update: (order: Order) => void;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const left = (id: string, quantity: number) =>
    quantity -
    order.returns
      .filter(
        (entry) =>
          entry.order_item_id === id &&
          !["rejected", "cancelled"].includes(entry.status),
      )
      .reduce((sum, entry) => sum + entry.quantity, 0);
  const open = order.items.filter((item) => left(item.id, item.quantity) > 0);
  const [item, setItem] = useState(open[0]?.id);
  const most = open.find((entry) => entry.id === item);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      update(
        await api<Order>(`/orders/${order.id}/returns`, "POST", {
          ...form,
          quantity: Number(form.quantity),
          details: form.details || null,
        }),
      );
      close();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  if (!most) return <p>Everything in this order already has a return.</p>;
  return (
    <form className="grid gap-4" onSubmit={(event) => void submit(event)}>
      <Feedback error={error} />
      <label className="field">
        Item
        <select
          name="order_item_id"
          value={item}
          onChange={(event) => setItem(event.target.value)}
        >
          {open.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      <Field
        key={most.id}
        label="How many"
        name="quantity"
        type="number"
        min={1}
        max={left(most.id, most.quantity)}
        defaultValue={1}
        required
      />
      <fieldset className="choice">
        <legend>What would you like?</legend>
        <label>
          <input type="radio" name="kind" value="return" defaultChecked />
          <span>Return it for a refund</span>
        </label>
        <label>
          <input type="radio" name="kind" value="replacement" />
          <span>Replace it with the same item</span>
        </label>
      </fieldset>
      <label className="field">
        Why?
        <select name="reason">
          {Object.entries(reasons).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Anything the seller should know (optional)
        <textarea name="details" rows={3} maxLength={1000} />
      </label>
      <button className="action" disabled={busy}>
        Send request
      </button>
    </form>
  );
}

const staffSteps: Record<string, [string, string][]> = {
  requested: [
    ["approve", "Approve"],
    ["reject", "Decline"],
  ],
  approved: [["receive", "Mark item received"]],
};

function ReturnCard({
  entry,
  order,
  view,
  update,
}: {
  entry: ReturnRequest;
  order: Order;
  view: OrderView;
  update: (order: Order) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [declining, setDeclining] = useState(false);
  const item = order.items.find((row) => row.id === entry.order_item_id);
  const path = `${bases[view]}/${order.id}/returns/${entry.id}`;
  async function send(target: string, body?: object) {
    setBusy(true);
    setError("");
    try {
      update(await api<Order>(target, "POST", body));
      setDeclining(false);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  const actions =
    entry.status === "received"
      ? entry.kind === "return"
        ? [["refund", `Refund ${price(entry.refund_amount)} (simulated)`]]
        : []
      : (staffSteps[entry.status] ?? []);
  return (
    <article className="return-card">
      <h3>
        {entry.kind === "return" ? "Return" : "Replacement"}: {entry.quantity} ×{" "}
        {item?.name}
      </h3>
      <p>
        {returnStates[entry.status] ?? entry.status}
        {entry.refund_reference && `, reference ${entry.refund_reference}`}
      </p>
      <p className="text-soft">
        {reasons[entry.reason as keyof typeof reasons] ?? entry.reason}
        {entry.details && `. “${entry.details}”`}
      </p>
      {entry.resolution && <p>Seller’s note: {entry.resolution}</p>}
      <Feedback error={error} />
      {view === "customer" ? (
        entry.status === "requested" && (
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={() => void send(`${path}/withdraw`)}
          >
            Withdraw this request
          </button>
        )
      ) : declining ? (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void send(path, {
              action: "reject",
              note: new FormData(event.currentTarget).get("note"),
            });
          }}
        >
          <Field
            label="Tell the customer why"
            name="note"
            maxLength={300}
            required
          />
          <div className="flex gap-2">
            <button className="danger" disabled={busy}>
              Decline request
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setDeclining(false)}
            >
              Back
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map(([action, label]) => (
            <button
              key={action}
              type="button"
              className={action === "reject" ? "secondary" : "action"}
              disabled={busy}
              onClick={() =>
                action === "reject"
                  ? setDeclining(true)
                  : void send(path, {
                      action,
                      ...(action === "receive" && {
                        restock: entry.reason === "changed_mind",
                      }),
                    })
              }
            >
              {label}
            </button>
          ))}
          {entry.status === "received" && entry.kind === "replacement" && (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void send(path, {
                  action: "replace",
                  ...Object.fromEntries(new FormData(event.currentTarget)),
                });
              }}
            >
              <Field label="Carrier" name="carrier" maxLength={80} required />
              <Field
                label="Tracking number"
                name="tracking_number"
                maxLength={120}
                required
              />
              <button className="action" disabled={busy}>
                Send replacement
              </button>
            </form>
          )}
        </div>
      )}
    </article>
  );
}

export function OrderPage({ view = "customer" }: { view?: OrderView }) {
  const { orderId = "" } = useParams();
  const location = useLocation();
  const { reloadCart, say } = useShopper();
  const base = bases[view];
  const path = `${base}/${encodeURIComponent(orderId)}`;
  const result = useRemote<Order>(path);
  const [updated, setUpdated] = useState<Order>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [returning, setReturning] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const order = updated?.id === orderId ? updated : result.data;
  useMeta({ title: `Order ${shortId(orderId)}` });

  async function run(work: () => Promise<Order | void>) {
    setBusy(true);
    setError("");
    try {
      const next = await work();
      if (next) setUpdated(next);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
      setCancelling(false);
    }
  }
  const settle = (outcome: "success" | "failure") =>
    void run(async () => {
      await api(`/checkout/${order!.checkout_id}/payment-result`, "POST", {
        result: outcome,
      });
      reloadCart();
      return api<Order>(path);
    });

  if (!order)
    return (
      <div className="py-8">
        <Loading error={result.error} retry={result.reload} />
        <Link className="text-link" to={base}>
          Back to orders
        </Link>
      </div>
    );
  const placed =
    (location.state?.placed as string[] | undefined)?.includes(order.id) &&
    ["confirmed", "shipped", "fulfilled"].includes(order.status);
  const canReturn =
    order.status === "fulfilled" &&
    order.return_closes_at !== null &&
    new Date(order.return_closes_at) > new Date();
  const label = states[order.status]?.[0].toLowerCase() ?? order.status;
  return (
    <section className="order-page">
      <nav aria-label="Breadcrumb" className="crumbs print:hidden">
        <Link to={base}>
          {view === "customer" ? "Your orders" : "All orders"}
        </Link>
      </nav>
      {placed && (
        <p className="placed" role="status">
          <span className="seal">
            <Icon name="check" size={30} />
          </span>
          <strong>Your simulated order is confirmed.</strong>
        </p>
      )}
      <h1 className="nx-page-title">Order {shortId(order.id)}</h1>
      <Feedback error={error} />
      {order.status === "pending" && view === "customer" && (
        <div className="panel mb-6">
          <h2>Waiting for the payment</h2>
          <p>
            The stock is held for you. A real provider would answer on its own.
            In this demonstration you give the answer.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="action"
              disabled={busy}
              onClick={() => settle("success")}
            >
              Payment arrived
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busy}
              onClick={() => settle("failure")}
            >
              Payment failed
            </button>
          </div>
        </div>
      )}
      <div className="cart-layout">
        <div className="grid min-w-0 content-start gap-6">
          <section className="panel">
            <h2>Status: {label}</h2>
            <CordTimeline
              entries={[
                ...order.events.map((event, index) => ({
                  key: `${event.kind}-${index}`,
                  title: eventName(event.kind),
                  at: event.at,
                  text: event.note,
                })),
                ...ahead(order),
              ]}
            />
            {order.shipments.map(
              (shipment, index) =>
                shipment.tracking_number &&
                // The timeline already says it when the event carries it.
                !order.events.some((event) =>
                  event.note?.includes(shipment.tracking_number!),
                ) && (
                  <p key={index}>
                    {shipment.carrier} · {shipment.tracking_number}
                  </p>
                ),
            )}
          </section>
          {order.returns.length > 0 && (
            <section className="panel">
              <h2>Returns and replacements</h2>
              {order.returns.map((entry) => (
                <ReturnCard
                  key={entry.id}
                  entry={entry}
                  order={order}
                  view={view}
                  update={setUpdated}
                />
              ))}
            </section>
          )}
          {view === "seller" && order.status === "confirmed" && (
            <form
              className="panel"
              onSubmit={(event) => {
                event.preventDefault();
                const fields = Object.fromEntries(
                  new FormData(event.currentTarget),
                );
                void run(() =>
                  api<Order>(`${path}/transition`, "POST", {
                    action: "ship",
                    ...fields,
                  }),
                );
              }}
            >
              <h2>Ship this order</h2>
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
          {view === "seller" && order.status === "shipped" && (
            <button
              type="button"
              className="action justify-self-start"
              disabled={busy}
              onClick={() =>
                void run(() =>
                  api<Order>(`${path}/transition`, "POST", {
                    action: "deliver",
                  }),
                )
              }
            >
              Mark delivered
            </button>
          )}
          <div className="flex flex-wrap gap-2 print:hidden">
            {view === "customer" && canReturn && (
              <button
                type="button"
                className="action"
                onClick={() => setReturning(true)}
              >
                Return or replace
              </button>
            )}
            {view === "customer" && order.status !== "pending" && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const again = await api<{
                      changes: { name?: string; result: string }[];
                    }>(`${path}/reorder`, "POST");
                    reloadCart();
                    say(
                      again.changes.length
                        ? "Added what is still in stock, at today’s prices."
                        : "Added to your cart at today’s prices.",
                      { action: { label: "View cart", to: "/cart" } },
                    );
                  })
                }
              >
                Buy again
              </button>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => window.print()}
            >
              Print receipt
            </button>
            {view === "customer" && (
              <Link className="secondary" to={`/support?order=${order.id}`}>
                Get help with this order
              </Link>
            )}
            {view !== "seller" &&
              ["pending", "confirmed"].includes(order.status) && (
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => setCancelling(true)}
                >
                  Cancel order
                </button>
              )}
          </div>
          {view === "customer" &&
            order.status === "fulfilled" &&
            !canReturn && (
              <p className="text-soft">
                {order.return_closes_at
                  ? `Returns closed on ${day(order.return_closes_at)}.`
                  : "The seller did not offer returns when you ordered."}
              </p>
            )}
        </div>
        <div className="cart-side">
          <div className="receipt-wrap">
            <div className="receipt-slot" />
            <div className="mx-1 overflow-hidden">
              <div className="receipt">
                <h2>Receipt</h2>
                <p className="text-sm text-soft">
                  {order.seller}, {day(order.created_at)}
                </p>
                <ul className="spec-list w-full">
                  {order.items.map((item) => (
                    <li key={item.id}>
                      <span>
                        {item.quantity} ×{" "}
                        {item.product_slug ? (
                          <Link to={`/shop/${item.product_slug}`}>
                            {item.name}
                          </Link>
                        ) : (
                          item.name
                        )}
                      </span>
                      <strong className="nx-num">{inr(item.subtotal)}</strong>
                    </li>
                  ))}
                  {Number(order.discount) > 0 && (
                    <li>
                      <span>Promotion</span>
                      <strong className="nx-num">−{inr(order.discount)}</strong>
                    </li>
                  )}
                  {Number(order.delivery_charge) > 0 && (
                    <li>
                      <span>Express delivery</span>
                      <strong className="nx-num">
                        {inr(order.delivery_charge)}
                      </strong>
                    </li>
                  )}
                </ul>
                <p className="total-line nx-num">Total {inr(order.total)}</p>
                {order.payments.map((payment) => (
                  <p className="text-sm" key={payment.reference}>
                    Simulated payment: {payment.status}
                  </p>
                ))}
                <p className="text-sm text-soft">
                  Deliver to{" "}
                  {addressText(
                    order.shipping_address as unknown as AddressFields,
                  )}
                </p>
                <p className="text-sm text-soft">
                  This is a demonstration receipt, not a tax invoice.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
      <Sheet
        open={returning}
        title="Return or replace"
        side="right"
        scene="basket"
        onClose={() => setReturning(false)}
      >
        <p className="text-soft">
          You can ask until{" "}
          {order.return_closes_at && day(order.return_closes_at)}.
        </p>
        <ReturnForm
          order={order}
          close={() => setReturning(false)}
          update={setUpdated}
        />
      </Sheet>
      <ConfirmDialog
        open={cancelling}
        title="Cancel this order?"
        description="The seller is told, the stock is released, and the simulated payment is reversed."
        confirmLabel="Cancel order"
        cancelLabel="Keep it"
        tone="danger"
        busy={busy}
        onCancel={() => setCancelling(false)}
        onConfirm={() =>
          void run(async () => {
            const next = await api<Order>(`${path}/cancel`, "POST");
            return next;
          })
        }
      />
    </section>
  );
}
