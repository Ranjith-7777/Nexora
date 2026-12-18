import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { api, errorMessage, type User } from "./api";
import { useAuth } from "./auth";
import { Feedback, Field, Page } from "./forms";

export function AccessPage({ register = false }: { register?: boolean }) {
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const { updateUser } = useAuth();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setPending(true);
    setError("");
    try {
      if (register) {
        await api<User>("/auth/register", "POST", data, false);
        navigate("/login", { replace: true, state: { registered: true } });
      } else {
        const user = await api<User>("/auth/login", "POST", data, false);
        updateUser(user);
        const next = location.state?.from;
        navigate(
          typeof next === "string" && /^\/(?!\/)/.test(next)
            ? next
            : "/dashboard",
          { replace: true },
        );
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  return (
    <Page title={register ? "Create your account" : "Sign in"}>
      <form className="panel max-w-md" onSubmit={submit}>
        <Feedback
          error={error}
          message={
            location.state?.registered
              ? "Account created. Sign in to continue."
              : undefined
          }
        />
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
          <p className="text-sm text-stone-600">Use at least 12 characters.</p>
        )}
        <button className="action" disabled={pending} type="submit">
          {pending ? "Please wait…" : register ? "Create account" : "Sign in"}
        </button>
        <Link className="text-link" to={register ? "/login" : "/register"}>
          {register
            ? "Already have an account? Sign in"
            : "Create a Nexora account"}
        </Link>
      </form>
    </Page>
  );
}

export function Unauthorized() {
  return (
    <Page title="Access denied">
      <p className="mb-4">Your account role cannot open this page.</p>
      <Link className="text-link" to="/dashboard">
        Back to dashboard
      </Link>
    </Page>
  );
}
