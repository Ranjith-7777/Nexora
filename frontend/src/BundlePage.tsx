import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { singular } from "./BuildPage";
import { plural, price, useRemote } from "./commerce";
import { Feedback, Field, useAction } from "./forms";
import { useMeta } from "./meta";
import {
  NeedsEditor,
  pickSet,
  slotsOf,
  type Mine,
  type Need,
} from "./NeedsEditor";
import {
  Checks,
  priorities,
  searchWord,
  Thumb,
  ToolHead,
  usePictures,
  type Domain,
  type Finding,
  type Room,
  type Selection,
} from "./setups";
import { useShopper } from "./shopper";

type Saved = {
  id: string;
  name: string;
  domain: Domain;
  requirements: Room;
  items: { owned_product_id: string }[];
};
type Bundle = {
  cost: string;
  delivery_days: number;
  vendor_count: number;
  preference_matches: number;
  selections: Selection[];
  reused_products: { id: string; name: string }[];
  lines: {
    listing_id: string;
    slug: string;
    name: string;
    seller: string;
    quantity: number;
    subtotal: string;
    delivery_days: number;
  }[];
  compatibility: { status: string; findings: Finding[] };
};
type Result = {
  status: string;
  solver_status: string;
  possible_relaxations: string[];
  complete_within_scope: boolean;
  bundles: Bundle[];
  diagnostics: {
    missing_specifications: string[];
    frequent_conflicts: string[];
  };
};
const headings: Record<string, string> = {
  feasible: "These work",
  no_feasible_in_scope: "Nothing met every condition",
  insufficient_specifications: "Some details are not published",
  search_limit_reached: "The search stopped too early",
};

