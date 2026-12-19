import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorMessage, type Address } from "./api";
import { inr, usePolled, useRemote } from "./commerce";
import { Badge, Feedback } from "./forms";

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
    <article className="panel space-y-4">
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <h2 className="text-2xl font-bold text-slate-900">
          Recovery proposal {proposal.number}
        </h2>
        <Badge
          tone={
            proposal.state === "applied"
              ? "success"
              : proposal.state === "rejected"
                ? "neutral"
                : "warning"
          }
        >
          <span className="capitalize">{proposal.state}</span>
        </Badge>
      </div>
      <p className="nx-num text-xs text-slate-500">
        {proposal.result.solver_status} · Twin revision {proposal.twin_revision}{" "}
        · {proposal.elapsed_ms.toFixed(1)} ms
      </p>
      <ul className="w-full list-disc space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 pl-7 text-sm text-amber-900">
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
          className="grid w-full gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="nx-num text-xl font-bold text-slate-900">
              Alternative {index + 1} · {inr(bundle.cost)}
            </h3>
            <Badge tone="neutral">
              {bundle.delivery_days} delivery days · {bundle.vendor_count}{" "}
              sellers
            </Badge>
          </div>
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
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const addresses = useRemote<Address[]>("/account/addresses");
  const mission = useRemote<{ state: string }>(`/missions/${missionId}`);
  const terminal = Boolean(
    mission.data && ["FULFILLED", "CANCELLED"].includes(mission.data.state),
  );
  const {
    data: proposals,
    setData: setProposals,
    error: pollError,
  } = usePolled<Proposal[]>(path, (items) => {
    if (terminal) return null;
    return items.length ? 5000 : 2000;
  });
  async function action(suffix: string, body: object) {
    setBusy(true);
    setActionError("");
    try {
      await api(`${path}${suffix}`, "POST", body);
      setProposals(await api<Proposal[]>(path));
      mission.reload();
    } catch (failure) {
      setActionError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  const error = actionError || pollError;
  return (
    <section className="grid gap-5 py-10">
      <Link className="text-link" to={`/missions/${missionId}/twin`}>
        Shopping Digital Twin
      </Link>
      <h1 className="nx-page-title">Mission recovery</h1>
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
