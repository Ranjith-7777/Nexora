import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api, type User } from "./api";
import { useAuth } from "./auth";
import { Feedback, Field, Page, useAction } from "./forms";
import { useMeta } from "./meta";
import { useShopper } from "./shopper";

export function AccessPage({ register = false }: { register?: boolean }) {
  useMeta({ title: register ? "Create account" : "Sign in" });
  const { busy, error, run } = useAction();
  const navigate = useNavigate();
  const location = useLocation();
  const { updateUser } = useAuth();
  const { cartCount } = useShopper();
  const next: unknown = location.state?.from;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      if (register) await api<User>("/auth/register", "POST", data, false);
      const user = await api<User>(
        "/auth/login",
        "POST",
        { email: data.email, password: data.password },
        false,
      );
      updateUser(user);
      navigate(
        typeof next === "string" && /^\/(?!\/)/.test(next)
          ? next
          : register
            ? "/"
            : "/dashboard",
        { replace: true },
      );
    });
  }

  return (
    <Page title={register ? "Create your account" : "Sign in"}>
      <form className="panel max-w-md" onSubmit={submit}>
        <Feedback
          error={error}
          message={
            location.state?.recovered
              ? "Your password is changed. Sign in with the new one."
              : undefined
          }
        />
        {cartCount > 0 && (
          <p className="text-soft">
            The {cartCount === 1 ? "item" : `${cartCount} items`} in your cart
            will still be there.
          </p>
        )}
        {register && (
          <Field
            label="Display name"
            name="display_name"
            autoComplete="name"
            maxLength={120}
            required
          />
        )}
        <Field
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          maxLength={254}
          required
        />
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete={register ? "new-password" : "current-password"}
          minLength={register ? 12 : undefined}
          maxLength={128}
          required
        />
        {register && (
          <p className="text-sm text-soft">Use at least 12 characters.</p>
        )}
        <button className="action" disabled={busy} type="submit">
          {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
        </button>
        <Link
          className="text-link"
          to={register ? "/login" : "/register"}
          state={location.state}
        >
          {register
            ? "Already have an account? Sign in"
            : "Create a Nexora account"}
        </Link>
        {!register && (
          <Link className="text-link" to="/forgot">
            Forgot your password?
          </Link>
        )}
      </form>
    </Page>
  );
}

export function ForgotPage() {
  useMeta({ title: "Forgot password" });
  const { busy, error, run } = useAction();
  const [sent, setSent] = useState(false);
  return (
    <Page title="Get back into your account">
      {sent ? (
        <div className="panel max-w-md" role="status">
          <h2>Your request is with support</h2>
          <p>
            If that email has an account, a support member will check the
            request and give you a one-time link. This demo has no email
            service, so the link is handed over in person.
          </p>
          <Link className="secondary" to="/login">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form
          className="panel max-w-md"
          onSubmit={(event) => {
            event.preventDefault();
            const data = Object.fromEntries(new FormData(event.currentTarget));
            void run(() => api("/auth/recovery", "POST", data, false)).then(
              setSent,
            );
          }}
        >
          <Feedback error={error} />
          <p>
            Enter your email. Support checks each request and gives you a link
            to set a new password.
          </p>
          <Field
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            maxLength={254}
            required
          />
          <button className="action" disabled={busy}>
            Ask for a link
          </button>
        </form>
      )}
    </Page>
  );
}

export function RecoverPage() {
  useMeta({ title: "Set a new password" });
  const { hash } = useLocation();
  const navigate = useNavigate();
  const { busy, error, run } = useAction();
  const token = hash.slice(1);
  if (!token)
    return (
      <Page title="This link is not complete">
        <p className="mb-4">Open the whole link that support gave you.</p>
        <Link className="secondary" to="/forgot">
          Ask for a new link
        </Link>
      </Page>
    );
  return (
    <Page title="Set a new password">
      <form
        className="panel max-w-md"
        onSubmit={(event) => {
          event.preventDefault();
          const data = Object.fromEntries(new FormData(event.currentTarget));
          void run(async () => {
            await api(
              "/auth/recovery/complete",
              "POST",
              { ...data, token },
              false,
            );
            navigate("/login", { replace: true, state: { recovered: true } });
          });
        }}
      >
        <Feedback error={error} />
        <Field
          label="New password, at least 12 characters"
          name="new_password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
        />
        <button className="action" disabled={busy}>
          Save password
        </button>
      </form>
    </Page>
  );
}

export function Unauthorized() {
  useMeta({ title: "No access" });
  const { user } = useAuth();
  return (
    <Page title="Access denied">
      <p className="mb-4">
        Your account role cannot open this page.
        {user && ` You are signed in as ${user.email}.`}
      </p>
      <Link className="secondary" to="/dashboard">
        Back to dashboard
      </Link>
    </Page>
  );
}
