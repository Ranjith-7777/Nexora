import { useState, type FormEvent } from "react";
import { AddressForm, addressText } from "./AddressForm";
import { api, type Address, type User } from "./api";
import { useAuth } from "./auth";
import { day, useRemote } from "./commerce";
import { ConfirmDialog, Feedback, Field, Page, useAction } from "./forms";
import { useMeta } from "./meta";
import { Loading } from "./products";
import { useShopper } from "./shopper";

function Profile() {
  const { user, updateUser } = useAuth();
  const { busy, error, message, run } = useAction();
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void run(async () => {
      updateUser(await api<User>("/account/profile", "PATCH", fields));
    }, "Profile updated.");
  }
  return (
    <section id="profile">
      <h2>Profile</h2>
      <Feedback error={error} message={message} />
      <form className="grid max-w-md gap-4" onSubmit={save}>
        <p className="text-soft">{user?.email}</p>
        <Field
          label="Display name"
          name="display_name"
          defaultValue={user?.display_name}
          maxLength={120}
          autoComplete="name"
          required
        />
        <button className="action justify-self-start" disabled={busy}>
          Save profile
        </button>
      </form>
    </section>
  );
}

function Addresses() {
  const addresses = useRemote<Address[]>("/account/addresses", true);
  const [editor, setEditor] = useState<Address | "new" | null>(null);
  const [removing, setRemoving] = useState<Address | null>(null);
  const { busy, error, message, run } = useAction();
  return (
    <section id="addresses">
      <h2>Addresses</h2>
      <Feedback error={error} message={message} />
      {!addresses.data ? (
        <Loading error={addresses.error} retry={addresses.reload} />
      ) : (
        <>
          {!addresses.data.length && !editor && (
            <p className="text-soft">You have no saved addresses.</p>
          )}
          <ul className="address-list">
            {addresses.data.map((address) => (
              <li key={address.id}>
                <h3>{address.recipient}</h3>
                <p>{addressText(address, false)}</p>
                <div className="flex gap-4">
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={() => setEditor(address)}
                  >
                    Edit address
                  </button>
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={() => setRemoving(address)}
                  >
                    Remove address
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {editor ? (
            <div className="mt-5 max-w-lg">
              <h3 className="mb-3 text-xl">
                {editor === "new" ? "New address" : "Edit address"}
              </h3>
              <AddressForm
                key={editor === "new" ? "new" : editor.id}
                address={editor === "new" ? undefined : editor}
                onCancel={() => setEditor(null)}
                onSaved={() => {
                  setEditor(null);
                  addresses.reload();
                  void run(async () => undefined, "Address saved.");
                }}
              />
            </div>
          ) : (
            <button
              className="secondary mt-4"
              disabled={busy}
              onClick={() => setEditor("new")}
            >
              Add address
            </button>
          )}
        </>
      )}
      <ConfirmDialog
        open={removing !== null}
        title="Remove this address?"
        description="Orders already sent there keep their own copy."
        confirmLabel="Remove address"
        tone="danger"
        busy={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={() =>
          void run(async () => {
            await api(`/account/addresses/${removing!.id}`, "DELETE");
            addresses.reload();
          }, "Address removed.").then(() => setRemoving(null))
        }
      />
    </section>
  );
}

function Password() {
  const { busy, error, message, run } = useAction();
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void run(
      () =>
        api("/account/password", "PUT", Object.fromEntries(new FormData(form))),
      "Password changed. Your other devices are signed out.",
    ).then((done) => done && form.reset());
  }
  return (
    <section id="password">
      <h2>Password</h2>
      <Feedback error={error} message={message} />
      <form className="grid max-w-md gap-4" onSubmit={save}>
        <Field
          label="Current password"
          name="current_password"
          type="password"
          autoComplete="current-password"
          maxLength={128}
          required
        />
        <Field
          label="New password, at least 12 characters"
          name="new_password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
        />
        <button className="action justify-self-start" disabled={busy}>
          Change password
        </button>
      </form>
    </section>
  );
}

type Session = {
  id: string;
  device: string | null;
  created_at: string;
  expires_at: string;
  current: boolean;
};

/** Turns a browser's user agent into words a person would use. */
function deviceName(agent: string | null) {
  if (!agent) return "Unknown device";
  const browser = /Edg\//.test(agent)
    ? "Edge"
    : /Firefox\//.test(agent)
      ? "Firefox"
      : /Chrome\//.test(agent)
        ? "Chrome"
        : /Safari\//.test(agent)
          ? "Safari"
          : "A browser";
  const system = /iPhone|iPad/.test(agent)
    ? "iPhone or iPad"
    : /Android/.test(agent)
      ? "Android"
      : /Windows/.test(agent)
        ? "Windows"
        : /Mac OS/.test(agent)
          ? "Mac"
          : /Linux/.test(agent)
            ? "Linux"
            : "";
  return system ? `${browser} on ${system}` : browser;
}

function Sessions() {
  const sessions = useRemote<Session[]>("/account/sessions", true);
  const { busy, error, message, run } = useAction();
  return (
    <section id="devices">
      <h2>Signed-in devices</h2>
      <Feedback error={error} message={message} />
      {!sessions.data ? (
        <Loading error={sessions.error} retry={sessions.reload} />
      ) : (
        <>
          <ul className="plain-rows">
            {sessions.data.map((session) => (
              <li key={session.id}>
                <span>
                  <strong>{deviceName(session.device)}</strong>
                  <small>
                    {session.current
                      ? "This device"
                      : `Signed in ${day(session.created_at)}`}
                  </small>
                </span>
                {!session.current && (
                  <button
                    className="text-link"
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        await api(`/account/sessions/${session.id}`, "DELETE");
                        sessions.reload();
                      }, "That device is signed out.")
                    }
                  >
                    Sign out
                    <span className="sr-only">
                      {" "}
                      {deviceName(session.device)}
                    </span>
                  </button>
                )}
              </li>
            ))}
          </ul>
          {sessions.data.length > 1 && (
            <button
              className="secondary mt-4"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  await api("/account/sessions", "DELETE");
                  sessions.reload();
                }, "All other devices are signed out.")
              }
            >
              Sign out all other devices
            </button>
          )}
        </>
      )}
    </section>
  );
}

