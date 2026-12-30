import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Address } from "./api";
import { addressText } from "./AddressForm";
import { singular } from "./BuildPage";
import { day, plural, price, useRemote } from "./commerce";
import {
  Badge,
  EmptyState,
  Feedback,
  Field,
  useAction,
  type BadgeTone,
} from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Loading } from "./products";
import { finished, moment, SetupHead, stateWord, type Mission } from "./setups";

type Kind =
  | "max_price"
  | "dependency_reserved"
  | "delivery_by"
  | "spend_cap"
  | "preferred_brand";
type Evidence = {
  eligible: boolean;
  estimated_spend: string;
  rules: { kind: string; passed: boolean; message: string }[];
};
type Contract = {
  version: number;
  name: string;
  mode: "notify" | "simulate_purchase";
  spending_limit: string;
  expires_at: string;
  state: string;
  rules: Record<string, unknown>[];
  evaluations: {
    id: string;
    created_at: string;
    status: string;
    evidence: Evidence;
  }[];
};
const kinds: Record<Kind, string> = {
  spend_cap: "The total is at most",
  max_price: "One item costs at most",
  delivery_by: "Everything arrives by",
  preferred_brand: "One item is made by",
  dependency_reserved: "Stock is being held for me",
};
const states: Record<string, [string, BadgeTone]> = {
  draft: ["Off", "neutral"],
  active: ["On", "success"],
  executed: ["Done", "success"],
  revoked: ["Switched off", "neutral"],
  expired: ["Expired", "neutral"],
};
const outcomes: Record<string, string> = {
  notification: "You were told",
  waiting: "Still waiting",
  executed: "Simulated order placed",
  blocked: "Met, but the order did not go through",
  expired: "Expired",
  closed: "The setup was finished",
};
const word = (value: string) =>
  outcomes[value] ??
  value.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

