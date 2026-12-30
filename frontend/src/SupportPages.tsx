import { useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api } from "./api";
import { useRemote, type Order, type PageResult } from "./commerce";
import {
  Badge,
  EmptyState,
  Feedback,
  Field,
  Page,
  useAction,
  type BadgeTone,
} from "./forms";
import { useMeta } from "./meta";
import { shortId } from "./OrderPages";
import { Loading, Pagination } from "./products";

type Ticket = {
  id: string;
  topic: string;
  subject: string;
  status: "open" | "answered" | "closed";
  order_id: string | null;
  customer?: string;
  created_at: string;
  updated_at: string;
  messages: {
    id: string;
    author: "customer" | "seller" | "support";
    body: string;
    created_at: string;
  }[];
};
const topics = {
  order: "An order",
  delivery: "Delivery",
  return: "A return or refund",
  payment: "Payment",
  product: "A product",
  account: "My account",
  other: "Something else",
};
const ticketStates: Record<Ticket["status"], [string, string, BadgeTone]> = {
  open: ["Waiting for a reply", "Needs a reply", "warning"],
  answered: ["Answered", "Answered", "success"],
  closed: ["Closed", "Closed", "neutral"],
};

function Status({ ticket, staff }: { ticket: Ticket; staff?: boolean }) {
  const [mine, theirs, tone] = ticketStates[ticket.status];
  return <Badge tone={tone}>{staff ? theirs : mine}</Badge>;
}

function Thread({
  ticket,
  path,
  staff,
  update,
}: {
  ticket: Ticket;
  path: string;
  staff?: "seller" | "admin";
  update: (ticket: Ticket) => void;
}) {
  const { busy, error, run } = useAction();
  const names = {
    customer: staff ? (ticket.customer ?? "Customer") : "You",
    seller: staff === "seller" ? "You" : "Seller",
    support: staff === "admin" ? "You" : "Nexora support",
  };
  return (
    <div className="thread">
      <ol>
        {ticket.messages.map((message) => (
          <li key={message.id} data-author={message.author}>
            <strong>{names[message.author]}</strong>
            <time dateTime={message.created_at}>
              {new Date(message.created_at).toLocaleString("en-IN", {
                day: "numeric",
                month: "short",
                hour: "numeric",
                minute: "2-digit",
              })}
            </time>
            <p>{message.body}</p>
          </li>
        ))}
      </ol>
      <Feedback error={error} />
      {(ticket.status !== "closed" || !staff) && (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget;
            void run(async () => {
              update(
                await api<Ticket>(`${path}/${ticket.id}/replies`, "POST", {
                  message: new FormData(form).get("message"),
                }),
              );
              form.reset();
            });
          }}
        >
          <label className="field">
            {ticket.status === "closed"
              ? "Reply to open this request again"
              : "Your reply"}
            <textarea
              name="message"
              rows={3}
              minLength={2}
              maxLength={3000}
              required
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button className="action" disabled={busy}>
              Send reply
            </button>
            {ticket.status !== "closed" && staff !== "seller" && (
              <button
                type="button"
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    update(
                      await api<Ticket>(`${path}/${ticket.id}/close`, "POST"),
                    ),
                  )
                }
              >
                {staff ? "Close request" : "This is solved"}
              </button>
            )}
          </div>
        </form>
      )}
    </div>
  );
}

function NewTicket() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const orders = useRemote<PageResult<Order>>("/orders?page=1");
  const wanted = params.get("order") ?? "";
  const { busy, error, run } = useAction();
  return (
    <form
      className="panel"
      onSubmit={(event) => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(event.currentTarget));
        void run(async () => {
          const ticket = await api<Ticket>("/support/tickets", "POST", {
            ...data,
            order_id: data.order_id || null,
          });
          navigate(`/support/${ticket.id}`);
        });
      }}
    >
      <h2>Ask support</h2>
      <Feedback error={error} />
      <label className="field">
        What is it about?
        <select name="topic" defaultValue={wanted ? "order" : "other"}>
          {Object.entries(topics).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Which order? (optional)
        <select
          name="order_id"
          key={orders.data ? "loaded" : "waiting"}
          defaultValue={wanted}
        >
          <option value="">Not about an order</option>
          {wanted &&
            !orders.data?.items.some((order) => order.id === wanted) && (
              <option value={wanted}>Order {shortId(wanted)}</option>
            )}
          {orders.data?.items.map((order) => (
            <option key={order.id} value={order.id}>
              {shortId(order.id)}: {order.items[0]?.name}
            </option>
          ))}
        </select>
      </label>
      <Field
        label="Subject"
        name="subject"
        minLength={3}
        maxLength={160}
        required
      />
      <label className="field">
        What happened?
        <textarea
          name="message"
          rows={5}
          minLength={2}
          maxLength={3000}
          required
        />
      </label>
      <p className="text-sm text-soft">
        For an order, its seller can read and answer this too. Do not include
        passwords or card numbers.
      </p>
      <button className="action" disabled={busy}>
        Send request
      </button>
    </form>
  );
}

