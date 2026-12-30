import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api } from "./api";
import { singular } from "./BuildPage";
import { day, plural, price, specLabel, useRemote } from "./commerce";
import { ConfirmDialog, EmptyState, Feedback, Field, useAction } from "./forms";
import { useMeta } from "./meta";
import { Loading } from "./products";
import {
  Checks,
  editable,
  eventWord,
  moment,
  note,
  priorities,
  searchWord,
  SetupHead,
  stateWord,
  Thumb,
  usePictures,
  type Finding,
  type Mission,
  type Version,
} from "./setups";

type Snapshot = {
  sequence: number;
  as_of: string;
  event_kind: string;
  state: string;
  intent: string;
  deadline: string;
  visible_versions: number[];
  approved_version: number | null;
  requirements: Mission["requirements"];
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
  candidate_slots: { slot: number; category: string; candidates: number }[];
  missing_evidence: string[];
  known_conflicts: string[];
  possible_relaxations: string[];
  outcome: { cost: string; days: number; vendors: number } | null;
  checks: Finding[];
};
type Pick = { name: string; category?: string; product_id?: string } | null;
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
  selections_changed: { slot: number; before: Pick; after: Pick }[];
  before: Decision;
  after: Decision;
};

const fields: Record<string, string> = {
  budget: "Budget",
  deadline: "Delivered by",
  max_vendors: "Sellers at most",
  priority: "Preference",
  reuse_owned: "Reuse what I own",
  room: "Room size",
  slots: "Items",
  configuration_id: "Saved room or PC",
};
function told(field: string, value: unknown): string {
  if (value === null || value === undefined || value === "") return "Not set";
  if (field === "budget") return price(String(value));
  if (field === "deadline") return day(String(value));
  if (field === "priority") return priorities[String(value)] ?? String(value);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field === "slots" && Array.isArray(value))
    return (
      value
        .map(
          (slot: { category: string; product_id?: string }) =>
            `${singular(slot.category)}${slot.product_id ? " (locked)" : ""}`,
        )
        .join(", ") || "None"
    );
  if (field === "room") {
    const room = value as Record<string, number | null>;
    return room.width_cm
      ? `${room.width_cm} by ${room.depth_cm} by ${room.height_cm} cm`
      : "Not set";
  }
  if (Array.isArray(value)) return plural(value.length, "entry", "entries");
  return field === "configuration_id" ? "Chosen" : String(value);
}
const step = (value: number, unit: string, up: string, down: string) =>
  value
    ? `${plural(Math.abs(value), unit)} ${value > 0 ? up : down}`
    : "The same";

