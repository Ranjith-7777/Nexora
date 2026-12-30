import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Address } from "./api";
import { addressText } from "./AddressForm";
import { singular } from "./BuildPage";
import {
  categoryName,
  day,
  plural,
  price,
  useRemote,
  type Offer,
  type Order,
} from "./commerce";
import {
  Badge,
  EmptyState,
  Feedback,
  Field,
  useAction,
  type BadgeTone,
} from "./forms";
import { useMeta } from "./meta";
import { Loading } from "./products";
import { editable, moment, SetupHead, wish, type Mission } from "./setups";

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
      subtotal: string;
    }[];
  };
};
type Asked = {
  slot: number;
  category: string;
  must_match: Record<string, string>;
  prefer?: Record<string, string>;
  owned_product_id?: string | null;
};
type ShoppingRequest = {
  id: string;
  title: string;
  state: string;
  expires_at: string;
  requirements: { budget: string; deadline: string; slots: Asked[] };
  bids: Bid[];
  can_bid?: boolean;
  /** The version of the setup that sellers were asked about. */
  revision?: number;
  compositions?: Composition[];
};
const states: Record<string, [string, BadgeTone]> = {
  open: ["Open", "success"],
  outdated: ["Out of date", "warning"],
  accepted: ["Accepted", "success"],
  closed: ["Closed", "neutral"],
  expired: ["Ended", "neutral"],
  withdrawn: ["Withdrawn", "neutral"],
  quoted: ["Ready to accept", "accent"],
  purchasing: ["Ordering", "accent"],
  confirmed: ["Ordered", "success"],
  partial: ["Partly delivered", "accent"],
  fulfilled: ["Delivered", "success"],
  failed: ["Order did not go through", "danger"],
  at_risk: ["Needs attention", "warning"],
  compensated: ["Cancelled", "neutral"],
};
function State({ value }: { value: string }) {
  const [word, tone] = states[value] ?? [value, "neutral"];
  return <Badge tone={tone}>{word}</Badge>;
}
const wants = (slot: Asked) =>
  Object.entries(slot.must_match)
    .map(([key, value]) => wish(key, value))
    .join(", ");
type Actions = {
  busy: boolean;
  send: (path: string, data: object, done: string) => Promise<boolean>;
};