function Results({ result }: { result: Result }) {
  const { addMany } = useShopper();
  const pictures = usePictures(
    result.bundles.flatMap((bundle) =>
      bundle.selections.map((item) => item.product_id),
    ),
  );
  const cheapest = Math.min(
    ...result.bundles.map((bundle) => Number(bundle.cost)),
  );
  const reasons = [
    ...result.possible_relaxations,
    ...result.diagnostics.frequent_conflicts,
    ...result.diagnostics.missing_specifications,
  ];
  return (
    <section className="grid gap-5" aria-label="Combinations">
      <div>
        <h2 className="text-2xl">{headings[result.status]}</h2>
        <p className="text-soft">
          {searchWord(result.solver_status, result.complete_within_scope)}
        </p>
      </div>
      {!result.bundles.length && reasons.length > 0 && (
        <ul className="panel list-disc pl-9">
          {reasons.slice(0, 8).map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      {result.bundles.map((bundle, index) => {
        const more = Number(bundle.cost) - cheapest;
        return (
          <article key={index} className="option">
            <header>
              <div>
                <h3>Option {index + 1}</h3>
                <p className="option-price">{price(bundle.cost)}</p>
              </div>
              <ul>
                {more > 0 && <li>{price(more)} above the cheapest</li>}
                <li>
                  {bundle.delivery_days
                    ? `Arrives within ${plural(bundle.delivery_days, "day")}`
                    : "Nothing to deliver"}
                </li>
                <li>{plural(bundle.vendor_count, "seller")}</li>
                {bundle.preference_matches > 0 && (
                  <li>
                    {plural(bundle.preference_matches, "wish", "wishes")} met
                  </li>
                )}
              </ul>
            </header>
            <ul className="plan-list">
              {bundle.lines.map((line) => {
                const item = bundle.selections.find(
                  (entry) => entry.listing_id === line.listing_id,
                );
                return (
                  <li key={line.listing_id}>
                    <Thumb
                      product={pictures.get(item?.product_id ?? "")}
                      category={item?.category ?? ""}
                    />
                    <span className="min-w-0 flex-1">
                      <Link className="text-link" to={`/shop/${line.slug}`}>
                        {line.name}
                      </Link>
                      <small>
                        {item && `${singular(item.category)}, `}from{" "}
                        {line.seller}
                        {line.quantity > 1 && `, ${line.quantity} of these`}
                      </small>
                    </span>
                    <span className="nx-num">{price(line.subtotal)}</span>
                  </li>
                );
              })}
            </ul>
            {bundle.reused_products.length > 0 && (
              <p className="text-leaf">
                Keeps your{" "}
                {bundle.reused_products.map((item) => item.name).join(", ")}
              </p>
            )}
            <Checks findings={bundle.compatibility.findings} />
            {bundle.lines.length > 0 && (
              <button
                type="button"
                className="action justify-self-start"
                onClick={(event) =>
                  void addMany(bundle.lines, event.currentTarget)
                }
              >
                Put these in my cart
              </button>
            )}
          </article>
        );
      })}
      {result.bundles.length > 0 && (
        <p className="text-soft">
          Want to keep one and follow it to delivery?{" "}
          <Link className="text-link" to="/missions/new">
            Start a setup
          </Link>
        </p>
      )}
    </section>
  );
}

export function BundlePage() {
  useMeta({ title: "Best combination" });
  const saved = useRemote<Saved[]>("/compatibility/configurations");
  const mine = useRemote<Mine[]>("/compatibility/owned");
  const [domain, setDomain] = useState<Domain>("home");
  const [base, setBase] = useState("");
  const [needs, setNeeds] = useState<Need[]>([]);
  const [room, setRoom] = useState<Room>({});
  const [result, setResult] = useState<Result>();
  const { busy, error, run } = useAction();
  const origin = saved.data?.find((item) => item.id === base);
  const owned = new Map(mine.data?.map((item) => [item.id, item.name]));
  const same = saved.data?.filter((item) => item.domain === domain) ?? [];
  const size = { ...origin?.requirements, ...pickSet(room) };
  const unplaced =
    domain === "home" &&
    needs.length > 0 &&
    !(size.width_cm && size.depth_cm && size.height_cm);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setResult(undefined);
    void run(async () =>
      setResult(
        await api<Result>("/bundles/optimize", "POST", {
          domain,
          configuration_id: base || null,
          replace_owned_product_ids: data.getAll("replace"),
          reuse_owned: data.has("reuse"),
          budget: String(data.get("budget")).replace(/[^\d.]/g, ""),
          max_delivery_days: Number(data.get("days")) || 60,
          max_vendors: Number(data.get("vendors")) || 8,
          priority: data.get("priority"),
          ...(domain === "home" && (!base || Object.keys(pickSet(room)).length)
            ? { room: size }
            : {}),
          slots: slotsOf(needs, domain, size, mine.data ?? []),
        }),
      ),
    );
  }
  return (
    <section className="setups-page">
      <ToolHead
        title="Best combination"
        text="Name the items, the most you would pay and how soon you need them. See the mixes that work, side by side."
      />
      <div className="setup-layout even">
        <form className="panel" onSubmit={submit}>
          <fieldset className="grid w-full gap-5" disabled={busy}>
            <fieldset className="segments">
              <legend>What is it for?</legend>
              {(
                [
                  ["home", "A room"],
                  ["pc", "A PC"],
                ] as const
              ).map(([value, name]) => (
                <label key={value}>
                  <input
                    type="radio"
                    name="domain"
                    checked={domain === value}
                    onChange={() => {
                      setDomain(value);
                      setBase("");
                      setNeeds([]);
                      setResult(undefined);
                    }}
                  />
                  {name}
                </label>
              ))}
            </fieldset>
            {same.length > 0 && (
              <label className="field">
                Start from {domain === "home" ? "a saved room" : "a saved PC"}
                <select
                  value={base}
                  onChange={(event) => setBase(event.target.value)}
                >
                  <option value="">Start fresh</option>
                  {same.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {origin && origin.items.length > 0 && (
              <fieldset className="choice" key={origin.id}>
                <legend>Which of these would you replace?</legend>
                {origin.items.map(({ owned_product_id: id }) => (
                  <label key={id}>
                    <input type="checkbox" name="replace" value={id} />
                    {owned.get(id) ?? "An item you own"}
                  </label>
                ))}
              </fieldset>
            )}
            <NeedsEditor
              domain={domain}
              needs={needs}
              change={setNeeds}
              room={room}
              setRoom={setRoom}
              savedRoom={origin?.requirements}
              mine={mine.data ?? []}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label="Most you would pay (₹)"
                name="budget"
                required
                inputMode="numeric"
                pattern="[0-9][0-9,]*(\.[0-9]{1,2})?"
                title="Numbers only, for example 15,000"
                defaultValue="15,000"
              />
              <Field
                label="Needed within (days)"
                name="days"
                type="number"
                min="1"
                max="60"
                defaultValue="60"
              />
              <label className="field">
                Buy from at most
                <select name="vendors" defaultValue="8">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((count) => (
                    <option key={count} value={count}>
                      {plural(count, "seller")}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Put first
                <select name="priority">
                  {Object.entries(priorities).map(([key, name]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="switch">
              <input type="checkbox" name="reuse" defaultChecked />
              Use things I already own when they fit
            </label>
            {unplaced && (
              <p className="text-soft">
                Enter the room size, so Nexora can check that everything fits.
              </p>
            )}
            <button
              className="action justify-self-start"
              disabled={(!base && !needs.length) || unplaced}
            >
              {busy ? "Comparing…" : "Compare combinations"}
            </button>
          </fieldset>
          <Feedback error={error || saved.error || mine.error || ""} />
        </form>
        <div aria-live="polite" aria-busy={busy}>
          {busy ? (
            <p role="status">Checking stock, prices and what fits…</p>
          ) : result ? (
            <Results result={result} />
          ) : (
            <p className="note">
              The combinations appear here. Nothing goes in your cart until you
              say so.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