export function SupportPage() {
  useMeta({ title: "Support requests" });
  const [page, setPage] = useState(1);
  const tickets = useRemote<PageResult<Ticket>>(
    `/support/tickets?page=${page}`,
  );
  return (
    <Page title="Contact support" wide>
      <div className="split">
        <NewTicket />
        <section>
          <h2 className="mb-4 text-2xl">Your requests</h2>
          {!tickets.data ? (
            <Loading error={tickets.error} retry={tickets.reload} />
          ) : !tickets.data.items.length ? (
            <p className="text-soft">
              You have not asked anything yet. The{" "}
              <Link className="text-link" to="/help">
                help centre
              </Link>{" "}
              answers the common questions.
            </p>
          ) : (
            <>
              <ul className="plain-rows">
                {tickets.data.items.map((ticket) => (
                  <li key={ticket.id}>
                    <Link to={`/support/${ticket.id}`}>
                      <strong>{ticket.subject}</strong>
                    </Link>
                    <Status ticket={ticket} />
                  </li>
                ))}
              </ul>
              <Pagination {...tickets.data} change={setPage} />
            </>
          )}
        </section>
      </div>
    </Page>
  );
}

export function TicketPage() {
  const { ticketId = "" } = useParams();
  const remote = useRemote<Ticket>(
    `/support/tickets/${encodeURIComponent(ticketId)}`,
  );
  const [updated, setUpdated] = useState<Ticket>();
  const ticket = updated?.id === ticketId ? updated : remote.data;
  useMeta({ title: ticket?.subject ?? "Support request" });
  return (
    <Page title={ticket?.subject ?? "Support request"}>
      {!ticket ? (
        <Loading error={remote.error} retry={remote.reload} />
      ) : (
        <>
          <div className="mb-6 flex flex-wrap items-center gap-3">
            <Status ticket={ticket} />
            {ticket.order_id && (
              <Link className="text-link" to={`/orders/${ticket.order_id}`}>
                Order {shortId(ticket.order_id)}
              </Link>
            )}
          </div>
          <Thread ticket={ticket} path="/support/tickets" update={setUpdated} />
        </>
      )}
      <Link className="text-link mt-6 inline-block" to="/support">
        All your requests
      </Link>
    </Page>
  );
}

/** The queue for people who answer: a seller sees only their own orders. */
export function TicketDesk({ role }: { role: "seller" | "admin" }) {
  useMeta({ title: "Support requests" });
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const path = `/${role}/tickets`;
  const query = new URLSearchParams({ page: params.get("page") ?? "1" });
  if (role === "admin" && status) query.set("status", status);
  const tickets = useRemote<PageResult<Ticket>>(`${path}?${query}`, true);
  const [changed, setChanged] = useState<Record<string, Ticket>>({});
  return (
    <section>
      <h1 className="nx-page-title mb-6">Support requests</h1>
      {role === "admin" && (
        <label className="field mb-6 max-w-60">
          Status
          <select
            value={status}
            onChange={(event) =>
              setParams(
                event.target.value ? { status: event.target.value } : {},
              )
            }
          >
            <option value="">Any status</option>
            <option value="open">Needs a reply</option>
            <option value="answered">Answered</option>
            <option value="closed">Closed</option>
          </select>
        </label>
      )}
      {!tickets.data ? (
        <Loading error={tickets.error} retry={tickets.reload} />
      ) : !tickets.data.items.length ? (
        <EmptyState
          title="No requests here"
          description={
            role === "seller"
              ? "Questions about your orders appear here."
              : "Every request with this status has been dealt with."
          }
        />
      ) : (
        <>
          <div className="grid gap-3">
            {tickets.data.items.map((row) => {
              const ticket = changed[row.id] ?? row;
              return (
                <details key={ticket.id} className="ticket">
                  <summary>
                    <span className="min-w-0 flex-1">
                      <strong>{ticket.subject}</strong>
                      <small>
                        {ticket.customer},{" "}
                        {topics[ticket.topic as keyof typeof topics]}
                      </small>
                    </span>
                    <Status ticket={ticket} staff />
                  </summary>
                  {ticket.order_id && (
                    <Link
                      className="text-link"
                      to={`/${role}/orders/${ticket.order_id}`}
                    >
                      Open order {shortId(ticket.order_id)}
                    </Link>
                  )}
                  <Thread
                    ticket={ticket}
                    path={path}
                    staff={role}
                    update={(next) =>
                      setChanged((old) => ({ ...old, [next.id]: next }))
                    }
                  />
                </details>
              );
            })}
          </div>
          <Pagination
            {...tickets.data}
            change={(page) =>
              setParams({
                ...(status && { status }),
                page: String(page),
              })
            }
          />
        </>
      )}
    </section>
  );
}
