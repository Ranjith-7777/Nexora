import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ApiError, errorMessage } from "./api";
import {
  categoryName,
  plural,
  price,
  useRemote,
  type Product,
  small,
} from "./commerce";
import { PartPicker } from "./FitPage";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Sheet } from "./overlay";
import { PartArt } from "./parts";
import {
  changes,
  plans,
  usePlanner,
  type Planner,
  type PlanKey,
  type PlanResult,
  type Priority,
} from "./planner";
import { Loading } from "./products";
import { useShopper } from "./shopper";

const one: Record<string, string> = {
  processors: "Processor",
  "graphics-cards": "Graphics card",
  motherboards: "Motherboard",
  ram: "Memory",
  storage: "Storage",
  "power-supplies": "Power supply",
  cabinets: "Case",
  "cooling-systems": "Cooler",
  monitors: "Monitor",
  peripherals: "Keyboard or mouse",
  beds: "Bed",
  sofas: "Sofa",
  tables: "Desk or table",
  chairs: "Chair",
  wardrobes: "Wardrobe",
  rugs: "Rug",
  lighting: "Lamp",
  shelves: "Shelf",
  "decorative-accessories": "Decoration",
};
export const singular = (slug: string) => one[slug] ?? categoryName(slug);
const signed = (value: number) =>
  `${price(Math.abs(value))} ${value > 0 ? "more" : "less"}`;

