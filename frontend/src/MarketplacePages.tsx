import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage, type SellerProfile } from "./api";
import { useAuth } from "./auth";
import { Badge, EmptyState, Feedback, Field, Page } from "./forms";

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
  if (!user) return null;
  const entry = workspace[user.role_name];
  return (
    <Page title="Your dashboard">
      <p className="mb-6 text-slate-600">
        {user.display_name} · {user.role_name.toLowerCase()}
      </p>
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
