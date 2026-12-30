import { useState, type FormEvent } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api, errorMessage, type Address } from "./api";
import { addressText } from "./AddressForm";
import { singular } from "./BuildPage";
import {
  categoryName,
  day,
  plural,
  price,
  specValue,
  useRemote,
  type Order,
} from "./commerce";
import { CordSteps, CordTimeline } from "./cord";
import { ConfirmDialog, EmptyState, Feedback, Field, useAction } from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import {
  needsOf,
  NeedsEditor,
  pickSet,
  slotsOf,
  type Mine,
  type Need,
} from "./NeedsEditor";
import { Sheet } from "./overlay";
import { Loading } from "./products";
import {
  Checks,
  editable,
  eventWord,
  finished,
  itemStatus,
  note,
  priorities,
  searchWord,
  SetupTabs,
  stageOf,
  stages,
  StateBadge,
  stateWord,
  Thumb,
  usePictures,
  wish,
  type Domain,
  type Mission,
  type MissionHeader,
  type Room,
  type Selection,
  type Version,
} from "./setups";
import { useShopper } from "./shopper";

type Saved = {
  id: string;
  name: string;
  domain: Domain;
  requirements: Room;
};
const tomorrow = () =>
  new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

function SetupForm({
  mission,
  start,
  busy,
  submit,
}: {
  mission?: Mission;
  /** A saved room or PC to begin from. */
  start?: Saved;
  busy: boolean;
  submit: (data: object, photo: File | null) => void;
}) {
  const saved = useRemote<Saved[]>("/compatibility/configurations");
  const owned = useRemote<Mine[]>("/compatibility/owned");
  const wanted = mission?.requirements;
  const [domain, setDomain] = useState<Domain>(
    mission?.domain ?? start?.domain ?? "home",
  );
  const [base, setBase] = useState(wanted?.configuration_id ?? start?.id ?? "");
  const [needs, setNeeds] = useState<Need[]>(() =>
    needsOf(wanted?.slots ?? []),
  );
  const [room, setRoom] = useState<Room>({
    width_cm: wanted?.room?.width_cm,
    depth_cm: wanted?.room?.depth_cm,
    height_cm: wanted?.room?.height_cm,
  });
  const [step, setStep] = useState(mission ? 1 : 0);
  const pictures = usePictures(needs.map((need) => need.product_id));
  const origin = saved.data?.find((item) => item.id === base);
  const seen = [
    ...new Set(mission?.reference?.detections.map((item) => item.category)),
  ];
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 0) {
      setStep(1);
      return;
    }
    const fields = new FormData(event.currentTarget);
    const size = { ...origin?.requirements, ...pickSet(room) };
    const photo = fields.get("image");
    submit(
      {
        title: fields.get("title"),
        intent: fields.get("intent"),
        domain,
        budget: String(fields.get("budget")).replace(/[^\d.]/g, ""),
        deadline: fields.get("deadline"),
        requirements: {
          ...wanted,
          reuse_owned: fields.has("reuse"),
          max_vendors: Number(fields.get("vendors")) || 8,
          priority: fields.get("priority"),
          configuration_id: base || null,
          room:
            domain === "home" && (!base || Object.keys(pickSet(room)).length)
              ? { ...wanted?.room, ...room }
              : null,
          slots: slotsOf(needs, domain, size, owned.data ?? []),
        },
      },
      photo instanceof File && photo.size ? photo : null,
    );
  }
  const goal = (
    <>
      <Field
        label="Name"
        name="title"
        required
        maxLength={160}
        placeholder="Reading corner"
        defaultValue={mission?.title}
      />
      <label className="field">
        What do you want to end up with?
        <textarea
          name="intent"
          required
          minLength={5}
          maxLength={3000}
          rows={3}
          defaultValue={mission?.intent}
          placeholder="A quiet desk for photo editing, with room for the shelf I have"
        />
      </label>
      <div className="grid w-full gap-4 sm:grid-cols-2">
        <Field
          label="Budget (₹)"
          name="budget"
          required
          inputMode="numeric"
          pattern="[0-9][0-9,]*(\.[0-9]{1,2})?"
          title="Numbers only, for example 80,000"
          defaultValue={mission ? mission.budget.replace(/\.00$/, "") : ""}
        />
        <Field
          label="Everything delivered by"
          name="deadline"
          required
          type="date"
          min={tomorrow()}
          defaultValue={mission?.deadline}
        />
      </div>
      <Field
        label="A photo of the look you want (optional)"
        name="image"
        type="file"
        accept="image/jpeg,image/png,image/webp"
      />
    </>
  );
  return (
    <form className="panel setup-form" onSubmit={send}>
      {!mission && (
        <CordSteps
          label="Starting a setup"
          steps={["The goal", "The items"]}
          current={step}
        />
      )}
      <fieldset className="grid w-full gap-5" disabled={busy}>
        <div className="grid gap-4" hidden={!mission && step === 1}>
          {!mission && (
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
                    }}
                  />
                  {name}
                </label>
              ))}
            </fieldset>
          )}
          {goal}
        </div>
        <div className="grid gap-5" hidden={step === 0}>
          <div>
            <h2>What does it need?</h2>
            <p className="text-soft">
              {mission
                ? "Changing this makes a new draft. Earlier plans stay under Versions."
                : domain === "home"
                  ? "Add the furniture, then drag each piece to where it should stand."
                  : "Add the parts you want to buy, or start with a complete PC."}
            </p>
          </div>
          {(saved.data?.some((item) => item.domain === domain) || base) && (
            <label className="field">
              Start from {domain === "home" ? "a saved room" : "a saved PC"}
              <select
                value={base}
                onChange={(event) => setBase(event.target.value)}
              >
                <option value="">Start fresh</option>
                {saved.data
                  ?.filter((item) => item.domain === domain)
                  .map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
              </select>
            </label>
          )}
          <NeedsEditor
            domain={domain}
            needs={needs}
            change={setNeeds}
            room={room}
            setRoom={setRoom}
            savedRoom={origin?.requirements}
            mine={owned.data ?? []}
            seen={seen}
            locked={pictures}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="field">
              When there is a choice, prefer
              <select
                name="priority"
                defaultValue={wanted?.priority ?? "price"}
              >
                {Object.entries(priorities).map(([key, title]) => (
                  <option key={key} value={key}>
                    {title}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Buy from at most
              <select name="vendors" defaultValue={wanted?.max_vendors ?? 8}>
                {[1, 2, 3, 4, 5, 6, 7, 8].map((count) => (
                  <option key={count} value={count}>
                    {plural(count, "seller")}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="switch">
            <input
              type="checkbox"
              name="reuse"
              defaultChecked={wanted?.reuse_owned ?? true}
            />
            Use things I already own when they fit
          </label>
        </div>
        <Feedback error={saved.error || owned.error || ""} />
        <div className="flex flex-wrap gap-3">
          {!mission && step === 1 && (
            <button
              type="button"
              className="secondary"
              onClick={() => setStep(0)}
            >
              Back
            </button>
          )}
          <button className="action" disabled={busy}>
            {mission ? "Save changes" : step ? "Save setup" : "Next: the items"}
          </button>
        </div>
      </fieldset>
    </form>
  );
}

export function MissionListPage() {
  useMeta({ title: "My setups" });
  const setups = useRemote<MissionHeader[]>("/missions");
  return (
    <section className="setups-page">
      <header className="lead">
        <h1 className="nx-page-title">My setups</h1>
        <p>
          One place for a longer project: its budget, its date, and every
          version of the plan.
        </p>
      </header>
      <div className="flex flex-wrap gap-3">
        <Link className="action" to="/missions/new">
          Start a setup
        </Link>
        <Link className="secondary" to="/build">
          Try a quick build first
        </Link>
      </div>
      {!setups.data ? (
        <Loading error={setups.error} retry={setups.reload} />
      ) : setups.data.length ? (
        <ul className="setup-list">
          {setups.data.map((setup) => (
            <li key={setup.id} data-state={setup.state}>
              <StateBadge state={setup.state} />
              <h2>
                <Link to={`/missions/${setup.id}`}>{setup.title}</Link>
              </h2>
              <p>{setup.intent}</p>
              <dl>
                <div>
                  <dt>Budget</dt>
                  <dd>{price(setup.budget)}</dd>
                </div>
                <div>
                  <dt>Delivered by</dt>
                  <dd>{day(setup.deadline)}</dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          title="No setups yet"
          description="Say what you want to end up with, what you can spend, and when you need it."
          action={
            <Link className="action" to="/missions/new">
              Start a setup
            </Link>
          }
        />
      )}
      <p className="text-soft">
        Looking for something you saved from a quick build? It is under{" "}
        <Link className="text-link" to="/saved">
          Saved
        </Link>
        .
      </p>
    </section>
  );
}

const savePhoto = (id: string, photo: File) => {
  const body = new FormData();
  body.set("image", photo);
  return api<Mission>(`/missions/${id}/reference`, "PUT", body);
};

export function NewMissionPage() {
  useMeta({ title: "Start a setup" });
  const go = useNavigate();
  const [params] = useSearchParams();
  const from = params.get("from");
  const start = useRemote<Saved[]>(
    from ? "/compatibility/configurations" : null,
  );
  const { busy, error, run } = useAction();
  const save = (data: object, photo: File | null) =>
    run(async () => {
      const made = await api<Mission>("/missions", "POST", data);
      let photoError: string | undefined;
      if (photo)
        await savePhoto(made.id, photo).catch((failure: unknown) => {
          photoError = errorMessage(failure);
        });
      go(`/missions/${made.id}`, { state: { photoError } });
    });
  return (
    <section className="setups-page narrow">
      <header className="setup-head">
        <p className="crumbs">
          <Link to="/missions">My setups</Link>
        </p>
        <h1 className="nx-page-title">Start a setup</h1>
      </header>
      <Feedback error={error} />
      {from && !start.data ? (
        <Loading error={start.error} retry={start.reload} />
      ) : (
        <SetupForm
          busy={busy}
          start={start.data?.find((item) => item.id === from)}
          submit={(data, photo) => void save(data, photo)}
        />
      )}
    </section>
  );
}

function Option({
  version,
  name,
  choosing,
  chosen,
  busy,
  approve,
  lock,
}: {
  version: Version;
  name: string;
  choosing: boolean;
  chosen: boolean;
  busy: boolean;
  approve: () => void;
  lock?: (item: Selection) => void;
}) {
  const { addMany } = useShopper();
  const bundle = version.bundle!;
  const pictures = usePictures(
    bundle.selections.map((item) => item.product_id),
  );
  const line = (item: Selection) =>
    bundle.lines.find((entry) => entry.listing_id === item.listing_id);
  return (
    <article className="option" data-chosen={chosen || undefined}>
      <header>
        <div>
          <h3>{name}</h3>
          <p className="option-price">{price(bundle.cost)}</p>
        </div>
        <ul>
          <li>
            {bundle.delivery_days
              ? `Arrives within ${plural(bundle.delivery_days, "day")}`
              : "Nothing to deliver"}
          </li>
          <li>{plural(bundle.vendor_count, "seller")}</li>
          {bundle.preference_matches > 0 && (
            <li>{plural(bundle.preference_matches, "wish", "wishes")} met</li>
          )}
        </ul>
      </header>
      <ul className="plan-list">
        {bundle.selections.map((item) => {
          const from = line(item);
          return (
            <li key={item.slot}>
              <Thumb
                product={pictures.get(item.product_id ?? "")}
                category={item.category}
              />
              <span className="min-w-0 flex-1">
                {from ? (
                  <Link className="text-link" to={`/shop/${from.slug}`}>
                    {item.name}
                  </Link>
                ) : (
                  <strong>{item.name}</strong>
                )}
                <small>
                  {singular(item.category)}
                  {from
                    ? `, from ${from.seller}`
                    : item.owned_product_id && ", yours already"}
                  {from && from.quantity > 1 && `, ${from.quantity} of these`}
                </small>
              </span>
              {from && <span className="nx-num">{price(from.subtotal)}</span>}
              {lock && (
                <button
                  type="button"
                  className="icon-button small"
                  aria-label={`Lock ${item.name}`}
                  title="Keep this one when the plan is made again"
                  disabled={busy}
                  onClick={() => lock(item)}
                >
                  <Icon name="lock" size={18} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      <Checks findings={bundle.compatibility.findings} />
      <div className="flex flex-wrap items-center gap-3">
        {choosing && (
          <button
            type="button"
            className="action"
            disabled={busy}
            onClick={approve}
          >
            Approve this plan
            <span className="sr-only">, {price(bundle.cost)}</span>
          </button>
        )}
        {bundle.lines.length > 0 && (
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={(event) => void addMany(bundle.lines, event.currentTarget)}
          >
            Put these in my cart
          </button>
        )}
      </div>
    </article>
  );
}

function Money({ mission }: { mission: Mission }) {
  const track = mission.budget_tracking;
  const total = Math.max(0.01, Number(track.authorized));
  const share = (value: string) => Math.min(100, (Number(value) / total) * 100);
  const spent = share(track.confirmed);
  const held = Math.min(100 - spent, share(track.reserved));
  const planned = Math.max(
    0,
    Math.min(100, share(track.estimated)) - spent - held,
  );
  const rows = [
    ["Budget", track.authorized],
    ["This plan", track.estimated],
    ["Paid (simulated)", track.confirmed],
    ...(Number(track.reserved) ? [["Payment pending", track.reserved]] : []),
    ...(Number(track.refunds) ? [["Refunded", track.refunds]] : []),
  ];
  return (
    <section className="panel">
      <h2>Money</h2>
      <div
        className="money-bar"
        role="img"
        aria-label={`${price(track.confirmed)} paid and ${price(track.estimated)} planned, of ${price(track.authorized)}`}
      >
        <span data-part="paid" style={{ width: `${spent}%` }} />
        <span data-part="held" style={{ width: `${held}%` }} />
        <span data-part="planned" style={{ width: `${planned}%` }} />
      </div>
      <dl className="spec-list w-full">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{price(value)}</dd>
          </div>
        ))}
        <div>
          <dt>Left to spend</dt>
          <dd>{price(track.remaining)}</dd>
        </div>
      </dl>
      {track.potential_violation && (
        <p className="problem" role="alert">
          This plan costs more than the budget.
        </p>
      )}
    </section>
  );
}

function Checkout({
  mission,
  busy,
  run,
}: {
  mission: Mission;
  busy: boolean;
  run: (work: () => Promise<Mission>, done: string) => void;
}) {
  const addresses = useRemote<Address[]>("/account/addresses");
  const [key, setKey] = useState(() => crypto.randomUUID());
  return (
    <form
      className="grid w-full gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        run(async () => {
          const result = await api<{ mission: Mission }>(
            `/missions/${mission.id}/purchase`,
            "POST",
            {
              version: mission.approved_version,
              address_id: fields.get("address"),
              simulation: fields.get("simulation"),
              idempotency_key: key,
            },
          );
          setKey(crypto.randomUUID());
          return result.mission;
        }, "");
      }}
    >
      {addresses.data && !addresses.data.length ? (
        <p>
          Add a delivery address first.{" "}
          <Link className="text-link" to="/account#addresses">
            Go to my addresses
          </Link>
        </p>
      ) : (
        <label className="field">
          Deliver to
          <select name="address" required>
            {addresses.data?.map((item) => (
              <option key={item.id} value={item.id}>
                {addressText(item)}
              </option>
            ))}
          </select>
        </label>
      )}
      <fieldset className="choice">
        <legend>Payment simulation</legend>
        <label>
          <input
            type="radio"
            name="simulation"
            value="success"
            defaultChecked
          />
          <span>
            Payment succeeds
            <small>No card is asked for and no money moves.</small>
          </span>
        </label>
        <label>
          <input type="radio" name="simulation" value="failure" />
          <span>
            Payment is declined
            <small>Shows what happens when a bank says no.</small>
          </span>
        </label>
      </fieldset>
      <button
        className="action justify-self-start"
        disabled={busy || !addresses.data?.length}
      >
        Place simulated order
      </button>
    </form>
  );
}

function Orders({ orders }: { orders: Order[] }) {
  if (!orders.length) return null;
  return (
    <section className="panel">
      <h2>Orders</h2>
      <ul className="order-list w-full">
        {orders.map((order) => (
          <li key={order.id}>
            <Link to={`/orders/${order.id}`}>
              <span>
                {order.seller}
                <small>
                  {order.shipments
                    .map(
                      (item) =>
                        item.carrier &&
                        `${item.carrier}, ${item.tracking_number}`,
                    )
                    .filter(Boolean)
                    .join("; ") || plural(order.items.length, "item")}
                </small>
              </span>
              <strong className="capitalize">
                {order.status === "fulfilled" ? "delivered" : order.status}
              </strong>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Asked({ mission }: { mission: Mission }) {
  const { slots, room } = mission.requirements;
  const pictures = usePictures(slots.map((slot) => slot.product_id));
  const state = (index: number) =>
    mission.progress.find((item) => item.slot === index + 1);
  if (!slots.length)
    return <p className="text-soft">Nothing has been added yet.</p>;
  return (
    <>
      <ul className="asked">
        {slots.map((slot, index) => {
          const now = state(index);
          const must = Object.entries(slot.must_match ?? {});
          const like = Object.entries(slot.prefer ?? {});
          return (
            <li key={index}>
              <strong>{singular(slot.category)}</strong>
              {slot.product_id && (
                <small>
                  <Icon name="lock" size={14} /> Locked to{" "}
                  {pictures.get(slot.product_id)?.name ?? "one product"}
                </small>
              )}
              {must.length > 0 && (
                <small>
                  Must have{" "}
                  {must.map(([key, value]) => wish(key, value)).join(", ")}
                </small>
              )}
              {like.length > 0 && (
                <small>
                  Would like{" "}
                  {like.map(([key, value]) => wish(key, value)).join(", ")}
                </small>
              )}
              {now?.status && now.status !== "pending" && (
                <small>{itemStatus[now.status] ?? now.status}</small>
              )}
            </li>
          );
        })}
      </ul>
      {room?.width_cm && (
        <p className="text-soft">
          Room {specValue("width_cm", String(room.width_cm))} by{" "}
          {specValue("depth_cm", String(room.depth_cm))}
        </p>
      )}
    </>
  );
}

/** Steps worth telling. Bookkeeping stays in the full record. */
const quiet = ["StateChanged", "BudgetReserved", "RequirementFulfilled"];
function Story({ mission }: { mission: Mission }) {
  const [all, setAll] = useState(false);
  const told = mission.events.filter((event) => !quiet.includes(event.kind));
  const plans = told.filter(
    (event, index) =>
      event.kind !== "BundleGenerated" ||
      told[index + 1]?.details.generation !== event.details.generation,
  );
  const shown = all ? plans : plans.slice(-6);
  return (
    <section className="panel">
      <h2>What happened</h2>
      {shown.length < plans.length && (
        <button
          type="button"
          className="text-link"
          onClick={() => setAll(true)}
        >
          Show {plans.length - shown.length} earlier
        </button>
      )}
      <CordTimeline
        entries={shown.map((event) => ({
          key: event.id,
          title: eventWord(event.kind),
          at: event.created_at,
          text:
            event.kind === "BundleGenerated"
              ? note(String(event.details.reason ?? ""))
              : event.details.amount !== undefined
                ? price(String(event.details.amount))
                : event.kind === "BundleApproved"
                  ? price(String(event.details.cost))
                  : undefined,
        }))}
      />
    </section>
  );
}

export function MissionDetailPage() {
  const { missionId } = useParams();
  const location = useLocation();
  const remote = useRemote<Mission>(`/missions/${missionId}`);
  const [newer, setNewer] = useState<Mission>();
  const [editing, setEditing] = useState(false);
  const [closing, setClosing] = useState(false);
  const { busy, error, message, run } = useAction();
  const mission = newer?.id === missionId ? newer : remote.data;
  useMeta({ title: mission?.title ?? "My setup" });
  if (!mission) return <Loading error={remote.error} retry={remote.reload} />;
  const base = `/missions/${mission.id}`;
  const open = editable(mission.state);
  const act = (work: () => Promise<Mission>, done: string) =>
    run(async () => setNewer(await work()), done);
  const change = (path: string, data: object, done: string, method = "POST") =>
    void act(() => api<Mission>(`${base}${path}`, method, data), done);
  const latest = mission.versions[0]?.generation;
  const options = mission.versions
    .filter((version) => version.generation === latest)
    .sort((a, b) => a.number - b.number);
  const plans = options.filter((version) => version.bundle);
  const current = plans[0]?.revision === mission.revision;
  const approved = mission.versions.find(
    (version) => version.number === mission.approved_version,
  );
  const failed = !plans.length ? options[0] : undefined;
  const noOrders = mission.orders.every(
    (order) => order.status === "cancelled",
  );
  const photoError = location.state?.photoError as string | undefined;
  return (
    <section className="setups-page">
      <header className="setup-head">
        <p className="crumbs">
          <Link to="/missions">My setups</Link>
        </p>
        <h1 className="nx-page-title">{mission.title}</h1>
        <p className="lead">{mission.intent}</p>
        <p className="setup-facts" role="status">
          <StateBadge state={mission.state} />
          <span>{price(mission.budget)} budget</span>
          <span>Delivered by {day(mission.deadline)}</span>
        </p>
        <SetupTabs id={mission.id} />
      </header>
      {mission.state !== "CANCELLED" && (
        <CordSteps
          label="Progress"
          steps={stages}
          current={stageOf(mission.state)}
        />
      )}
      <Feedback
        error={
          error || (photoError ? `The photo was not saved. ${photoError}` : "")
        }
        message={message}
      />
      <div className="setup-layout">
        <div className="grid content-start gap-6">
          <section className="panel" aria-live="polite">
            {open && mission.missing_requirements.length > 0 ? (
              <>
                <h2>A few details are missing</h2>
                <ul className="list-disc pl-5">
                  {mission.missing_requirements.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="action"
                  onClick={() => setEditing(true)}
                >
                  Add them
                </button>
              </>
            ) : mission.state === "APPROVED" ? (
              <>
                <h2>Order the approved plan</h2>
                <Checkout
                  mission={mission}
                  busy={busy}
                  run={(work, done) => void act(work, done)}
                />
              </>
            ) : open ? (
              <>
                <h2>
                  {mission.state === "FAILED"
                    ? "The payment was declined"
                    : plans.length && current
                      ? "Choose a plan"
                      : "Make a plan"}
                </h2>
                <p>
                  {mission.state === "FAILED"
                    ? "Nothing was ordered and no money moved. Make the plan again to try once more with today's prices and stock."
                    : plans.length && current
                      ? "Approve one, or lock what you like and make the plan again. Nothing is ordered yet."
                      : "Nexora compares what sellers have in stock and keeps to your budget, your date and what has to fit."}
                </p>
                <form
                  className="flex w-full flex-wrap items-end gap-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const reason = new FormData(event.currentTarget).get(
                      "reason",
                    );
                    change("/plan", reason ? { reason } : {}, "");
                  }}
                >
                  {latest && (
                    <label className="field max-w-sm">
                      Note for this version (optional)
                      <input
                        name="reason"
                        maxLength={300}
                        placeholder="Cheaper desk"
                      />
                    </label>
                  )}
                  <button
                    className={
                      plans.length && current && mission.state !== "FAILED"
                        ? "secondary"
                        : "action"
                    }
                    disabled={busy}
                  >
                    {busy
                      ? "Working it out…"
                      : latest
                        ? "Make the plan again"
                        : "Make a plan"}
                  </button>
                </form>
              </>
            ) : mission.state === "FULFILLED" ? (
              <>
                <h2>Everything is in place</h2>
                <p>
                  Add the new pieces to{" "}
                  <Link className="text-link" to="/owned">
                    what you own
                  </Link>{" "}
                  and later checks will include them.
                </p>
              </>
            ) : mission.state === "CANCELLED" ? (
              <>
                <h2>This setup is closed</h2>
                <Link className="secondary" to="/missions/new">
                  Start another
                </Link>
              </>
            ) : (
              <>
                <h2>
                  {mission.state === "AT_RISK"
                    ? "Something changed"
                    : "On its way"}
                </h2>
                <p>
                  {mission.state === "AT_RISK"
                    ? "An order was cancelled or is late. See what can replace it."
                    : "This page updates as sellers send and deliver."}
                </p>
                <div className="flex flex-wrap gap-3">
                  {mission.state === "AT_RISK" && (
                    <Link className="action" to={`${base}/recovery`}>
                      See the fixes
                    </Link>
                  )}
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy}
                    onClick={() => change("/refresh", {}, "Up to date.")}
                  >
                    Check for news
                  </button>
                </div>
              </>
            )}
          </section>
          {failed && open && failed.revision === mission.revision && (
            <section className="panel">
              <h2>No plan met every condition</h2>
              <p className="text-soft">
                {searchWord(
                  failed.solver_status,
                  failed.result.complete_within_scope,
                )}
              </p>
              <ul className="list-disc pl-5">
                {[
                  ...failed.result.possible_relaxations,
                  ...failed.result.diagnostics.frequent_conflicts,
                  ...failed.result.diagnostics.missing_specifications,
                ]
                  .slice(0, 8)
                  .map((text) => (
                    <li key={text}>{text}</li>
                  ))}
              </ul>
              <button
                type="button"
                className="secondary"
                onClick={() => setEditing(true)}
              >
                Change what I need
              </button>
            </section>
          )}
          {approved?.bundle ? (
            <Option
              version={approved}
              name="Approved plan"
              choosing={false}
              chosen
              busy={busy}
              approve={() => undefined}
            />
          ) : (
            current &&
            plans.map((version, index) => (
              <Option
                key={version.number}
                version={version}
                name={
                  plans.length > 1 ? `Plan ${"ABCDEFGH"[index]}` : "The plan"
                }
                choosing={mission.state === "AWAITING_APPROVAL"}
                chosen={false}
                busy={busy}
                approve={() =>
                  change("/approve", { version: version.number }, "Approved.")
                }
                lock={(item) =>
                  change(
                    "/lock",
                    {
                      slot: item.slot,
                      product_id: item.product_id,
                      listing_id: item.listing_id,
                      owned_product_id: item.owned_product_id,
                    },
                    `${item.name} is locked. Make the plan again to work around it.`,
                    "PUT",
                  )
                }
              />
            ))
          )}
          {plans.length > 0 && current && !approved && (
            <p className="text-soft">
              {searchWord(
                plans[0].solver_status,
                plans[0].result.complete_within_scope,
              )}
            </p>
          )}
          <Orders orders={mission.orders} />
        </div>
        <aside className="grid content-start gap-6">
          <Money mission={mission} />
          <section className="panel">
            <h2>What it needs</h2>
            <Asked mission={mission} />
            {open && (
              <button
                type="button"
                className="secondary"
                onClick={() => setEditing(true)}
              >
                Change
              </button>
            )}
          </section>
          {mission.reference && (
            <section className="panel">
              <h2>From your photo</h2>
              <p>
                <span
                  className="swatch"
                  aria-hidden="true"
                  style={{ background: mission.reference.colour }}
                />{" "}
                Main colour {mission.reference.colour}
              </p>
              {mission.reference.detections.length > 0 && (
                <p className="text-soft">
                  Seems to show{" "}
                  {[
                    ...new Set(
                      mission.reference.detections.map((item) =>
                        categoryName(item.category).toLowerCase(),
                      ),
                    ),
                  ].join(", ")}
                  .
                </p>
              )}
            </section>
          )}
          <Story mission={mission} />
          {!finished(mission.state) && (open || noOrders) && (
            <button
              type="button"
              className="text-link justify-self-start"
              onClick={() => setClosing(true)}
            >
              Close this setup
            </button>
          )}
        </aside>
      </div>
      <Sheet
        open={editing}
        side="wide"
        title="Change this setup"
        onClose={() => setEditing(false)}
      >
        <Feedback error={error} />
        <SetupForm
          key={mission.revision}
          mission={mission}
          busy={busy}
          submit={(data, photo) =>
            void act(async () => {
              const next = await api<Mission>(
                `${base}/requirements`,
                "PUT",
                data,
              );
              setNewer(next);
              return photo ? savePhoto(mission.id, photo) : next;
            }, "Saved. Make a plan when you are ready.").then(
              (done) => done && setEditing(false),
            )
          }
        />
      </Sheet>
      <ConfirmDialog
        open={closing}
        title={`Close “${mission.title}”?`}
        description={`It stays in your list as ${stateWord("CANCELLED").toLowerCase()}, with its versions, but it cannot be changed or ordered.`}
        confirmLabel="Close setup"
        tone="danger"
        busy={busy}
        onCancel={() => setClosing(false)}
        onConfirm={() =>
          void act(
            () => api<Mission>(`${base}/cancel`, "POST", {}),
            "Setup closed.",
          ).then(() => setClosing(false))
        }
      />
    </section>
  );
}
