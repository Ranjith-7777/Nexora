import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { inr, usePolled, useRemote } from "./commerce";
import { Badge, Feedback } from "./forms";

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

function itemStateClasses(status: string, isSelected: boolean) {
  const s = status.toLowerCase();
  const ring = isSelected ? "ring-2 ring-indigo-600 ring-offset-1" : "";
  if (["unavailable", "cancelled", "failed"].some((k) => s.includes(k))) {
    return `border-red-300 bg-red-50 text-red-900 ${ring}`;
  }
  if (["risk", "out_of_stock", "missing"].some((k) => s.includes(k))) {
    return `border-amber-300 bg-amber-50 text-amber-900 ${ring}`;
  }
  if (["ordered", "purchasing", "pending", "sync"].some((k) => s.includes(k))) {
    return `border-indigo-300 bg-indigo-50 text-indigo-900 ${ring}`;
  }
  return `border-emerald-300 bg-emerald-50 text-emerald-900 ${ring}`;
}

function RoomPlan({
  snapshot,
  selected,
  select,
}: {
  snapshot: Snapshot;
  selected?: Item;
  select: (item: Item) => void;
}) {
  const { width_cm: width, depth_cm: depth, height_cm: height } = snapshot.room;
  if (!width || !depth || !height)
    return (
      <p className="text-sm text-slate-600">
        Enter measured room dimensions before viewing the layout.
      </p>
    );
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
    <div className="grid w-full gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
        <p className="nx-num">
          {width} × {depth} cm floor area · {height} cm ceiling (recorded
          dimensions)
        </p>
        <div className="flex flex-wrap gap-2">
          <Badge tone="success">Synchronized</Badge>
          <Badge tone="accent">Updating</Badge>
          <Badge tone="warning">At risk</Badge>
          <Badge tone="danger">Unavailable</Badge>
        </div>
      </div>
      <div
        className="relative mx-auto w-full overflow-hidden rounded-xl border-2 border-slate-300 bg-slate-100"
        style={{ aspectRatio: width / depth, maxHeight: 560 }}
      >
        {furniture.map(({ item, index, x, y, w, d, cw, cd }) => (
          <div key={index}>
            <div
              aria-hidden="true"
              className="absolute border border-dashed border-slate-400"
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
              className={`absolute overflow-hidden rounded-md border text-xs font-bold transition-shadow focus:z-10 ${itemStateClasses(item.status, selected === item)}`}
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
            type="button"
            className={selected === item ? "action" : "secondary"}
            key={index}
            onClick={() => select(item)}
          >
            {index + 1}. {item.name ?? pretty(item.category)}
          </button>
        ))}
      </div>
      {furniture.length !== snapshot.items.length && (
        <p className="text-xs text-slate-500">
          {snapshot.items.length - furniture.length} item(s) have incomplete
          dimensions or placement.
        </p>
      )}
    </div>
  );
}

function PCPlan({
  snapshot,
  selected,
  select,
}: {
  snapshot: Snapshot;
  selected?: Item;
  select: (item: Item) => void;
}) {
  return (
    <div className="grid w-full gap-3 sm:grid-cols-2">
      {snapshot.items.map((item, index) => (
        <button
          type="button"
          className={`rounded-xl border p-4 text-left transition-colors ${itemStateClasses(item.status, selected === item)}`}
          key={index}
          onClick={() => select(item)}
        >
          <span className="block text-xs font-semibold uppercase tracking-wide opacity-75">
            {pretty(item.category)}
          </span>
          <strong className="mt-1 block text-base">
            {item.name ?? "Selection pending"}
          </strong>
          <span className="mt-1 block text-xs capitalize opacity-80">
            {pretty(item.status)}
          </span>
        </button>
      ))}
    </div>
  );
}

