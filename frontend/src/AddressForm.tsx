import { useState, type FormEvent } from "react";
import { api, errorMessage, type Address, type AddressFields } from "./api";
import { Feedback, Field } from "./forms";

const fields: {
  name: keyof AddressFields;
  label: string;
  maxLength: number;
  autoComplete: string;
  optional?: boolean;
}[] = [
  {
    name: "recipient",
    label: "Recipient",
    maxLength: 120,
    autoComplete: "name",
  },
  {
    name: "line1",
    label: "Street address",
    maxLength: 160,
    autoComplete: "address-line1",
  },
  {
    name: "line2",
    label: "Apartment or unit",
    maxLength: 160,
    autoComplete: "address-line2",
    optional: true,
  },
  {
    name: "city",
    label: "City",
    maxLength: 100,
    autoComplete: "address-level2",
  },
  {
    name: "region",
    label: "State or region",
    maxLength: 100,
    autoComplete: "address-level1",
    optional: true,
  },
  {
    name: "postal_code",
    label: "Postal code",
    maxLength: 24,
    autoComplete: "postal-code",
  },
  {
    name: "country_code",
    label: "Two-letter country code",
    maxLength: 2,
    autoComplete: "country",
  },
];

export const addressText = (address: AddressFields, named = true) =>
  [
    named && address.recipient,
    address.line1,
    address.line2,
    address.city,
    address.region,
    address.postal_code,
    address.country_code,
  ]
    .filter(Boolean)
    .join(", ");

export function AddressForm({
  address,
  onSaved,
  onCancel,
}: {
  address?: Address;
  onSaved: (address: Address) => void;
  onCancel?: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      onSaved(
        await api<Address>(
          address ? `/account/addresses/${address.id}` : "/account/addresses",
          address ? "PUT" : "POST",
          { ...form, country_code: String(form.country_code).toUpperCase() },
        ),
      );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="address-form" onSubmit={(event) => void submit(event)}>
      <Feedback error={error} />
      {fields.map((field) => (
        <Field
          key={field.name}
          label={field.optional ? `${field.label} (optional)` : field.label}
          name={field.name}
          maxLength={field.maxLength}
          autoComplete={field.autoComplete}
          required={!field.optional}
          pattern={field.name === "country_code" ? "[a-zA-Z]{2}" : undefined}
          defaultValue={
            address
              ? (address[field.name] ?? "")
              : field.name === "country_code"
                ? "IN"
                : ""
          }
        />
      ))}
      <div className="flex gap-2">
        <button className="action" disabled={busy}>
          Save address
        </button>
        {onCancel && (
          <button type="button" className="secondary" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
