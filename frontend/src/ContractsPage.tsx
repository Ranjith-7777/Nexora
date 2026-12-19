import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorMessage, type Address } from "./api";
import { inr, useRemote } from "./commerce";
import { Badge, Feedback, Field } from "./forms";
import type { Mission } from "./MissionPages";

type RuleKind =
  | "max_price"
  | "dependency_reserved"
  | "delivery_by"
  | "spend_cap"
  | "preferred_brand";
type Rule = { key: number; kind: RuleKind };
type Evidence = {
  eligible: boolean;
  estimated_spend: string;
  rules: {
    kind: string;
    passed: boolean;
    message: string;
    evidence: unknown;
  }[];
};
type Contract = {
  version: number;
  name: string;
  mode: string;
  spending_limit: string;
  expires_at: string;
  state: string;
  authorized_version: number | null;
  rules: Record<string, unknown>[];
  evaluations: {
    id: string;
    created_at: string;
    status: string;
    evidence: Evidence;
    checkout_id: string | null;
  }[];
};
const kinds: Record<RuleKind, string> = {
  max_price: "Maximum price for an offer",
  dependency_reserved: "Required active reservation",
  delivery_by: "Delivery deadline",
  spend_cap: "Additional spending cap",
  preferred_brand: "Preferred manufacturer",
};
const pretty = (value: string) => value.replaceAll("_", " ");