function TwinView({ revision }: { revision: Revision }) {
  const snapshot = revision.snapshot;
  const [selected, setSelected] = useState<Item>();
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[1.25fr_0.75fr]">
      <section className="panel">
        <h2 className="text-2xl font-bold text-slate-900">
          {snapshot.domain === "pc"
            ? "PC configuration"
            : "Measured room layout"}
        </h2>
        {snapshot.domain === "pc" ? (
          <PCPlan
            snapshot={snapshot}
            selected={selected}
            select={setSelected}
          />
        ) : (
          <RoomPlan
            snapshot={snapshot}
            selected={selected}
            select={setSelected}
          />
        )}
        {selected && (
          <div className="w-full rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-base text-slate-900">
                {selected.name ?? pretty(selected.category)}
              </strong>
              <Badge tone="accent">{pretty(selected.status)}</Badge>
            </div>
            <dl className="spec-list mt-3 w-full">
              {Object.entries(selected.attributes ?? {}).map(([key, value]) => (
                <div key={key}>
                  <dt className="text-slate-600">{pretty(key)}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {snapshot.compatibility && (
          <details className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm">
            <summary className="cursor-pointer font-semibold text-slate-800">
              Compatibility · {snapshot.compatibility.status}
            </summary>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-slate-600">
              {snapshot.compatibility.findings.map((finding, index) => (
                <li key={index}>
                  {finding.status} · {finding.explanation}
                </li>
              ))}
            </ul>
          </details>
        )}
        {snapshot.relationships.length > 0 && (
          <ul className="w-full list-disc space-y-1 pl-5 text-sm text-slate-600">
            {snapshot.relationships.map((edge) => (
              <li key={edge.id}>
                {pretty(edge.kind)} · {edge.explanation}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-5">
        <section className="panel">
          <div className="flex w-full flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-slate-900">
                Revision {revision.number}
              </h2>
              <p className="nx-num mt-0.5 text-sm text-slate-600">
                {snapshot.state} · Mission revision {snapshot.mission_revision}{" "}
                · Plan {snapshot.plan_version ?? "pending"}
              </p>
            </div>
            <Badge tone={snapshot.risks.length ? "warning" : "success"}>
              {pretty(revision.source_kind)}
            </Badge>
          </div>
          <p className="nx-num text-xs text-slate-500">
            Observed {new Date(revision.observed_at).toLocaleString()}
          </p>
          <dl className="spec-list w-full">
            {Object.entries(snapshot.budget)
              .filter(([, value]) => typeof value === "string")
              .map(([key, value]) => (
                <div key={key}>
                  <dt className="capitalize text-slate-600">{pretty(key)}</dt>
                  <dd>{inr(String(value))}</dd>
                </div>
              ))}
            <div>
              <dt className="text-slate-600">Outstanding observed cost</dt>
              <dd>{inr(snapshot.outstanding_observed_cost)}</dd>
            </div>
          </dl>
        </section>

        <section className="panel">
          <h2 className="text-xl font-bold text-slate-900">Mission risks</h2>
          {snapshot.risks.length ? (
            <ul className="w-full list-disc space-y-1 pl-5 text-sm text-amber-800">
              {snapshot.risks.map((risk, index) => (
                <li key={index}>
                  {risk.slot != null && `Requirement ${risk.slot} · `}
                  {risk.message}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-600">
              No disruption observed in this revision.
            </p>
          )}
          {snapshot.orders.length > 0 && (
            <ul className="grid w-full gap-2 text-sm">
              {snapshot.orders.map((order) => (
                <li
                  key={order.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2"
                >
                  <Link className="text-link" to={`/orders/${order.id}`}>
                    Order {order.id.slice(0, 8)}
                  </Link>
                  <Badge tone="neutral">{order.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel">
          <h2 className="text-xl font-bold text-slate-900">
            Live offer observations
          </h2>
          <ul className="w-full divide-y divide-slate-200">
            {snapshot.items.map((item, index) => (
              <li
                key={index}
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm"
              >
                <div>
                  <strong className="text-slate-900">
                    {item.name ?? pretty(item.category)}
                  </strong>{" "}
                  <span className="text-slate-500">
                    · {pretty(item.status)}
                  </span>
                  {item.observation ? (
                    <p className="nx-num mt-0.5 text-slate-600">
                      {inr(item.observation.unit_price)} ·{" "}
                      {item.observation.available} available ·{" "}
                      {item.observation.delivery_days} delivery days
                    </p>
                  ) : item.owned_product_id ? (
                    <p className="text-emerald-700">Owned item</p>
                  ) : item.observation === null ? (
                    <p className="text-red-700">Offer unavailable</p>
                  ) : null}
                </div>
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
    </div>
  );
}

export function TwinPage() {
  const { missionId } = useParams();
  const path = `/missions/${missionId}/twin`;
  const [selected, setSelected] = useState("");
  const [compare, setCompare] = useState("");
  const { data: twin, error } = usePolled<Twin>(path, (result) => {
    const state = result.current?.snapshot.state;
    const settled =
      result.status !== "syncing" &&
      result.pending_events === 0 &&
      result.current !== null;
    if (settled && state && ["FULFILLED", "CANCELLED"].includes(state)) {
      return null;
    }
    return settled ? 5000 : 2000;
  });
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
      <h1 className="nx-page-title">Shopping Digital Twin</h1>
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
        <div className="grid w-full max-w-2xl gap-4 sm:grid-cols-2">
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
          <h2 className="text-2xl font-bold text-slate-900">
            Changed observations
          </h2>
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
