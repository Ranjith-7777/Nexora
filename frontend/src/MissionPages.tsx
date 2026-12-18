import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, errorMessage, type Address } from "./api";
import { Loading } from "./CatalogPages";
import { inr, useRemote, type Category, type Order } from "./commerce";
import { Feedback, Field } from "./forms";

type Domain = "pc" | "home";
type Slot = {
  category: string;
  placement?: Record<string, number | boolean | null>;
  must_match?: Record<string, string>;
  prefer?: Record<string, string>;
  product_id?: string | null;
  listing_id?: string | null;
  owned_product_id?: string | null;
};
type Requirements = {
  configuration_id?: string | null;
  slots: Slot[];
  room?: Record<string, unknown> | null;
  reuse_owned?: boolean;
  priority?: string;
  max_vendors?: number;
};
type MissionHeader = {
  id: string;
  title: string;
  intent: string;
  domain: Domain;
  budget: string;
  state: string;
  revision: number;
  deadline: string;
};
type Selection = {
  slot: number;
  category: string;
  name?: string;
  product_id?: string;
  listing_id?: string;
  owned_product_id?: string;
  status?: string;
};
type Version = {
  number: number;
  revision: number;
  generation: string;
  reason: string;
  solver_status: string;
  created_at: string;
  bundle: {
    cost: string;
    delivery_days: number;
    vendor_count: number;
    preference_matches: number;
    selections: Selection[];
    lines: {
      listing_id: string;
      name: string;
      seller: string;
      subtotal: string;
      slug: string;
      quantity: number;
    }[];
    reused_products: { id: string; name: string }[];
    compatibility: {
      findings: { rule: string; explanation: string; status: string }[];
    };
  } | null;
  result: {
    possible_relaxations: string[];
    diagnostics: {
      missing_specifications: string[];
      frequent_conflicts: string[];
    };
  };
};
export type Mission = MissionHeader & {
  requirements: Requirements;
  approved_version: number | null;
  missing_requirements: string[];
  reference: {
    colour: string;
    width: number;
    height: number;
    detections: { category: string; confidence: number }[];
  } | null;
  budget_tracking: Record<
    | "authorized"
    | "estimated"
    | "reserved"
    | "confirmed"
    | "remaining"
    | "refunds",
    string
  > & { potential_violation: boolean };
  versions: Version[];
  orders: Order[];
  progress: Selection[];
  events: {
    id: string;
    sequence: number;
    kind: string;
    created_at: string;
    details: Record<string, unknown>;
  }[];
};
type Saved = { id: string; name: string; domain: Domain };
type Personal = {
  id: string;
  name: string;
  category: string;
  product_id: string | null;
};
const dimensions = ["width_cm", "depth_cm", "height_cm"];
const placement = [
  "x_cm",
  "y_cm",
  "z_cm",
  "clearance_width_cm",
  "clearance_depth_cm",
  "clearance_height_cm",
];
const priorities = {
  price: "Lowest cost",
  delivery: "Earliest delivery",
  vendors: "Fewest sellers",
  preferences: "Best preference match",
  reuse: "Most owned items reused",
  quality: "Highest declared performance",
  harmony: "Highest structured visual harmony",
};
const editable = ["DRAFT", "AWAITING_APPROVAL", "APPROVED", "FAILED"];
const attrPattern = "[a-z][a-z0-9_\\-]*=[^=,]+(, *[a-z][a-z0-9_\\-]*=[^=,]+)*";
const label = (value: string) =>
  value.replaceAll("_", " ").replaceAll("-", " ");
const temporal = (value: string) => new Date(value).toLocaleString();

function pairs(value: FormDataEntryValue | null) {
  return Object.fromEntries(
    String(value ?? "")
      .split(",")
      .filter((text) => text.trim())
      .map((text) => text.split("=", 2).map((part) => part.trim())),
  );
}
function attributes(values?: Record<string, string>) {
  return Object.entries(values ?? {})
    .map(([key, value]) => `${key}=${value}`)
    .join(", ");
}

