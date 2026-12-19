import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "./api";
import { inr, useRemote, type Category } from "./commerce";
import { Badge, Feedback, Field } from "./forms";

type Domain = "pc" | "home";
type Configuration = {
  id: string;
  name: string;
  domain: Domain;
  items: { owned_product_id: string }[];
};
type Owned = { id: string; name: string };
type Slot = { key: number; category: string };
type Bundle = {
  cost: string;
  delivery_days: number;
  vendor_count: number;
  preference_matches: number;
  reused_products: Owned[];
  lines: {
    listing_id: string;
    slug: string;
    name: string;
    seller: string;
    sku: string;
    quantity: number;
    subtotal: string;
    delivery_days: number;
  }[];
  compatibility: {
    status: string;
    findings: { rule: string; explanation: string }[];
  };
};
type Result = {
  status: string;
  solver_status: string;
  possible_relaxations: string[];
  complete_within_scope: boolean;
  bundles: Bundle[];
  slots: {
    slot: number;
    category: string;
    candidates: number;
    truncated: boolean;
  }[];
  diagnostics: {
    missing_specifications: string[];
    frequent_conflicts: string[];
    counts: { evaluated: number; feasible: number };
  };
};

const outcomes: Record<string, string> = {
  feasible: "Verified bundles",
  no_feasible_in_scope: "No bundle met all selected constraints",
  insufficient_specifications: "More product specifications are needed",
  search_limit_reached: "Search limit reached before finding a verified bundle",
};
const placement = [
  "x_cm",
  "y_cm",
  "z_cm",
  "clearance_width_cm",
  "clearance_depth_cm",
  "clearance_height_cm",
];
const dimensions = ["width_cm", "depth_cm", "height_cm"];
const specificationPattern =
  "[a-z][a-z0-9_\\-]*=[^=,]+(, *[a-z][a-z0-9_\\-]*=[^=,]+)*";

function pairs(input: FormDataEntryValue | null) {
  return Object.fromEntries(
    String(input ?? "")
      .split(",")
      .filter((word) => word.trim())
      .map((word) => word.split("=", 2).map((value) => value.trim())),
  );
}

