import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import {
  day,
  price,
  useRemote,
  type PageResult,
  type Product,
} from "./commerce";
import { EmptyState, Feedback, Page, useAction } from "./forms";
import { useMeta } from "./meta";
import { Loading, Pagination } from "./products";
import { useShopper } from "./shopper";

type Notice = {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  read: boolean;
  created_at: string;
};
type Alert = {
  id: string;
  kind: "price" | "stock";
  target: string | null;
  triggered_at: string | null;
  product: Product;
};

export function NotificationsPage() {
  useMeta({ title: "Notifications" });
  const { setUnread } = useShopper();
  const [page, setPage] = useState(1);
  const notices = useRemote<PageResult<Notice> & { unread: number }>(
    `/notifications?page=${page}`,
  );
  const alerts = useRemote<Alert[]>("/alerts", true);
  const { busy, error, run } = useAction();
  const waiting = notices.data?.unread ?? 0;

  // Opening the page counts as reading it. The rows keep their mark this once.
  useEffect(() => {
    if (!waiting) return;
    void api("/notifications/read", "POST").then(
      () => setUnread(0),
      () => undefined,
    );
  }, [waiting, setUnread]);

  return (
    <Page title="Notifications">
      {!notices.data ? (
        <Loading error={notices.error} retry={notices.reload} />
      ) : !notices.data.items.length ? (
        <EmptyState
          title="Nothing new"
          description="Order updates, price alerts and support replies appear here."
        />
      ) : (
        <>
          <ul className="notices">
            {notices.data.items.map((notice) => {
              const inside = (
                <>
                  <strong>{notice.title}</strong>
                  <span>{notice.body}</span>
                  <small>{day(notice.created_at)}</small>
                </>
              );
              return (
                <li key={notice.id} data-new={!notice.read || undefined}>
                  {notice.link ? (
                    <Link to={notice.link}>{inside}</Link>
                  ) : (
                    <div>{inside}</div>
                  )}
                </li>
              );
            })}
          </ul>
          <Pagination {...notices.data} change={setPage} />
        </>
      )}
      <section className="mt-12" hidden={!notices.data && !notices.error}>
        <h2 className="mb-4 text-2xl">Price and stock alerts</h2>
        <Feedback error={error} />
        {!alerts.data ? (
          <Loading error={alerts.error} retry={alerts.reload} />
        ) : !alerts.data.length ? (
          <p className="text-soft">
            You have no alerts. Set one on any product page.
          </p>
        ) : (
          <ul className="plain-rows">
            {alerts.data.map((alert) => (
              <li key={alert.id}>
                <span>
                  <Link to={`/shop/${alert.product.slug}`}>
                    <strong>{alert.product.name}</strong>
                  </Link>
                  <small>
                    {alert.kind === "price"
                      ? `When it costs ${price(alert.target ?? 0)} or less`
                      : "When it is back in stock"}
                    {alert.triggered_at &&
                      `. Last sent ${day(alert.triggered_at)}`}
                  </small>
                </span>
                <button
                  className="text-link"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api(`/alerts/${alert.id}`, "DELETE");
                      alerts.reload();
                    })
                  }
                >
                  Remove
                  <span className="sr-only">
                    {" "}
                    alert for {alert.product.name}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <p className="mt-8 text-soft">
        Choose what you hear about in{" "}
        <Link className="text-link" to="/account#notifications">
          your account
        </Link>
        .
      </p>
    </Page>
  );
}