function Results({ evidence }: { evidence: Evidence }) {
  return (
    <div className="grid gap-2">
      <strong>
        {evidence.eligible
          ? "All conditions satisfied"
          : "Waiting for conditions"}
      </strong>
      <p>Observed outstanding spend · {inr(evidence.estimated_spend)}</p>
      <ul className="list-disc pl-5">
        {evidence.rules.map((rule, index) => (
          <li key={index}>
            {rule.passed ? "Pass" : "Blocked"} · {rule.message}
            {rule.evidence != null && (
              <span className="text-sm"> ({String(rule.evidence)})</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ContractForm({
  mission,
  busy,
  submit,
}: {
  mission: Mission;
  busy: boolean;
  submit: (data: object) => void;
}) {
  const [rules, setRules] = useState<Rule[]>([{ key: 1, kind: "spend_cap" }]);
  const [next, setNext] = useState(2);
  const bundle = mission.versions.find(
    (version) => version.number === mission.approved_version,
  )?.bundle;
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const expiry = new Date(String(data.get("expiry")));
    submit({
      name: data.get("name"),
      mode: data.get("mode"),
      spending_limit: data.get("limit"),
      expires_at: expiry.toISOString(),
      rules: rules.map((rule) => {
        const value = (name: string) => data.get(`${name}.${rule.key}`);
        switch (rule.kind) {
          case "max_price":
            return {
              kind: rule.kind,
              listing_id: value("listing"),
              maximum: value("amount"),
            };
          case "dependency_reserved":
            return {
              kind: rule.kind,
              listing_id: value("listing"),
              quantity: Number(value("quantity")),
            };
          case "delivery_by":
            return { kind: rule.kind, date: value("date") };
          case "preferred_brand":
            return {
              kind: rule.kind,
              slot: Number(value("slot")),
              manufacturer: value("manufacturer"),
            };
          case "spend_cap":
            return { kind: rule.kind, maximum: value("amount") };
        }
      }),
    });
  }
  return (
    <form className="panel" onSubmit={save}>
      <h2 className="text-2xl font-bold text-slate-900">
        Create contract version
      </h2>
      <Field label="Contract name" name="name" required maxLength={120} />
      <label className="field">
        Authorized action
        <select name="mode">
          <option value="notify">Notify in mission history</option>
          <option value="simulate_purchase">
            Place the explicitly approved simulated bundle
          </option>
        </select>
      </label>
      <Field
        label="Maximum contract spend (INR)"
        name="limit"
        type="number"
        min="0"
        max={mission.budget}
        step=".01"
        required
        defaultValue={mission.budget}
      />
      <Field
        label="Authorization expiry"
        name="expiry"
        type="datetime-local"
        required
      />
      {rules.map((rule, index) => (
        <fieldset className="grid gap-2 border rounded-lg p-3" key={rule.key}>
          <legend>Condition {index + 1}</legend>
          <label className="field">
            Rule type {index + 1}
            <select
              value={rule.kind}
              onChange={(event) =>
                setRules((current) =>
                  current.map((item) =>
                    item.key === rule.key
                      ? { ...item, kind: event.target.value as RuleKind }
                      : item,
                  ),
                )
              }
            >
              {Object.entries(kinds).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </label>
          {["max_price", "dependency_reserved"].includes(rule.kind) && (
            <label className="field">
              Approved offer
              <select required name={`listing.${rule.key}`}>
                <option value="">Select an offer</option>
                {bundle?.lines.map((line) => (
                  <option key={line.listing_id} value={line.listing_id}>
                    {line.name} · {line.seller}
                  </option>
                ))}
              </select>
            </label>
          )}
          {["max_price", "spend_cap"].includes(rule.kind) && (
            <Field
              label="Maximum amount (INR)"
              name={`amount.${rule.key}`}
              type="number"
              min="0"
              step=".01"
              required
            />
          )}
          {rule.kind === "dependency_reserved" && (
            <Field
              label="Required quantity"
              name={`quantity.${rule.key}`}
              type="number"
              min="1"
              max="30"
              required
              defaultValue="1"
            />
          )}
          {rule.kind === "delivery_by" && (
            <Field
              label="Required delivery date"
              name={`date.${rule.key}`}
              type="date"
              required
            />
          )}
          {rule.kind === "preferred_brand" && (
            <>
              <label className="field">
                Approved requirement
                <select name={`slot.${rule.key}`} required>
                  <option value="">Choose requirement</option>
                  {bundle?.selections.map((item) => (
                    <option key={item.slot} value={item.slot}>
                      {item.slot} · {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                label="Preferred manufacturer"
                name={`manufacturer.${rule.key}`}
                maxLength={120}
                required
              />
            </>
          )}
          <button
            className="secondary justify-self-start"
            type="button"
            disabled={rules.length === 1}
            onClick={() =>
              setRules((current) =>
                current.filter((item) => item.key !== rule.key),
              )
            }
          >
            Remove condition
          </button>
        </fieldset>
      ))}
      <div className="flex gap-2 flex-wrap">
        <button
          className="secondary"
          type="button"
          disabled={rules.length >= 20}
          onClick={() => {
            setRules((current) => [
              ...current,
              { key: next, kind: "spend_cap" },
            ]);
            setNext((value) => value + 1);
          }}
        >
          Add condition
        </button>
        <button className="action" disabled={busy}>
          Save draft contract
        </button>
      </div>
    </form>
  );
}

function ContractCard({
  contract,
  mission,
  addresses,
  busy,
  act,
}: {
  contract: Contract;
  mission: Mission;
  addresses: Address[];
  busy: boolean;
  act: (
    suffix: string,
    body?: object,
    method?: string,
    success?: string,
  ) => Promise<unknown>;
}) {
  const [trial, setTrial] = useState<Evidence>();
  const [address, setAddress] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  return (
    <article className="panel space-y-3">
      <div className="flex w-full flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {contract.name} · Version {contract.version}
          </h2>
          <p className="nx-num mt-0.5 text-sm text-slate-600">
            {pretty(contract.mode)} · {inr(contract.spending_limit)} · Expires{" "}
            {new Date(contract.expires_at).toLocaleString()}
          </p>
        </div>
        <Badge
          tone={
            contract.state === "authorized"
              ? "success"
              : contract.state === "revoked"
                ? "danger"
                : "neutral"
          }
        >
          <span className="capitalize">{contract.state}</span>
        </Badge>
      </div>
      <ul className="w-full list-disc space-y-1 rounded-xl bg-slate-50 p-3 pl-7 text-sm text-slate-700">
        {contract.rules.map((rule, index) => (
          <li key={index}>
            {kinds[rule.kind as RuleKind]} ·{" "}
            {Object.entries(rule)
              .filter(([name]) => name !== "kind")
              .map(([name, value]) => `${pretty(name)} ${String(value)}`)
              .join(", ")}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="secondary justify-self-start"
        disabled={busy}
        onClick={() =>
          void act(`/${contract.version}/dry-run`, undefined, "GET").then(
            (data) => {
              if (data) setTrial(data as Evidence);
            },
          )
        }
      >
        Dry-run simulation
      </button>
      {trial && <Results evidence={trial} />}
      {contract.state === "draft" && mission.state !== "APPROVED" && (
        <div className="grid w-full gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <p className="text-sm text-amber-900">
            Authorization requires an APPROVED mission (current state:{" "}
            {mission.state}). Approve a planned bundle on the{" "}
            <Link className="text-link" to={`/missions/${mission.id}`}>
              mission page
            </Link>{" "}
            before authorizing.
          </p>
          <button className="action justify-self-start" type="button" disabled>
            Authorize contract
          </button>
        </div>
      )}
      {contract.state === "draft" && mission.state === "APPROVED" && (
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void act(
              `/${contract.version}/authorize`,
              {
                bundle_version: mission.approved_version,
                address_id: address || null,
                confirm: confirmed,
              },
              "POST",
              "Contract authorized",
            );
          }}
        >
          {contract.mode === "simulate_purchase" &&
            (addresses.length === 0 ? (
              <p className="text-sm text-slate-600">
                No saved delivery address.{" "}
                <Link className="text-link" to="/account">
                  Add a delivery address in Account
                </Link>{" "}
                before authorizing simulated purchase.
              </p>
            ) : (
              <label className="field">
                Authorized delivery address
                <select
                  required
                  value={address}
                  onChange={(event) => setAddress(event.target.value)}
                >
                  <option value="">Choose your address</option>
                  {addresses.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.recipient} · {item.line1}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          <label>
            <input
              type="checkbox"
              required
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />{" "}
            Explicitly authorize this rule version for bundle{" "}
            {mission.approved_version} until expiry.
          </label>
          <button
            className="action"
            disabled={
              !confirmed ||
              busy ||
              (contract.mode === "simulate_purchase" && !address)
            }
          >
            Authorize contract
          </button>
        </form>
      )}
      {["draft", "active"].includes(contract.state) && (
        <button
          className="secondary"
          disabled={busy}
          onClick={() =>
            void act(
              `/${contract.version}/revoke`,
              {},
              "POST",
              "Contract revoked",
            )
          }
        >
          Revoke contract
        </button>
      )}
      {contract.evaluations.length > 0 && (
        <details>
          <summary>Execution history ({contract.evaluations.length})</summary>
          {contract.evaluations.map((entry) => (
            <div className="border-t py-2" key={entry.id}>
              <p>
                {entry.status} · {new Date(entry.created_at).toLocaleString()}
              </p>
              <Results evidence={entry.evidence} />
            </div>
          ))}
        </details>
      )}
    </article>
  );
}

export function ContractsPage() {
  const { missionId } = useParams();
  const path = `/missions/${missionId}/contracts`;
  const mission = useRemote<Mission>(`/missions/${missionId}`);
  const contracts = useRemote<Contract[]>(path);
  const addresses = useRemote<Address[]>("/account/addresses");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function act(
    suffix: string,
    body?: object,
    method = "POST",
    success = "",
  ) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await api<unknown>(`${path}${suffix}`, method, body);
      if (method !== "GET") {
        contracts.reload();
        mission.reload();
        if (success) setMessage(success);
      }
      return result;
    } catch (failure) {
      setError(errorMessage(failure));
      return undefined;
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-6 py-10">
      <Link className="text-link" to={`/missions/${missionId}`}>
        Shopping mission
      </Link>
      <h1 className="nx-page-title">Shopping contracts</h1>
      <Feedback
        error={
          error || mission.error || contracts.error || addresses.error || ""
        }
        message={message}
      />
      {(mission.loading || contracts.loading) && !contracts.data && (
        <p className="text-sm text-slate-500">Loading mission contracts…</p>
      )}
      {mission.data &&
        !["FULFILLED", "CANCELLED"].includes(mission.data.state) && (
          <ContractForm
            mission={mission.data}
            busy={busy}
            submit={(data) =>
              void act("", data, "POST", "Draft contract saved")
            }
          />
        )}
      <button
        className="secondary justify-self-start"
        onClick={() => {
          contracts.reload();
          mission.reload();
        }}
      >
        Refresh execution history
      </button>
      {!contracts.loading && contracts.data?.length === 0 && (
        <p className="text-sm text-slate-600">
          No contract versions created for this mission yet.
        </p>
      )}
      {mission.data &&
        contracts.data?.map((contract) => (
          <ContractCard
            key={contract.version}
            contract={contract}
            mission={mission.data!}
            addresses={addresses.data ?? []}
            busy={busy}
            act={act}
          />
        ))}
    </section>
  );
}
