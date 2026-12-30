import { useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { api } from "./api";
import { singular } from "./BuildPage";
import {
  categoryName,
  plural,
  price,
  specLabel,
  specValue,
  useRemote,
  type Category,
  type Product,
  small,
} from "./commerce";
import { FitBadge } from "./FitCheck";
import { PartPicker } from "./FitPage";
import {
  arrange,
  ExactPlace,
  FloorPlan,
  footprint,
  RoomSize,
  type Piece,
} from "./FloorPlan";
import { ConfirmDialog, EmptyState, Feedback, Field, useAction } from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { rulesOf, Wishes, wishesOf, type Mine, type Wish } from "./NeedsEditor";
import { Sheet } from "./overlay";
import { PartArt } from "./parts";
import { Loading } from "./products";
import {
  Checks,
  Thumb,
  ToolHead,
  usePictures,
  wish,
  type Domain,
  type Finding,
  type Placement,
  type Room,
} from "./setups";

const base = "/compatibility";
type Specs = Record<string, string>;
type Requirements = Room & {
  required_categories?: string[];
  must_match?: Record<string, Specs>;
  prefer?: Record<string, Specs>;
};
type Configuration = {
  id: string;
  name: string;
  domain: Domain;
  requirements: Requirements;
  items: { owned_product_id: string; placement: Placement }[];
};
type Status = "compatible" | "incompatible" | "unknown";
type Report = {
  status: Status;
  findings: Finding[];
  missing_information: string[];
  preferences: {
    item: string;
    attribute: string;
    preferred: string;
    matches: boolean;
  }[];
};
type Edge = {
  id: string;
  source_id: string;
  target_id: string;
  kind: string;
  explanation: string;
};
type Impact = {
  before_status: Status;
  after: Report;
  affected_relationships: Edge[];
  new_conflicts: Finding[];
  candidates: {
    product_id: string;
    name: string;
    slug: string;
    price: string;
    relationships: Edge[];
  }[];
  tested: number;
  unknown_count: number;
  truncated: boolean;
};
type Harmony = {
  score: number | null;
  evidence_coverage: number;
  components: {
    feature: string;
    score: number | null;
    evidence: unknown;
  }[];
};
type Graph = {
  root: string;
  nodes: { id: string; name: string; slug: string }[];
  edges: Edge[];
  truncated: boolean;
};

const pcFields: Specs = {
  storage_ports: "For example nvme:2, sata:4",
  required_connectors: "For example eps8:1, pcie8:2, or none:0",
  available_connectors: "For example eps8:1, pcie8:2",
};

function OwnedEditor({
  item,
  categories,
  done,
}: {
  item?: Mine;
  categories: Category[];
  done: () => void;
}) {
  const { busy, error, run } = useAction();
  const [category, setCategory] = useState(item?.category ?? "");
  const [product, setProduct] = useState<{ id: string; name: string } | null>(
    item?.product_id ? { id: item.product_id, name: item.name } : null,
  );
  const [byHand, setByHand] = useState(Boolean(item && !item.product_id));
  const [name, setName] = useState(item?.name ?? "");
  const [attributes, setAttributes] = useState<Specs>(item?.attributes ?? {});
  const kind = categories.find((entry) => entry.slug === category);
  const fields: Specs = {
    ...Object.fromEntries(Object.keys(attributes).map((key) => [key, "text"])),
    ...kind?.fields,
    ...kind?.optional_fields,
    ...(category === "processors" ? { model_name: "text" } : {}),
  };
  delete fields.requires_categories;
  const set = (picked: Product) => {
    setProduct(picked);
    setName(picked.name);
    setAttributes({
      ...picked.attributes,
      ...(picked.model_name ? { model_name: picked.model_name } : {}),
    });
  };
  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          await api(
            `${base}/owned${item ? `/${item.id}` : ""}`,
            item ? "PUT" : "POST",
            {
              name,
              category,
              product_id: product?.id ?? null,
              attributes: Object.fromEntries(
                Object.entries(attributes).filter(([, value]) => value.trim()),
              ),
            },
          );
          done();
        });
      }}
    >
      <label className="field">
        What is it?
        <select
          value={category}
          required
          onChange={(event) => {
            setCategory(event.target.value);
            setAttributes({});
            setProduct(null);
            setByHand(false);
          }}
        >
          <option value="">Choose a kind of item</option>
          {(
            [
              ["home", "Furniture"],
              ["pc", "PC parts"],
            ] as const
          ).map(([domain, title]) => (
            <optgroup key={domain} label={title}>
              {categories
                .filter((entry) => entry.domain === domain)
                .map((entry) => (
                  <option key={entry.slug} value={entry.slug}>
                    {singular(entry.slug)}
                  </option>
                ))}
            </optgroup>
          ))}
        </select>
      </label>
      {category && !product && !byHand && (
        <>
          <p className="text-soft">
            Is it sold here? Pick it and its details are filled in.
          </p>
          <PartPicker key={category} category={category} all pick={set} />
          <button
            type="button"
            className="secondary"
            onClick={() => setByHand(true)}
          >
            It is something else
          </button>
        </>
      )}
      {(product || byHand) && (
        <>
          {product && (
            <p className="lock-line">
              <Icon name="check" size={18} />
              <span>Details from the shop</span>
              <button
                type="button"
                className="text-link"
                onClick={() => setProduct(null)}
              >
                Choose another
              </button>
            </p>
          )}
          <Field
            label="What do you call it?"
            required
            maxLength={160}
            value={name}
            placeholder="Grandad's armchair"
            onChange={(event) => setName(event.target.value)}
          />
          <details open={byHand}>
            <summary>
              Sizes and details{byHand && ". Fill in what you know"}
            </summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {Object.entries(fields).map(([key, type]) => (
                <Field
                  key={key}
                  label={specLabel(key)}
                  type={type === "number" ? "number" : "text"}
                  step={type === "number" ? "any" : undefined}
                  min={type === "number" ? "0" : undefined}
                  maxLength={500}
                  value={attributes[key] ?? ""}
                  placeholder={pcFields[key]}
                  onChange={(event) =>
                    setAttributes((all) => ({
                      ...all,
                      [key]: event.target.value,
                    }))
                  }
                />
              ))}
            </div>
          </details>
          <button className="action justify-self-start" disabled={busy}>
            Save
          </button>
        </>
      )}
      <Feedback error={error} />
    </form>
  );
}

