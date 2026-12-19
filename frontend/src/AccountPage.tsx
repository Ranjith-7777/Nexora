import { useEffect, useState, type FormEvent } from "react";
import {
  api,
  errorMessage,
  type Address,
  type AddressFields,
  type User,
} from "./api";
import { useAuth } from "./auth";
import { Feedback, Field, Page } from "./forms";

const addressFields: {
  name: keyof AddressFields;
  label: string;
  maxLength: number;
  optional?: boolean;
}[] = [
  { name: "recipient", label: "Recipient", maxLength: 120 },
  { name: "line1", label: "Street address", maxLength: 160 },
  { name: "line2", label: "Apartment or unit", maxLength: 160, optional: true },
  { name: "city", label: "City", maxLength: 100 },
  { name: "region", label: "State or region", maxLength: 100, optional: true },
  { name: "postal_code", label: "Postal code", maxLength: 24 },
  { name: "country_code", label: "Two-letter country code", maxLength: 2 },
];

export function AccountPage() {
  const { user, updateUser } = useAuth();
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [editor, setEditor] = useState<Address | "new" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    void api<Address[]>("/account/addresses")
      .then((value) => {
        if (active) setAddresses(value);
      })
      .catch((failure: unknown) => {
        if (active) setError(errorMessage(failure));
      });
    return () => {
      active = false;
    };
  }, []);

  async function perform(action: () => Promise<void>, confirmation: string) {
    setPending(true);
    setError("");
    setMessage("");
    try {
      await action();
      setMessage(confirmation);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setPending(false);
    }
  }

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    void perform(async () => {
      updateUser(await api<User>("/account/profile", "PATCH", fields));
    }, "Profile updated.");
  }

  function saveAddress(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const data = {
      ...fields,
      country_code: String(fields.country_code).toUpperCase(),
    };
    const id = editor === "new" ? null : editor.id;
    void perform(async () => {
      const saved = await api<Address>(
        id ? `/account/addresses/${id}` : "/account/addresses",
        id ? "PUT" : "POST",
        data,
      );
      setAddresses((current) =>
        id
          ? current.map((item) => (item.id === id ? saved : item))
          : [...current, saved],
      );
      setEditor(null);
    }, "Address saved.");
  }

  function removeAddress(id: string) {
    void perform(async () => {
      await api(`/account/addresses/${id}`, "DELETE");
      setAddresses((current) => current.filter((item) => item.id !== id));
      setEditor(null);
    }, "Address removed.");
  }

  return (
    <Page title="Account profile">
      <Feedback error={error} message={message} />
      <form className="panel mb-10 max-w-lg" onSubmit={saveProfile}>
        <p className="text-sm text-slate-600">{user?.email}</p>
        <Field
          label="Display name"
          name="display_name"
          defaultValue={user?.display_name}
          maxLength={120}
          required
        />
        <button className="action" disabled={pending}>
          Save profile
        </button>
      </form>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-slate-900">Addresses</h2>
        <button
          className="text-link"
          disabled={pending}
          onClick={() => setEditor("new")}
        >
          Add address
        </button>
      </div>
      {addresses.length === 0 && !editor && (
        <p className="text-slate-600">You have no saved addresses.</p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        {addresses.map((address) => (
          <article className="panel" key={address.id}>
            <h3 className="font-semibold">{address.recipient}</h3>
            <p>{[address.line1, address.line2].filter(Boolean).join(", ")}</p>
            <p>
              {[
                address.city,
                address.region,
                address.postal_code,
                address.country_code,
              ]
                .filter(Boolean)
                .join(", ")}
            </p>
            <div className="flex gap-4">
              <button
                className="text-link"
                disabled={pending}
                onClick={() => setEditor(address)}
              >
                Edit address
              </button>
              <button
                className="text-link"
                disabled={pending}
                onClick={() => removeAddress(address.id)}
              >
                Remove address
              </button>
            </div>
          </article>
        ))}
      </div>
      {editor && (
        <form
          className="panel mt-5 max-w-lg"
          key={editor === "new" ? editor : editor.id}
          onSubmit={saveAddress}
        >
          <h3 className="text-xl font-bold text-slate-900">
            {editor === "new" ? "New address" : "Edit address"}
          </h3>
          {addressFields.map((field) => (
            <Field
              key={field.name}
              label={field.label}
              name={field.name}
              maxLength={field.maxLength}
              required={!field.optional}
              pattern={
                field.name === "country_code" ? "[a-zA-Z]{2}" : undefined
              }
              defaultValue={editor === "new" ? "" : (editor[field.name] ?? "")}
            />
          ))}
          <div className="flex gap-4">
            <button className="action" disabled={pending}>
              Save address
            </button>
            <button
              className="text-link"
              type="button"
              disabled={pending}
              onClick={() => setEditor(null)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </Page>
  );
}
