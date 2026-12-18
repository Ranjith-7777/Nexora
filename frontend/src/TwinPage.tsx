import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorMessage } from "./api";
import { inr, useRemote } from "./commerce";
import { Feedback } from "./forms";

type Item = {
  slot: number | null;
  name?: string;
  category: string;
  product_id?: string;
  owned_product_id?: string;
  status: string;
  attributes?: Record<string, string>;
  placement: {
    x_cm?: number | null;
    y_cm?: number | null;
    rotate?: boolean;
    clearance_width_cm?: number;
    clearance_depth_cm?: number;
  };
  observation?: {
    unit_price: string;
    available: number;
    delivery_days: number;
    active: boolean;
    published: boolean;
  } | null;
};
type Snapshot = {
  title: string;
  domain: "pc" | "home";
  state: string;
  mission_revision: number;
  plan_version: number | null;
  deadline: string;
  items: Item[];
  budget: Record<string, string | boolean>;
  outstanding_observed_cost: string;
  room: { width_cm?: number; depth_cm?: number; height_cm?: number };
  orders: { id: string; status: string }[];
  risks: { code: string; message: string; slot: number | null }[];
  relationships: {
    id: string;
    source_id: string;
    target_id: string;
    kind: string;
    explanation: string;
  }[];
  compatibility: {
    status: string;
    findings: { rule: string; status: string; explanation: string }[];
  } | null;
};
type Revision = {
  number: number;
  observed_at: string;
  source_kind: string;
  snapshot: Snapshot;
};
type Twin = {
  status: string;
  pending_events: number;
  failed_events: number;
  current: Revision | null;
  history: Omit<Revision, "snapshot">[];
};
type Comparison = {
  changes: { field: string; before: unknown; after: unknown }[];
};
const pretty = (value: string) =>
  value.replaceAll("_", " ").replaceAll("-", " ");