function MissionForm({
  mission,
  busy,
  submit,
}: {
  mission?: Mission;
  busy: boolean;
  submit: (data: object, photo: File | null) => void;
}) {
  const categories = useRemote<Category[]>("/catalog/categories");
  const configurations = useRemote<Saved[]>("/compatibility/configurations");
  const owned = useRemote<Personal[]>("/compatibility/owned");
  const [domain, setDomain] = useState<Domain>(mission?.domain ?? "home");
  const [configuration, setConfiguration] = useState(
    mission?.requirements.configuration_id ?? "",
  );
  const [rows, setRows] = useState<(Slot & { key: number })[]>(
    mission?.requirements.slots.map((slot, key) => ({ ...slot, key })) ?? [],
  );
  const [next, setNext] = useState(rows.length);
  const [requirementsStep, setRequirementsStep] = useState(false);
  const add = (category = "") => {
    setRows((current) => [...current, { key: next, category }]);
    setNext((value) => value + 1);
  };
  const choices =
    categories.data?.filter((category) => category.domain === domain) ?? [];
  const suggestions = [
    ...new Set(
      mission?.reference?.detections.map(({ category }) => category) ?? [],
    ),
  ].filter((category) => choices.some((choice) => choice.slug === category));
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!mission && !requirementsStep) {
      setRequirementsStep(true);
      return;
    }
    const fields = new FormData(event.currentTarget);
    const num = (name: string) =>
      fields.get(name) ? Number(fields.get(name)) : undefined;
    const currentRoom = mission?.requirements.room ?? {};
    const room = {
      ...currentRoom,
      ...Object.fromEntries(dimensions.map((key) => [key, num(key)])),
    };
    const photo = fields.get("image");
    submit(
      {
        title: fields.get("title"),
        intent: fields.get("intent"),
        domain,
        budget: fields.get("budget"),
        deadline: fields.get("deadline"),
        requirements: {
          ...mission?.requirements,
          reuse_owned: fields.has("reuse"),
          max_vendors: num("vendors") ?? 8,
          priority: fields.get("priority"),
          configuration_id: configuration || null,
          room:
            domain === "home" &&
            (!configuration || dimensions.some((key) => num(key)))
              ? room
              : null,
          slots: rows.map((slot) => ({
            category: slot.category,
            owned_product_id: fields.get(`owned.${slot.key}`) || null,
            product_id: slot.product_id,
            listing_id: slot.listing_id,
            must_match: pairs(fields.get(`hard.${slot.key}`)),
            prefer: pairs(fields.get(`soft.${slot.key}`)),
            ...(domain === "home"
              ? {
                  placement: {
                    ...Object.fromEntries(
                      placement.map((key) => [key, num(`${key}.${slot.key}`)]),
                    ),
                    rotate: fields.has(`rotate.${slot.key}`),
                  },
                }
              : {}),
          })),
        },
      },
      photo instanceof File && photo.size ? photo : null,
    );
  }
  return (
    <form className="panel" onSubmit={onSubmit}>
      <h2 className="font-serif text-3xl">
        {mission || requirementsStep
          ? "Mission requirements"
          : "Your shopping goal"}
      </h2>
      <fieldset className="grid gap-4" disabled={busy}>
        <div
          id="mission-goal-fields"
          className={!mission && requirementsStep ? "hidden" : "grid gap-4"}
        >
          <Field
            label="Mission title"
            name="title"
            required
            maxLength={160}
            defaultValue={mission?.title}
          />
          <label className="field">
            Original shopping goal
            <textarea
              name="intent"
              required
              minLength={5}
              maxLength={3000}
              rows={3}
              defaultValue={mission?.intent}
              placeholder="A quiet workstation for photo editing, with room to reuse my storage"
            />
          </label>
          <label className="field">
            Shopping domain
            <select
              value={domain}
              disabled={Boolean(mission)}
              onChange={(event) => {
                setDomain(event.target.value as Domain);
                setConfiguration("");
                setRows([]);
              }}
            >
              <option value="home">Furniture and interiors</option>
              <option value="pc">PC and workstation</option>
            </select>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            <Field
              label="Authorized budget (INR)"
              name="budget"
              required
              type="number"
              min="0"
              max="1000000000"
              step=".01"
              defaultValue={mission?.budget}
            />
            <Field
              label="Delivery deadline"
              name="deadline"
              required
              type="date"
              defaultValue={mission?.deadline}
            />
          </div>
          <Field
            label="Reference image (optional)"
            name="image"
            type="file"
            accept="image/jpeg,image/png,image/webp"
          />
        </div>
        <details hidden={!mission && !requirementsStep} open={rows.length > 0}>
          <summary className="cursor-pointer font-semibold">
            Structured requirements and preferences
          </summary>
          <div className="mt-3 grid gap-3">
            <label className="field">
              Saved configuration
              <select
                value={configuration}
                onChange={(event) => setConfiguration(event.target.value)}
              >
                <option value="">
                  Choose a saved configuration (optional)
                </option>
                {configurations.data
                  ?.filter((item) => item.domain === domain)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              <input
                type="checkbox"
                name="reuse"
                defaultChecked={mission?.requirements.reuse_owned ?? true}
              />{" "}
              Consider other products I own
            </label>
            <Field
              label="Maximum sellers"
              name="vendors"
              type="number"
              min="1"
              max="8"
              defaultValue={mission?.requirements.max_vendors ?? 8}
            />
            <label className="field">
              Bundle priority
              <select
                name="priority"
                defaultValue={mission?.requirements.priority ?? "price"}
              >
                {Object.entries(priorities).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            {domain === "home" && (
              <fieldset className="grid gap-2 sm:grid-cols-3">
                <legend className="font-semibold">
                  Room size (leave blank to use the saved room)
                </legend>
                {dimensions.map((key) => (
                  <Field
                    key={key}
                    label={label(key)}
                    name={key}
                    type="number"
                    min=".001"
                    max="100000"
                    step="any"
                    defaultValue={String(
                      mission?.requirements.room?.[key] ?? "",
                    )}
                  />
                ))}
              </fieldset>
            )}
            {suggestions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {suggestions.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className="secondary"
                    disabled={rows.length >= 8}
                    onClick={() => add(key)}
                  >
                    Add detected {label(key)}
                  </button>
                ))}
              </div>
            )}
            {rows.map((slot, index) => (
              <fieldset
                key={slot.key}
                className="grid gap-2 rounded-lg border border-stone-200 p-3"
              >
                <legend className="font-semibold">
                  Requirement {index + 1}
                </legend>
                <label className="field">
                  Category for requirement {index + 1}
                  <select
                    required
                    value={slot.category}
                    onChange={(event) => {
                      const category = event.target.value;
                      setRows((current) =>
                        current.map((item) =>
                          item.key === slot.key
                            ? { key: slot.key, category }
                            : item,
                        ),
                      );
                    }}
                  >
                    <option value="">Choose a category</option>
                    {choices.map((category) => (
                      <option key={category.slug} value={category.slug}>
                        {category.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Use owned item for requirement {index + 1}
                  <select
                    key={slot.category}
                    name={`owned.${slot.key}`}
                    defaultValue={slot.owned_product_id ?? ""}
                  >
                    <option value="">No specific owned item</option>
                    {owned.data
                      ?.filter((item) => item.category === slot.category)
                      .map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.name}
                        </option>
                      ))}
                  </select>
                </label>
                {(slot.product_id || slot.listing_id) && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      setRows((current) =>
                        current.map((item) =>
                          item.key === slot.key
                            ? { ...item, product_id: null, listing_id: null }
                            : item,
                        ),
                      )
                    }
                  >
                    Clear product lock
                  </button>
                )}
                <Field
                  label={`Hard attributes for requirement ${index + 1}`}
                  name={`hard.${slot.key}`}
                  defaultValue={attributes(slot.must_match)}
                  pattern={attrPattern}
                  placeholder="material=oak"
                />
                <Field
                  label={`Preferred attributes for requirement ${index + 1}`}
                  name={`soft.${slot.key}`}
                  defaultValue={attributes(slot.prefer)}
                  pattern={attrPattern}
                  placeholder="colour=olive"
                />
                {domain === "home" && (
                  <details open={slot.placement?.x_cm !== undefined}>
                    <summary className="cursor-pointer">
                      Placement for requirement {index + 1}
                    </summary>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {placement.map((key) => (
                        <Field
                          key={key}
                          label={`${label(key)} for requirement ${index + 1}`}
                          name={`${key}.${slot.key}`}
                          type="number"
                          min="0"
                          max="100000"
                          step="any"
                          defaultValue={String(slot.placement?.[key] ?? "")}
                        />
                      ))}
                      <label>
                        <input
                          type="checkbox"
                          name={`rotate.${slot.key}`}
                          defaultChecked={Boolean(slot.placement?.rotate)}
                        />{" "}
                        Rotate footprint 90°
                      </label>
                    </div>
                  </details>
                )}
                <button
                  type="button"
                  className="secondary justify-self-start"
                  onClick={() =>
                    setRows((current) =>
                      current.filter((item) => item.key !== slot.key),
                    )
                  }
                >
                  Remove requirement {index + 1}
                </button>
              </fieldset>
            ))}
            <button
              type="button"
              className="secondary justify-self-start"
              disabled={rows.length >= 8}
              onClick={() => add()}
            >
              Add requirement
            </button>
          </div>
        </details>
        <Feedback
          error={categories.error || configurations.error || owned.error || ""}
        />
        {!mission && !requirementsStep ? (
          <button
            className="action justify-self-start"
            type="button"
            onClick={(event) => {
              const fields = Array.from(
                event.currentTarget.form?.querySelectorAll<
                  HTMLInputElement | HTMLTextAreaElement
                >(
                  "#mission-goal-fields input, #mission-goal-fields textarea",
                ) ?? [],
              );
              if (fields.every((field) => field.reportValidity()))
                setRequirementsStep(true);
            }}
          >
            Continue to requirements
          </button>
        ) : (
          <div className="flex flex-wrap gap-3">
            {!mission && (
              <button
                className="secondary"
                type="button"
                onClick={() => setRequirementsStep(false)}
              >
                Back to goal
              </button>
            )}
            <button className="action">
              {mission ? "Save requirements" : "Create mission"}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  );
}