type Preferences = { orders: boolean; alerts: boolean; support: boolean };
const kinds: [keyof Preferences, string, string][] = [
  ["orders", "Orders", "Shipping, delivery and returns"],
  ["alerts", "Price and stock alerts", "Only for products you asked about"],
  ["support", "Support replies", "Answers to your requests"],
];

function Notifications() {
  const saved = useRemote<Preferences>("/account/preferences", true);
  const { busy, error, message, run } = useAction();
  return (
    <section id="notifications">
      <h2>Notifications</h2>
      <p className="mb-4 text-soft">
        These appear inside Nexora. This demo sends no email or text messages.
      </p>
      <Feedback error={error} message={message} />
      {!saved.data ? (
        <Loading error={saved.error} retry={saved.reload} />
      ) : (
        <div className="grid gap-2">
          {kinds.map(([key, title, text]) => (
            <label className="switch" key={key}>
              <input
                type="checkbox"
                checked={saved.data![key]}
                disabled={busy}
                onChange={(event) => {
                  const next = {
                    orders: saved.data!.orders,
                    alerts: saved.data!.alerts,
                    support: saved.data!.support,
                    [key]: event.target.checked,
                  };
                  void run(async () => {
                    await api("/account/preferences", "PUT", next);
                    saved.reload();
                  }, "Preferences saved.");
                }}
              />
              <span>
                {title}
                <small>{text}</small>
              </span>
            </label>
          ))}
        </div>
      )}
    </section>
  );
}

export function AccountPage() {
  useMeta({ title: "Account" });
  const { say } = useShopper();
  const auth = useAuth();
  return (
    <Page title="Account profile">
      <div className="stacked">
        <Profile />
        <Addresses />
        <Password />
        <Sessions />
        <Notifications />
        <section>
          <h2>Leave this device</h2>
          <button
            className="secondary"
            onClick={() =>
              void auth.signOut().catch(() =>
                say("Sign out did not go through. Try again.", {
                  tone: "problem",
                }),
              )
            }
          >
            Sign out here
          </button>
        </section>
      </div>
    </Page>
  );
}