function Combined({
  item,
  open,
  base,
  addresses,
  busy,
  send,
}: {
  item: Composition;
  open: boolean;
  base: string;
  addresses: Address[];
} & Actions) {
  const [address, setAddress] = useState("");
  const path = `${base}/compositions/${item.id}`;
  const payable =
    ["accepted", "failed"].includes(item.state) && item.attempts.length < 3;
  const failure = item.attempts.at(-1)?.details.reason;
  return (
    <article
      className="option"
      data-chosen={item.state !== "quoted" || undefined}
    >
      <header>
        <div>
          <h3>These quotes together</h3>
          <p className="option-price">{price(item.bundle.cost)}</p>
        </div>
        <State value={item.state} />
      </header>
      <ul className="plan-list">
        {item.bundle.lines.map((line) => (
          <li key={line.listing_id}>
            <span className="min-w-0 flex-1">
              <strong>{line.name}</strong>
              <small>
                {line.quantity > 1 && `${line.quantity} of these, `}from{" "}
                {line.seller}
              </small>
            </span>
            <span className="nx-num">{price(line.subtotal)}</span>
          </li>
        ))}
      </ul>
      <p className="text-soft">
        {plural(item.bundle.vendor_count, "seller")}, all here within{" "}
        {plural(item.bundle.delivery_days, "day")}
      </p>
      {item.state === "quoted" && open && (
        <button
          type="button"
          className="action"
          disabled={busy}
          onClick={() =>
            void send(
              `${path}/accept`,
              { confirm: true },
              "Accepted. Nothing is ordered until you check out below.",
            )
          }
        >
          Accept these quotes
        </button>
      )}
      {item.state === "failed" && failure && (
        <p className="problem">{failure}</p>
      )}
      {payable &&
        (addresses.length ? (
          <div className="grid w-full gap-3">
            <label className="field">
              Deliver to
              <select
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              >
                <option value="">Choose an address</option>
                {addresses.map((entry) => (
                  <option value={entry.id} key={entry.id}>
                    {addressText(entry)}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="action justify-self-start"
              disabled={busy || !address}
              onClick={() =>
                void send(
                  `${path}/purchase`,
                  {
                    key: crypto.randomUUID(),
                    address_id: address,
                    simulation: "success",
                  },
                  "",
                )
              }
            >
              Place simulated order
            </button>
          </div>
        ) : (
          <p>
            Add a delivery address first.{" "}
            <Link className="text-link" to="/account#addresses">
              Go to my addresses
            </Link>
          </p>
        ))}
      {item.orders.map((order) => (
        <p key={order.id}>
          <Link className="text-link" to={`/orders/${order.id}`}>
            Order from {order.seller}
          </Link>
          , {order.status}, {price(order.total)}
        </p>
      ))}
      {item.orders.some((order) => order.status === "confirmed") && (
        <button
          type="button"
          className="text-link"
          disabled={busy}
          onClick={() =>
            void send(
              `${path}/compensate`,
              { confirm: true },
              "Orders that had not been sent are cancelled.",
            )
          }
        >
          Cancel what has not been sent
        </button>
      )}
    </article>
  );
}

function RequestCard({
  request,
  current,
  addresses,
  reload,
}: {
  request: ShoppingRequest;
  /** Whether the setup is still as it was when sellers were asked. */
  current: boolean;
  addresses: Address[];
  reload: () => void;
}) {
  const { busy, error, message, run } = useAction();
  const [ticked, setTicked] = useState<string[]>([]);
  const base = `/sourcing/${request.id}`;
  const open = request.state === "open" && current;
  const [gap, setGap] = useState("");
  const send: Actions["send"] = (path, data, done) =>
    run(async () => {
      await api(path, "POST", data);
      reload();
    }, done);
  // A quote that was withdrawn or ended meanwhile no longer counts.
  const chosen = ticked.filter((id) =>
    request.bids.some((bid) => bid.id === id && bid.state === "open"),
  );
  function whyNot() {
    const quoted = new Set(
      request.bids
        .filter((bid) => chosen.includes(bid.id))
        .flatMap((bid) => bid.lines.map((line) => line.slot)),
    );
    const missing = request.requirements.slots.filter(
      (item) => !item.owned_product_id && !quoted.has(item.slot),
    );
    return missing.length
      ? `These quotes do not cover everything. Still without a quote: ${missing.map((item) => singular(item.category).toLowerCase()).join(", ")}.`
      : "Together these quotes do not meet the budget, the date or the room.";
  }
  const slot = (number: number) =>
    request.requirements.slots.find((item) => item.slot === number);
  return (
    <section className="panel">
      <header className="flex w-full flex-wrap items-start justify-between gap-2">
        <h2>{request.title}</h2>
        <State
          value={
            request.state === "open" && !current ? "outdated" : request.state
          }
        />
      </header>
      <p className="text-soft">
        Asking for{" "}
        {request.requirements.slots
          .map((item) => singular(item.category).toLowerCase())
          .join(", ")}
        .{" "}
        {request.state === "open" &&
          (open
            ? `Closes ${moment(request.expires_at)}`
            : "The setup changed since, so sellers can no longer answer. Ask again for the new version.")}
      </p>
      <Feedback error={error} message={message} />
      {!request.bids.length ? (
        <p>{open ? "No quotes yet." : "No quotes came in."}</p>
      ) : (
        <div className="scroll-x">
          <table className="data-table">
            <caption className="sr-only">Quotes for {request.title}</caption>
            <thead>
              <tr>
                <th scope="col">Quote</th>
                <th scope="col">For</th>
                <th scope="col">Price</th>
                <th scope="col">Arrives</th>
              </tr>
            </thead>
            {request.bids.map((bid) => {
              const live = open && bid.state === "open";
              return (
                <tbody key={bid.id}>
                  {bid.lines.map((line, index) => (
                    <tr key={line.slot} data-off={!live || undefined}>
                      <td>
                        {index === 0 ? (
                          <label className="tick-line">
                            <input
                              type="checkbox"
                              disabled={!live}
                              checked={chosen.includes(bid.id)}
                              onChange={(event) =>
                                setTicked(
                                  event.target.checked
                                    ? [...chosen, bid.id]
                                    : chosen.filter((id) => id !== bid.id),
                                )
                              }
                            />
                            <span>
                              <strong>{line.seller}</strong>
                              <small>
                                {line.name}
                                {!live &&
                                  `. ${states[bid.state]?.[0] ?? bid.state}`}
                              </small>
                            </span>
                          </label>
                        ) : (
                          <small className="tick-pad">{line.name}</small>
                        )}
                      </td>
                      <td>{singular(slot(line.slot)?.category ?? "")}</td>
                      <td>{price(line.unit_price)}</td>
                      <td>{plural(line.delivery_days, "day")}</td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
          </table>
        </div>
      )}
      {open && (
        <div className="flex flex-wrap items-center gap-3">
          {request.bids.length > 0 && (
            <button
              type="button"
              className="action"
              disabled={busy || !chosen.length}
              onClick={() =>
                void run(async () => {
                  setGap("");
                  const made = await api<{ compositions: unknown[] }>(
                    `${base}/compose`,
                    "POST",
                    { bid_ids: chosen },
                  );
                  if (!made.compositions.length) setGap(whyNot());
                  reload();
                })
              }
            >
              See {chosen.length === 1 ? "this quote" : "these together"}
            </button>
          )}
          <button
            type="button"
            className="text-link"
            disabled={busy}
            onClick={() => void send(`${base}/close`, {}, "Request closed.")}
          >
            Stop asking
          </button>
        </div>
      )}
      {gap && (
        <p className="note w-full" role="status">
          {gap}
        </p>
      )}
      {request.compositions?.map((item) => (
        <Combined
          key={item.id}
          item={item}
          open={open}
          base={base}
          addresses={addresses}
          busy={busy}
          send={send}
        />
      ))}
    </section>
  );
}

export function SourcingPage() {
  const { missionId } = useParams();
  const path = `/missions/${missionId}/sourcing`;
  const mission = useRemote<Mission>(`/missions/${missionId}`);
  const requests = useRemote<ShoppingRequest[]>(path, true);
  const addresses = useRemote<Address[]>("/account/addresses");
  const sellers =
    useRemote<{ id: string; business_name: string }[]>("/sourcing/sellers");
  const { busy, error, message, run } = useAction();
  useMeta({
    title: `Ask sellers${mission.data ? `, ${mission.data.title}` : ""}`,
  });
  function publish(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      await api(path, "POST", {
        title: data.get("title"),
        expires_at: new Date(String(data.get("expiry"))).toISOString(),
        invitations: data.getAll("seller"),
      });
      form.reset();
      requests.reload();
    }, "Sellers have been asked.");
  }
  const wanted = mission.data?.requirements.slots.filter(
    (slot) => !slot.owned_product_id,
  );
  return (
    <section className="setups-page">
      <SetupHead
        id={missionId!}
        name={mission.data?.title}
        title="Ask sellers"
        text="Let sellers quote for your list. They never see your name or address."
      />
      <Feedback
        error={error || sellers.error || addresses.error || ""}
        message={message}
      />
      <div className="setup-layout even">
        <div className="grid content-start gap-6">
          {!requests.data ? (
            <Loading error={requests.error} retry={requests.reload} />
          ) : requests.data.length ? (
            <>
              {requests.data.map((request) => (
                <RequestCard
                  key={request.id}
                  request={request}
                  current={
                    !mission.data ||
                    (mission.data.revision === request.revision &&
                      editable(mission.data.state))
                  }
                  addresses={addresses.data ?? []}
                  reload={requests.reload}
                />
              ))}
              <button
                type="button"
                className="secondary justify-self-start"
                onClick={requests.reload}
              >
                Check for new quotes
              </button>
            </>
          ) : (
            <EmptyState
              title="Nobody has been asked yet"
              description="Quotes appear here side by side, with price and delivery time."
            />
          )}
        </div>
        <form className="panel" onSubmit={publish}>
          <h2>Ask for quotes</h2>
          {wanted && (
            <p className="text-soft">
              {wanted.length
                ? `You will ask about: ${wanted.map((slot) => singular(slot.category).toLowerCase()).join(", ")}.`
                : "Add items to this setup first."}
            </p>
          )}
          <Field
            label="Title sellers will see"
            name="title"
            required
            maxLength={120}
            placeholder="Chair and desk for a small room"
          />
          <Field
            label="Take quotes until"
            type="datetime-local"
            name="expiry"
            required
          />
          {sellers.data && sellers.data.length > 0 && (
            <fieldset className="choice">
              <legend>
                Who to ask <small>Leave empty to ask every seller</small>
              </legend>
              {sellers.data.map((seller) => (
                <label key={seller.id}>
                  <input type="checkbox" name="seller" value={seller.id} />
                  {seller.business_name}
                </label>
              ))}
            </fieldset>
          )}
          <button className="action" disabled={busy || !wanted?.length}>
            Ask sellers
          </button>
        </form>
      </div>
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
  const { busy, error, message, run } = useAction();
  const base = `/seller/sourcing/${request.id}/bids`;
  const send = (path: string, data: object, done: string) =>
    run(async () => {
      await api(path, "POST", data);
      reload();
    }, done);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void send(
      base,
      {
        expires_at: new Date(String(form.get("expiry"))).toISOString(),
        lines: request.requirements.slots.flatMap((slot) => {
          const listing = form.get(`slot-${slot.slot}`);
          return listing ? [{ slot: slot.slot, listing_id: listing }] : [];
        }),
      },
      "Quote sent.",
    );
  }
  return (
    <section className="panel">
      <h2>{request.title}</h2>
      <p>
        Budget {price(request.requirements.budget)}, needed by{" "}
        {day(request.requirements.deadline)}. Closes{" "}
        {moment(request.expires_at)}.
      </p>
      <Feedback error={error} message={message} />
      {request.can_bid && (
        <form className="grid w-full gap-4" onSubmit={submit}>
          {request.requirements.slots.map((slot) => {
            const fits = offers.filter(
              (offer) =>
                offer.active &&
                offer.published &&
                offer.available > 0 &&
                (!offer.category || offer.category === slot.category),
            );
            return (
              <label key={slot.slot} className="field">
                <span>
                  {singular(slot.category)}
                  {wants(slot) && `. Must have ${wants(slot)}`}
                </span>
                <select name={`slot-${slot.slot}`}>
                  <option value="">Do not quote for this</option>
                  {fits.map((offer) => (
                    <option value={offer.id} key={offer.id}>
                      {offer.name}, {price(offer.unit_price)},{" "}
                      {plural(offer.delivery_days, "day")}
                    </option>
                  ))}
                </select>
                {!fits.length && (
                  <span className="text-sm text-soft">
                    You have nothing in stock under{" "}
                    {categoryName(slot.category).toLowerCase()}.
                  </span>
                )}
              </label>
            );
          })}
          <Field
            label="Quote is valid until"
            name="expiry"
            type="datetime-local"
            required
          />
          <button className="action justify-self-start" disabled={busy}>
            Send quote
          </button>
        </form>
      )}
      {request.bids.length > 0 && (
        <ul className="grid w-full gap-3">
          {request.bids.map((bid) => (
            <li key={bid.id} className="flex flex-wrap items-center gap-3">
              <State value={bid.state} />
              <span className="min-w-0 flex-1">
                {bid.lines
                  .map((line) => `${line.name}, ${price(line.unit_price)}`)
                  .join("; ")}
              </span>
              {request.can_bid && bid.state === "open" && (
                <button
                  type="button"
                  className="text-link"
                  disabled={busy}
                  onClick={() =>
                    void send(
                      `${base}/${bid.id}/withdraw`,
                      {},
                      "Quote withdrawn.",
                    )
                  }
                >
                  Withdraw
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function SellerSourcingPage() {
  useMeta({ title: "Buyer requests" });
  const requests = useRemote<ShoppingRequest[]>("/seller/sourcing", true);
  const catalogue = useRemote<{ listings: Offer[] }>("/seller/catalog");
  return (
    <section className="grid gap-6">
      <header className="desk-head">
        <div>
          <h1 className="nx-page-title">Buyer requests</h1>
          <p className="lead">
            Shoppers looking for a price. Quote from your own listings.
          </p>
        </div>
        <button type="button" className="secondary" onClick={requests.reload}>
          Refresh
        </button>
      </header>
      <Feedback error={catalogue.error ?? ""} />
      {!requests.data ? (
        <Loading error={requests.error} retry={requests.reload} />
      ) : requests.data.length ? (
        requests.data.map((request) => (
          <SellerRequest
            key={request.id}
            request={request}
            offers={catalogue.data?.listings ?? []}
            reload={requests.reload}
          />
        ))
      ) : (
        <EmptyState
          title="No open requests"
          description="Requests appear here when a shopper asks sellers like you for a quote."
        />
      )}
    </section>
  );
}
