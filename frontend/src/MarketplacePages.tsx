import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage, type SellerProfile } from "./api";
import { useAuth } from "./auth";
import { inr, useRemote, type Order, type PageResult } from "./commerce";
import { Badge, EmptyState, Feedback, Field, Page, Skeleton } from "./forms";

type MissionSummary = {
  id: string;
  title: string;
  domain: "pc" | "home";
  budget: string;
  state: string;
  deadline: string;
};

const workspace = {
  CUSTOMER: { title: "Seller onboarding", path: "/seller/onboarding" },
  SELLER: { title: "Seller marketplace", path: "/seller/marketplace" },
  ADMIN: {
    title: "Marketplace administration",
    path: "/admin/catalog",
  },
};

export function Dashboard() {
  const { user } = useAuth();
  const isCustomer = user?.role_name === "CUSTOMER";
  const missions = useRemote<MissionSummary[]>(isCustomer ? "/missions" : null);
  const orders = useRemote<PageResult<Order>>(
    isCustomer ? "/orders?page=1" : null,
  );
  if (!user) return null;
  const entry = workspace[user.role_name];
  return (
    <Page title="Your dashboard">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <p className="text-slate-600">{user.display_name}</p>
        <Badge tone="accent">
          <span className="capitalize">{user.role_name.toLowerCase()}</span>
        </Badge>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link className="panel text-link" to="/account">
          Account profile
        </Link>
        <Link className="panel text-link" to={entry.path}>
          {entry.title}
        </Link>
        {user.role_name === "SELLER" && (
          <Link className="panel text-link" to="/seller/onboarding">
            Seller profile
          </Link>
        )}
        {user.role_name === "ADMIN" && (
          <Link className="panel text-link" to="/admin/seller-applications">
            Review seller applications
          </Link>
        )}
      </div>

      {isCustomer && (
        <div className="mt-8 space-y-8">
          <section aria-label="Shopping shortcuts" className="space-y-3">
            <h2 className="text-lg font-bold text-slate-900">
              Shopping shortcuts
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Link className="panel p-4 hover:border-indigo-300" to="/shop">
                <span className="font-semibold text-slate-900">
                  Browse catalogue
                </span>
                <span className="text-xs text-slate-600">
                  PC parts &amp; home furnishings
                </span>
              </Link>
              <Link
                className="panel p-4 hover:border-indigo-300"
                to="/discover"
              >
                <span className="font-semibold text-slate-900">
                  AI Discovery
                </span>
                <span className="text-xs text-slate-600">
                  Intent, visual &amp; scene search
                </span>
              </Link>
              <Link className="panel p-4 hover:border-indigo-300" to="/bundles">
                <span className="font-semibold text-slate-900">
                  Bundle Planner
                </span>
                <span className="text-xs text-slate-600">
                  Optimize multi-item builds
                </span>
              </Link>
              <Link
                className="panel p-4 hover:border-indigo-300"
                to="/missions/new"
              >
                <span className="font-semibold text-slate-900">
                  New mission
                </span>
                <span className="text-xs text-slate-600">
                  Plan with budget &amp; deadline
                </span>
              </Link>
            </div>
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="panel space-y-4">
              <div className="flex w-full items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">
                  Shopping missions
                  {missions.data ? ` (${missions.data.length})` : ""}
                </h2>
                <Link className="text-link text-sm" to="/missions">
                  View all
                </Link>
              </div>
              {missions.error ? (
                <p className="text-sm text-red-700" role="alert">
                  {missions.error}
                </p>
              ) : !missions.data ? (
                <Skeleton lines={3} />
              ) : missions.data.length === 0 ? (
                <EmptyState
                  title="No active missions"
                  description="Create a mission to track budgets, bundles, and Digital Twin health."
                  action={
                    <Link className="action" to="/missions/new">
                      Create mission
                    </Link>
                  }
                />
              ) : (
                <ul className="w-full divide-y divide-slate-200">
                  {missions.data.slice(0, 3).map((mission) => (
                    <li
                      key={mission.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <Link
                          className="text-link font-medium"
                          to={`/missions/${mission.id}`}
                        >
                          {mission.title}
                        </Link>
                        <p className="nx-num text-xs text-slate-500">
                          Due {mission.deadline} · {inr(mission.budget)}
                        </p>
                      </div>
                      <Badge tone="accent">
                        {mission.state.replaceAll("_", " ")}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="panel space-y-4">
              <div className="flex w-full items-baseline justify-between gap-2">
                <h2 className="text-lg font-bold text-slate-900">
                  Recent orders
                  {orders.data ? ` (${orders.data.total})` : ""}
                </h2>
                <Link className="text-link text-sm" to="/orders">
                  View all
                </Link>
              </div>
              {orders.error ? (
                <p className="text-sm text-red-700" role="alert">
                  {orders.error}
                </p>
              ) : !orders.data ? (
                <Skeleton lines={3} />
              ) : orders.data.items.length === 0 ? (
                <EmptyState
                  title="No orders yet"
                  description="Simulated orders placed from your cart or missions appear here."
                />
              ) : (
                <ul className="w-full divide-y divide-slate-200">
                  {orders.data.items.slice(0, 3).map((order) => (
                    <li
                      key={order.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                    >
                      <div className="min-w-0">
                        <Link
                          className="text-link font-medium"
                          to={`/orders/${order.id}`}
                        >
                          Order {order.id.slice(0, 8).toUpperCase()}
                        </Link>
                        <p className="nx-num text-xs text-slate-500">
                          {order.seller} · {inr(order.total)}
                        </p>
                      </div>
                      <Badge
                        tone={
                          order.status === "delivered"
                            ? "success"
                            : order.status === "cancelled"
                              ? "danger"
                              : "neutral"
                        }
                      >
                        <span className="capitalize">{order.status}</span>
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </Page>
  );
}

export function SellerPage() {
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
            <h2 className="text-xl font-bold text-slate-900">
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
              <h2 className="text-xl font-bold text-slate-900">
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
