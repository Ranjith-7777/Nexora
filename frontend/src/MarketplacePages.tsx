import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage, type SellerProfile } from "./api";
import { useAuth } from "./auth";
import { day, inr, useRemote, type Order, type PageResult } from "./commerce";
import { Badge, EmptyState, Feedback, Field, Page } from "./forms";
import { useMeta } from "./meta";
import { OrderBadge } from "./OrderPages";
import { Loading } from "./products";

type MissionSummary = {
  id: string;
  title: string;
  domain: "pc" | "home";
  budget: string;
  state: string;
  deadline: string;
};

type Tile = [to: string, title: string, text: string];
const tiles: Record<string, Tile[]> = {
  CUSTOMER: [
    ["/account", "Account profile", "Addresses, password and devices"],
    ["/saved", "Saved", "Lists and setups you kept"],
    ["/build", "Build within my budget", "Plan a desk or a room"],
    ["/support", "Support requests", "Ask about an order"],
    ["/seller/onboarding", "Seller onboarding", "Apply to sell on Nexora"],
  ],
  SELLER: [
    ["/seller/marketplace", "Seller marketplace", "Products and listings"],
    ["/seller/orders", "Orders to fulfil", "Ship, deliver and handle returns"],
    ["/seller/reports", "Reports", "Takings and low stock"],
    ["/seller/onboarding", "Seller profile", "Your public name and text"],
    ["/account", "Account profile", "Password and devices"],
  ],
  ADMIN: [
    [
      "/admin/catalog",
      "Marketplace administration",
      "Review submitted products",
    ],
    [
      "/admin/seller-applications",
      "Review seller applications",
      "Approve new sellers",
    ],
    ["/admin/orders", "Orders and returns", "Help with a problem order"],
    ["/admin/tickets", "Support requests", "Answer customers"],
    ["/admin/health", "Service health", "Database, search and queues"],
    ["/account", "Account profile", "Password and devices"],
  ],
};

