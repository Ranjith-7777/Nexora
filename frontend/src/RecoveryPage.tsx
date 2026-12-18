import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorMessage, type Address } from "./api";
import { inr, useRemote } from "./commerce";
import { Feedback } from "./forms";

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
  compatibility: { status: string; findings: { explanation: string }[] };
};
type Proposal = {
  number: number;
  state: string;
  twin_revision: number;
  created_at: string;
  approved_alternative: number | null;
  elapsed_ms: number;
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

function RecoveryCard({
  proposal,
  addresses,
  busy,
  action,
}: {
  proposal: Proposal;
  addresses: Address[];
  busy: boolean;
  action: (suffix: string, body: object) => void;
}) {
  const [address, setAddress] = useState("");
  const [key] = useState(() => crypto.randomUUID());
  const [approved, setApproved] = useState(false);
  const choice = proposal.approved_alternative
    ? proposal.result.bundles[proposal.approved_alternative - 1]
    : undefined;
  return (
    <article className="panel">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-serif text-3xl">
          Recovery proposal {proposal.number}
        </h2>
        <strong className="capitalize">{proposal.state}</strong>
      </div>
      <p>
        {proposal.result.solver_status} · Twin revision {proposal.twin_revision}{" "}
        · {proposal.elapsed_ms.toFixed(1)} ms
      </p>
      <ul className="list-disc pl-5">
        {proposal.risks.map((risk, index) => (
          <li key={index}>{risk.message}</li>
        ))}
      </ul>
      {Object.values(proposal.affected_dependencies)
        .flatMap((item) => item.relationships)
        .map((edge) => (
          <p key={edge.id} className="text-sm">
            {edge.explanation}
          </p>
        ))}
      {proposal.result.reason && <p>{proposal.result.reason}</p>}
      {proposal.result.possible_relaxations?.length ? (
        <details>
          <summary>Possible adjustments</summary>
          <ul className="list-disc pl-5">
            {proposal.result.possible_relaxations.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </details>
      ) : null}
      {proposal.result.bundles.map((bundle, index) => (
        <section
          key={index}
          className="grid gap-2 border border-stone-300 rounded-xl p-4"
        >
          <h3 className="font-serif text-2xl">
            Alternative {index + 1} · {inr(bundle.cost)}
          </h3>
          <p>
            {bundle.delivery_days} delivery days · {bundle.vendor_count} sellers
            in the resulting mission
          </p>
          {bundle.preserved_slots.length > 0 && (
            <p>Preserved requirements {bundle.preserved_slots.join(", ")}</p>
          )}
          <ul className="list-disc pl-5">
            {bundle.changes.map((item) => (
              <li key={item.slot}>
                Requirement {item.slot} · {item.previous_product ?? "Unfilled"}{" "}
                → {item.new_product}
                {item.same_product
                  ? " · Same product"
                  : ` · ${item.matched_appearance} matching appearance attributes`}
              </li>
            ))}
          </ul>
          {bundle.lines.map((line) => (
            <p key={line.listing_id}>
              {line.quantity} × {line.name} · {line.seller} ·{" "}
              {inr(line.subtotal)}
            </p>
          ))}
          <details>
            <summary>Compatibility · {bundle.compatibility.status}</summary>
            <ul className="list-disc pl-5">
              {bundle.compatibility.findings.map((finding, i) => (
                <li key={i}>{finding.explanation}</li>
              ))}
            </ul>
          </details>
          {proposal.state === "proposed" && (
            <button
              className="action justify-self-start"
              disabled={busy}
              onClick={() =>
                action(`/${proposal.number}/approve`, {
                  alternative: index + 1,
                })
              }
            >
              Approve alternative {index + 1}
            </button>
          )}
        </section>
      ))}
      {proposal.state === "approved" && choice && (
        <form
          className="grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            action(`/${proposal.number}/apply`, {
              idempotency_key: key,
              address_id: address || null,
            });
          }}
        >
          {choice.lines.length > 0 && (
            <label className="field">
              Delivery address for new simulated orders
              <select
                required
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              >
                <option value="">Choose saved address</option>
                {addresses.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.recipient} · {item.line1}, {item.city}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            <input
              type="checkbox"
              required
              checked={approved}
              onChange={(event) => setApproved(event.target.checked)}
            />{" "}
            Confirm applying this approved recovery and placing any new
            simulated orders.
          </label>
          <button
            className="action justify-self-start"
            disabled={busy || !approved}
          >
            Apply approved recovery
          </button>
        </form>
      )}
      {["proposed", "approved"].includes(proposal.state) && (
        <button
          className="secondary justify-self-start"
          disabled={busy}
          onClick={() => action(`/${proposal.number}/reject`, {})}
        >
          Reject recovery proposal
        </button>
      )}
    </article>
  );
}

export function RecoveryPage() {
  const { missionId } = useParams();
  const path = `/missions/${missionId}/recovery`;
  const [proposals, setProposals] = useState<Proposal[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const addresses = useRemote<Address[]>("/account/addresses");
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const result = await api<Proposal[]>(path);
        if (active) setProposals(result);
      } catch (failure) {
        if (active) setError(errorMessage(failure));
      }
      if (active) timer = setTimeout(() => void poll(), 2000);
    }
    void poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [path]);
  async function action(suffix: string, body: object) {
    setBusy(true);
    setError("");
    try {
      await api(`${path}${suffix}`, "POST", body);
      setProposals(await api<Proposal[]>(path));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="grid gap-5 py-10">
      <Link className="text-link" to={`/missions/${missionId}/twin`}>
        Shopping Digital Twin
      </Link>
      <h1 className="font-serif text-5xl">Mission recovery</h1>
      <Feedback error={error || addresses.error || ""} />
      {proposals ? (
        proposals.length ? (
          proposals.map((proposal) => (
            <RecoveryCard
              key={proposal.number}
              proposal={proposal}
              addresses={addresses.data ?? []}
              busy={busy}
              action={(suffix, body) => void action(suffix, body)}
            />
          ))
        ) : (
          <p role="status">No recovery proposals have been generated.</p>
        )
      ) : (
        <p role="status">Loading recovery proposals…</p>
      )}
    </section>
  );
}