function Compare({
  path,
  before,
  after,
}: {
  path: string;
  before: number;
  after: number;
}) {
  const remote = useRemote<Difference>(
    `${path}/history/compare?previous=${before}&current=${after}`,
    true,
  );
  const data = remote.data;
  const pictures = usePictures(
    data?.selections_changed.flatMap((item) => [
      item.before?.product_id,
      item.after?.product_id,
    ]) ?? [],
  );
  if (!data) return <Loading error={remote.error} retry={remote.reload} />;
  const change = data.deltas && Number(data.deltas.cost);
  const side = (item: Pick) =>
    item ? (
      <span className="fit-part">
        <Thumb
          product={pictures.get(item.product_id ?? "")}
          category={item.category ?? ""}
        />
        <span className="min-w-0">{item.name}</span>
      </span>
    ) : (
      <span className="text-soft">Nothing</span>
    );
  return (
    <section className="panel" aria-live="polite">
      <h2>
        Version {data.from} against version {data.to}
      </h2>
      {data.deltas ? (
        <dl className="spec-list w-full">
          <div>
            <dt>Price</dt>
            <dd>
              {change
                ? `${price(Math.abs(change))} ${change > 0 ? "more" : "less"}`
                : "The same"}
            </dd>
          </div>
          <div>
            <dt>Delivery</dt>
            <dd>{step(data.deltas.days, "day", "later", "sooner")}</dd>
          </div>
          <div>
            <dt>Sellers</dt>
            <dd>{step(data.deltas.vendors, "seller", "more", "fewer")}</dd>
          </div>
        </dl>
      ) : (
        <p className="text-soft">
          One of these versions found no plan, so prices cannot be compared.
        </p>
      )}
      {data.selections_changed.length ? (
        <table className="data-table versus">
          <thead>
            <tr>
              <th scope="col">Version {data.from}</th>
              <th scope="col">Version {data.to}</th>
            </tr>
          </thead>
          <tbody>
            {data.selections_changed.map((item) => (
              <tr key={item.slot}>
                <td>{side(item.before)}</td>
                <td>
                  {item.before?.name === item.after?.name && item.after
                    ? "Same product, new price or seller"
                    : side(item.after)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p>The chosen products are the same.</p>
      )}
      {data.requirements_changed.length > 0 && (
        <>
          <h3>What you asked for</h3>
          <dl className="spec-list w-full">
            {data.requirements_changed.map((item) => (
              <div key={item.field}>
                <dt>{fields[item.field] ?? specLabel(item.field)}</dt>
                <dd>
                  {told(item.field, item.before)} →{" "}
                  {told(item.field, item.after)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}
    </section>
  );
}

function Why({ path, version }: { path: string; version: number }) {
  const remote = useRemote<Decision>(`${path}/history/versions/${version}`);
  const data = remote.data;
  if (!data) return <Loading error={remote.error} retry={remote.reload} />;
  const problems = [
    ...data.known_conflicts,
    ...data.missing_evidence,
    ...data.possible_relaxations,
  ];
  return (
    <div className="grid gap-3">
      <p>
        {searchWord(data.solver_status, data.search_scope_complete)} It kept to{" "}
        {price(data.constraints.budget)}, delivery by{" "}
        {day(data.constraints.deadline)} and at most{" "}
        {plural(data.constraints.max_vendors, "seller")}, and preferred:{" "}
        {(
          priorities[data.constraints.priority] ?? data.constraints.priority
        ).toLowerCase()}
        .
      </p>
      {data.candidate_slots.length > 0 && (
        <p className="text-soft">
          Products compared:{" "}
          {data.candidate_slots
            .map(
              (slot) =>
                `${singular(slot.category).toLowerCase()} ${slot.candidates}`,
            )
            .join(", ")}
          .
        </p>
      )}
      {!data.outcome && problems.length > 0 && (
        <ul className="list-disc pl-5">
          {problems.slice(0, 8).map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
      <Checks findings={data.checks} />
    </div>
  );
}

function LookBack({ path, mission }: { path: string; mission: Mission }) {
  const last = mission.events.at(-1)?.sequence ?? 1;
  const [at, setAt] = useState(last);
  const remote = useRemote<Snapshot>(`${path}/history?through=${at}`);
  const [data, setData] = useState<Snapshot>();
  if (remote.data && remote.data !== data) setData(remote.data);
  const moments = mission.events;
  const index = moments.findIndex((event) => event.sequence === at);
  return (
    <section className="panel">
      <h2>Look back</h2>
      <label className="field">
        <span>
          {index >= 0 && eventWord(moments[index].kind)},{" "}
          {index >= 0 && moment(moments[index].created_at)}
        </span>
        <input
          type="range"
          className="rewind"
          min={0}
          max={moments.length - 1}
          value={index}
          aria-valuetext={
            index >= 0
              ? `${eventWord(moments[index].kind)}, ${moment(moments[index].created_at)}`
              : undefined
          }
          onChange={(event) =>
            setAt(moments[Number(event.target.value)].sequence)
          }
        />
      </label>
      {!data ? (
        <Loading error={remote.error} retry={remote.reload} />
      ) : (
        <dl className="spec-list w-full" aria-live="polite">
          <div>
            <dt>Status</dt>
            <dd>{stateWord(data.state)}</dd>
          </div>
          <div>
            <dt>Items</dt>
            <dd>{told("slots", data.requirements.slots)}</dd>
          </div>
          <div>
            <dt>Budget</dt>
            <dd>{data.budget.authorized && price(data.budget.authorized)}</dd>
          </div>
          <div>
            <dt>Delivered by</dt>
            <dd>{day(data.deadline)}</dd>
          </div>
          <div>
            <dt>Paid (simulated)</dt>
            <dd>
              {data.budget.confirmed === null
                ? "Not recorded"
                : price(data.budget.confirmed)}
            </dd>
          </div>
          <div>
            <dt>Approved version</dt>
            <dd>{data.approved_version ?? "None"}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}

export function MissionHistoryPage() {
  const { missionId } = useParams();
  const go = useNavigate();
  const path = `/missions/${missionId}`;
  const mission = useRemote<Mission>(path);
  const [other, setOther] = useState<number>();
  const [why, setWhy] = useState<number>();
  const [back, setBack] = useState<Version>();
  const { busy, error, run } = useAction();
  useMeta({
    title: `Versions${mission.data ? `, ${mission.data.title}` : ""}`,
  });
  if (!mission.data)
    return <Loading error={mission.error} retry={mission.reload} />;
  const setup = mission.data;
  const versions = [...setup.versions].reverse();
  const current =
    versions.find((item) => item.number === setup.approved_version) ??
    // the first choice of the newest plan
    versions.find((item) => item.generation === setup.versions[0]?.generation);
  const can = editable(setup.state);
  const late = back && back.deadline <= new Date().toISOString().slice(0, 10);
  return (
    <section className="setups-page">
      <SetupHead
        id={setup.id}
        name={setup.title}
        title="Versions"
        text="Every plan is kept. Compare any two, or go back to an earlier one."
      />
      {!versions.length || !current ? (
        <EmptyState
          title="No versions yet"
          description="The first one appears when you make a plan."
          action={
            <Link className="action" to={path}>
              Go to the setup
            </Link>
          }
        />
      ) : (
        <div className="setup-layout">
          <ol className="cord-list version-cord">
            {versions.map((version) => {
              const now = version.number === current.number;
              return (
                <li key={version.number} data-now={now || undefined}>
                  <div>
                    <strong>
                      Version {version.number}
                      {now &&
                        (setup.approved_version ? ", approved" : ", current")}
                    </strong>
                    <time dateTime={version.created_at}>
                      {moment(version.created_at)}
                    </time>
                    <p>
                      {version.bundle
                        ? `${price(version.bundle.cost)} of ${price(version.budget)}, ${plural(version.bundle.selections.length, "item")}`
                        : "No plan met every condition"}
                      {note(version.reason) && `. ${note(version.reason)}`}
                    </p>
                    <div className="flex flex-wrap gap-x-4">
                      {!now && (
                        <button
                          type="button"
                          className="text-link"
                          aria-pressed={other === version.number}
                          onClick={() => setOther(version.number)}
                        >
                          Compare
                          <span className="sr-only">
                            {" "}
                            version {version.number} with version{" "}
                            {current.number}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="text-link"
                        aria-expanded={why === version.number}
                        onClick={() =>
                          setWhy(
                            why === version.number ? undefined : version.number,
                          )
                        }
                      >
                        Why this plan
                        <span className="sr-only">
                          , version {version.number}
                        </span>
                      </button>
                      {can && !now && (
                        <button
                          type="button"
                          className="text-link"
                          onClick={() => setBack(version)}
                        >
                          Go back to this
                          <span className="sr-only">
                            , version {version.number}
                          </span>
                        </button>
                      )}
                    </div>
                    {why === version.number && (
                      <div className="panel mt-3">
                        <Why path={path} version={version.number} />
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          <div className="grid content-start gap-6">
            {other ? (
              <Compare path={path} before={other} after={current.number} />
            ) : (
              versions.length > 1 && (
                <p className="note">
                  Press Compare on an earlier version to see what changed.
                </p>
              )
            )}
            <LookBack path={path} mission={setup} />
          </div>
        </div>
      )}
      {!versions.length && <LookBack path={path} mission={setup} />}
      <ConfirmDialog
        open={Boolean(back)}
        title={`Go back to version ${back?.number}?`}
        description="The items and budget of that version come back as a new draft. Prices may have moved, so make the plan again before you approve it. Nothing is deleted."
        confirmLabel="Go back"
        busy={busy}
        onCancel={() => setBack(undefined)}
        onConfirm={() =>
          void run(async () => {
            const field =
              document.querySelector<HTMLInputElement>("#new-deadline");
            await api<Mission>(`${path}/history/restore`, "POST", {
              version: back!.number,
              deadline: field?.value || null,
            });
            go(path);
          })
        }
      >
        {late && (
          <Field
            id="new-deadline"
            label="Its delivery date has passed. Choose a new one"
            type="date"
            required
          />
        )}
        <Feedback error={error} />
      </ConfirmDialog>
    </section>
  );
}