export function BudgetControl({
  planner,
  compact = false,
}: {
  planner: Planner;
  compact?: boolean;
}) {
  const { plan, setPlan } = planner;
  const top = Math.max(150000, plan.budget);
  return (
    <div className="budget">
      <label>
        <span>Budget</span>
        <span className="budget-amount">
          ₹
          <input
            inputMode="numeric"
            autoComplete="off"
            maxLength={12}
            value={plan.budget ? plan.budget.toLocaleString("en-IN") : ""}
            aria-label="Budget in rupees"
            onChange={(event) =>
              setPlan({
                ...plan,
                budget: Number(event.target.value.replace(/\D/g, "")),
              })
            }
          />
        </span>
      </label>
      <input
        type="range"
        min="5000"
        max={top}
        step="1000"
        value={plan.budget}
        aria-label="Budget"
        aria-valuetext={price(plan.budget)}
        onChange={(event) =>
          setPlan({ ...plan, budget: Number(event.target.value) })
        }
      />
      {!compact && (
        <fieldset className="segments">
          <legend>What matters most</legend>
          {(
            [
              ["price", "Lowest price"],
              ["delivery", "Fast delivery"],
              ["quality", "Better parts"],
            ] as [Priority, string][]
          ).map(([value, label]) => (
            <label key={value}>
              <input
                type="radio"
                name="priority"
                checked={plan.priority === value}
                onChange={() => setPlan({ ...plan, priority: value })}
              />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

export function PlanProblem({
  result,
  planner,
}: {
  result: PlanResult;
  planner: Planner;
}) {
  const { plan, setPlan, edit, undo, canUndo } = planner;
  const kept = plan.items.filter((item) => item.mode === "keep");
  return (
    <div className="plan-problem" role="alert">
      <h3>
        {result.status === "over_budget"
          ? `${price(plan.budget)} is not enough for all of this`
          : "These choices cannot be combined"}
      </h3>
      {result.status === "over_budget" ? (
        <p>
          The least it can cost today is {price(result.floor!)}, which is{" "}
          {price(result.short_by!)} more.
        </p>
      ) : (
        <>
          {result.out_of_stock.length > 0 && (
            <p>
              Nothing in stock for:{" "}
              {result.out_of_stock.map(singular).join(", ").toLowerCase()}.
            </p>
          )}
          {result.conflicts.length > 0 && (
            <ul>
              {result.conflicts.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
        </>
      )}
      <div className="flex flex-wrap gap-2">
        {result.status === "over_budget" && (
          <button
            type="button"
            className="action"
            onClick={() =>
              setPlan({
                ...plan,
                budget: Math.ceil(Number(result.floor) / 500) * 500,
              })
            }
          >
            Raise it to {price(Math.ceil(Number(result.floor) / 500) * 500)}
          </button>
        )}
        {kept.map((item) => (
          <button
            key={item.category}
            type="button"
            className="secondary"
            onClick={() => edit(item.category, { mode: "choose" })}
          >
            Let us change the {singular(item.category).toLowerCase()}
          </button>
        ))}
        {canUndo && (
          <button type="button" className="secondary" onClick={undo}>
            <Icon name="undo" size={18} />
            Undo
          </button>
        )}
      </div>
    </div>
  );
}

/** What the last change did, in items and rupees. */
export function PlanDelta({ planner }: { planner: Planner }) {
  const { result, previous, undo } = planner;
  const list = changes(previous, result);
  if (!previous || !result || (!list.length && previous.cost === result.cost))
    return null;
  const delta = Number(result.cost) - Number(previous.cost);
  return (
    <div className="plan-delta" role="status">
      <p>
        <strong>
          {delta === 0 ? "Same total" : `${signed(delta)} than before`}
        </strong>
        <button type="button" className="text-link" onClick={undo}>
          Undo
        </button>
      </p>
      <ul>
        {list.map((change) => (
          <li key={change.category}>
            {change.before && <del>{change.before.name}</del>}{" "}
            {change.after ? <ins>{change.after.name}</ins> : "taken out"}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function PlanList({
  planner,
  onSwap,
}: {
  planner: Planner;
  onSwap: (category: string) => void;
}) {
  const { plan, result, edit, keep, busy } = planner;
  const cards = useRemote<Product[]>(
    result?.lines.length
      ? `/catalog/cards?${result.lines.map((line) => `id=${line.product_id}`).join("&")}`
      : null,
    true,
  );
  return (
    <ul className="plan-list" aria-busy={busy}>
      {plan.items.map((item) => {
        const line = result?.lines.find(
          (entry) => entry.category === item.category,
        );
        const card = cards.data?.find((entry) => entry.id === line?.product_id);
        const label = singular(item.category);
        return (
          <li key={item.category} data-mode={item.mode}>
            <span className="tray-thumb">
              {card?.images[0] && item.mode !== "own" ? (
                <img src={small(card.images[0].url)} alt="" />
              ) : (
                <PartArt
                  category={item.category}
                  domain={card?.domain ?? null}
                />
              )}
            </span>
            <span className="min-w-0 flex-1">
              <small>{label}</small>
              {item.mode === "own" ? (
                <strong>
                  {item.product ? item.product.name : "The one you have"}
                </strong>
              ) : line ? (
                <Link to={`/shop/${line.slug}`}>{line.name}</Link>
              ) : (
                <span className="text-faint">Choosing…</span>
              )}
            </span>
            <span className="nx-num">
              {item.mode === "own"
                ? "Not counted"
                : line
                  ? price(line.subtotal)
                  : ""}
            </span>
            <span className="plan-tools">
              {item.mode === "own" ? (
                <button
                  type="button"
                  className="text-link"
                  onClick={() =>
                    edit(item.category, { mode: "choose", product: undefined })
                  }
                >
                  I need one<span className="sr-only">: {label}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="icon-button small"
                    aria-pressed={item.mode === "keep"}
                    aria-label={`Keep this ${label.toLowerCase()}`}
                    title={
                      item.mode === "keep"
                        ? "Kept. Press to let it change"
                        : "Keep this one"
                    }
                    disabled={!line}
                    onClick={() =>
                      item.mode === "keep"
                        ? edit(item.category, { mode: "choose" })
                        : line &&
                          keep(item.category, {
                            id: line.product_id,
                            name: line.name,
                            slug: line.slug,
                          })
                    }
                  >
                    <Icon
                      name={item.mode === "keep" ? "lock" : "unlock"}
                      size={18}
                    />
                  </button>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => onSwap(item.category)}
                  >
                    Swap<span className="sr-only"> {label}</span>
                  </button>
                </>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function usePlanActions(planner: Planner) {
  const shopper = useShopper();
  const [busy, setBusy] = useState(false);
  const { plan, result } = planner;
  async function save(name: string) {
    if (!result) return false;
    setBusy(true);
    try {
      await shopper.saveSetup({
        name,
        items: result.lines.map((line) => ({
          product_id: line.product_id,
          quantity: line.quantity,
        })),
      });
      shopper.say(`“${name}” is saved.`, {
        action: { label: "View saved setups", to: "/saved" },
      });
      return true;
    } catch (failure) {
      shopper.say(
        failure instanceof ApiError && failure.status === 409
          ? "You already have something saved under this name. Choose another."
          : errorMessage(failure),
        { tone: "problem" },
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function addAll(from?: Element | null) {
    if (!result) return false;
    setBusy(true);
    const done = await shopper.addMany(
      result.lines.map(({ listing_id, quantity }) => ({
        listing_id,
        quantity,
      })),
      from,
    );
    setBusy(false);
    return done;
  }
  return { plan, busy, save, addAll };
}

export function SwapSheet({
  planner,
  category,
  onClose,
}: {
  planner: Planner;
  category: string | null;
  onClose: () => void;
}) {
  const { edit, keep, result } = planner;
  const line = result?.lines.find((entry) => entry.category === category);
  return (
    <Sheet
      open={category !== null}
      side="right"
      title={category ? `Swap the ${singular(category).toLowerCase()}` : ""}
      onClose={onClose}
    >
      {category && (
        <>
          <p className="text-soft">
            Your choice stays fixed. The rest is worked out again around it.
          </p>
          <PartPicker
            category={category}
            exclude={line ? [line.product_id] : []}
            pick={(item) => {
              keep(category, item);
              onClose();
            }}
          />
          <button
            type="button"
            className="secondary"
            onClick={() => {
              edit(category, { mode: "own", product: undefined });
              onClose();
            }}
          >
            I already have one
          </button>
        </>
      )}
    </Sheet>
  );
}

const kinds = Object.keys(one);

export function BuildPage() {
  useMeta({
    title: "Build within my budget",
    description:
      "Set one budget for a PC, a desk and a chair. Keep what you like and swap the rest.",
    index: true,
  });
  const [params, setParams] = useSearchParams();
  const asked = params.get("plan");
  const key: PlanKey = asked && asked in plans ? (asked as PlanKey) : "coding";
  const planner = usePlanner(plans[key], true);
  const actions = usePlanActions(planner);
  const { signedIn } = useShopper();
  const navigate = useNavigate();
  const [swap, setSwap] = useState<string | null>(null);
  const { plan, setPlan, result, problem, busy, error, versions } = planner;
  const counted = plan.items.filter((item) => item.mode !== "own");
  const owned = plan.items.filter((item) => item.mode === "own");
  const spare = kinds.filter(
    (kind) => !plan.items.some((item) => item.category === kind),
  );
  return (
    <section className="build-page">
      <header className="lead">
        <h1 className="nx-page-title">Build within my budget</h1>
        <div className="chips" role="group" aria-label="Start from">
          {(Object.keys(plans) as PlanKey[]).map((entry) => (
            <button
              key={entry}
              type="button"
              aria-pressed={entry === key}
              onClick={() => {
                setParams(
                  { plan: entry },
                  { replace: true, preventScrollReset: true },
                );
                planner.open(plans[entry]);
              }}
            >
              {plans[entry].name}
            </button>
          ))}
        </div>
      </header>
      <div className="build-layout">
        <div className="panel">
          <h2>{plan.name}</h2>
          <BudgetControl planner={planner} />
          <p className="text-soft">
            The budget covers {plural(counted.length, "item")}:{" "}
            {counted.map((item) => singular(item.category)).join(", ")}.{" "}
            {owned.length > 0 &&
              `It does not count what you already have: ${owned.map((item) => singular(item.category)).join(", ")}.`}
          </p>
          {error && <Loading error={error} retry={planner.retry} />}
          {problem && <PlanProblem result={problem} planner={planner} />}
          {!problem && <PlanDelta planner={planner} />}
          <PlanList planner={planner} onSwap={setSwap} />
          <div className="flex flex-wrap items-end gap-3">
            <label className="field max-w-60">
              Add something else
              <select
                value=""
                disabled={plan.items.length >= 12}
                onChange={(event) =>
                  event.target.value &&
                  setPlan({
                    ...plan,
                    items: [
                      ...plan.items,
                      { category: event.target.value, mode: "choose" },
                    ],
                  })
                }
              >
                <option value="">Choose a kind of item</option>
                {spare.map((kind) => (
                  <option key={kind} value={kind}>
                    {singular(kind)}
                  </option>
                ))}
              </select>
            </label>
            {plan.items.length > 1 && (
              <label className="field max-w-60">
                Take something out
                <select
                  value=""
                  onChange={(event) =>
                    event.target.value &&
                    setPlan({
                      ...plan,
                      items: plan.items.filter(
                        (item) => item.category !== event.target.value,
                      ),
                    })
                  }
                >
                  <option value="">Choose an item</option>
                  {plan.items.map((item) => (
                    <option key={item.category} value={item.category}>
                      {singular(item.category)}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
        </div>
        <aside className="build-side">
          <div className="receipt-slot" />
          <div className="receipt" aria-live="polite" aria-busy={busy}>
            <h2>{busy ? "Working it out…" : "Your setup"}</h2>
            {result ? (
              <>
                <dl className="spec-list">
                  <div>
                    <dt>Budget</dt>
                    <dd>{price(plan.budget)}</dd>
                  </div>
                  <div>
                    <dt>{plural(result.lines.length, "item")}</dt>
                    <dd>{price(result.cost!)}</dd>
                  </div>
                  <div className="total">
                    <dt>Left over</dt>
                    <dd>{price(plan.budget - Number(result.cost))}</dd>
                  </div>
                </dl>
                <p className="text-sm text-soft">
                  Everything can arrive within{" "}
                  {plural(result.delivery_days!, "day")}.
                  {result.checks &&
                    result.checks.compatible > 0 &&
                    ` ${plural(result.checks.compatible, "PC check")} passed`}
                  {result.checks && result.checks.unknown > 0
                    ? ` and ${plural(result.checks.unknown, "detail")} could not be confirmed.`
                    : result.checks?.compatible
                      ? "."
                      : ""}{" "}
                  This is one setup that fits, not a promise that it is the best
                  one.
                </p>
                {result.lines.some((line) =>
                  ["tables", "chairs", "beds", "sofas"].includes(line.category),
                ) && (
                  <p className="text-sm text-soft">
                    Furniture was not checked against your room.{" "}
                    <Link className="text-link" to="/builder/room">
                      Plan the room
                    </Link>
                  </p>
                )}
                <button
                  type="button"
                  className="action w-full"
                  disabled={busy || actions.busy || Boolean(problem)}
                  onClick={(event) =>
                    void actions
                      .addAll(event.currentTarget)
                      .then((done) => done && navigate("/cart"))
                  }
                >
                  Add {plural(result.lines.length, "item")} to cart
                </button>
                <form
                  className="flex w-full items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void actions.save(
                      String(
                        new FormData(event.currentTarget).get("name"),
                      ).trim(),
                    );
                  }}
                >
                  <label className="field">
                    Save as
                    <input
                      name="name"
                      maxLength={80}
                      defaultValue={plan.name}
                      required
                    />
                  </label>
                  <button
                    className="secondary"
                    disabled={busy || actions.busy || Boolean(problem)}
                  >
                    Save
                  </button>
                </form>
                {!signedIn && (
                  <p className="text-sm text-soft">
                    It is kept in this browser until you sign in.
                  </p>
                )}
              </>
            ) : (
              !error &&
              !problem && (
                <p role="status">Choosing products that work together…</p>
              )
            )}
          </div>
          {versions.length > 1 && (
            <section className="versions">
              <h2>Versions</h2>
              <ol className="cord-list">
                {versions.map((version, index) => (
                  <li
                    key={index}
                    data-now={index === versions.length - 1 || undefined}
                  >
                    <span>
                      {price(version.result.cost!)} of{" "}
                      {price(version.plan.budget)}
                      <small>
                        {plural(
                          version.plan.items.filter((i) => i.mode === "keep")
                            .length,
                          "item",
                        )}{" "}
                        kept
                      </small>
                    </span>
                    {index < versions.length - 1 && (
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => planner.restore(index)}
                      >
                        Go back to this
                      </button>
                    )}
                  </li>
                ))}
              </ol>
            </section>
          )}
        </aside>
      </div>
      <SwapSheet
        planner={planner}
        category={swap}
        onClose={() => setSwap(null)}
      />
    </section>
  );
}
