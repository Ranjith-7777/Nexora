import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { singular } from "./BuildPage";
import {
  plural,
  price,
  specLabel,
  specValue,
  usePolled,
  useRemote,
} from "./commerce";
import { FitBadge } from "./FitCheck";
import { FloorPlan, footprint, type Piece } from "./FloorPlan";
import { Feedback } from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import {
  Checks,
  finished,
  itemStatus,
  moment,
  SetupHead,
  stateWord,
  Thumb,
  usePictures,
  type Domain,
  type Finding,
  type Placement,
  type Room,
} from "./setups";

type Item = {
  slot: number | null;
  name?: string;
  category: string;
  product_id?: string;
  owned_product_id?: string;
  status: string;
  attributes?: Record<string, string>;
  placement: Placement;
  planned_offer?: { unit_price: string; delivery_days: number };
  observation?: {
    unit_price: string;
    available: number;
    delivery_days: number;
    active: boolean;
    published: boolean;
  } | null;
};
type Risk = { code: string; message: string; slot: number | null };
type Snapshot = {
  title: string;
  domain: Domain;
  state: string;
  plan_version: number | null;
  items: Item[];
  outstanding_observed_cost: string;
  room: Room;
  risks: Risk[];
  relationships: { id: string; explanation: string }[];
  compatibility: { status: string; findings: Finding[] } | null;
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

const keyOf = (item: Item, index: number) => `${item.slot ?? "own"}-${index}`;
const nameOf = (item: Item) => item.name ?? singular(item.category);

function Offer({ item }: { item: Item }) {
  const now = item.observation;
  if (item.owned_product_id || item.status === "owned")
    return <span>You own this</span>;
  if (!["pending", "unplanned"].includes(item.status))
    return <span>{itemStatus[item.status] ?? item.status}</span>;
  if (now === null || (now && (!now.active || !now.published)))
    return <span className="problem">No longer sold</span>;
  if (!now) return <span>{itemStatus[item.status] ?? item.status}</span>;
  const then = item.planned_offer;
  const moved = then && Number(now.unit_price) - Number(then.unit_price);
  return (
    <span className="nx-num">
      {price(now.unit_price)}
      {moved ? (
        <span className={moved > 0 ? "problem" : "text-leaf"}>
          {" "}
          ({price(Math.abs(moved))} {moved > 0 ? "more" : "less"} than planned)
        </span>
      ) : null}
      <small>
        {now.available ? `${now.available} left` : "Out of stock"}, arrives
        within {plural(now.delivery_days, "day")}
      </small>
    </span>
  );
}

function View({ revision }: { revision: Revision }) {
  const now = revision.snapshot;
  const [selected, setSelected] = useState<string>();
  const pictures = usePictures(now.items.map((item) => item.product_id));
  const risky = (item: Item) =>
    now.risks.some((risk) => risk.slot !== null && risk.slot === item.slot);
  const pieces: Piece[] = now.items.map((item, index) => ({
    key: keyOf(item, index),
    name: nameOf(item),
    category: item.category,
    placement: item.placement ?? {},
    tone: risky(item) ? "warning" : "good",
    ...footprint(item.category, item.attributes),
  }));
  const chosen = now.items.find(
    (item, index) => keyOf(item, index) === selected,
  );
  return (
    <div className="setup-layout">
      <div className="grid content-start gap-6">
        {now.domain === "home" && now.room.width_cm && (
          <section className="panel">
            <h2>The room</h2>
            <FloorPlan
              room={now.room}
              pieces={pieces}
              selected={selected}
              select={setSelected}
            />
          </section>
        )}
        <section className="panel">
          <h2>{now.domain === "pc" ? "The PC" : "The items"}</h2>
          <ul className="plan-list">
            {now.items.map((item, index) => (
              <li key={keyOf(item, index)}>
                <Thumb
                  product={pictures.get(item.product_id ?? "")}
                  category={item.category}
                />
                <span className="min-w-0 flex-1">
                  <button
                    type="button"
                    className="text-link text-left"
                    aria-expanded={selected === keyOf(item, index)}
                    onClick={() =>
                      setSelected(
                        selected === keyOf(item, index)
                          ? undefined
                          : keyOf(item, index),
                      )
                    }
                  >
                    {nameOf(item)}
                  </button>
                  <small>{singular(item.category)}</small>
                </span>
                <Offer item={item} />
                {chosen === item && (
                  <dl className="spec-list w-full">
                    {Object.entries(item.attributes ?? {}).map(
                      ([key, value]) => (
                        <div key={key}>
                          <dt>{specLabel(key)}</dt>
                          <dd>{specValue(key, value)}</dd>
                        </div>
                      ),
                    )}
                    {item.product_id && (
                      <div>
                        <dt>Goes with</dt>
                        <dd>
                          <Link
                            className="text-link"
                            to={`/dependency/${item.product_id}`}
                          >
                            See related products
                          </Link>
                        </dd>
                      </div>
                    )}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
      <aside className="grid content-start gap-6">
        <section className="panel">
          <h2>
            {now.risks.length ? "Needs a look" : "Nothing to worry about"}
          </h2>
          {now.risks.length ? (
            <ul className="risk-list">
              {now.risks.map((risk, index) => {
                const item = now.items.find(
                  (entry) => entry.slot !== null && entry.slot === risk.slot,
                );
                return (
                  <li key={index}>
                    <Icon name="alert" size={20} />
                    <span>
                      {item && <strong>{nameOf(item)}. </strong>}
                      {risk.message}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-soft">
              Prices, stock and delivery still match your plan.
            </p>
          )}
          {now.risks.length > 0 && !finished(now.state) && (
            <Link className="action" to="../recovery" relative="path">
              See the fixes
            </Link>
          )}
        </section>
        <section className="panel">
          <h2>Together</h2>
          {now.compatibility ? (
            <>
              <FitBadge
                status={
                  now.compatibility.status as
                    "compatible" | "incompatible" | "unknown"
                }
              />
              <Checks findings={now.compatibility.findings} />
            </>
          ) : (
            <p className="text-soft">Make a plan first.</p>
          )}
          {now.relationships.length > 0 && (
            <ul className="list-disc pl-5">
              {now.relationships.map((edge) => (
                <li key={edge.id}>{edge.explanation}</li>
              ))}
            </ul>
          )}
          <dl className="spec-list w-full">
            <div>
              <dt>Status</dt>
              <dd>{stateWord(now.state)}</dd>
            </div>
            <div>
              <dt>Still to buy, at today&apos;s prices</dt>
              <dd>{price(now.outstanding_observed_cost)}</dd>
            </div>
          </dl>
        </section>
      </aside>
    </div>
  );
}

const parts: Record<string, string> = {
  items: "Items",
  risks: "Warnings",
  budget: "Money",
  state: "Status",
  orders: "Orders",
  room: "Room size",
  compatibility: "Fit",
  outstanding_observed_cost: "Still to buy",
  plan_version: "Version of the plan",
  deadline: "Delivery date",
  requirements: "What you asked for",
  title: "Name",
};
const brief = (value: unknown): string => {
  if (value === null || value === undefined) return "Nothing";
  if (Array.isArray(value)) return plural(value.length, "entry", "entries");
  if (typeof value === "object")
    return "status" in value ? String(value.status) : "Changed";
  return String(value);
};
function Changes({ data }: { data: Comparison }) {
  const list = data.changes.filter((item) => parts[item.field]);
  if (!list.length) return <p>Nothing you would notice changed.</p>;
  const lines = list.flatMap((item): [string, string, string][] => {
    if (item.field === "items") {
      const [a, b] = [item.before, item.after] as Item[][];
      return b.flatMap((after, index): [string, string, string][] => {
        const before = a[index];
        if (!before) return [[nameOf(after), "Nothing", "Added"]];
        const rows: [string, string, string][] = [];
        if (before.name !== after.name)
          rows.push([singular(after.category), nameOf(before), nameOf(after)]);
        if (before.status !== after.status)
          rows.push([
            nameOf(after),
            itemStatus[before.status] ?? before.status,
            itemStatus[after.status] ?? after.status,
          ]);
        const [p, q] = [before.observation, after.observation];
        if (p?.unit_price !== q?.unit_price)
          rows.push([
            `${nameOf(after)}, price`,
            p ? price(p.unit_price) : "Not sold",
            q ? price(q.unit_price) : "Not sold",
          ]);
        if (p?.available !== q?.available)
          rows.push([
            `${nameOf(after)}, stock`,
            String(p?.available ?? 0),
            String(q?.available ?? 0),
          ]);
        return rows;
      });
    }
    if (item.field === "state")
      return [
        [
          "Status",
          stateWord(String(item.before)),
          stateWord(String(item.after)),
        ],
      ];
    if (item.field === "outstanding_observed_cost")
      return [
        [
          parts[item.field],
          price(String(item.before)),
          price(String(item.after)),
        ],
      ];
    if (["budget", "requirements"].includes(item.field)) return [];
    return [[parts[item.field], brief(item.before), brief(item.after)]];
  });
  if (!lines.length) return <p>Nothing you would notice changed.</p>;
  return (
    <table className="data-table">
      <thead>
        <tr>
          <th scope="col">What</th>
          <th scope="col">Then</th>
          <th scope="col">Now</th>
        </tr>
      </thead>
      <tbody>
        {lines.map(([what, before, after], index) => (
          <tr key={index}>
            <th scope="row">{what}</th>
            <td>{before}</td>
            <td>{after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TwinPage() {
  const { missionId } = useParams();
  const path = `/missions/${missionId}/twin`;
  const [earlier, setEarlier] = useState("");
  const { data: twin, error } = usePolled<Twin>(path, (result) => {
    const state = result.current?.snapshot.state;
    const settled =
      result.status !== "syncing" &&
      result.pending_events === 0 &&
      result.current !== null;
    if (settled && state && finished(state)) return null;
    return settled ? 5000 : 2000;
  });
  const current = twin?.current;
  useMeta({
    title: `Right now${current ? `, ${current.snapshot.title}` : ""}`,
  });
  const compared = useRemote<Comparison>(
    earlier && current
      ? `${path}/compare?previous=${earlier}&current=${current.number}`
      : null,
    true,
  );
  const older = twin?.history.filter((item) => item.number !== current?.number);
  return (
    <section className="setups-page">
      <SetupHead
        id={missionId!}
        name={current?.snapshot.title}
        title="Right now"
        text="Your setup with today's prices, stock and orders."
      />
      <Feedback error={error} />
      <p className="live-line" role="status">
        <span
          className="dot-live"
          data-busy={twin?.status === "syncing" || undefined}
          aria-hidden="true"
        />
        {!twin
          ? "Looking…"
          : twin.status === "failed"
            ? "The last update did not go through. What you see may be out of date."
            : twin.status === "syncing"
              ? "Bringing this up to date…"
              : current && `Checked ${moment(current.observed_at)}`}
      </p>
      {current ? (
        <View key={current.number} revision={current} />
      ) : (
        twin && (
          <p className="text-soft">
            The first look at this setup is on its way.
          </p>
        )
      )}
      {current && older && older.length > 0 && (
        <section className="panel">
          <h2>What changed since</h2>
          <label className="field max-w-sm">
            Compare now with
            <select
              value={earlier}
              onChange={(event) => setEarlier(event.target.value)}
            >
              <option value="">Choose an earlier check</option>
              {older.map((item) => (
                <option key={item.number} value={item.number}>
                  {moment(item.observed_at)}
                </option>
              ))}
            </select>
          </label>
          {earlier &&
            (compared.data ? (
              <Changes data={compared.data} />
            ) : (
              <Feedback error={compared.error ?? ""} />
            ))}
        </section>
      )}
    </section>
  );
}
