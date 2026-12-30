import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Address } from "./api";
import { addressText } from "./AddressForm";
import { plural, price, usePolled, useRemote } from "./commerce";
import {
  Badge,
  EmptyState,
  Feedback,
  useAction,
  type BadgeTone,
} from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Loading } from "./products";
import {
  Checks,
  finished,
  moment,
  SetupHead,
  type Finding,
  type Mission,
} from "./setups";

type Alternative = {
  cost: string;
  delivery_days: number;
  vendor_count: number;
  preserved_slots: number[];
  changes: {
    slot: number;
    previous_product?: string;
    new_product: string;
    same_product: boolean;
    matched_appearance: number;
  }[];
  lines: {
    listing_id: string;
    name: string;
    seller: string;
    subtotal: string;
    quantity: number;
  }[];
  compatibility: { status: string; findings: Finding[] };
};
type Proposal = {
  number: number;
  state: string;
  created_at: string;
  approved_alternative: number | null;
  risks: { code: string; message: string; slot: number | null }[];
  affected_dependencies: Record<
    string,
    { relationships: { id: string; explanation: string }[] }
  >;
  result: {
    solver_status: string;
    reason?: string;
    bundles: Alternative[];
    possible_relaxations?: string[];
  };
};
const states: Record<string, [string, BadgeTone]> = {
  proposed: ["Waiting for you", "warning"],
  approved: ["Chosen", "accent"],
  applied: ["Used", "success"],
  rejected: ["Dismissed", "neutral"],
  stale: ["Out of date", "neutral"],
};

function Fix({
  proposal,
  addresses,
  busy,
  act,
}: {
  proposal: Proposal;
  addresses: Address[];
  busy: boolean;
  act: (suffix: string, body: object, done: string) => void;
}) {
  const [address, setAddress] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const [sure, setSure] = useState(false);
  const { result, number } = proposal;
  const open = ["proposed", "approved"].includes(proposal.state);
  const chosen = proposal.approved_alternative;
  const choice = chosen ? result.bundles[chosen - 1] : undefined;
  const [word, tone] = states[proposal.state] ?? [proposal.state, "neutral"];
  return (
    <article className="panel fix" data-open={open || undefined}>
      <header>
        <h2>
          {open
            ? "Something changed"
            : `Change on ${moment(proposal.created_at)}`}
        </h2>
        <Badge tone={tone}>{word}</Badge>
      </header>
      <ul className="risk-list">
        {proposal.risks.map((risk, index) => (
          <li key={index}>
            <Icon name="alert" size={20} />
            <span>{risk.message}</span>
          </li>
        ))}
      </ul>
      {Object.values(proposal.affected_dependencies)
        .flatMap((item) => item.relationships)
        .map((edge) => (
          <p key={edge.id} className="text-soft">
            {edge.explanation}
          </p>
        ))}
      {!result.bundles.length && (
        <>
          <p>{result.reason ?? "Nothing in stock can replace it."}</p>
          {result.possible_relaxations?.map((item) => (
            <p key={item} className="text-soft">
              {item}
            </p>
          ))}
        </>
      )}
      {result.bundles.map((bundle, index) => (
        <section
          key={index}
          className="option"
          data-chosen={chosen === index + 1 || undefined}
        >
          <header>
            <div>
              <h3>Option {index + 1}</h3>
              <p className="option-price">{price(bundle.cost)}</p>
            </div>
            <ul>
              <li>Arrives within {plural(bundle.delivery_days, "day")}</li>
              <li>{plural(bundle.vendor_count, "seller")}</li>
              {bundle.preserved_slots.length > 0 && (
                <li>
                  {plural(bundle.preserved_slots.length, "item")} left as{" "}
                  {bundle.preserved_slots.length === 1 ? "it is" : "they are"}
                </li>
              )}
            </ul>
          </header>
          <ul className="swap-list">
            {bundle.changes.map((item) => (
              <li key={item.slot}>
                {item.same_product ? (
                  <>
                    <strong>{item.new_product}</strong> stays, from an offer
                    that is available
                  </>
                ) : (
                  <>
                    <s>{item.previous_product ?? "Nothing"}</s>{" "}
                    <Icon name="right" size={16} />{" "}
                    <strong>{item.new_product}</strong>
                    {item.matched_appearance > 0 && (
                      <small>
                        Same look in {plural(item.matched_appearance, "way")}
                      </small>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
          <p className="text-soft">
            {bundle.lines
              .map(
                (line) =>
                  `${line.quantity} × ${line.name} from ${line.seller}, ${price(line.subtotal)}`,
              )
              .join("; ")}
          </p>
          <Checks findings={bundle.compatibility.findings} />
          {proposal.state === "proposed" && (
            <button
              type="button"
              className="action justify-self-start"
              disabled={busy}
              onClick={() =>
                act(
                  `/${number}/approve`,
                  { alternative: index + 1 },
                  "Chosen. Confirm below to use it.",
                )
              }
            >
              Choose option {index + 1}
            </button>
          )}
        </section>
      ))}
      {proposal.state === "approved" && choice && (
        <form
          className="grid w-full gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            act(
              `/${number}/apply`,
              { idempotency_key: key, address_id: address || null },
              "Done. Your setup uses this now.",
            );
          }}
        >
          {choice.lines.length > 0 &&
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
            Order the new items for {price(choice.cost)} (simulated)
          </label>
          <button
            className="action justify-self-start"
            disabled={busy || !sure || (choice.lines.length > 0 && !address)}
          >
            Use this fix
          </button>
        </form>
      )}
      {open && (
        <button
          type="button"
          className="text-link justify-self-start"
          disabled={busy}
          onClick={() => act(`/${number}/reject`, {}, "Dismissed.")}
        >
          Dismiss this
        </button>
      )}
    </article>
  );
}

export function RecoveryPage() {
  const { missionId } = useParams();
  const path = `/missions/${missionId}/recovery`;
  const { busy, error, message, run } = useAction();
  const addresses = useRemote<Address[]>("/account/addresses");
  const mission = useRemote<Mission>(`/missions/${missionId}`, true);
  useMeta({ title: `Fixes${mission.data ? `, ${mission.data.title}` : ""}` });
  const over = Boolean(mission.data && finished(mission.data.state));
  const {
    data: fixes,
    setData: setFixes,
    error: pollError,
  } = usePolled<Proposal[]>(path, (items) =>
    over ? null : items.length ? 5000 : 2000,
  );
  const act = (suffix: string, body: object, done: string) =>
    void run(async () => {
      await api(`${path}${suffix}`, "POST", body);
      setFixes(await api<Proposal[]>(path));
      mission.reload();
    }, done);
  return (
    <section className="setups-page">
      <SetupHead
        id={missionId!}
        name={mission.data?.title}
        title="Fixes"
        text="When a price or the stock changes, see what could replace it. You decide."
      />
      <Feedback
        error={error || pollError || addresses.error || ""}
        message={message}
      />
      {fixes ? (
        fixes.length ? (
          <div className="grid gap-6">
            {fixes.map((proposal) => (
              <Fix
                key={proposal.number}
                proposal={proposal}
                addresses={addresses.data ?? []}
                busy={busy}
                act={act}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            title="Nothing needs fixing"
            description="Fixes appear here once you have a plan and something about it changes."
          />
        )
      ) : (
        <Loading error="" retry={() => undefined} />
      )}
    </section>
  );
}