export function MissionListPage() {
  const missions = useRemote<MissionHeader[]>("/missions");
  return (
    <section className="space-y-6 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-serif text-5xl">My Shopping Missions</h1>
        <Link className="action" to="/missions/new">
          Create mission
        </Link>
      </div>
      {!missions.data ? (
        <Loading error={missions.error} retry={missions.reload} />
      ) : missions.data.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {missions.data.map((mission) => (
            <article className="panel" key={mission.id}>
              <h2 className="font-serif text-3xl">
                <Link className="text-link" to={`/missions/${mission.id}`}>
                  {mission.title}
                </Link>
              </h2>
              <p>{mission.intent}</p>
              <p>
                {label(mission.state)} · {inr(mission.budget)} · Due{" "}
                {mission.deadline}
              </p>
            </article>
          ))}
        </div>
      ) : (
        <p>Start with a shopping goal, a budget and a delivery date.</p>
      )}
    </section>
  );
}

async function savePhoto(id: string, photo: File) {
  const body = new FormData();
  body.set("image", photo);
  return api<Mission>(`/missions/${id}/reference`, "PUT", body);
}

export function NewMissionPage() {
  const go = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(data: object, photo: File | null) {
    setBusy(true);
    setError("");
    try {
      const result = await api<Mission>("/missions", "POST", data);
      if (photo) {
        try {
          await savePhoto(result.id, photo);
        } catch (failure) {
          go(`/missions/${result.id}`, {
            state: { referenceError: errorMessage(failure) },
          });
          return;
        }
      }
      go(`/missions/${result.id}`);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-6 py-10">
      <Link to="/missions" className="text-link">
        My Shopping Missions
      </Link>
      <h1 className="font-serif text-5xl">Create Mission</h1>
      <div className="max-w-3xl">
        <Feedback error={error} />
        <MissionForm
          busy={busy}
          submit={(data, photo) => void save(data, photo)}
        />
      </div>
    </section>
  );
}

function VersionCard({
  version,
  active,
  busy,
  onApprove,
  onLock,
}: {
  version: Version;
  active: boolean;
  busy: boolean;
  onApprove: () => void;
  onLock: (item: Selection) => void;
}) {
  const bundle = version.bundle;
  return (
    <article className="panel">
      <h3 className="font-serif text-3xl">Bundle version {version.number}</h3>
      <p>
        {temporal(version.created_at)} · Revision {version.revision} ·{" "}
        {version.solver_status}
      </p>
      <p>{version.reason}</p>
      {bundle ? (
        <>
          <div className="flex flex-wrap gap-x-4">
            <strong>{inr(bundle.cost)}</strong>
            <span>
              {bundle.delivery_days
                ? `Up to ${bundle.delivery_days} delivery days`
                : "Uses owned items"}
            </span>
            <span>{bundle.vendor_count} sellers</span>
            <span>{bundle.preference_matches} preferences matched</span>
          </div>
          <ul className="grid gap-2">
            {bundle.lines.map((line) => (
              <li key={line.listing_id}>
                <Link className="text-link" to={`/shop/${line.slug}`}>
                  {line.name}
                </Link>{" "}
                · {line.quantity} from {line.seller} · {inr(line.subtotal)}
              </li>
            ))}
          </ul>
          {bundle.reused_products.length > 0 && (
            <p>
              Keep {bundle.reused_products.map((item) => item.name).join(", ")}.
            </p>
          )}
          <details>
            <summary className="cursor-pointer font-semibold">
              Compatibility report
            </summary>
            <ul className="list-disc pl-5">
              {bundle.compatibility.findings.map((item, index) => (
                <li key={`${item.rule}-${index}`}>{item.explanation}</li>
              ))}
            </ul>
          </details>
          {active && (
            <details>
              <summary className="cursor-pointer font-semibold">
                Lock a product from this plan
              </summary>
              <ul className="grid gap-2 py-2">
                {bundle.selections.map((item) => (
                  <li key={item.slot}>
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => onLock(item)}
                    >
                      Lock {item.name}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {active && (
            <button className="action" disabled={busy} onClick={onApprove}>
              Approve bundle version {version.number}
            </button>
          )}
        </>
      ) : (
        <div className="grid gap-2">
          <p>No verified bundle for this planning attempt.</p>
          <ul className="list-disc pl-5">
            {[
              ...version.result.diagnostics.missing_specifications,
              ...version.result.diagnostics.frequent_conflicts,
              ...version.result.possible_relaxations,
            ].map((message, index) => (
              <li key={index}>{message}</li>
            ))}
          </ul>
        </div>
      )}
    </article>
  );
}

export function MissionDetailPage() {
  const { missionId } = useParams();
  const location = useLocation();
  const remote = useRemote<Mission>(`/missions/${missionId}`);
  const addresses = useRemote<Address[]>("/account/addresses");
  const [override, setOverride] = useState<Mission>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>(
    location.state?.referenceError ?? "",
  );
  const [message, setMessage] = useState("");
  const mission = override ?? remote.data;
  const active = mission ? editable.includes(mission.state) : false;
  const [purchaseKey, setPurchaseKey] = useState(() => crypto.randomUUID());

  async function run(operation: () => Promise<Mission>, confirmation: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      setOverride(await operation());
      setMessage(confirmation);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  if (!mission) return <Loading error={remote.error} retry={remote.reload} />;
  const base = `/missions/${mission.id}`;
  const latest = mission.versions[0]?.generation;
  const change = (
    path: string,
    data: object | undefined,
    confirmation: string,
    method = "POST",
  ) =>
    void run(() => api<Mission>(`${base}${path}`, method, data), confirmation);
  return (
    <section className="space-y-6 py-10">
      <Link className="text-link" to="/missions">
        My Shopping Missions
      </Link>
      <Link className="text-link ml-4" to={`/missions/${mission.id}/history`}>
        Shopping Time Machine
      </Link>
      <Link className="text-link ml-4" to={`/missions/${mission.id}/twin`}>
        Shopping Digital Twin
      </Link>
      <Link className="text-link ml-4" to={`/missions/${mission.id}/contracts`}>
        Shopping Contracts
      </Link>
      <Link className="text-link ml-4" to={`/missions/${mission.id}/sourcing`}>
        Seller requests
      </Link>
      <header>
        <h1 className="font-serif text-5xl">{mission.title}</h1>
        <p className="mt-2">{mission.intent}</p>
        <p role="status" className="mt-2 font-semibold">
          {label(mission.state)} · Due {mission.deadline}
        </p>
      </header>
      <Feedback error={error} message={message} />
      <div className="detail-layout">
        <div className="grid content-start gap-4">
          <section className="panel">
            <h2 className="font-serif text-3xl">Budget dashboard</h2>
            <dl className="spec-list">
              {(
                [
                  "authorized",
                  "estimated",
                  "reserved",
                  "confirmed",
                  "remaining",
                  "refunds",
                ] as const
              ).map((key) => (
                <div key={key}>
                  <dt className="capitalize">{key}</dt>
                  <dd>{inr(mission.budget_tracking[key])}</dd>
                </div>
              ))}
            </dl>
            {mission.budget_tracking.potential_violation && (
              <p role="alert">
                The current estimate exceeds the authorized budget.
              </p>
            )}
          </section>
          {mission.reference && (
            <section className="panel">
              <h2 className="font-serif text-3xl">Reference image evidence</h2>
              <p>
                {mission.reference.width} × {mission.reference.height} ·
                Dominant colour {mission.reference.colour}
              </p>
              {mission.reference.detections.length > 0 && (
                <p>
                  Detected{" "}
                  {mission.reference.detections
                    .map((item) => label(item.category))
                    .join(", ")}
                </p>
              )}
            </section>
          )}
          {active && (
            <MissionForm
              key={mission.revision}
              mission={mission}
              busy={busy}
              submit={(data, photo) =>
                void run(async () => {
                  const saved = await api<Mission>(
                    `${base}/requirements`,
                    "PUT",
                    data,
                  );
                  setOverride(saved);
                  return photo ? savePhoto(mission.id, photo) : saved;
                }, "Mission requirements saved.")
              }
            />
          )}
        </div>
        <div className="grid content-start gap-4">
          <section className="panel">
            <h2 className="font-serif text-3xl">Mission plan</h2>
            {mission.missing_requirements.length > 0 && (
              <ul className="list-disc pl-5">
                {mission.missing_requirements.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            {active && (
              <form
                className="grid gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const reason = new FormData(event.currentTarget).get(
                    "reason",
                  );
                  change(
                    "/plan",
                    reason ? { reason } : {},
                    "Planning completed.",
                  );
                }}
              >
                <Field
                  label="Reason for planning (optional)"
                  name="reason"
                  maxLength={300}
                />
                <button
                  className="action"
                  disabled={
                    busy || Boolean(mission.missing_requirements.length)
                  }
                >
                  {latest ? "Regenerate plan" : "Generate shopping plan"}
                </button>
              </form>
            )}
            {mission.state === "APPROVED" && mission.approved_version && (
              <form
                className="grid gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  const fields = new FormData(event.currentTarget);
                  void run(async () => {
                    const result = await api<{ mission: Mission }>(
                      `${base}/purchase`,
                      "POST",
                      {
                        version: mission.approved_version,
                        address_id: fields.get("address"),
                        simulation: fields.get("simulation"),
                        idempotency_key: purchaseKey,
                      },
                    );
                    setPurchaseKey(crypto.randomUUID());
                    return result.mission;
                  }, "Simulated checkout recorded.");
                }}
              >
                <label className="field">
                  Delivery address
                  <select name="address" required>
                    <option value="">Choose a saved address</option>
                    {addresses.data?.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.recipient} · {item.line1}, {item.city}
                      </option>
                    ))}
                  </select>
                </label>
                <Link className="text-link" to="/account">
                  Manage delivery addresses
                </Link>
                <label className="field">
                  Simulated payment
                  <select name="simulation">
                    <option value="success">Approve simulated payment</option>
                    <option value="failure">Simulate a declined payment</option>
                  </select>
                </label>
                <button
                  className="action"
                  disabled={busy || !addresses.data?.length}
                >
                  Place simulated orders
                </button>
              </form>
            )}
            {["PURCHASING", "PARTIALLY_FULFILLED", "AT_RISK"].includes(
              mission.state,
            ) && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => change("/refresh", {}, "Fulfillment refreshed.")}
              >
                Refresh fulfillment
              </button>
            )}
            {(active ||
              (mission.state === "AT_RISK" &&
                mission.orders.every(
                  (order) => order.status === "cancelled",
                ))) && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => change("/cancel", {}, "Mission cancelled.")}
              >
                Cancel mission
              </button>
            )}
          </section>
          <section className="panel">
            <h2 className="font-serif text-3xl">
              Requirements and dependencies
            </h2>
            {mission.progress.length ? (
              <ul className="grid gap-2">
                {mission.progress.map((item) => (
                  <li
                    key={item.slot}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <span className="rounded border border-stone-300 px-2 py-1">
                      Requirement {item.slot} · {label(item.category)}
                    </span>
                    {item.name && (
                      <>
                        <span aria-hidden="true">→</span>
                        <span>{item.name}</span>
                      </>
                    )}
                    {item.product_id && (
                      <Link
                        className="text-link"
                        to={`/dependency/${item.product_id}`}
                      >
                        Dependencies
                      </Link>
                    )}
                    <strong className="capitalize">{item.status}</strong>
                  </li>
                ))}
              </ul>
            ) : (
              <p>Add requirements to track progress.</p>
            )}
          </section>
          <section className="panel">
            <h2 className="font-serif text-3xl">Orders and shipments</h2>
            {mission.orders.length ? (
              <ul className="grid gap-2">
                {mission.orders.map((order) => (
                  <li key={order.id}>
                    <Link className="text-link" to={`/orders/${order.id}`}>
                      {order.seller}
                    </Link>{" "}
                    · {order.status}
                    {order.shipments.map((shipment, index) => (
                      <p key={index}>
                        {shipment.status}
                        {shipment.carrier
                          ? ` · ${shipment.carrier} ${shipment.tracking_number}`
                          : ""}
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No orders linked.</p>
            )}
          </section>
        </div>
      </div>
      <section className="grid gap-4">
        <h2 className="font-serif text-4xl">Bundle version history</h2>
        {!latest && (
          <p>Generate a plan to compare bundles and review compatibility.</p>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          {mission.versions.map((version) => (
            <VersionCard
              key={version.number}
              version={version}
              active={
                mission.state === "AWAITING_APPROVAL" &&
                version.generation === latest
              }
              busy={busy}
              onApprove={() =>
                change(
                  "/approve",
                  { version: version.number },
                  "Selected bundle approved.",
                )
              }
              onLock={(item) =>
                change(
                  "/lock",
                  {
                    slot: item.slot,
                    product_id: item.product_id,
                    listing_id: item.listing_id,
                    owned_product_id: item.owned_product_id,
                  },
                  "Product locked. Regenerate the plan to continue.",
                  "PUT",
                )
              }
            />
          ))}
        </div>
      </section>
      <section className="panel">
        <h2 className="font-serif text-3xl">Mission event timeline</h2>
        <ol className="divide-y divide-stone-200">
          {mission.events.map((event) => (
            <li key={event.id} className="py-2">
              <strong>{event.kind.replace(/([a-z])([A-Z])/g, "$1 $2")}</strong>{" "}
              ·{" "}
              <time dateTime={event.created_at}>
                {temporal(event.created_at)}
              </time>
              {event.details.version !== undefined && (
                <span> · Bundle {String(event.details.version)}</span>
              )}
              {event.details.slot !== undefined && (
                <span> · Requirement {String(event.details.slot)}</span>
              )}
              {event.details.to !== undefined && (
                <span> · {label(String(event.details.to))}</span>
              )}
              {event.details.reason !== undefined && (
                <p>{String(event.details.reason)}</p>
              )}
            </li>
          ))}
        </ol>
      </section>
    </section>
  );
}
