import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "./api";
import {
  day,
  plural,
  price,
  useRemote,
  type Category,
  type PageResult,
} from "./commerce";
import { Badge, EmptyState, Feedback, Field, useAction } from "./forms";
import { useMeta } from "./meta";
import { Loading, Pagination } from "./products";

type Promotion = {
  id: string;
  code: string;
  description: string;
  percent: number | null;
  amount: string | null;
  minimum_subtotal: string;
  starts_at: string;
  ends_at: string;
  max_redemptions: number | null;
  per_customer: number;
  active: boolean;
  used: number;
};

export function AdminPromotions() {
  useMeta({ title: "Promotions" });
  const promotions = useRemote<Promotion[]>("/admin/promotions", true);
  const { busy, error, message, run } = useAction();
  const [kind, setKind] = useState<"percent" | "amount">("percent");
  const now = Date.now();
  return (
    <section>
      <h1 className="nx-page-title mb-6">Promotions</h1>
      <Feedback error={error} message={message} />
      <div className="split">
        <form
          className="panel"
          onSubmit={(event) => {
            event.preventDefault();
            const node = event.currentTarget;
            const form = Object.fromEntries(new FormData(node));
            void run(async () => {
              await api("/admin/promotions", "POST", {
                code: String(form.code).toUpperCase(),
                description: form.description,
                [kind]: kind === "percent" ? Number(form.value) : form.value,
                minimum_subtotal: form.minimum_subtotal || "0",
                starts_at: new Date(String(form.starts_at)).toISOString(),
                ends_at: new Date(String(form.ends_at)).toISOString(),
                max_redemptions: form.max_redemptions
                  ? Number(form.max_redemptions)
                  : null,
                per_customer: Number(form.per_customer),
              });
              promotions.reload();
              node.reset();
            }, "Promotion created.");
          }}
        >
          <h2>New promotion</h2>
          <Field
            label="Code"
            name="code"
            pattern="[A-Za-z0-9]{3,24}"
            title="Three to 24 letters or numbers"
            required
          />
          <Field
            label="What shoppers see"
            name="description"
            minLength={3}
            maxLength={200}
            required
          />
          <div className="grid w-full grid-cols-2 gap-3">
            <label className="field">
              Type
              <select
                value={kind}
                onChange={(event) =>
                  setKind(event.target.value as "percent" | "amount")
                }
              >
                <option value="percent">Percent off</option>
                <option value="amount">Rupees off</option>
              </select>
            </label>
            <Field
              label={kind === "percent" ? "Percent" : "Amount ₹"}
              name="value"
              type="number"
              min={1}
              max={kind === "percent" ? 90 : 1000000}
              required
            />
            <Field
              label="Starts"
              name="starts_at"
              type="datetime-local"
              required
            />
            <Field label="Ends" name="ends_at" type="datetime-local" required />
            <Field
              label="Smallest cart ₹"
              name="minimum_subtotal"
              type="number"
              min={0}
            />
            <Field
              label="Uses for each customer"
              name="per_customer"
              type="number"
              min={1}
              max={100}
              defaultValue={1}
              required
            />
          </div>
          <Field
            label="Most uses in total (empty for no limit)"
            name="max_redemptions"
            type="number"
            min={1}
          />
          <button className="action" disabled={busy}>
            Create promotion
          </button>
        </form>
        <div>
          {!promotions.data ? (
            <Loading error={promotions.error} retry={promotions.reload} />
          ) : !promotions.data.length ? (
            <EmptyState title="No promotions yet" />
          ) : (
            <ul className="plain-rows">
              {promotions.data.map((row) => {
                const over = new Date(row.ends_at).getTime() < now;
                return (
                  <li key={row.id}>
                    <span>
                      <strong>{row.code}</strong>
                      <small>
                        {row.percent ? `${row.percent}% off` : null}
                        {row.amount ? `${price(row.amount)} off` : null}
                        {Number(row.minimum_subtotal) > 0 &&
                          ` from ${price(row.minimum_subtotal)}`}
                        , {day(row.starts_at)} to {day(row.ends_at)}. Used{" "}
                        {plural(row.used, "time")}
                        {row.max_redemptions && ` of ${row.max_redemptions}`}.
                      </small>
                    </span>
                    {over ? (
                      <Badge>Ended</Badge>
                    ) : (
                      <button
                        className="secondary"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await api(`/admin/promotions/${row.id}`, "PUT", {
                              active: !row.active,
                            });
                            promotions.reload();
                          })
                        }
                      >
                        {row.active ? "Pause" : "Resume"}
                        <span className="sr-only"> {row.code}</span>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

type Review = {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  author: string;
  created_at: string;
  product: string;
  product_slug: string;
};

export function AdminReviews() {
  useMeta({ title: "Reviews" });
  const [status, setStatus] = useState<"published" | "hidden">("published");
  const [page, setPage] = useState(1);
  const reviews = useRemote<PageResult<Review>>(
    `/admin/reviews?status=${status}&page=${page}`,
  );
  const { busy, error, run } = useAction();
  return (
    <section>
      <h1 className="nx-page-title mb-6">Reviews</h1>
      <label className="field mb-6 max-w-60">
        Show
        <select
          value={status}
          onChange={(event) => {
            setStatus(event.target.value as "published" | "hidden");
            setPage(1);
          }}
        >
          <option value="published">Published</option>
          <option value="hidden">Hidden</option>
        </select>
      </label>
      <Feedback error={error} />
      {!reviews.data ? (
        <Loading error={reviews.error} retry={reviews.reload} />
      ) : !reviews.data.items.length ? (
        <EmptyState title="No reviews here" />
      ) : (
        <>
          <ul className="plain-rows">
            {reviews.data.items.map((review) => (
              <li key={review.id}>
                <span>
                  <span className="stars">
                    <span aria-hidden="true">{"★".repeat(review.rating)}</span>
                    <span className="sr-only">{review.rating} out of 5</span>
                  </span>
                  <strong>{review.title}</strong>
                  <span className="block">{review.body}</span>
                  <small>
                    {review.author} on{" "}
                    <Link to={`/shop/${review.product_slug}`}>
                      {review.product}
                    </Link>
                    , {day(review.created_at)}
                  </small>
                </span>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api(`/admin/reviews/${review.id}`, "PUT", {
                        status: status === "published" ? "hidden" : "published",
                      });
                      reviews.reload();
                    })
                  }
                >
                  {status === "published" ? "Hide" : "Publish"}
                  <span className="sr-only"> review by {review.author}</span>
                </button>
              </li>
            ))}
          </ul>
          <Pagination {...reviews.data} change={setPage} />
        </>
      )}
    </section>
  );
}

export function AdminCategories() {
  useMeta({ title: "Categories" });
  const categories = useRemote<Category[]>("/admin/categories", true);
  const { busy, error, message, run } = useAction();
  return (
    <section>
      <h1 className="nx-page-title mb-3">Categories</h1>
      <p className="mb-6 max-w-prose text-soft">
        A hidden category leaves the menus and filters. Its product pages keep
        working.
      </p>
      <Feedback error={error} message={message} />
      {!categories.data ? (
        <Loading error={categories.error} retry={categories.reload} />
      ) : (
        <div className="grid gap-3">
          {categories.data.map((row) => (
            <form
              key={`${row.slug}-${row.name}-${row.hidden}`}
              className="category-row"
              onSubmit={(event) => {
                event.preventDefault();
                const form = new FormData(event.currentTarget);
                void run(async () => {
                  await api(`/admin/categories/${row.slug}`, "PUT", {
                    name: form.get("name"),
                    hidden: form.get("hidden") === "on",
                  });
                  categories.reload();
                }, "Category saved.");
              }}
            >
              <Field
                label={`Name (${plural(row.products ?? 0, "product")})`}
                name="name"
                minLength={2}
                maxLength={80}
                defaultValue={row.name}
                required
              />
              <label className="switch">
                <input
                  type="checkbox"
                  name="hidden"
                  defaultChecked={row.hidden}
                />
                Hidden
              </label>
              <button className="secondary" disabled={busy}>
                Save<span className="sr-only"> {row.name}</span>
              </button>
            </form>
          ))}
        </div>
      )}
    </section>
  );
}

type Audit = {
  id: string;
  at: string;
  action: string;
  actor: string | null;
  role: string | null;
  subject_id: string;
};
const actionGroups = {
  "": "Everything",
  user: "New accounts",
  session: "Sign-ins",
  password: "Password changes",
  recovery: "Account recovery",
  seller: "Sellers",
  product: "Products",
  category: "Categories",
  checkout: "Checkouts",
  order: "Orders",
  return: "Returns",
  promotion: "Promotions",
  review: "Reviews",
  support: "Support",
};

export function AdminAudit() {
  useMeta({ title: "History" });
  const [params, setParams] = useSearchParams();
  const action = params.get("action") ?? "";
  const query = new URLSearchParams({ page: params.get("page") ?? "1" });
  if (action) query.set("action", action);
  const entries = useRemote<PageResult<Audit>>(`/admin/audit?${query}`);
  return (
    <section>
      <h1 className="nx-page-title mb-6">History</h1>
      <label className="field mb-6 max-w-60">
        Show
        <select
          value={action}
          onChange={(event) =>
            setParams(event.target.value ? { action: event.target.value } : {})
          }
        >
          {Object.entries(actionGroups).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {!entries.data ? (
        <Loading error={entries.error} retry={entries.reload} />
      ) : !entries.data.items.length ? (
        <EmptyState title="Nothing recorded" />
      ) : (
        <>
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">When</th>
                  <th scope="col">What</th>
                  <th scope="col">Who</th>
                  <th scope="col">Record</th>
                </tr>
              </thead>
              <tbody>
                {entries.data.items.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      {new Date(entry.at).toLocaleString("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </td>
                    <td>{entry.action.replaceAll(/[._]/g, " ")}</td>
                    <td>
                      {entry.actor ?? "Nexora"}
                      {entry.role && ` (${entry.role.toLowerCase()})`}
                    </td>
                    <td className="nx-num">{entry.subject_id.slice(0, 8)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            {...entries.data}
            change={(page) =>
              setParams({ ...(action && { action }), page: String(page) })
            }
          />
        </>
      )}
    </section>
  );
}

type Health = {
  environment: string;
  database: { state: string; migration: string | null; vector_search: boolean };
  redis: string;
  twin_queue: { mode: string; waiting: number; failed: number };
  intelligence: {
    enabled: boolean;
    model: string | null;
    detail: { state?: string };
  };
  payments: string;
  email: string;
};

export function AdminHealth() {
  useMeta({ title: "Service health" });
  const health = useRemote<Health>("/admin/health", true);
  const index = useAction();
  const data = health.data;
  const rows: [string, string, boolean | null][] = data
    ? [
        ["API", `answering, ${data.environment} mode`, true],
        [
          "Database",
          `${data.database.state}, schema ${data.database.migration ?? "unknown"}`,
          data.database.state === "ready",
        ],
        [
          "Vector search",
          data.database.vector_search ? "installed" : "not installed",
          data.database.vector_search,
        ],
        ["Redis", data.redis, data.redis === "ready" ? true : null],
        [
          "Setup monitoring",
          `${data.twin_queue.waiting} waiting, ${data.twin_queue.failed} failed (${data.twin_queue.mode})`,
          data.twin_queue.failed === 0,
        ],
        [
          "Photo and meaning search",
          data.intelligence.enabled
            ? (data.intelligence.detail.state ?? "on").replaceAll("_", " ")
            : "switched off",
          data.intelligence.enabled
            ? data.intelligence.detail.state === "ready"
            : null,
        ],
        ["Payments", data.payments, null],
        ["Email", data.email, null],
      ]
    : [];
  return (
    <section>
      <div className="desk-head">
        <h1 className="nx-page-title">Service health</h1>
        <button className="secondary" onClick={health.reload}>
          Check again
        </button>
      </div>
      {!data ? (
        <Loading error={health.error} retry={health.reload} />
      ) : (
        <ul className="plain-rows">
          {rows.map(([name, text, good]) => (
            <li key={name}>
              <span>
                <strong>{name}</strong>
                <small>{text}</small>
              </span>
              <Badge
                tone={good === null ? "neutral" : good ? "success" : "danger"}
              >
                {good === null ? "Note" : good ? "Good" : "Needs attention"}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      <h2 className="mb-2 mt-10 text-xl">Search index</h2>
      <p className="mb-4 max-w-prose text-soft">
        Photo and meaning search read an index of the catalogue. Ask for a scan
        after many products change.
      </p>
      <Feedback error={index.error} message={index.message} />
      <button
        className="secondary"
        disabled={index.busy}
        onClick={() =>
          void index.run(
            () => api("/admin/intelligence/reindex", "POST"),
            "Catalogue index scan requested.",
          )
        }
      >
        Request index scan
      </button>
    </section>
  );
}

type Recovery = {
  id: string;
  email: string;
  display_name: string;
  requested_at: string;
  expires_at: string | null;
};

export function AdminRecovery() {
  useMeta({ title: "Account recovery" });
  const requests = useRemote<Recovery[]>("/admin/recovery", true);
  const { busy, error, run } = useAction();
  const [issued, setIssued] = useState<{ name: string; link: string }>();
  return (
    <section>
      <h1 className="nx-page-title mb-3">Account recovery</h1>
      <p className="mb-6 max-w-prose text-soft">
        Check who is asking before you hand over a link. Anyone who has the link
        can set a new password. It works once and expires after 30 minutes.
      </p>
      <Feedback error={error} />
      {issued && (
        <div className="panel mb-6" role="status">
          <h2>Link for {issued.name}</h2>
          <p>This is shown once and is not stored.</p>
          <input
            className="w-full"
            readOnly
            value={issued.link}
            aria-label="Recovery link"
            onFocus={(event) => event.target.select()}
          />
          <button className="secondary" onClick={() => setIssued(undefined)}>
            Done
          </button>
        </div>
      )}
      {!requests.data ? (
        <Loading error={requests.error} retry={requests.reload} />
      ) : !requests.data.length ? (
        <EmptyState title="No one is waiting" />
      ) : (
        <ul className="plain-rows">
          {requests.data.map((row) => (
            <li key={row.id}>
              <span>
                <strong>{row.display_name}</strong>
                <small>
                  {row.email}, asked {day(row.requested_at)}
                  {row.expires_at && ", link already given"}
                </small>
              </span>
              <span className="flex flex-wrap gap-2">
                <button
                  className="action"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const { link } = await api<{ link: string }>(
                        `/admin/recovery/${row.id}/link`,
                        "POST",
                      );
                      setIssued({ name: row.display_name, link });
                      requests.reload();
                    })
                  }
                >
                  {row.expires_at ? "Make a new link" : "Make a link"}
                </button>
                <button
                  className="secondary"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api(`/admin/recovery/${row.id}`, "DELETE");
                      requests.reload();
                    })
                  }
                >
                  Dismiss
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