function BundleResults({ result }: { result: Result }) {
  const maxCost = Math.max(
    1,
    ...result.bundles.map((item) => Number(item.cost) || 0),
  );
  const maxDays = Math.max(
    1,
    ...result.bundles.map((item) => item.delivery_days || 0),
  );

  return (
    <section className="grid gap-5" aria-label="Bundle results">
      <div className="panel space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-2xl font-bold text-slate-900">
            {outcomes[result.status]}
          </h2>
          <Badge tone={result.bundles.length ? "success" : "warning"}>
            Solver · {result.solver_status}
          </Badge>
        </div>
        <p className="nx-num text-sm text-slate-600">
          Evaluated {result.diagnostics.counts.evaluated} combinations and
          verified {result.diagnostics.counts.feasible} against the selected
          constraints.
        </p>
        {!result.complete_within_scope && (
          <p className="text-sm text-amber-700">
            The search covered a limited subset of offers or combinations.
            Additional bundles may exist.
          </p>
        )}
        {result.slots.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1">
            {result.slots.map((slot) => (
              <Badge key={slot.slot} tone="neutral">
                Slot {slot.slot} · {slot.category.replaceAll("-", " ")} ·{" "}
                {slot.candidates} choices
                {slot.truncated ? " (shortlisted)" : ""}
              </Badge>
            ))}
          </div>
        )}
      </div>

      {result.diagnostics.missing_specifications.length > 0 && (
        <details className="panel text-sm">
          <summary className="cursor-pointer font-semibold text-slate-800">
            Missing specifications (
            {result.diagnostics.missing_specifications.length})
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600">
            {result.diagnostics.missing_specifications.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      )}
      {result.diagnostics.frequent_conflicts.length > 0 && (
        <details className="panel text-sm">
          <summary className="cursor-pointer font-semibold text-slate-800">
            Common compatibility conflicts (
            {result.diagnostics.frequent_conflicts.length})
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600">
            {result.diagnostics.frequent_conflicts.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      )}
      {result.possible_relaxations.length > 0 && (
        <details className="panel text-sm">
          <summary className="cursor-pointer font-semibold text-slate-800">
            Possible constraint changes ({result.possible_relaxations.length})
          </summary>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600">
            {result.possible_relaxations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </details>
      )}

      {result.bundles.map((bundle, index) => {
        const costPct = Math.min(
          100,
          ((Number(bundle.cost) || 0) / maxCost) * 100,
        );
        const daysPct = Math.min(
          100,
          ((bundle.delivery_days || 0) / maxDays) * 100,
        );
        return (
          <article key={index} className="panel space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Badge tone={index === 0 ? "accent" : "neutral"}>
                  Option {index + 1}
                </Badge>
                <h3 className="nx-num text-2xl font-bold text-slate-900">
                  {inr(bundle.cost)}
                </h3>
              </div>
              <Badge tone="success">
                {bundle.delivery_days
                  ? `Up to ${bundle.delivery_days} delivery days`
                  : "Uses owned products"}
              </Badge>
            </div>

            <div className="grid w-full gap-3 rounded-xl bg-slate-50 p-3 text-xs sm:grid-cols-2">
              <div>
                <div className="mb-1 flex justify-between text-slate-600">
                  <span>Relative cost</span>
                  <span className="nx-num font-semibold text-slate-900">
                    {inr(bundle.cost)}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-indigo-600"
                    style={{ width: `${costPct}%` }}
                  />
                </div>
              </div>
              <div>
                <div className="mb-1 flex justify-between text-slate-600">
                  <span>Delivery window</span>
                  <span className="nx-num font-semibold text-slate-900">
                    {bundle.delivery_days} days
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full bg-emerald-600"
                    style={{ width: `${daysPct}%` }}
                  />
                </div>
              </div>
            </div>

            <p className="nx-num text-sm text-slate-600">
              {bundle.vendor_count} sellers · {bundle.preference_matches}{" "}
              preferences matched · {bundle.reused_products.length} owned
              products reused
            </p>
            {bundle.lines.length > 0 && (
              <ul className="w-full divide-y divide-slate-200">
                {bundle.lines.map((line) => (
                  <li key={line.listing_id} className="py-2.5">
                    <div className="flex justify-between gap-3">
                      <Link
                        className="text-link font-medium"
                        to={`/shop/${line.slug}`}
                      >
                        {line.name}
                      </Link>
                      <strong className="nx-num text-slate-900">
                        {inr(line.subtotal)}
                      </strong>
                    </div>
                    <p className="nx-num mt-0.5 text-xs text-slate-500">
                      {line.quantity} × {line.sku} · {line.seller} ·{" "}
                      {line.delivery_days} days
                    </p>
                  </li>
                ))}
              </ul>
            )}
            {bundle.reused_products.length > 0 && (
              <div className="w-full rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
                Keep{" "}
                {bundle.reused_products.map((item) => item.name).join(", ")}.
              </div>
            )}
            <details className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <summary className="cursor-pointer font-semibold text-slate-800">
                Compatibility evidence ({bundle.compatibility.findings.length})
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600">
                {bundle.compatibility.findings.map((finding, position) => (
                  <li key={`${finding.rule}:${position}`}>
                    {finding.explanation}
                  </li>
                ))}
              </ul>
            </details>
          </article>
        );
      })}
      {result.bundles.some((bundle) => bundle.lines.length) && (
        <p className="text-xs text-slate-500">
          Prices and stock reflect the search. Review each seller offer before
          checkout.
        </p>
      )}
    </section>
  );
}

export function BundlePage() {
  const categories = useRemote<Category[]>("/catalog/categories");
  const saved = useRemote<Configuration[]>("/compatibility/configurations");
  const personal = useRemote<Owned[]>("/compatibility/owned");
  const [domain, setDomain] = useState<Domain>("home");
  const [configuration, setConfiguration] = useState("");
  const [nextSlot, setNextSlot] = useState(2);
  const [slots, setSlots] = useState<Slot[]>([{ key: 1, category: "" }]);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const owned = new Map(personal.data?.map((item) => [item.id, item.name]));
  const existing = saved.data?.find((item) => item.id === configuration);
  const allowed = categories.data?.filter((item) => item.domain === domain);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const numeric = (name: string, fallback?: number) =>
      data.get(name) ? Number(data.get(name)) : fallback;
    setError("");
    setResult(undefined);
    setBusy(true);
    try {
      setResult(
        await api<Result>("/bundles/optimize", "POST", {
          domain,
          configuration_id: configuration || null,
          replace_owned_product_ids: data.getAll("replace"),
          reuse_owned: data.has("reuse"),
          budget: data.get("budget"),
          max_delivery_days: numeric("days", 60),
          max_vendors: numeric("vendors", 8),
          priority: data.get("priority"),
          ...(domain === "home" && !configuration
            ? {
                room: Object.fromEntries(
                  dimensions.map((axis) => [axis, numeric(axis)]),
                ),
              }
            : {}),
          slots: slots
            .filter((slot) => slot.category)
            .map((slot) => ({
              category: slot.category,
              must_match: pairs(data.get(`hard.${slot.key}`)),
              prefer: pairs(data.get(`soft.${slot.key}`)),
              ...(domain === "home"
                ? {
                    placement: {
                      ...Object.fromEntries(
                        placement.map((axis) => [
                          axis,
                          numeric(`${axis}.${slot.key}`),
                        ]),
                      ),
                      rotate: data.has(`rotate.${slot.key}`),
                    },
                  }
                : {}),
            })),
        }),
      );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-6 py-10">
      <h1 className="nx-page-title">Bundle Planner</h1>
      <div className="flex flex-wrap gap-3">
        <Link to="/builder/pc" className="secondary">
          PC Compatibility Builder
        </Link>
        <Link to="/builder/room" className="secondary">
          Room Configuration
        </Link>
      </div>
      <div className="detail-layout">
        <form className="panel" onSubmit={(event) => void submit(event)}>
          <fieldset className="grid gap-3" disabled={busy}>
            <label className="field">
              Bundle domain
              <select
                value={domain}
                onChange={(event) => {
                  setDomain(event.target.value as Domain);
                  setConfiguration("");
                  setSlots([{ key: nextSlot, category: "" }]);
                  setNextSlot((value) => value + 1);
                  setResult(undefined);
                }}
              >
                <option value="home">Room and furnishings</option>
                <option value="pc">PC and workstation</option>
              </select>
            </label>
            <label className="field">
              Saved configuration
              <select
                value={configuration}
                onChange={(event) => {
                  setConfiguration(event.target.value);
                  setResult(undefined);
                }}
              >
                <option value="">Start without a saved configuration</option>
                {saved.data
                  ?.filter((item) => item.domain === domain)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
              </select>
            </label>
            {existing && existing.items.length > 0 && (
              <fieldset key={existing.id} className="grid gap-2">
                <legend className="font-semibold">
                  Mark owned products for replacement
                </legend>
                {existing.items.map(({ owned_product_id: id }) => (
                  <label key={id}>
                    <input type="checkbox" name="replace" value={id} />{" "}
                    {owned.get(id) ?? id}
                  </label>
                ))}
              </fieldset>
            )}
            <label>
              <input type="checkbox" name="reuse" defaultChecked /> Consider
              other products I already own
            </label>
            <div className="grid gap-2 sm:grid-cols-3">
              <Field
                label="Maximum spend (INR)"
                name="budget"
                type="number"
                required
                min="0"
                max="1000000000"
                step="0.01"
                defaultValue="15000"
              />
              <Field
                label="Latest delivery (days)"
                name="days"
                type="number"
                min="1"
                max="60"
                defaultValue="60"
              />
              <Field
                label="Maximum sellers"
                name="vendors"
                type="number"
                min="1"
                max="8"
                defaultValue="8"
              />
            </div>
            <label className="field">
              Rank trade-offs by
              <select name="priority">
                <option value="price">Lowest spend</option>
                <option value="delivery">Fastest delivery</option>
                <option value="vendors">Fewest sellers</option>
                <option value="preferences">Most preferences matched</option>
                <option value="reuse">Most owned items reused</option>
                <option value="quality">Highest declared performance</option>
                <option value="harmony">Visual harmony</option>
              </select>
            </label>
            {domain === "home" && !configuration && (
              <fieldset className="grid gap-2 sm:grid-cols-3">
                <legend className="font-semibold">Room dimensions</legend>
                {dimensions.map((axis) => (
                  <Field
                    key={axis}
                    label={axis.replaceAll("_", " ")}
                    name={axis}
                    type="number"
                    step="any"
                    min="0.001"
                    max="100000"
                  />
                ))}
              </fieldset>
            )}
            {slots.map((slot, index) => (
              <fieldset
                key={slot.key}
                className="grid gap-3 rounded-lg border border-slate-200 p-3"
              >
                <legend className="font-semibold">
                  Bundle item {index + 1}
                </legend>
                <label className="field">
                  Category for item {index + 1}
                  <select
                    value={slot.category}
                    onChange={(event) => {
                      const category = event.target.value;
                      setSlots((current) =>
                        current.map((row) =>
                          row.key === slot.key ? { ...row, category } : row,
                        ),
                      );
                    }}
                  >
                    <option value="">Choose a category</option>
                    {allowed?.map((entry) => (
                      <option key={entry.slug} value={entry.slug}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
                {slot.category && (
                  <details>
                    <summary className="cursor-pointer">
                      Specifications{domain === "home" ? " and placement" : ""}
                    </summary>
                    <div className="mt-2 grid gap-2">
                      <Field
                        label={`Required attributes for item ${index + 1}`}
                        name={`hard.${slot.key}`}
                        pattern={specificationPattern}
                        placeholder="colour=olive, material=oak"
                      />
                      <Field
                        label={`Preferred attributes for item ${index + 1}`}
                        name={`soft.${slot.key}`}
                        pattern={specificationPattern}
                        placeholder="style=modern"
                      />
                      {domain === "home" && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          {placement.map((axis) => (
                            <Field
                              key={axis}
                              label={`${axis.replaceAll("_", " ")} for item ${index + 1}`}
                              name={`${axis}.${slot.key}`}
                              type="number"
                              step="any"
                              min="0"
                              max="100000"
                            />
                          ))}
                          <label>
                            <input
                              type="checkbox"
                              name={`rotate.${slot.key}`}
                            />{" "}
                            Rotate footprint 90°
                          </label>
                        </div>
                      )}
                    </div>
                  </details>
                )}
                <button
                  className="secondary justify-self-start"
                  type="button"
                  onClick={() =>
                    setSlots((current) =>
                      current.filter((row) => row.key !== slot.key),
                    )
                  }
                >
                  Remove item {index + 1}
                </button>
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-3">
              <button
                className="secondary"
                type="button"
                disabled={slots.length >= 8}
                onClick={() => {
                  setSlots((current) => [
                    ...current,
                    { key: nextSlot, category: "" },
                  ]);
                  setNextSlot((value) => value + 1);
                }}
              >
                Add bundle item
              </button>
              <button
                className="action"
                disabled={
                  !configuration && !slots.some((slot) => slot.category)
                }
              >
                Find compatible bundles
              </button>
            </div>
          </fieldset>
          <Feedback
            error={
              error || categories.error || saved.error || personal.error || ""
            }
          />
        </form>
        {busy ? (
          <p role="status">Evaluating fit, inventory and seller offers…</p>
        ) : (
          result && <BundleResults result={result} />
        )}
      </div>
    </section>
  );
}