export function OwnedProductsPage() {
  useMeta({ title: "What I own" });
  const owned = useRemote<Mine[]>(`${base}/owned`, true);
  const categories = useRemote<Category[]>("/catalog/categories");
  const [edit, setEdit] = useState<Mine | "new">();
  const [gone, setGone] = useState<Mine>();
  const { busy, error, message, run } = useAction();
  const pictures = usePictures(
    owned.data?.map((item) => item.product_id) ?? [],
  );
  return (
    <section className="setups-page">
      <ToolHead
        title="What I own"
        text="Add the furniture and PC parts you already have. Fit checks and plans then work around them."
      />
      <Feedback error={error || categories.error || ""} message={message} />
      <button
        type="button"
        className="action"
        disabled={!categories.data}
        onClick={() => setEdit("new")}
      >
        Add something
      </button>
      {!owned.data ? (
        <Loading variant="grid" error={owned.error} retry={owned.reload} />
      ) : !owned.data.length ? (
        <EmptyState
          title="Nothing here yet"
          description="Start with your desk, your chair or your PC case."
        />
      ) : (
        <ul className="own-grid">
          {owned.data.map((item) => {
            const picture =
              item.photo_url ??
              pictures.get(item.product_id ?? "")?.images[0]?.url;
            const kind = categories.data?.find(
              (entry) => entry.slug === item.category,
            );
            const size = ["width_cm", "depth_cm", "height_cm"]
              .map((key) => item.attributes[key])
              .filter(Boolean);
            return (
              <li key={item.id}>
                <div className="own-photo">
                  {picture ? (
                    <img src={picture} alt={item.name} />
                  ) : (
                    <PartArt
                      category={item.category}
                      domain={kind?.domain ?? null}
                    />
                  )}
                  <label className="own-camera">
                    <Icon name="camera" size={18} />
                    {item.photo_url ? "Change photo" : "Add a photo"}
                    <span className="sr-only"> of {item.name}</span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      disabled={busy}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (!file) return;
                        const data = new FormData();
                        data.set("image", file);
                        void run(async () => {
                          await api(
                            `${base}/owned/${item.id}/photo`,
                            "PUT",
                            data,
                          );
                          owned.reload();
                        }, "Photo saved. Only you can see it.");
                      }}
                    />
                  </label>
                </div>
                <h2>{item.name}</h2>
                <p>
                  {singular(item.category)}
                  {size.length === 3 && `, ${size.join(" × ")} cm`}
                </p>
                <div className="list-tools">
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setEdit(item)}
                  >
                    Edit<span className="sr-only"> {item.name}</span>
                  </button>
                  {item.product_id && (
                    <Link
                      className="text-link"
                      to={`/dependency/${item.product_id}`}
                    >
                      What goes with it
                      <span className="sr-only">, {item.name}</span>
                    </Link>
                  )}
                  {item.photo_url && (
                    <button
                      type="button"
                      className="text-link"
                      disabled={busy}
                      onClick={() =>
                        void run(async () => {
                          await api(`${base}/owned/${item.id}/photo`, "DELETE");
                          owned.reload();
                        }, "Photo removed.")
                      }
                    >
                      Remove photo
                    </button>
                  )}
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setGone(item)}
                  >
                    Remove<span className="sr-only"> {item.name}</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Sheet
        open={Boolean(edit)}
        side="right"
        title={edit && edit !== "new" ? `Edit ${edit.name}` : "Add something"}
        onClose={() => setEdit(undefined)}
      >
        <OwnedEditor
          item={edit === "new" ? undefined : edit}
          categories={categories.data ?? []}
          done={() => {
            setEdit(undefined);
            owned.reload();
          }}
        />
      </Sheet>
      <ConfirmDialog
        open={Boolean(gone)}
        title={`Remove ${gone?.name}?`}
        description="It also leaves the rooms and PCs you saved it in."
        confirmLabel="Remove"
        tone="danger"
        busy={busy}
        onCancel={() => setGone(undefined)}
        onConfirm={() =>
          void run(async () => {
            await api(`${base}/owned/${gone!.id}`, "DELETE");
            owned.reload();
          }, `${gone!.name} removed.`).then(() => setGone(undefined))
        }
      />
    </section>
  );
}

const verdicts: Record<Domain, Record<Status, string>> = {
  home: {
    compatible: "Everything fits in the room.",
    incompatible: "Something does not fit.",
    unknown: "Not sure yet. Some sizes or places are missing.",
  },
  pc: {
    compatible: "These parts work together.",
    incompatible: "Some parts do not work together.",
    unknown: "Not sure yet. Some parts or details are missing.",
  },
};

function Answer({
  report,
  domain,
  items,
}: {
  report: Report;
  domain: Domain;
  items: Mine[];
}) {
  const bad = report.findings.filter((item) => item.status === "incompatible");
  return (
    <div className="grid w-full gap-3">
      <p className="flex flex-wrap items-center gap-3 text-lg" role="status">
        <FitBadge status={report.status} /> {verdicts[domain][report.status]}
      </p>
      {bad.length > 0 && (
        <ul className="risk-list">
          {bad.map((item, index) => (
            <li key={index}>
              <Icon name="alert" size={20} />
              <span>{item.explanation}</span>
            </li>
          ))}
        </ul>
      )}
      {report.missing_information.length > 0 && (
        <div>
          <h3>Still needed</h3>
          <ul className="list-disc pl-5">
            {report.missing_information.map((item) => {
              const [owner, key] = item.split(/: (?=[^:]+$)/);
              return (
                <li key={item}>
                  {key
                    ? `${owner}: ${specLabel(key).toLowerCase()}`
                    : specLabel(owner)}
                </li>
              );
            })}
          </ul>
        </div>
      )}
      {report.preferences.length > 0 && (
        <ul className="tick-list">
          {report.preferences.map((item) => (
            <li
              key={`${item.item}:${item.attribute}`}
              data-ok={item.matches || undefined}
            >
              <Icon name={item.matches ? "check" : "close"} size={18} />
              <span>
                {items.find((entry) => entry.id === item.item)?.name ?? "Item"}
                {item.matches ? " has " : " does not have "}
                {wish(item.attribute, item.preferred)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <Checks findings={report.findings} />
    </div>
  );
}

type Change = "remove" | "replace" | "change";
function WhatIf({
  config,
  members,
}: {
  config: Configuration;
  members: Mine[];
}) {
  const [id, setId] = useState(members[0]?.id ?? "");
  const [mode, setMode] = useState<Change>("replace");
  const [other, setOther] = useState<Product>();
  const [result, setResult] = useState<Impact>();
  const { busy, error, run } = useAction();
  const item = members.find((entry) => entry.id === id);
  const reset = () => {
    setOther(undefined);
    setResult(undefined);
  };
  if (!item) return null;
  const ask = (more: object) => {
    setResult(undefined);
    void run(async () =>
      setResult(
        await api<Impact>(
          `${base}/configurations/${config.id}/impact`,
          "POST",
          {
            owned_product_id: id,
            ...more,
          },
        ),
      ),
    );
  };
  return (
    <section className="panel">
      <h2>What if I change something?</h2>
      <div className="setup-layout even w-full">
        <form
          className="grid content-start gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            ask(
              mode === "replace"
                ? { replacement_product_id: other?.id }
                : mode === "change"
                  ? {
                      attributes: {
                        [String(data.get("attribute"))]: String(
                          data.get("value"),
                        ),
                      },
                    }
                  : {},
            );
          }}
        >
          <label className="field">
            The item
            <select
              value={id}
              onChange={(event) => {
                setId(event.target.value);
                reset();
              }}
            >
              {members.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <fieldset className="segments">
            <legend>What would you do?</legend>
            {(
              [
                ["replace", "Swap it"],
                ["remove", "Take it out"],
                ["change", "Change a detail"],
              ] as const
            ).map(([value, name]) => (
              <label key={value}>
                <input
                  type="radio"
                  name="change"
                  checked={mode === value}
                  onChange={() => {
                    setMode(value);
                    reset();
                  }}
                />
                {name}
              </label>
            ))}
          </fieldset>
          {mode === "replace" &&
            (other ? (
              <p className="fit-part">
                <Thumb product={other} category={other.category} />
                <strong className="min-w-0 flex-1">{other.name}</strong>
                <button type="button" className="text-link" onClick={reset}>
                  Choose another
                </button>
              </p>
            ) : (
              <PartPicker
                key={item.category}
                category={item.category}
                pick={setOther}
              />
            ))}
          {mode === "change" && (
            <div className="grid grid-cols-2 gap-3" key={id}>
              <label className="field">
                Detail
                <select name="attribute" required>
                  {Object.entries(item.attributes).map(([key, value]) => (
                    <option key={key} value={key}>
                      {specLabel(key)}, now {specValue(key, value)}
                    </option>
                  ))}
                </select>
              </label>
              <Field label="New value" name="value" required maxLength={500} />
            </div>
          )}
          <button
            className="action justify-self-start"
            disabled={busy || (mode === "replace" && !other)}
          >
            {busy ? "Checking…" : "Show me"}
          </button>
          <Feedback error={error} />
        </form>
        <div className="grid content-start gap-4" aria-live="polite">
          {!result ? (
            <p className="text-soft">
              Nothing is changed. You only see what would happen.
            </p>
          ) : (
            <>
              <p className="flex flex-wrap items-center gap-2">
                <span className="sr-only">Now: </span>
                <FitBadge status={result.before_status} />
                <Icon name="right" size={18} />
                <span className="sr-only">Afterwards: </span>
                <FitBadge status={result.after.status} />
              </p>
              {result.new_conflicts.length > 0 && (
                <ul className="risk-list">
                  {result.new_conflicts.map((finding, index) => (
                    <li key={index}>
                      <Icon name="alert" size={20} />
                      <span>{finding.explanation}</span>
                    </li>
                  ))}
                </ul>
              )}
              {result.affected_relationships.map((edge) => (
                <p key={edge.id} className="text-soft">
                  {edge.explanation}
                </p>
              ))}
              <Checks
                title="After the change"
                findings={result.after.findings}
              />
              {result.candidates.length > 0 && (
                <h3>In stock and sure to work here</h3>
              )}
              <ul className="plan-list">
                {result.candidates.slice(0, 6).map((entry) => (
                  <li key={entry.product_id}>
                    <span className="min-w-0 flex-1">
                      <Link className="text-link" to={`/shop/${entry.slug}`}>
                        {entry.name}
                      </Link>
                      {entry.relationships.map((edge) => (
                        <small key={edge.id}>{edge.explanation}</small>
                      ))}
                    </span>
                    <span className="nx-num">{price(entry.price)}</span>
                  </li>
                ))}
              </ul>
              <p className="text-sm text-soft">
                Checked {plural(result.tested, "product")} in stock.{" "}
                {result.unknown_count > 0 &&
                  `${result.unknown_count} could not be judged because a detail is not published. `}
                {result.truncated && "There may be more."}
              </p>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function Planner({
  config,
  domain,
  mine,
  saved,
  removed,
}: {
  config?: Configuration;
  domain: Domain;
  mine: Mine[];
  saved: (config: Configuration) => void;
  removed: () => void;
}) {
  const { busy, error, message, run } = useAction();
  const [name, setName] = useState(config?.name ?? "");
  const [room, setRoom] = useState<Room>({
    width_cm: config?.requirements.width_cm,
    depth_cm: config?.requirements.depth_cm,
    height_cm: config?.requirements.height_cm,
  });
  const [placed, setPlaced] = useState<Record<string, Placement>>(
    Object.fromEntries(
      config?.items.map((item) => [item.owned_product_id, item.placement]) ??
        [],
    ),
  );
  const [wanted, setWanted] = useState<Record<string, Wish[]>>(() => {
    const rules = config?.requirements;
    return Object.fromEntries(
      [
        ...new Set([
          ...(rules?.required_categories ?? []),
          ...Object.keys(rules?.must_match ?? {}),
          ...Object.keys(rules?.prefer ?? {}),
        ]),
      ].map((kind) => [
        kind,
        wishesOf(rules?.must_match?.[kind], rules?.prefer?.[kind]),
      ]),
    );
  });
  const [required, setRequired] = useState<string[]>(
    config?.requirements.required_categories ?? [],
  );
  const [selected, setSelected] = useState<string>();
  const [report, setReport] = useState<Report>();
  const [deleting, setDeleting] = useState(false);
  const pictures = usePictures(mine.map((item) => item.product_id));
  const chosen = mine.filter((item) => placed[item.id]);
  const pieces: Piece[] =
    domain === "home"
      ? arrange(
          chosen.map((item) => ({
            key: item.id,
            name: item.name,
            category: item.category,
            placement: placed[item.id],
            ...footprint(item.category, item.attributes),
          })),
          room,
        )
      : [];
  const placeOf = (id: string) =>
    pieces.find((piece) => piece.key === id)?.placement ?? placed[id];
  function move(id: string, placement: Placement) {
    setReport(undefined);
    setPlaced(
      Object.fromEntries(
        chosen.map((item) => [
          item.id,
          item.id === id ? placement : placeOf(item.id),
        ]),
      ),
    );
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const rules = Object.entries(wanted).map(
      ([kind, wishes]) => [kind, rulesOf(wishes)] as const,
    );
    const some = (key: "must_match" | "prefer") =>
      Object.fromEntries(
        rules
          .filter(([, rule]) => Object.keys(rule[key]).length)
          .map(([kind, rule]) => [kind, rule[key]]),
      );
    void run(async () => {
      const result = await api<Configuration>(
        `${base}/configurations${config ? `/${config.id}` : ""}`,
        config ? "PUT" : "POST",
        {
          name,
          domain,
          requirements:
            domain === "home"
              ? {
                  ...room,
                  required_categories: required,
                  must_match: some("must_match"),
                  prefer: some("prefer"),
                }
              : {},
          items: chosen.map((item) => ({
            owned_product_id: item.id,
            placement: placeOf(item.id) ?? {},
          })),
        },
      );
      setReport(
        await api<Report>(`${base}/configurations/${result.id}/report`),
      );
      saved(result);
    }, "Saved.");
  }
  const what = domain === "home" ? "room" : "PC";
  const kinds = useRemote<Category[]>("/catalog/categories");
  return (
    <>
      <form className="setup-layout even" onSubmit={submit}>
        <div className="panel">
          <Field
            label={`Name of the ${what}`}
            required
            maxLength={120}
            value={name}
            placeholder={domain === "home" ? "Bedroom" : "My gaming PC"}
            onChange={(event) => setName(event.target.value)}
          />
          {domain === "home" && (
            <RoomSize
              room={room}
              change={(next) => {
                setRoom(next);
                setReport(undefined);
              }}
            />
          )}
          <fieldset className="grid w-full gap-1">
            <legend className="mb-2 font-semibold">
              {domain === "home" ? "What stands in it" : "What is in it"}
            </legend>
            {!mine.length && (
              <p>
                {domain === "home"
                  ? "Add your furniture first, then place it here."
                  : "Add your PC parts first, then put them together here."}
              </p>
            )}
            {mine.map((item) => (
              <div key={item.id} className="own-pick">
                <label className="tick-line">
                  <input
                    type="checkbox"
                    checked={Boolean(placed[item.id])}
                    onChange={(event) => {
                      setReport(undefined);
                      const next = { ...placed };
                      if (event.target.checked) {
                        next[item.id] = {};
                        setSelected(item.id);
                      } else delete next[item.id];
                      setPlaced(next);
                    }}
                  />
                  <Thumb
                    product={pictures.get(item.product_id ?? "")}
                    category={item.category}
                  />
                  <span>
                    {item.name}
                    <small>{singular(item.category)}</small>
                  </span>
                </label>
                {domain === "home" && placed[item.id] && (
                  <ExactPlace
                    name={item.name}
                    placement={placeOf(item.id)}
                    change={(placement) => move(item.id, placement)}
                  />
                )}
              </div>
            ))}
            <Link className="text-link mt-2 justify-self-start" to="/owned">
              Add to what I own
            </Link>
          </fieldset>
          {domain === "home" && kinds.data && (
            <details className="w-full">
              <summary>What the room must have</summary>
              <div className="mt-3 grid gap-4">
                {kinds.data
                  .filter((kind) => kind.domain === "home")
                  .map((kind) => (
                    <div key={kind.slug}>
                      <label className="tick-line">
                        <input
                          type="checkbox"
                          checked={required.includes(kind.slug)}
                          onChange={(event) =>
                            setRequired(
                              event.target.checked
                                ? [...required, kind.slug]
                                : required.filter(
                                    (entry) => entry !== kind.slug,
                                  ),
                            )
                          }
                        />
                        {singular(kind.slug)}
                      </label>
                      {(required.includes(kind.slug) ||
                        wanted[kind.slug]?.length > 0) && (
                        <Wishes
                          category={kind.slug}
                          wishes={wanted[kind.slug] ?? []}
                          change={(wishes) =>
                            setWanted({ ...wanted, [kind.slug]: wishes })
                          }
                        />
                      )}
                    </div>
                  ))}
              </div>
            </details>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button className="action" disabled={busy}>
              {busy ? "Checking…" : "Save and check"}
            </button>
            {config && (
              <button
                type="button"
                className="text-link"
                onClick={() => setDeleting(true)}
              >
                Delete this {what}
              </button>
            )}
          </div>
          <Feedback error={error} message={message} />
        </div>
        <div className="grid content-start gap-6">
          {domain === "home" && (
            <section className="panel">
              <h2>Floor plan</h2>
              <FloorPlan
                room={room}
                pieces={pieces}
                move={move}
                selected={selected}
                select={setSelected}
              />
            </section>
          )}
          <section className="panel">
            <h2>{domain === "home" ? "Does it all fit?" : "Will it work?"}</h2>
            {report ? (
              <Answer report={report} domain={domain} items={mine} />
            ) : (
              <p className="text-soft">
                Press Save and check. Every pair is compared, and anything that
                is not published is shown as not confirmed.
              </p>
            )}
            {config && domain === "home" && (
              <Link
                className="secondary"
                to={`/missions/new?from=${config.id}`}
              >
                Buy something for this room
              </Link>
            )}
            {config && domain === "pc" && (
              <Link
                className="secondary"
                to={`/missions/new?from=${config.id}`}
              >
                Upgrade this PC
              </Link>
            )}
          </section>
        </div>
      </form>
      {config && report && config.items.length > 0 && (
        <WhatIf
          config={config}
          members={mine.filter((item) =>
            config.items.some((entry) => entry.owned_product_id === item.id),
          )}
        />
      )}
      <ConfirmDialog
        open={deleting}
        title={`Delete “${config?.name}”?`}
        description="The items stay under What I own. Setups that started from it keep their plans."
        confirmLabel="Delete"
        tone="danger"
        busy={busy}
        onCancel={() => setDeleting(false)}
        onConfirm={() =>
          void run(async () => {
            await api(`${base}/configurations/${config!.id}`, "DELETE");
            removed();
          }).then(() => setDeleting(false))
        }
      />
    </>
  );
}

export function ConfigurationPage({ domain }: { domain: Domain }) {
  const room = domain === "home";
  useMeta({ title: room ? "My rooms" : "My PCs" });
  const [params, setParams] = useSearchParams();
  const mine = useRemote<Mine[]>(`${base}/owned`);
  const categories = useRemote<Category[]>("/catalog/categories");
  const configs = useRemote<Configuration[]>(`${base}/configurations`, true);
  const [round, setRound] = useState(0);
  const id = params.get("id") ?? "";
  const saved = configs.data?.filter((item) => item.domain === domain) ?? [];
  const config = saved.find((item) => item.id === id);
  const open = (next?: string) => {
    setParams(next ? { id: next } : {}, { preventScrollReset: true });
    setRound((value) => value + 1);
  };
  const error = configs.error ?? mine.error ?? categories.error;
  return (
    <section className="setups-page">
      <ToolHead
        title={room ? "My rooms" : "My PCs"}
        text={
          room
            ? "Draw the room to size, stand your furniture in it, and see what still fits."
            : "Put your parts together and see if they work, before you buy an upgrade."
        }
      />
      {!mine.data || !categories.data || !configs.data ? (
        <Loading
          error={error}
          retry={() => {
            mine.reload();
            categories.reload();
            configs.reload();
          }}
        />
      ) : (
        <>
          {saved.length > 0 && (
            <div
              className="chips"
              role="group"
              aria-label={room ? "Saved rooms" : "Saved PCs"}
            >
              {saved.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={item.id === id}
                  onClick={() => open(item.id)}
                >
                  {item.name}
                </button>
              ))}
              <button
                type="button"
                aria-pressed={!config}
                onClick={() => open()}
              >
                <Icon name="plus" size={16} /> New {room ? "room" : "PC"}
              </button>
            </div>
          )}
          <Planner
            key={round}
            config={config}
            domain={domain}
            mine={mine.data.filter((item) =>
              categories.data?.some(
                (kind) => kind.slug === item.category && kind.domain === domain,
              ),
            )}
            saved={(next) => {
              // Keep the answer on screen: the same planner now has an id.
              setParams(
                { id: next.id },
                { replace: true, preventScrollReset: true },
              );
              configs.reload();
            }}
            removed={() => {
              open();
              configs.reload();
            }}
          />
        </>
      )}
    </section>
  );
}

const traits: Record<string, string> = {
  colour: "Colour",
  material: "Material",
  texture: "Texture",
  style: "Style",
  curated_complement: "Recommended together",
  visual_similarity: "Look alike in photos",
};
const judged = (score: number | null) =>
  score === null
    ? "Not known"
    : score >= 0.95
      ? "Same"
      : score >= 0.75
        ? "Goes well"
        : score >= 0.5
          ? "Fair"
          : "Different";

type Side = {
  source: "owned" | "shop";
  id: string;
  name: string;
  category: string;
  image?: string;
};
function Chooser({
  title,
  side,
  set,
  mine,
  kinds,
}: {
  title: string;
  side?: Side;
  set: (side?: Side) => void;
  mine: Mine[];
  kinds: Category[];
}) {
  const [category, setCategory] = useState("chairs");
  const pictures = usePictures(mine.map((item) => item.product_id));
  if (side)
    return (
      <section className="panel match-side">
        <h2>{title}</h2>
        <div className="own-photo">
          {side.image ? (
            <img src={small(side.image)} alt="" />
          ) : (
            <PartArt category={side.category} domain="home" />
          )}
        </div>
        <strong>{side.name}</strong>
        <button type="button" className="text-link" onClick={() => set()}>
          Choose another<span className="sr-only"> as {title}</span>
        </button>
      </section>
    );
  const own = mine.filter((item) => item.category === category);
  return (
    <section className="panel match-side">
      <h2>{title}</h2>
      <label className="field">
        Kind of furniture
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
        >
          {kinds.map((kind) => (
            <option key={kind.slug} value={kind.slug}>
              {singular(kind.slug)}
            </option>
          ))}
        </select>
      </label>
      {own.length > 0 && (
        <div className="picker">
          <h3>Yours</h3>
          <ul>
            {own.map((item) => {
              const product = pictures.get(item.product_id ?? "");
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() =>
                      set({
                        source: "owned",
                        id: item.id,
                        name: item.name,
                        category: item.category,
                        image: item.photo_url ?? product?.images[0]?.url,
                      })
                    }
                  >
                    <Thumb product={product} category={item.category} />
                    {item.name}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
      <PartPicker
        key={category}
        category={category}
        pick={(item) =>
          set({
            source: "shop",
            id: item.id,
            name: item.name,
            category: item.category,
            image: item.images[0]?.url,
          })
        }
      />
    </section>
  );
}

export function HarmonyPage() {
  useMeta({ title: "Do these match?" });
  const mine = useRemote<Mine[]>(`${base}/owned`);
  const categories = useRemote<Category[]>("/catalog/categories");
  const [sides, setSides] = useState<(Side | undefined)[]>([
    undefined,
    undefined,
  ]);
  const [result, setResult] = useState<Harmony>();
  const { busy, error, run } = useAction();
  const kinds = categories.data?.filter((kind) => kind.domain === "home");
  const set = (index: number, side?: Side) => {
    const next = sides.map((old, slot) => (slot === index ? side : old));
    setSides(next);
    setResult(undefined);
    if (!next.every(Boolean)) return;
    const ids = (source: Side["source"]) =>
      next.filter((item) => item!.source === source).map((item) => item!.id);
    void run(async () =>
      setResult(
        await api<Harmony>(`${base}/harmony`, "POST", {
          owned_product_ids: ids("owned"),
          product_ids: ids("shop"),
        }),
      ),
    );
  };
  const words = (value: unknown) =>
    Array.isArray(value)
      ? value.map((item) => String(item ?? "not published")).join(" and ")
      : "";
  return (
    <section className="setups-page">
      <ToolHead
        title="Do these match?"
        text="Put two pieces side by side. This is about looks only. Use My rooms to check sizes."
      />
      {!kinds || !mine.data ? (
        <Loading
          error={categories.error ?? mine.error}
          retry={() => {
            categories.reload();
            mine.reload();
          }}
        />
      ) : (
        <div className="match">
          {["The first piece", "The second piece"].map((title, index) => (
            <Chooser
              key={title}
              title={title}
              side={sides[index]}
              set={(side) => set(index, side)}
              mine={mine.data!.filter((item) =>
                kinds.some((kind) => kind.slug === item.category),
              )}
              kinds={kinds}
            />
          ))}
          <section className="panel match-answer" aria-live="polite">
            <h2>Together</h2>
            {busy ? (
              <p role="status">Comparing…</p>
            ) : result ? (
              <>
                <p className="option-price">
                  {result.score === null
                    ? "Cannot say"
                    : result.score >= 0.75
                      ? "A good match"
                      : result.score >= 0.5
                        ? "They can work"
                        : "Quite different"}
                </p>
                <p className="text-soft">
                  {result.score !== null &&
                    `${Math.round(100 * result.score)} out of 100. `}
                  Based on {Math.round(100 * result.evidence_coverage)}% of what
                  Nexora compares.
                </p>
                <dl className="spec-list w-full">
                  {result.components.map((item) => (
                    <div key={item.feature}>
                      <dt>
                        {traits[item.feature] ?? specLabel(item.feature)}
                        {["colour", "material", "texture", "style"].includes(
                          item.feature,
                        ) && <small>{words(item.evidence)}</small>}
                        {item.feature === "curated_complement" &&
                          item.score !== null && (
                            <small>{words(item.evidence)}</small>
                          )}
                      </dt>
                      <dd>
                        {item.feature === "curated_complement"
                          ? item.score === null
                            ? "No"
                            : "Yes"
                          : judged(item.score)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </>
            ) : (
              <p className="text-soft">
                Choose both pieces and the answer appears here.
              </p>
            )}
            <Feedback error={error} />
          </section>
        </div>
      )}
    </section>
  );
}

const relations: Record<string, [string, string]> = {
  // seen from the source, seen from the target
  depends_on: ["Needs", "Needed by"],
  compatible_with: ["Works with", "Works with"],
  incompatible_with: ["Does not work with", "Does not work with"],
  requires_accessory: ["Needs this extra", "Extra needed for"],
  optional_accessory: ["Nice to add", "Nice extra for"],
  alternative_to: ["Similar to", "Similar to"],
  replaces: ["Replaces", "Replaced by"],
  complements: ["Looks good with", "Looks good with"],
};

export function DependencyPage() {
  const { productId } = useParams();
  const [depth, setDepth] = useState(1);
  const remote = useRemote<Graph>(
    `${base}/products/${productId}/graph?depth=${depth}`,
    true,
  );
  const graph = remote.data;
  const pictures = usePictures(graph?.nodes.map((node) => node.id) ?? []);
  const nodes = new Map(graph?.nodes.map((node) => [node.id, node]));
  const root = graph && nodes.get(graph.root);
  useMeta({
    title: root ? `What goes with ${root.name}` : "What goes with it",
  });
  if (!graph || !root)
    return (
      <section className="setups-page">
        <h1 className="nx-page-title">What goes with it</h1>
        <Loading error={remote.error} retry={remote.reload} />
      </section>
    );
  const touching = (edge: Edge) =>
    edge.source_id === graph.root || edge.target_id === graph.root;
  const groups = new Map<string, { edge: Edge; id: string }[]>();
  for (const edge of graph.edges.filter(touching)) {
    const mine = edge.source_id === graph.root;
    const title = (relations[edge.kind] ?? ["Related to", "Related to"])[
      mine ? 0 : 1
    ];
    groups.set(title, [
      ...(groups.get(title) ?? []),
      { edge, id: mine ? edge.target_id : edge.source_id },
    ]);
  }
  const further = graph.edges.filter((edge) => !touching(edge));
  return (
    <section className="setups-page">
      <header className="setup-head">
        <p className="crumbs">
          <Link to="/shop">Shop</Link>
          <Link to={`/shop/${root.slug}`}>{root.name}</Link>
        </p>
        <h1 className="nx-page-title">What goes with it</h1>
        <p className="lead">
          Products Nexora staff have linked to {root.name}, and why.
        </p>
      </header>
      {!graph.edges.length ? (
        <EmptyState
          title="Nothing is linked to this product yet"
          description="You can still check it against other products yourself."
          action={
            <Link className="action" to={`/shop/${root.slug}`}>
              Back to the product
            </Link>
          }
        />
      ) : (
        <>
          {[...groups].map(([title, links]) => (
            <section key={title}>
              <h2 className="mb-3 text-2xl">{title}</h2>
              <ul className="link-grid">
                {links.map(({ edge, id }) => {
                  const product = pictures.get(id);
                  const node = nodes.get(id);
                  return (
                    <li key={edge.id}>
                      <Thumb
                        product={product}
                        category={product?.category ?? ""}
                      />
                      <div>
                        <Link className="text-link" to={`/shop/${node?.slug}`}>
                          {node?.name}
                        </Link>
                        {product && (
                          <small>
                            {categoryName(product.category)}
                            {product.from_price &&
                              `, ${price(product.from_price)}`}
                          </small>
                        )}
                        <p>{edge.explanation}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {further.length > 0 && (
            <section>
              <h2 className="mb-3 text-2xl">One step further</h2>
              <ul className="link-grid">
                {further.map((edge) => (
                  <li key={edge.id}>
                    <div>
                      <Link
                        className="text-link"
                        to={`/shop/${nodes.get(edge.source_id)?.slug}`}
                      >
                        {nodes.get(edge.source_id)?.name}
                      </Link>{" "}
                      {(
                        relations[edge.kind]?.[0] ?? "Related to"
                      ).toLowerCase()}{" "}
                      <Link
                        className="text-link"
                        to={`/shop/${nodes.get(edge.target_id)?.slug}`}
                      >
                        {nodes.get(edge.target_id)?.name}
                      </Link>
                      <p>{edge.explanation}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {depth < 3 ? (
            <button
              type="button"
              className="secondary"
              onClick={() => setDepth(depth + 1)}
            >
              Look one step further
            </button>
          ) : null}
          {graph.truncated && (
            <p className="text-soft">Showing the first 150 products.</p>
          )}
        </>
      )}
    </section>
  );
}
