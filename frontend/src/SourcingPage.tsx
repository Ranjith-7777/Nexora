import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorMessage, type Address } from "./api";
import { inr, useRemote, type Offer, type Order } from "./commerce";
import { Badge, Feedback, Field } from "./forms";

type Bid = {
  id: string;
  state: string;
  expires_at: string;
  lines: {
    slot: number;
    name: string;
    seller: string;
    unit_price: string;
    delivery_days: number;
  }[];
};
type Composition = {
  id: string;
  state: string;
  attempts: { key: string; status: string; details: { reason?: string } }[];
  orders: Order[];
  bundle: {
    cost: string;
    vendor_count: number;
    delivery_days: number;
    lines: {
      listing_id: string;
      name: string;
      seller: string;
      quantity: number;
    }[];
  };
};
type ShoppingRequest = {
  id: string;
  title: string;
  state: string;
  expires_at: string;
  requirements: {
    budget: string;
    deadline: string;
    slots: {
      slot: number;
      category: string;
      must_match: Record<string, unknown>;
    }[];
  };
  bids: Bid[];
  can_bid?: boolean;
  compositions?: Composition[];
};

function useActions(reload: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function act(path: string, data: object, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(path, "POST", data);
      reload();
      setMessage(success);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, message, act };
}

function CompositionCard({
  item,
  requestState,
  base,
  addresses,
  actions,
}: {
  item: Composition;
  requestState: string;
  base: string;
  addresses: Address[];
  actions: ReturnType<typeof useActions>;
}) {
  const [address, setAddress] = useState("");
  const canCheckout =
    ["accepted", "failed"].includes(item.state) && item.attempts.length < 3;
  return (
    <article className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="nx-num font-semibold text-slate-900">
          {inr(item.bundle.cost)} · {item.bundle.vendor_count} sellers ·{" "}
          {item.bundle.delivery_days} days · {item.state}
        </h3>
        <Badge
          tone={
            item.state === "purchased" || item.state === "accepted"
              ? "success"
              : item.state === "failed"
                ? "danger"
                : "accent"
          }
        >
          <span className="capitalize">{item.state}</span>
        </Badge>
      </div>
      <ul className="space-y-1 text-sm text-slate-700">
        {item.bundle.lines.map((line) => (
          <li key={line.listing_id}>
            {line.quantity} × {line.name} from {line.seller}
          </li>
        ))}
      </ul>
      {item.state === "quoted" && requestState === "open" && (
        <button
          className="action"
          disabled={actions.busy}
          onClick={() =>
            void actions.act(
              `${base}/compositions/${item.id}/accept`,
              { confirm: true },
              "Composition explicitly accepted",
            )
          }
        >
          Accept composition
        </button>
      )}
      {canCheckout && (
        <>
          {addresses.length === 0 ? (
            <p className="text-sm text-stone-700">
              No saved delivery address.{" "}
              <Link className="text-link" to="/account">
                Add a delivery address in Account
              </Link>{" "}
              before simulating coordinated checkout.
            </p>
          ) : (
            <label className="field">
              Delivery address
              <select
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              >
                <option value="">Select address</option>
                {addresses.map((addr) => (
                  <option value={addr.id} key={addr.id}>
                    {addr.recipient} · {addr.line1}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="action"
            disabled={actions.busy || !address}
            onClick={() =>
              void actions.act(
                `${base}/compositions/${item.id}/purchase`,
                {
                  key: crypto.randomUUID(),
                  address_id: address,
                  simulation: "success",
                },
                "Checkout attempt recorded",
              )
            }
          >
            Simulate coordinated checkout
          </button>
        </>
      )}
      {item.attempts.map((attempt) => (
        <p key={attempt.key}>
          Attempt · {attempt.status} {attempt.details.reason}
        </p>
      ))}
      {item.orders.map((order) => (
        <p key={order.id}>
          <Link className="text-link" to={`/orders/${order.id}`}>
            {order.seller}
          </Link>{" "}
          · {order.status} · {inr(order.total)}
        </p>
      ))}
      {item.orders.some((order) => order.status === "confirmed") && (
        <button
          className="secondary"
          disabled={actions.busy}
          onClick={() =>
            void actions.act(
              `${base}/compositions/${item.id}/compensate`,
              { confirm: true },
              "Eligible orders cancelled",
            )
          }
        >
          Cancel unshipped orders and refund
        </button>
      )}
    </article>
  );
}

function RequestCard({
  request,
  addresses,
  reload,
}: {
  request: ShoppingRequest;
  addresses: Address[];
  reload: () => void;
}) {
  const actions = useActions(reload);
  const [selected, setSelected] = useState<string[]>([]);
  const base = `/sourcing/${request.id}`;
  return (
    <section className="panel grid gap-4">
      <h2 className="text-2xl font-bold text-slate-900">{request.title}</h2>
      <p>
        {request.state} · Expires{" "}
        {new Date(request.expires_at).toLocaleString()} ·{" "}
        {inr(request.requirements.budget)}
      </p>
      <Feedback error={actions.error} message={actions.message} />
      <h3 className="font-semibold">Seller bids</h3>
      {request.bids.length === 0 && <p>No bids received yet.</p>}
      {request.bids.map((bid) => (
        <label className="flex gap-3 items-start" key={bid.id}>
          <input
            type="checkbox"
            disabled={bid.state !== "open" || request.state !== "open"}
            checked={selected.includes(bid.id)}
            onChange={(event) =>
              setSelected((before) =>
                event.target.checked
                  ? [...before, bid.id]
                  : before.filter((id) => id !== bid.id),
              )
            }
          />
          <span>
            {bid.state} ·{" "}
            {bid.lines
              .map(
                (line) =>
                  `${line.seller}: ${line.name} (${inr(line.unit_price)}, ${line.delivery_days} days)`,
              )
              .join("; ")}
          </span>
        </label>
      ))}
      {request.state === "open" && (
        <div className="flex gap-3 flex-wrap">
          <button
            className="action"
            disabled={actions.busy || selected.length === 0}
            onClick={() =>
              void actions.act(
                `${base}/compose`,
                { bid_ids: selected },
                "Composition search completed",
              )
            }
          >
            Compose selected bids
          </button>
          <button
            className="secondary"
            disabled={actions.busy}
            onClick={() =>
              void actions.act(`${base}/close`, {}, "Request closed")
            }
          >
            Close request
          </button>
        </div>
      )}
      {request.compositions?.map((item) => (
        <CompositionCard
          key={item.id}
          item={item}
          requestState={request.state}
          base={base}
          addresses={addresses}
          actions={actions}
        />
      ))}
    </section>
  );
}

export function SourcingPage() {
  const { missionId } = useParams();
  const path = `/missions/${missionId}/sourcing`;
  const remote = useRemote<ShoppingRequest[]>(path, true);
  const addresses = useRemote<Address[]>("/account/addresses");
  const sellers =
    useRemote<{ id: string; business_name: string }[]>("/sourcing/sellers");
  const actions = useActions(remote.reload);
  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void actions.act(
      path,
      {
        title: form.get("title"),
        expires_at: new Date(String(form.get("expiry"))).toISOString(),
        invitations: form.getAll("seller"),
      },
      "Request published",
    );
  }
  return (
    <section className="space-y-6 py-10">
      <Link className="text-link" to={`/missions/${missionId}`}>
        Back to mission
      </Link>
      <h1 className="nx-page-title">Seller requests</h1>
      <p>
        Invite sellers to quote on your mission requirements, then compose and
        approve a coordinated order.
      </p>
      <Feedback
        error={
          actions.error ||
          remote.error ||
          sellers.error ||
          addresses.error ||
          ""
        }
        message={actions.message}
      />
      <form className="panel grid gap-4" onSubmit={publish}>
        <h2 className="text-2xl font-bold text-slate-900">Publish request</h2>
        <Field
          label="Public request title"
          name="title"
          required
          maxLength={120}
        />
        <Field
          label="Request expiry"
          type="datetime-local"
          name="expiry"
          required
        />
        <fieldset>
          <legend>
            Invite approved sellers (leave empty to publish to all)
          </legend>
          {sellers.data?.map((seller) => (
            <label className="flex gap-2" key={seller.id}>
              <input type="checkbox" name="seller" value={seller.id} />
              {seller.business_name}
            </label>
          ))}
        </fieldset>
        <button className="action" disabled={actions.busy}>
          Publish request
        </button>
      </form>
      <button className="secondary" onClick={remote.reload}>
        Refresh requests
      </button>
      {remote.loading && !remote.data && (
        <p className="text-sm text-stone-600">Loading seller requests…</p>
      )}
      {!remote.loading && remote.data?.length === 0 && (
        <p className="text-sm text-stone-700">
          No seller requests published for this mission yet.
        </p>
      )}
      {remote.data?.map((request) => (
        <RequestCard
          key={request.id}
          request={request}
          addresses={addresses.data ?? []}
          reload={remote.reload}
        />
      ))}
    </section>
  );
}

function SellerRequest({
  request,
  offers,
  reload,
}: {
  request: ShoppingRequest;
  offers: Offer[];
  reload: () => void;
}) {
  const actions = useActions(reload);
  const base = `/seller/sourcing/${request.id}/bids`;
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const lines = request.requirements.slots.flatMap((slot) => {
      const listing = form.get(`slot-${slot.slot}`);
      return listing ? [{ slot: slot.slot, listing_id: listing }] : [];
    });
    void actions.act(
      base,
      { expires_at: new Date(String(form.get("expiry"))).toISOString(), lines },
      "Bid submitted",
    );
  }
  return (
    <section className="panel grid gap-4">
      <h2 className="text-2xl font-bold text-slate-900">{request.title}</h2>
      <p>
        Budget {inr(request.requirements.budget)} · Required by{" "}
        {request.requirements.deadline}
      </p>
      <Feedback error={actions.error} message={actions.message} />
      {request.can_bid && (
        <form className="grid gap-3" onSubmit={submit}>
          {request.requirements.slots.map((slot) => {
            const matchingOffers = offers.filter(
              (offer) =>
                offer.active &&
                offer.published &&
                offer.available > 0 &&
                (!offer.category || offer.category === slot.category),
            );
            return (
              <label key={slot.slot} className="field">
                Requirement {slot.slot} · {slot.category}{" "}
                {JSON.stringify(slot.must_match)}
                <select name={`slot-${slot.slot}`}>
                  <option value="">No offer</option>
                  {matchingOffers.map((offer) => (
                    <option value={offer.id} key={offer.id}>
                      {offer.name} · {inr(offer.unit_price)} ·{" "}
                      {offer.delivery_days} days
                    </option>
                  ))}
                </select>
                {matchingOffers.length === 0 && (
                  <span className="text-sm text-stone-600">
                    No active stocked listings match {slot.category}.
                  </span>
                )}
              </label>
            );
          })}
          <Field
            label="Bid expiry"
            name="expiry"
            type="datetime-local"
            required
          />
          <button className="action" disabled={actions.busy}>
            Submit bid
          </button>
        </form>
      )}
      {request.bids.map((bid) => (
        <div key={bid.id} className="flex items-center gap-4 flex-wrap">
          <p>
            {bid.state} · {bid.lines.map((line) => line.name).join(", ")}
          </p>
          {request.can_bid && bid.state === "open" && (
            <button
              className="secondary"
              disabled={actions.busy}
              onClick={() =>
                void actions.act(
                  `${base}/${bid.id}/withdraw`,
                  {},
                  "Bid withdrawn",
                )
              }
            >
              Withdraw bid
            </button>
          )}
        </div>
      ))}
    </section>
  );
}

export function SellerSourcingPage() {
  const remote = useRemote<ShoppingRequest[]>("/seller/sourcing", true);
  const catalogue = useRemote<{ listings: Offer[] }>("/seller/catalog");
  return (
    <section className="space-y-6 py-10">
      <Link className="text-link" to="/seller/marketplace">
        Seller marketplace
      </Link>
      <h1 className="nx-page-title">Buyer requests</h1>
      <Feedback error={remote.error || catalogue.error || ""} />
      <button className="secondary" onClick={remote.reload}>
        Refresh requests
      </button>
      {remote.loading && !remote.data && (
        <p className="text-sm text-stone-600">Loading buyer requests…</p>
      )}
      {!remote.loading && remote.data?.length === 0 && (
        <p>No available buyer requests.</p>
      )}
      {remote.data?.map((request) => (
        <SellerRequest
          key={request.id}
          request={request}
          offers={catalogue.data?.listings ?? []}
          reload={remote.reload}
        />
      ))}
    </section>
  );
}
