import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, errorMessage } from "./api";
import { Loading } from "./CatalogPages";
import { inr, useRemote } from "./commerce";
import { Feedback, Field } from "./forms";
import type { Mission } from "./MissionPages";

type Snapshot = {
  sequence: number;
  as_of: string;
  event_kind: string;
  state: string;
  revision: number;
  intent: string;
  deadline: string;
  visible_versions: number[];
  approved_version: number | null;
  requirements: Mission["requirements"];
  order_statuses: Record<string, string>;
  fulfilled_requirements: { slot: number }[];
  budget: Record<string, string | null>;
};
type Decision = {
  version: number;
  reason: string;
  solver_status: string;
  approvals: number[];
  search_scope_complete: boolean;
  constraints: {
    budget: string;
    max_vendors: number;
    priority: string;
    deadline: string;
  };
  candidate_slots: {
    slot: number;
    category: string;
    candidates: number;
    truncated: boolean;
  }[];
  missing_evidence: string[];
  known_conflicts: string[];
  possible_relaxations: string[];
  outcome: {
    cost: string;
    days: number;
    vendors: number;
    reused: number;
    quality_points: number;
    harmony_points: number;
  } | null;
  checks: { rule: string; explanation: string }[];
};
type Difference = {
  from: number;
  to: number;
  deltas: {
    cost: string;
    days: number;
    vendors: number;
    reused: number;
    preferences: number;
  } | null;
  requirements_changed: { field: string; before: unknown; after: unknown }[];
  selections_changed: {
    slot: number;
    before: { name: string; listing_id?: string } | null;
    after: { name: string; listing_id?: string } | null;
  }[];
  before: Decision;
  after: Decision;
};
const label = (value: string) =>
  value
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2");
const signed = (value: number) => `${value > 0 ? "+" : ""}${value}`;