export function Dashboard() {
  useMeta({ title: "Dashboard" });
  const { user } = useAuth();
  const isCustomer = user?.role_name === "CUSTOMER";
  const missions = useRemote<MissionSummary[]>(isCustomer ? "/missions" : null);
  const orders = useRemote<PageResult<Order>>(
    isCustomer ? "/orders?page=1" : null,
  );
  if (!user) return null;
  return (
    <Page title="Your dashboard" wide>
      <p className="mb-8 text-lg">
        Hello, {user.display_name}.
        {!isCustomer &&
          ` You are signed in as ${user.role_name.toLowerCase()}.`}
      </p>
      {isCustomer && (
        <div className="split mb-12">
          <section>
            <div className="row-head">
              <h2>Recent orders</h2>
              <Link className="text-link" to="/orders">
                All orders
              </Link>
            </div>
            {!orders.data ? (
              <Loading error={orders.error} retry={orders.reload} />
            ) : !orders.data.items.length ? (
              <p className="text-soft">Orders appear here after checkout.</p>
            ) : (
              <ul className="plain-rows">
                {orders.data.items.slice(0, 4).map((order) => (
                  <li key={order.id}>
                    <Link to={`/orders/${order.id}`}>
                      <strong>
                        {order.items.map((item) => item.name).join(", ")}
                      </strong>
                      <small>
                        {day(order.created_at)}, {inr(order.total)}
                      </small>
                    </Link>
                    <OrderBadge status={order.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section>
            <div className="row-head">
              <h2>My setups</h2>
              <Link className="text-link" to="/missions">
                All setups
              </Link>
            </div>
            {!missions.data ? (
              <Loading error={missions.error} retry={missions.reload} />
            ) : !missions.data.length ? (
              <p className="text-soft">
                A setup keeps a budget, a deadline and every version together.{" "}
                <Link className="text-link" to="/missions/new">
                  Start one
                </Link>
              </p>
            ) : (
              <ul className="plain-rows">
                {missions.data.slice(0, 4).map((mission) => (
                  <li key={mission.id}>
                    <Link to={`/missions/${mission.id}`}>
                      <strong>{mission.title}</strong>
                      <small>
                        Due {day(mission.deadline)}, {inr(mission.budget)}
                      </small>
                    </Link>
                    <Badge tone="accent">
                      {mission.state.toLowerCase().replaceAll("_", " ")}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      <ul className="tiles">
        {tiles[user.role_name].map(([to, title, text]) => (
          <li key={to}>
            <Link to={to} aria-describedby={`tile-${title}`}>
              {title}
            </Link>
            <span id={`tile-${title}`}>{text}</span>
          </li>
        ))}
      </ul>
    </Page>
  );
}

export function SellerPage() {
  useMeta({ title: "Sell on Nexora" });
  const { reload } = useAuth();
  const [profile, setProfile] = useState<SellerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const approved = profile?.status === "approved";

  useEffect(() => {
    let active = true;
    void api<SellerProfile | null>("/seller/onboarding")
      .then((value) => {
        if (active) setProfile(value);
      })
      .catch((failure: unknown) => {
        if (active) {
          setError(errorMessage(failure));
          setLoadFailed(true);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  async function perform(action: () => Promise<void>) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void perform(async () => {
      const path = approved
        ? `/seller/profiles/${profile.id}`
        : "/seller/onboarding";
      setProfile(
        await api<SellerProfile>(path, approved ? "PUT" : "POST", fields),
      );
      setMessage(
        approved ? "Seller profile updated." : "Application submitted.",
      );
    });
  }

  function checkStatus() {
    void perform(async () => {
      const updated = await api<SellerProfile | null>("/seller/onboarding");
      await reload();
      setProfile(updated);
      setLoadFailed(false);
    });
  }

  return (
    <Page title={approved ? "Seller profile" : "Seller onboarding"}>
      <Feedback error={error} message={message} />
      {loading ? (
        <p role="status">Loading seller profile…</p>
      ) : profile?.status === "pending" ? (
        <div className="panel max-w-lg">
          <div className="flex w-full items-center justify-between gap-2">
            <h2 className="text-xl font-bold text-ink">
              {profile.business_name}
            </h2>
            <Badge tone="warning">Pending review</Badge>
          </div>
          <p>Your application is awaiting administrator approval.</p>
          <button className="action" disabled={pending} onClick={checkStatus}>
            Check application status
          </button>
        </div>
      ) : loadFailed ? (
        <button className="action" disabled={pending} onClick={checkStatus}>
          Refresh seller profile
        </button>
      ) : (
        <form
          className="panel max-w-lg"
          key={profile?.id ?? "application"}
          onSubmit={submit}
        >
          {!profile && (
            <p>
              Tell us about your business. An administrator will review your
              application.
            </p>
          )}
          <Field
            label="Business name"
            name="business_name"
            maxLength={160}
            defaultValue={profile?.business_name}
            required
          />
          <label className="field">
            Business description
            <textarea
              name="description"
              rows={4}
              maxLength={2000}
              defaultValue={profile?.description}
            />
          </label>
          <button className="action" disabled={pending}>
            {approved ? "Save seller profile" : "Submit application"}
          </button>
        </form>
      )}
    </Page>
  );
}

export function AdminPage() {
  useMeta({ title: "Seller applications" });
  const [applications, setApplications] = useState<SellerProfile[] | null>(
    null,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void api<SellerProfile[]>("/admin/seller-applications")
      .then((value) => {
        if (active) setApplications(value);
      })
      .catch((failure: unknown) => {
        if (active) setError(errorMessage(failure));
      });
    return () => {
      active = false;
    };
  }, []);

  async function approve(application: SellerProfile) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await api(`/admin/seller-applications/${application.id}/approve`, "POST");
      setApplications(
        (value) => value?.filter((item) => item.id !== application.id) ?? [],
      );
      setMessage(`${application.business_name} approved.`);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Page title="Seller applications">
      <Feedback error={error} message={message} />
      {!applications && !error && <p role="status">Loading applications…</p>}
      {applications?.length === 0 && (
        <EmptyState
          title="No pending applications"
          description="All seller onboarding requests have been reviewed."
        />
      )}
      <div className="grid gap-4">
        {applications?.map((application) => (
          <article className="panel" key={application.id}>
            <div className="flex w-full items-center justify-between gap-2">
              <h2 className="text-xl font-bold text-ink">
                {application.business_name}
              </h2>
              <Badge tone="warning">Pending</Badge>
            </div>
            {application.description && <p>{application.description}</p>}
            <button
              className="action"
              disabled={pending}
              onClick={() => void approve(application)}
            >
              Approve seller
            </button>
          </article>
        ))}
      </div>
    </Page>
  );
}