function RoomPlan({
  snapshot,
  select,
}: {
  snapshot: Snapshot;
  select: (item: Item) => void;
}) {
  const { width_cm: width, depth_cm: depth, height_cm: height } = snapshot.room;
  if (!width || !depth || !height)
    return <p>Enter measured room dimensions before viewing the layout.</p>;
  const furniture = snapshot.items.flatMap((item, index) => {
    const {
      x_cm: x,
      y_cm: y,
      rotate,
      clearance_width_cm: cw = 0,
      clearance_depth_cm: cd = 0,
    } = item.placement;
    const w = Number(item.attributes?.[rotate ? "depth_cm" : "width_cm"]);
    const d = Number(item.attributes?.[rotate ? "width_cm" : "depth_cm"]);
    if (
      x == null ||
      y == null ||
      !Number.isFinite(w) ||
      !Number.isFinite(d) ||
      w <= 0 ||
      d <= 0
    )
      return [];
    return [{ item, index, x, y, w, d, cw, cd }];
  });
  return (
    <div className="grid gap-3">
      <p>
        {width} × {depth} cm floor area · {height} cm ceiling. Based on recorded
        dimensions.
      </p>
      <div
        className="relative mx-auto w-full overflow-hidden border-2 border-stone-500 bg-stone-100"
        style={{ aspectRatio: width / depth, maxHeight: 560 }}
      >
        {furniture.map(({ item, index, x, y, w, d, cw, cd }) => (
          <div key={index}>
            <div
              aria-hidden="true"
              className="absolute border border-dashed border-stone-500"
              style={{
                left: `${(100 * x) / width}%`,
                top: `${(100 * y) / depth}%`,
                width: `${(100 * (w + cw)) / width}%`,
                height: `${(100 * (d + cd)) / depth}%`,
              }}
            />
            <button
              type="button"
              title={item.name ?? item.category}
              onClick={() => select(item)}
              className="absolute overflow-hidden border border-stone-600 bg-emerald-100/90 text-xs font-semibold focus:z-10"
              style={{
                left: `${(100 * x) / width}%`,
                top: `${(100 * y) / depth}%`,
                width: `${(100 * w) / width}%`,
                height: `${(100 * d) / depth}%`,
              }}
            >
              {index + 1}
            </button>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {furniture.map(({ item, index }) => (
          <button
            className="secondary"
            key={index}
            onClick={() => select(item)}
          >
            {index + 1}. {item.name ?? pretty(item.category)}
          </button>
        ))}
      </div>
      {furniture.length !== snapshot.items.length && (
        <p>
          {snapshot.items.length - furniture.length} item(s) have incomplete
          dimensions or placement.
        </p>
      )}
    </div>
  );
}

function PCPlan({
  snapshot,
  select,
}: {
  snapshot: Snapshot;
  select: (item: Item) => void;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {snapshot.items.map((item, index) => (
        <button
          className="border border-stone-300 rounded-xl p-4 text-left hover:bg-stone-100"
          key={index}
          onClick={() => select(item)}
        >
          <span className="block text-xs uppercase tracking-wide text-stone-500">
            {pretty(item.category)}
          </span>
          <strong>{item.name ?? "Selection pending"}</strong>
          <span className="block text-sm">{pretty(item.status)}</span>
        </button>
      ))}
    </div>
  );
}

function TwinView({ revision }: { revision: Revision }) {
  const snapshot = revision.snapshot;
  const [selected, setSelected] = useState<Item>();
  return (
    <div className="grid gap-5">
      <section className="panel">
        <h2 className="font-serif text-3xl">Revision {revision.number}</h2>
        <p>
          {snapshot.state} · Mission revision {snapshot.mission_revision} · Plan{" "}
          {snapshot.plan_version ?? "pending"}
        </p>
        <p className="text-sm">
          Observed {new Date(revision.observed_at).toLocaleString()} ·{" "}
          {pretty(revision.source_kind)}
        </p>
        <dl className="spec-list">
          {Object.entries(snapshot.budget)
            .filter(([, value]) => typeof value === "string")
            .map(([key, value]) => (
              <div key={key}>
                <dt>{pretty(key)}</dt>
                <dd>{inr(String(value))}</dd>
              </div>
            ))}
          <div>
            <dt>Outstanding observed cost</dt>
            <dd>{inr(snapshot.outstanding_observed_cost)}</dd>
          </div>
        </dl>
      </section>
      <section className="panel">
        <h2 className="font-serif text-3xl">Mission risks</h2>
        {snapshot.risks.length ? (
          <ul className="list-disc pl-5">
            {snapshot.risks.map((risk, index) => (
              <li key={index}>
                {risk.slot != null && `Requirement ${risk.slot} · `}
                {risk.message}
              </li>
            ))}
          </ul>
        ) : (
          <p>No disruption observed in this revision.</p>
        )}
        {snapshot.orders.length > 0 && (
          <ul className="grid gap-2">
            {snapshot.orders.map((order) => (
              <li key={order.id}>
                <Link className="text-link" to={`/orders/${order.id}`}>
                  Order {order.id.slice(0, 8)}
                </Link>{" "}
                · {order.status}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <h2 className="font-serif text-3xl">
          {snapshot.domain === "pc"
            ? "PC configuration"
            : "Measured room layout"}
        </h2>
        {snapshot.domain === "pc" ? (
          <PCPlan snapshot={snapshot} select={setSelected} />
        ) : (
          <RoomPlan snapshot={snapshot} select={setSelected} />
        )}
        {selected && (
          <div className="border rounded-xl p-3">
            <strong>{selected.name ?? pretty(selected.category)}</strong>
            <dl className="spec-list">
              {Object.entries(selected.attributes ?? {}).map(([key, value]) => (
                <div key={key}>
                  <dt>{pretty(key)}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {snapshot.compatibility && (
          <details>
            <summary>Compatibility · {snapshot.compatibility.status}</summary>
            <ul className="list-disc pl-5">
              {snapshot.compatibility.findings.map((finding, index) => (
                <li key={index}>
                  {finding.status} · {finding.explanation}
                </li>
              ))}
            </ul>
          </details>
        )}
        {snapshot.relationships.length > 0 && (
          <ul className="list-disc pl-5">
            {snapshot.relationships.map((edge) => (
              <li key={edge.id}>
                {pretty(edge.kind)} · {edge.explanation}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel">
        <h2 className="font-serif text-3xl">Live offer observations</h2>
        <ul className="divide-y">
          {snapshot.items.map((item, index) => (
            <li key={index} className="py-2">
              <strong>{item.name ?? pretty(item.category)}</strong> ·{" "}
              {pretty(item.status)}
              {item.observation ? (
                <p>
                  {inr(item.observation.unit_price)} ·{" "}
                  {item.observation.available} available ·{" "}
                  {item.observation.delivery_days} delivery days
                </p>
              ) : item.owned_product_id ? (
                <p>Owned item</p>
              ) : item.observation === null ? (
                <p>Offer unavailable</p>
              ) : null}
              {item.product_id && (
                <Link
                  className="text-link"
                  to={`/dependency/${item.product_id}`}
                >
                  Dependency graph
                </Link>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

export function TwinPage() {
  const { missionId } = useParams();
  const path = `/missions/${missionId}/twin`;
  const [twin, setTwin] = useState<Twin>();
  const [error, setError] = useState("");
  const [selected, setSelected] = useState("");
  const [compare, setCompare] = useState("");
  useEffect(() => {
    let alive = true;
    let inFlight = false;
    let terminal = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function schedule(delayMs: number) {
      clearTimeout(timer);
      if (!alive || terminal || document.visibilityState === "hidden") return;
      timer = setTimeout(() => void poll(), delayMs);
    }

    async function poll() {
      if (!alive || inFlight || terminal) return;
      inFlight = true;
      let delayMs = 2000;
      try {
        const result = await api<Twin>(path);
        if (!alive) return;
        setTwin(result);
        setError("");
        const state = result.current?.snapshot.state;
        const settled =
          result.status !== "syncing" &&
          result.pending_events === 0 &&
          result.current !== null;
        if (settled && state && ["FULFILLED", "CANCELLED"].includes(state)) {
          terminal = true;
        } else if (settled) {
          delayMs = 5000;
        }
      } catch (failure) {
        if (alive) setError(errorMessage(failure));
      } finally {
        inFlight = false;
        schedule(delayMs);
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        clearTimeout(timer);
      } else {
        void poll();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [path]);
  const revision = useRemote<Revision>(
    selected ? `${path}/revisions/${selected}` : null,
  );
  const current = selected ? revision.data : twin?.current;
  const comparison = useRemote<Comparison>(
    compare && current
      ? `${path}/compare?previous=${compare}&current=${current.number}`
      : null,
  );
  return (
    <section className="space-y-6 py-10">
      <Link className="text-link" to={`/missions/${missionId}`}>
        Shopping mission
      </Link>
      <h1 className="font-serif text-5xl">Shopping Digital Twin</h1>
      <Link
        className="secondary justify-self-start"
        to={`/missions/${missionId}/recovery`}
      >
        Review recovery proposals
      </Link>
      <Feedback error={error || revision.error || comparison.error || ""} />
      <p role="status">
        {twin
          ? `${pretty(twin.status)} · ${twin.pending_events} queued events · ${twin.failed_events} failed`
          : "Connecting to twin…"}
      </p>
      {twin && (
        <div className="flex flex-wrap gap-4">
          <label className="field">
            Twin revision
            <select
              value={selected}
              onChange={(event) => setSelected(event.target.value)}
            >
              <option value="">Latest live observation</option>
              {twin.history.map((version) => (
                <option key={version.number} value={version.number}>
                  Revision {version.number}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Compare with earlier revision
            <select
              value={compare}
              onChange={(event) => setCompare(event.target.value)}
            >
              <option value="">Choose a revision</option>
              {twin.history.map((version) => (
                <option key={version.number} value={version.number}>
                  Revision {version.number}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {compare && comparison.data?.changes && (
        <section className="panel">
          <h2 className="font-serif text-3xl">Changed observations</h2>
          {comparison.data.changes.length ? (
            comparison.data.changes.map((change) => (
              <details key={change.field}>
                <summary>{pretty(change.field)}</summary>
                <div className="grid gap-2 sm:grid-cols-2">
                  <div>
                    <strong>Earlier</strong>
                    <pre className="max-h-64 overflow-auto text-xs">
                      {JSON.stringify(change.before, null, 2)}
                    </pre>
                  </div>
                  <div>
                    <strong>Selected</strong>
                    <pre className="max-h-64 overflow-auto text-xs">
                      {JSON.stringify(change.after, null, 2)}
                    </pre>
                  </div>
                </div>
              </details>
            ))
          ) : (
            <p>No differences.</p>
          )}
        </section>
      )}
      {current ? (
        <TwinView key={current.number} revision={current} />
      ) : (
        <p>Waiting for the background projection.</p>
      )}
    </section>
  );
}