function Replay({ path, mission }: { path: string; mission: Mission }) {
  const [event, setEvent] = useState("");
  const snapshot = useRemote<Snapshot>(
    `${path}/history${event ? `?through=${event}` : ""}`,
  );
  const record = snapshot.data;
  return (
    <section className="panel">
      <h2 className="text-2xl font-bold text-slate-900">
        Replay mission state
      </h2>
      <label className="field">
        Replay through event
        <select
          value={event}
          onChange={(change) => setEvent(change.target.value)}
        >
          <option value="">Latest recorded event</option>
          {mission.events.map((entry) => (
            <option key={entry.id} value={entry.sequence}>
              {entry.sequence} · {label(entry.kind)}
            </option>
          ))}
        </select>
      </label>
      {!record ? (
        <Loading error={snapshot.error} retry={snapshot.reload} />
      ) : (
        <>
          <p role="status">
            {label(record.state)} · Revision {record.revision}
          </p>
          <p>
            <time dateTime={record.as_of}>
              {new Date(record.as_of).toLocaleString()}
            </time>{" "}
            · {label(record.event_kind)}
          </p>
          <p>
            {record.intent} · Due {record.deadline}
          </p>
          <dl className="spec-list">
            {Object.entries(record.budget).map(([key, value]) => (
              <div key={key}>
                <dt className="capitalize">{key}</dt>
                <dd>{value === null ? "Unknown" : inr(value)}</dd>
              </div>
            ))}
          </dl>
          <p>
            {record.visible_versions.length
              ? `Visible bundle versions ${record.visible_versions.join(", ")}.`
              : "No bundle had been generated."}
          </p>
          {record.approved_version && (
            <p>Approved bundle version {record.approved_version}.</p>
          )}
          {record.requirements.slots.length > 0 && (
            <ol className="list-decimal pl-6">
              {record.requirements.slots.map((slot, index) => (
                <li key={index}>
                  {label(slot.category)}
                  {record.fulfilled_requirements.some(
                    (item) => item.slot === index + 1,
                  )
                    ? " · Fulfilled"
                    : " · Outstanding"}
                </li>
              ))}
            </ol>
          )}
          {Object.keys(record.order_statuses).length > 0 && (
            <ul className="list-disc pl-5">
              {Object.entries(record.order_statuses).map(([id, status]) => (
                <li key={id}>
                  <Link className="text-link" to={`/orders/${id}`}>
                    Order {id.slice(0, 8)}
                  </Link>{" "}
                  · {label(status)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Evidence({ decision }: { decision: Decision }) {
  const limitations = [
    ...decision.missing_evidence,
    ...decision.known_conflicts,
    ...decision.possible_relaxations,
  ];
  return (
    <section className="panel">
      <h3 className="text-xl font-bold text-slate-900">
        Decision evidence for version {decision.version}
      </h3>
      <p>
        {decision.reason} · {decision.solver_status}
      </p>
      <p>
        Budget {inr(decision.constraints.budget)} · Due{" "}
        {decision.constraints.deadline} · At most{" "}
        {decision.constraints.max_vendors} sellers
      </p>
      <p>Ranking priority · {label(decision.constraints.priority)}</p>
      {!decision.search_scope_complete && (
        <p>Candidate or time limits restricted the search.</p>
      )}
      {decision.outcome && (
        <p>
          {inr(decision.outcome.cost)} · {decision.outcome.days} delivery days ·{" "}
          {decision.outcome.vendors} sellers · {decision.outcome.reused} reused
          items · {decision.outcome.quality_points} performance points ·{" "}
          {decision.outcome.harmony_points} harmony points
        </p>
      )}
      {decision.approvals.length > 0 && (
        <p>Approval events · {decision.approvals.join(", ")}</p>
      )}
      <ul className="grid gap-1">
        {decision.candidate_slots.map((slot) => (
          <li key={slot.slot}>
            Requirement {slot.slot} · {label(slot.category)} · {slot.candidates}{" "}
            candidate choices{slot.truncated ? " within the shortlist" : ""}
          </li>
        ))}
      </ul>
      {decision.checks.length > 0 && (
        <details>
          <summary className="cursor-pointer font-semibold">
            Recorded compatibility checks
          </summary>
          <ul className="list-disc pl-5">
            {decision.checks.map((check, index) => (
              <li key={`${check.rule}-${index}`}>{check.explanation}</li>
            ))}
          </ul>
        </details>
      )}
      {limitations.length > 0 && (
        <ul className="list-disc pl-5">
          {limitations.map((item, index) => (
            <li key={index}>{item}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

function valueText(value: unknown): string {
  if (value === null || value === undefined) return "Unset";
  if (Array.isArray(value)) return value.map(valueText).join(", ") || "None";
  if (typeof value === "object")
    return (
      Object.entries(value)
        .map(([key, item]) => `${label(key)} ${valueText(item)}`)
        .join("; ") || "None"
    );
  return String(value);
}

function Comparison({
  path,
  before,
  after,
}: {
  path: string;
  before: number;
  after: number;
}) {
  const data = useRemote<Difference>(
    `${path}/history/compare?previous=${before}&current=${after}`,
  );
  if (!data.data) return <Loading error={data.error} retry={data.reload} />;
  const result = data.data;
  return (
    <div className="grid gap-4">
      <section className="panel">
        <h2 className="text-2xl font-bold text-slate-900">
          Changes from version {result.from} to {result.to}
        </h2>
        {result.deltas && (
          <dl className="spec-list w-full">
            <div>
              <dt className="text-slate-600">Cost difference</dt>
              <dd>{inr(result.deltas.cost)}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Delivery days</dt>
              <dd>{signed(result.deltas.days)}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Sellers</dt>
              <dd>{signed(result.deltas.vendors)}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Reused products</dt>
              <dd>{signed(result.deltas.reused)}</dd>
            </div>
            <div>
              <dt className="text-slate-600">Preferences matched</dt>
              <dd>{signed(result.deltas.preferences)}</dd>
            </div>
          </dl>
        )}
        {result.selections_changed.length ? (
          <ul className="grid w-full gap-2 text-sm">
            {result.selections_changed.map((item) => (
              <li
                key={item.slot}
                className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"
              >
                <span className="font-semibold text-slate-800">
                  Requirement {item.slot}
                </span>{" "}
                · {item.before?.name ?? "Unfilled"} →{" "}
                {item.after?.name ?? "Unfilled"}
                {item.before?.name === item.after?.name &&
                item.before?.listing_id !== item.after?.listing_id
                  ? " · Seller offer changed"
                  : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600">
            Recorded product selections are identical.
          </p>
        )}
        {result.requirements_changed.length > 0 && (
          <details>
            <summary className="cursor-pointer font-semibold">
              Changed requirements
            </summary>
            <dl className="spec-list break-words">
              {result.requirements_changed.map((item) => (
                <div key={item.field}>
                  <dt>{label(item.field)}</dt>
                  <dd>
                    {valueText(item.before)} → {valueText(item.after)}
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        )}
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <Evidence decision={result.before} />
        <Evidence decision={result.after} />
      </div>
    </div>
  );
}

function SingleExplanation({
  path,
  version,
}: {
  path: string;
  version: number;
}) {
  const remote = useRemote<Decision>(`${path}/history/versions/${version}`);
  return remote.data ? (
    <Evidence decision={remote.data} />
  ) : (
    <Loading error={remote.error} retry={remote.reload} />
  );
}

export function MissionHistoryPage() {
  const { missionId } = useParams();
  const go = useNavigate();
  const path = `/missions/${missionId}`;
  const mission = useRemote<Mission>(path);
  const [pair, setPair] = useState<{ before: number; after: number }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  if (!mission.data)
    return <Loading error={mission.error} retry={mission.reload} />;
  const versions = mission.data.versions;
  const options = versions.map((item) => (
    <option key={item.number} value={item.number}>
      Version {item.number} · {item.solver_status}
    </option>
  ));
  const editable = [
    "DRAFT",
    "APPROVED",
    "AWAITING_APPROVAL",
    "FAILED",
  ].includes(mission.data.state);
  return (
    <section className="grid gap-6 py-10">
      <Link className="text-link" to={path}>
        {mission.data.title}
      </Link>
      <h1 className="nx-page-title">Shopping Time Machine</h1>
      <Replay path={path} mission={mission.data} />
      {versions.length === 1 && (
        <SingleExplanation path={path} version={versions[0].number} />
      )}
      {versions.length >= 2 && (
        <>
          <form
            className="panel"
            onSubmit={(event) => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              setPair({
                before: Number(fields.get("before")),
                after: Number(fields.get("after")),
              });
            }}
          >
            <h2 className="text-2xl font-bold text-slate-900">
              Compare bundle decisions
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="field">
                From bundle version
                <select name="before" defaultValue={versions[1].number}>
                  {options}
                </select>
              </label>
              <label className="field">
                To bundle version
                <select name="after" defaultValue={versions[0].number}>
                  {options}
                </select>
              </label>
            </div>
            <button className="action">Compare versions</button>
          </form>
          {pair && (
            <Comparison path={path} before={pair.before} after={pair.after} />
          )}
        </>
      )}
      {versions.length > 0 && editable && (
        <form
          className="panel"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            setError("");
            setBusy(true);
            void api<Mission>(`${path}/history/restore`, "POST", {
              version: Number(fields.get("version")),
              deadline: fields.get("deadline") || null,
            })
              .then(() => go(path))
              .catch((failure: unknown) => setError(errorMessage(failure)))
              .finally(() => setBusy(false));
          }}
        >
          <h2 className="text-2xl font-bold text-slate-900">
            Restore earlier requirements
          </h2>
          <p>
            Restore the selected version’s requirements and budget to a new
            draft revision. Regenerate the bundle using current offers before
            approving it.
          </p>
          <label className="field">
            Version to restore<select name="version">{options}</select>
          </label>
          <Field
            name="deadline"
            label="Replacement deadline (required if the earlier date has passed)"
            type="date"
          />
          <button className="action" disabled={busy}>
            Restore as a new draft
          </button>
          <Feedback error={error} />
        </form>
      )}
    </section>
  );
}