function Result({ evidence }: { evidence: Evidence }) {
  const said = evidence.rules.filter(
    (rule, index, all) =>
      all.findIndex((other) => other.message === rule.message) === index,
  );
  return (
    <div className="grid w-full gap-2">
      <strong>
        {evidence.eligible
          ? "Every condition is met today"
          : "Not every condition is met yet"}
      </strong>
      <ul className="tick-list">
        {said.map((rule, index) => (
          <li key={index} data-ok={rule.passed || undefined}>
            <Icon name={rule.passed ? "check" : "close"} size={18} />
            <span>
              <span className="sr-only">
                {rule.passed ? "Met: " : "Not met: "}
              </span>
              {rule.message}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-soft">
        Today it would cost {price(evidence.estimated_spend)}.
      </p>
    </div>
  );
}

function RuleForm({
  mission,
  busy,
  submit,
}: {
  mission: Mission;
  busy: boolean;
  submit: (data: object) => Promise<boolean>;
}) {
  const [rules, setRules] = useState<{ key: number; kind: Kind }[]>([
    { key: 1, kind: "spend_cap" },
  ]);
  const [next, setNext] = useState(2);
  const bundle = mission.versions.find(
    (version) => version.number === mission.approved_version,
  )?.bundle;
  const choices = (Object.keys(kinds) as Kind[]).filter(
    (kind) => bundle || ["spend_cap", "delivery_by"].includes(kind),
  );
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void submit({
      name: data.get("name"),
      mode: data.get("mode"),
      spending_limit: data.get("limit"),
      expires_at: new Date(String(data.get("expiry"))).toISOString(),
      rules: rules.map(({ key, kind }) => {
        const value = (name: string) => data.get(`${name}.${key}`);
        switch (kind) {
          case "max_price":
            return {
              kind,
              listing_id: value("listing"),
              maximum: value("amount"),
            };
          case "dependency_reserved":
            return {
              kind,
              listing_id: value("listing"),
              quantity: Number(value("quantity")),
            };
          case "delivery_by":
            return { kind, date: value("date") };
          case "preferred_brand":
            return {
              kind,
              slot: Number(value("slot")),
              manufacturer: value("manufacturer"),
            };
          case "spend_cap":
            return { kind, maximum: value("amount") };
        }
      }),
    }).then((done) => {
      if (!done) return;
      form.reset();
      setRules([{ key: next, kind: "spend_cap" }]);
      setNext(next + 1);
    });
  }
  return (
    <form className="panel" onSubmit={save}>
      <h2>Make a rule</h2>
      <Field
        label="Name"
        name="name"
        required
        maxLength={120}
        placeholder="Tell me when it is under ₹60,000"
      />
      <fieldset className="choice">
        <legend>When every condition is met</legend>
        <label>
          <input type="radio" name="mode" value="notify" defaultChecked />
          <span>
            Tell me
            <small>Adds a note to this setup. Nothing is ordered.</small>
          </span>
        </label>
        <label>
          <input type="radio" name="mode" value="simulate_purchase" />
          <span>
            Place a simulated order
            <small>
              Orders the plan you approved, once. No card is charged.
            </small>
          </span>
        </label>
      </fieldset>
      <fieldset className="grid w-full gap-3">
        <legend className="mb-2 font-semibold">Conditions</legend>
        {rules.map((rule, index) => (
          <div className="condition" key={rule.key}>
            <select
              aria-label={`Condition ${index + 1}`}
              value={rule.kind}
              onChange={(event) =>
                setRules((all) =>
                  all.map((item) =>
                    item.key === rule.key
                      ? { ...item, kind: event.target.value as Kind }
                      : item,
                  ),
                )
              }
            >
              {choices.map((kind) => (
                <option key={kind} value={kind}>
                  {kinds[kind]}
                </option>
              ))}
            </select>
            {["max_price", "dependency_reserved"].includes(rule.kind) && (
              <select
                required
                name={`listing.${rule.key}`}
                aria-label={`Item for condition ${index + 1}`}
              >
                <option value="">Choose an item</option>
                {bundle?.lines.map((line) => (
                  <option key={line.listing_id} value={line.listing_id}>
                    {line.name}
                  </option>
                ))}
              </select>
            )}
            {["max_price", "spend_cap"].includes(rule.kind) && (
              <input
                name={`amount.${rule.key}`}
                aria-label={`Amount in rupees for condition ${index + 1}`}
                placeholder="₹"
                type="number"
                min="0"
                step=".01"
                required
              />
            )}
            {rule.kind === "dependency_reserved" && (
              <input
                name={`quantity.${rule.key}`}
                aria-label={`How many for condition ${index + 1}`}
                type="number"
                min="1"
                max="30"
                required
                defaultValue="1"
              />
            )}
            {rule.kind === "delivery_by" && (
              <input
                name={`date.${rule.key}`}
                aria-label={`Date for condition ${index + 1}`}
                type="date"
                required
              />
            )}
            {rule.kind === "preferred_brand" && (
              <>
                <select
                  name={`slot.${rule.key}`}
                  aria-label={`Item for condition ${index + 1}`}
                  required
                >
                  <option value="">Choose an item</option>
                  {bundle?.selections.map((item) => (
                    <option key={item.slot} value={item.slot}>
                      {item.name}
                    </option>
                  ))}
                </select>
                <input
                  name={`manufacturer.${rule.key}`}
                  aria-label={`Brand for condition ${index + 1}`}
                  placeholder="Brand"
                  maxLength={120}
                  required
                />
              </>
            )}
            {rules.length > 1 && (
              <button
                type="button"
                className="icon-button small"
                aria-label={`Remove condition ${index + 1}`}
                onClick={() =>
                  setRules((all) => all.filter((item) => item.key !== rule.key))
                }
              >
                <Icon name="close" size={16} />
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          className="text-link justify-self-start"
          disabled={rules.length >= 20}
          onClick={() => {
            setRules((all) => [...all, { key: next, kind: "spend_cap" }]);
            setNext(next + 1);
          }}
        >
          Add a condition
        </button>
        {!bundle && (
          <p className="text-sm text-soft">
            Approve a plan to add conditions about single items.
          </p>
        )}
      </fieldset>
      <div className="grid w-full gap-4 sm:grid-cols-2">
        <Field
          label="Never spend more than (₹)"
          name="limit"
          type="number"
          min="0"
          max={mission.budget}
          step=".01"
          required
          defaultValue={mission.budget.replace(/\.00$/, "")}
        />
        <Field
          label="Stop watching on"
          name="expiry"
          type="datetime-local"
          required
        />
      </div>
      <button className="action" disabled={busy}>
        Save rule
      </button>
      <p className="text-sm text-soft">
        A saved rule stays off until you switch it on.
      </p>
    </form>
  );
}

type Act = (
  suffix: string,
  body: object | undefined,
  done: string,
) => Promise<boolean>;

function RuleCard({
  contract,
  mission,
  addresses,
  busy,
  act,
  test,
  others,
}: {
  contract: Contract;
  others: boolean;
  mission: Mission;
  addresses: Address[];
  busy: boolean;
  act: Act;
  test: (version: number) => Promise<Evidence | undefined>;
}) {
  const [trial, setTrial] = useState<Evidence>();
  const [address, setAddress] = useState("");
  const [sure, setSure] = useState(false);
  const buys = contract.mode === "simulate_purchase";
  const [state, tone] = states[contract.state] ?? [
    word(contract.state),
    "neutral",
  ];
  const plan = mission.versions.find(
    (version) => version.number === mission.approved_version,
  )?.bundle;
  const about = (rule: Record<string, unknown>) => {
    const line = plan?.lines.find(
      (item) => item.listing_id === rule.listing_id,
    );
    const slot = mission.requirements.slots[Number(rule.slot) - 1];
    switch (rule.kind as Kind) {
      case "spend_cap":
        return `The total is at most ${price(String(rule.maximum))}`;
      case "max_price":
        return `${line?.name ?? "One item"} costs at most ${price(String(rule.maximum))}`;
      case "delivery_by":
        return `Everything arrives by ${day(String(rule.date))}`;
      case "preferred_brand":
        return `The ${slot ? singular(slot.category).toLowerCase() : "item"} is made by ${rule.manufacturer}`;
      case "dependency_reserved":
        return `Stock is held for me: ${rule.quantity} × ${line?.name ?? "one item"}`;
    }
  };
  return (
    <article className="panel">
      <header className="flex w-full flex-wrap items-start justify-between gap-2">
        <h2>{contract.name}</h2>
        <Badge tone={tone}>{state}</Badge>
      </header>
      <p>{buys ? "Places a simulated order" : "Tells me"} when:</p>
      <ul className="list-disc pl-5">
        {contract.rules.map((rule, index) => (
          <li key={index}>{about(rule)}</li>
        ))}
      </ul>
      <p className="text-soft">
        Up to {price(contract.spending_limit)}, until{" "}
        {moment(contract.expires_at)}
      </p>
      {["draft", "active"].includes(contract.state) && (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void test(contract.version).then(setTrial)}
        >
          Check it now
        </button>
      )}
      {trial && <Result evidence={trial} />}
      {contract.state === "draft" &&
        (mission.state !== "APPROVED" ? (
          <div className="note">
            <p>
              Approve a plan before you switch this on. The setup is{" "}
              {stateWord(mission.state).toLowerCase()} now.
            </p>
            <Link className="text-link" to={`/missions/${mission.id}`}>
              Go to the plan
            </Link>
          </div>
        ) : (
          <form
            className="grid w-full gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void act(
                `/${contract.version}/authorize`,
                {
                  bundle_version: mission.approved_version,
                  address_id: address || null,
                  confirm: sure,
                },
                `${contract.name} is on.`,
              );
            }}
          >
            {buys &&
              (addresses.length ? (
                <label className="field">
                  Deliver to
                  <select
                    required
                    value={address}
                    onChange={(event) => setAddress(event.target.value)}
                  >
                    <option value="">Choose an address</option>
                    {addresses.map((item) => (
                      <option key={item.id} value={item.id}>
                        {addressText(item)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <p>
                  Add a delivery address first.{" "}
                  <Link className="text-link" to="/account#addresses">
                    Go to my addresses
                  </Link>
                </p>
              ))}
            <label className="switch">
              <input
                type="checkbox"
                required
                checked={sure}
                onChange={(event) => setSure(event.target.checked)}
              />
              {buys
                ? "Yes, order the approved plan for me when this is met (simulated)"
                : "Yes, watch the approved plan and tell me"}
            </label>
            <button
              className="action justify-self-start"
              disabled={!sure || busy || (buys && !address)}
            >
              Switch on
            </button>
            {others && (
              <p className="text-sm text-soft">
                One rule can be on at a time. The other one switches off.
              </p>
            )}
          </form>
        ))}
      {["draft", "active"].includes(contract.state) && (
        <button
          type="button"
          className="text-link"
          disabled={busy}
          onClick={() =>
            void act(
              `/${contract.version}/revoke`,
              {},
              `${contract.name} is off for good.`,
            )
          }
        >
          {contract.state === "draft" ? "Discard this rule" : "Switch off"}
        </button>
      )}
      {contract.evaluations.length > 0 && (
        <details className="w-full">
          <summary>
            Checked {plural(contract.evaluations.length, "time")}
          </summary>
          {contract.evaluations.map((entry) => (
            <div className="mt-3 border-t border-line pt-3" key={entry.id}>
              <p>
                {word(entry.status)}, {moment(entry.created_at)}
              </p>
              <Result evidence={entry.evidence} />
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
  const mission = useRemote<Mission>(`/missions/${missionId}`, true);
  const contracts = useRemote<Contract[]>(path, true);
  const addresses = useRemote<Address[]>("/account/addresses");
  const { busy, error, message, run } = useAction();
  useMeta({ title: `Rules${mission.data ? `, ${mission.data.title}` : ""}` });
  const reload = () => {
    contracts.reload();
    mission.reload();
  };
  const act: Act = (suffix, body, done) =>
    run(async () => {
      await api(`${path}${suffix}`, "POST", body);
      reload();
    }, done);
  async function test(version: number) {
    let answer: Evidence | undefined;
    await run(async () => {
      answer = await api<Evidence>(`${path}/${version}/dry-run`);
    });
    return answer;
  }
  return (
    <section className="setups-page">
      <SetupHead
        id={missionId!}
        name={mission.data?.title}
        title="Rules"
        text="Let Nexora watch a plan. You set the conditions, the limit and the end."
      />
      <Feedback error={error || addresses.error || ""} message={message} />
      {!mission.data || !contracts.data ? (
        <Loading error={mission.error || contracts.error} retry={reload} />
      ) : (
        <div className="setup-layout even">
          <div className="grid content-start gap-6">
            {contracts.data.length ? (
              <>
                {contracts.data.map((contract) => (
                  <RuleCard
                    key={contract.version}
                    contract={contract}
                    mission={mission.data!}
                    addresses={addresses.data ?? []}
                    busy={busy}
                    act={act}
                    test={test}
                    others={contracts.data!.some(
                      (other) => other.state === "active",
                    )}
                  />
                ))}
                <button
                  type="button"
                  className="secondary justify-self-start"
                  onClick={reload}
                >
                  Refresh
                </button>
              </>
            ) : (
              <EmptyState
                title="No rules yet"
                description="For example: tell me when the whole plan costs less than ₹60,000."
              />
            )}
          </div>
          {!finished(mission.data.state) && (
            <RuleForm
              mission={mission.data}
              busy={busy}
              submit={(data) => act("", data, "Rule saved. It is off for now.")}
            />
          )}
        </div>
      )}
    </section>
  );
}
