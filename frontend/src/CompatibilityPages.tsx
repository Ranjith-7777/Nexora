import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { api, errorMessage } from "./api";
import { Loading } from "./CatalogPages";
import {
  fieldLabel,
  inr,
  useRemote,
  type Category,
  type PageResult,
  type Product,
} from "./commerce";
import { Feedback, Field } from "./forms";

const base = "/compatibility";
type Specs = Record<string, string>;
type Domain = "pc" | "home";
type Owned = {
  id: string;
  name: string;
  category: string;
  product_id: string | null;
  photo_url: string | null;
  attributes: Specs;
};
type Placement = {
  x_cm?: number | null;
  y_cm?: number | null;
  z_cm?: number;
  rotate?: boolean;
  clearance_width_cm?: number;
  clearance_depth_cm?: number;
  clearance_height_cm?: number;
};
type Member = { owned_product_id: string; placement: Placement };
type Requirements = {
  width_cm?: number | null;
  depth_cm?: number | null;
  height_cm?: number | null;
  required_categories?: string[];
  must_match?: Record<string, Specs>;
  prefer?: Record<string, Specs>;
};
type Configuration = {
  id: string;
  name: string;
  domain: Domain;
  requirements: Requirements;
  items: Member[];
};
type Finding = {
  rule: string;
  status: string;
  explanation: string;
  items: string[];
  attributes: Record<string, unknown>;
  missing: string[];
};
type Report = {
  status: string;
  findings: Finding[];
  missing_information: string[];
  reusable_items: string[];
  preferences: {
    item: string;
    attribute: string;
    preferred: string;
    actual: string | null;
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
type Candidate = {
  product_id: string;
  name: string;
  slug: string;
  price: string;
  relationships: Edge[];
};
type Impact = {
  before_status: string;
  after: Report;
  affected_relationships: Edge[];
  revalidate_items: string[];
  new_conflicts: Finding[];
  candidates: Candidate[];
  tested: number;
  unknown_count: number;
  truncated: boolean;
};
type Harmony = {
  score: number | null;
  evidence_coverage: number;
  embedding_similarity: Record<string, number>;
  components: {
    feature: string;
    weight: number;
    score: number | null;
    explanation: string;
    evidence: unknown;
  }[];
};
type Graph = {
  root: string;
  nodes: { id: string; name: string; slug: string }[];
  edges: Edge[];
  truncated: boolean;
};

function useAction() {
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>, success = "") {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      setMessage(success);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return { error, message, busy, run };
}

function Workspace({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-6 py-10">
      <h1 className="nx-page-title">{title}</h1>
      <nav
        className="flex flex-wrap gap-3"
        aria-label="Compatibility workspace"
      >
        <Link className="secondary" to="/owned">
          My Owned Products
        </Link>
        <Link className="secondary" to="/builder/pc">
          PC Compatibility Builder
        </Link>
        <Link className="secondary" to="/builder/room">
          Room Configuration
        </Link>
        <Link className="secondary" to="/harmony">
          Visual Harmony
        </Link>
        <Link className="secondary" to="/bundles">
          Bundle Planner
        </Link>
      </nav>
      {children}
    </section>
  );
}

function CataloguePicker({
  label,
  category,
  domain,
  active = true,
  onSelect,
}: {
  label: string;
  category?: string;
  domain?: Domain;
  active?: boolean;
  onSelect: (product?: Product) => void;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Product>();
  const params = new URLSearchParams({ size: "24", q: search });
  if (category) params.set("category", category);
  if (domain) params.set("domain", domain);
  const results = useRemote<PageResult<Product>>(`/catalog/products?${params}`);
  const products = results.data?.items ?? [];
  const choices =
    selected && !products.some((item) => item.id === selected.id)
      ? [selected, ...products]
      : products;
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-end gap-2">
        <Field
          label={`Search ${label.toLowerCase()}`}
          value={query}
          maxLength={120}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              setSearch(query.trim());
            }
          }}
        />
        <button
          type="button"
          className="secondary"
          onClick={() => setSearch(query.trim())}
        >
          Find products
        </button>
      </div>
      <label className="field">
        {label}
        <select
          value={active ? (selected?.id ?? "") : ""}
          onChange={(event) => {
            const item = choices.find(
              (choice) => choice.id === event.target.value,
            );
            setSelected(item);
            onSelect(item);
          }}
        >
          <option value="">Choose a catalogue product</option>
          {choices.map((product) => (
            <option key={product.id} value={product.id}>
              {product.name}
            </option>
          ))}
        </select>
      </label>
      {results.error && <Feedback error={results.error} />}
      {results.data && results.data.total > products.length && (
        <p className="text-sm">
          Showing {products.length} of {results.data.total}. Search by product
          name to narrow results.
        </p>
      )}
    </div>
  );
}

function OwnedEditor({
  item,
  categories,
  onSave,
  onCancel,
}: {
  item?: Owned;
  categories: Category[];
  onSave: () => void;
  onCancel: () => void;
}) {
  const action = useAction();
  const [mode, setMode] = useState(item?.product_id ? "linked" : "manual");
  const [name, setName] = useState(item?.name ?? "");
  const [productId, setProductId] = useState(item?.product_id ?? null);
  const [category, setCategory] = useState(item?.category ?? "");
  const [attributes, setAttributes] = useState<Specs>(item?.attributes ?? {});
  const selected = categories.find((entry) => entry.slug === category);
  const fields = {
    ...Object.fromEntries(Object.keys(attributes).map((key) => [key, "text"])),
    ...selected?.fields,
    ...selected?.optional_fields,
    ...(category === "processors" ? { model_name: "text" } : {}),
  };
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      Object.entries(attributes).filter(([, value]) => value.trim()),
    );
    void action.run(async () => {
      await api(
        `${base}/owned${item ? `/${item.id}` : ""}`,
        item ? "PUT" : "POST",
        {
          name,
          category,
          product_id: mode === "manual" ? null : productId,
          attributes: values,
        },
      );
      onSave();
    });
  }
  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="text-2xl font-bold text-slate-900">
        {item ? "Edit owned product" : "Add an owned product"}
      </h2>
      <label className="field">
        Source
        <select value={mode} onChange={(event) => setMode(event.target.value)}>
          <option value="manual">Enter product details</option>
          <option value="linked">Select from the catalogue</option>
        </select>
      </label>
      {mode === "linked" && (
        <CataloguePicker
          label="Catalogue product"
          onSelect={(product) => {
            setProductId(product?.id ?? null);
            if (!product) return;
            setName(product.name);
            setCategory(product.category);
            setAttributes({
              ...product.attributes,
              ...(product.model_name ? { model_name: product.model_name } : {}),
            });
          }}
        />
      )}
      <Field
        label="Owned product name"
        required
        maxLength={160}
        value={name}
        onChange={(event) => setName(event.target.value)}
      />
      <label className="field">
        Category
        <select
          value={category}
          required
          disabled={mode === "linked"}
          onChange={(event) => {
            setCategory(event.target.value);
            setAttributes({});
          }}
        >
          <option value="">Choose a category</option>
          {categories.map((entry) => (
            <option key={entry.slug} value={entry.slug}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      {selected && (
        <fieldset className="grid gap-2 sm:grid-cols-2">
          <legend className="mb-2 font-semibold">Known specifications</legend>
          {Object.entries(fields).map(([key, kind]) => (
            <Field
              key={key}
              label={fieldLabel(key)}
              type={kind === "number" ? "number" : "text"}
              step={kind === "number" ? "any" : undefined}
              min={kind === "number" ? "0" : undefined}
              maxLength={500}
              value={attributes[key] ?? ""}
              onChange={(event) =>
                setAttributes((current) => ({
                  ...current,
                  [key]: event.target.value,
                }))
              }
              placeholder={
                key.endsWith("connectors")
                  ? "eps8:1, pcie8:2"
                  : key === "storage_ports"
                    ? "nvme:2, sata:4"
                    : undefined
              }
            />
          ))}
        </fieldset>
      )}
      <div className="flex gap-3">
        <button
          className="action"
          disabled={action.busy || (mode === "linked" && !productId)}
        >
          Save owned product
        </button>
        {item && (
          <button className="secondary" type="button" onClick={onCancel}>
            Cancel editing
          </button>
        )}
      </div>
      <Feedback error={action.error} />
    </form>
  );
}

export function OwnedProductsPage() {
  const owned = useRemote<Owned[]>(`${base}/owned`);
  const categories = useRemote<Category[]>("/catalog/categories");
  const [edit, setEdit] = useState<string>();
  const [generation, setGeneration] = useState(0);
  const action = useAction();
  const item = owned.data?.find((entry) => entry.id === edit);
  const finish = () => {
    setEdit(undefined);
    setGeneration((value) => value + 1);
    owned.reload();
  };
  return (
    <Workspace title="My Owned Products">
      <Feedback error={action.error} message={action.message} />
      <div className="detail-layout">
        {categories.data ? (
          <OwnedEditor
            key={item?.id ?? generation}
            item={item}
            categories={categories.data}
            onSave={finish}
            onCancel={() => setEdit(undefined)}
          />
        ) : (
          <Loading error={categories.error} retry={categories.reload} />
        )}
        <div className="grid content-start gap-3">
          {!owned.data ? (
            <Loading error={owned.error} retry={owned.reload} />
          ) : (
            owned.data.length === 0 && (
              <p>Save the products you want to reuse in a PC or room.</p>
            )
          )}
          {owned.data?.map((entry) => (
            <article key={entry.id} className="panel">
              {entry.photo_url && (
                <img
                  className="max-h-36 rounded-lg object-contain"
                  src={entry.photo_url}
                  alt={entry.name}
                />
              )}
              <h2 className="text-xl font-bold text-slate-900">{entry.name}</h2>
              <p>
                {categories.data?.find((item) => item.slug === entry.category)
                  ?.name ?? entry.category}
              </p>
              {entry.product_id && (
                <Link
                  className="text-link"
                  to={`/dependency/${entry.product_id}`}
                >
                  Product dependency graph
                </Link>
              )}
              <div className="flex flex-wrap gap-2">
                <button className="secondary" onClick={() => setEdit(entry.id)}>
                  Edit {entry.name}
                </button>
                <button
                  className="secondary"
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(async () => {
                      await api(`${base}/owned/${entry.id}`, "DELETE");
                      finish();
                    }, "Owned product removed from your collection and saved configurations.")
                  }
                >
                  Remove {entry.name}
                </button>
              </div>
              <form
                className="grid gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  void action.run(async () => {
                    await api(`${base}/owned/${entry.id}/photo`, "PUT", data);
                    owned.reload();
                  }, "Private photo saved.");
                }}
              >
                <Field
                  label={`Photo for ${entry.name}`}
                  type="file"
                  name="image"
                  accept="image/jpeg,image/png,image/webp"
                  required
                />
                <button className="secondary" disabled={action.busy}>
                  Upload private photo
                </button>
                {entry.photo_url && (
                  <button
                    className="secondary"
                    type="button"
                    disabled={action.busy}
                    onClick={() =>
                      void action.run(async () => {
                        await api(`${base}/owned/${entry.id}/photo`, "DELETE");
                        owned.reload();
                      }, "Private photo removed.")
                    }
                  >
                    Remove photo
                  </button>
                )}
              </form>
            </article>
          ))}
        </div>
      </div>
    </Workspace>
  );
}

const axes = ["width_cm", "depth_cm", "height_cm"] as const;
const offsets = [
  "x_cm",
  "y_cm",
  "z_cm",
  "clearance_width_cm",
  "clearance_depth_cm",
  "clearance_height_cm",
] as const;

function parseConditions(value: string): Specs {
  return Object.fromEntries(
    value
      .split(",")
      .map((condition) => condition.split("=", 2).map((part) => part.trim()))
      .filter(([key, entry]) => key && entry),
  );
}

function conditionText(specs?: Specs) {
  return Object.entries(specs ?? {})
    .map(([key, value]) => `${key}=${value}`)
    .join(", ");
}

function ConfigurationEditor({
  config,
  domain,
  categories,
  owned,
  onSave,
  onRemove,
}: {
  config?: Configuration;
  domain: Domain;
  categories: Category[];
  owned: Owned[];
  onSave: (config: Configuration) => void;
  onRemove: () => void;
}) {
  const action = useAction();
  const [selected, setSelected] = useState<Record<string, Placement>>(
    Object.fromEntries(
      (config?.items ?? []).map((item) => [
        item.owned_product_id,
        item.placement,
      ]),
    ),
  );
  const room = config?.requirements ?? {};
  return (
    <form
      className="panel"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        const requirements: Requirements =
          domain === "home"
            ? {
                ...Object.fromEntries(
                  axes.map((key) => [
                    key,
                    fields.get(key) ? Number(fields.get(key)) : null,
                  ]),
                ),
                required_categories: fields.getAll("requires").map(String),
                must_match: Object.fromEntries(
                  categories
                    .map((item) => [
                      item.slug,
                      parseConditions(
                        String(fields.get(`hard.${item.slug}`) ?? ""),
                      ),
                    ])
                    .filter(([, rules]) => Object.keys(rules).length),
                ),
                prefer: Object.fromEntries(
                  categories
                    .map((item) => [
                      item.slug,
                      parseConditions(
                        String(fields.get(`soft.${item.slug}`) ?? ""),
                      ),
                    ])
                    .filter(([, rules]) => Object.keys(rules).length),
                ),
              }
            : {};
        void action.run(async () => {
          const result = await api<Configuration>(
            `${base}/configurations${config ? `/${config.id}` : ""}`,
            config ? "PUT" : "POST",
            {
              name: fields.get("name"),
              domain,
              requirements,
              items: Object.entries(selected).map(
                ([owned_product_id, placement]) => ({
                  owned_product_id,
                  placement,
                }),
              ),
            },
          );
          onSave(result);
        }, "Configuration saved.");
      }}
    >
      <h2 className="text-2xl font-bold text-slate-900">
        {config ? "Edit configuration" : "Create configuration"}
      </h2>
      <Field
        label="Configuration name"
        name="name"
        required
        maxLength={120}
        defaultValue={config?.name}
      />
      {domain === "home" && (
        <>
          <fieldset className="grid gap-2 sm:grid-cols-3">
            <legend className="font-semibold">Room dimensions</legend>
            {axes.map((key) => (
              <Field
                key={key}
                label={fieldLabel(key)}
                name={key}
                type="number"
                min="0.001"
                max="100000"
                step="any"
                defaultValue={room[key] ?? undefined}
              />
            ))}
          </fieldset>
          <details>
            <summary className="cursor-pointer font-semibold">
              Room requirements and preferences
            </summary>
            <p className="my-2 text-sm">
              Enter exact specifications such as colour=olive, material=oak.
            </p>
            {categories.map((category) => (
              <fieldset
                key={category.slug}
                className="my-2 grid gap-2 border-t border-slate-200 pt-2"
              >
                <legend className="font-semibold">{category.name}</legend>
                <label>
                  <input
                    type="checkbox"
                    name="requires"
                    value={category.slug}
                    defaultChecked={room.required_categories?.includes(
                      category.slug,
                    )}
                  />{" "}
                  Required in room
                </label>
                <Field
                  label={`Hard requirements for ${category.name}`}
                  name={`hard.${category.slug}`}
                  defaultValue={conditionText(room.must_match?.[category.slug])}
                  pattern="[a-z][a-z0-9_\-]*=[^=,]+(, *[a-z][a-z0-9_\-]*=[^=,]+)*"
                />
                <Field
                  label={`Soft preferences for ${category.name}`}
                  name={`soft.${category.slug}`}
                  defaultValue={conditionText(room.prefer?.[category.slug])}
                  pattern="[a-z][a-z0-9_\-]*=[^=,]+(, *[a-z][a-z0-9_\-]*=[^=,]+)*"
                />
              </fieldset>
            ))}
          </details>
        </>
      )}
      <fieldset className="grid gap-2">
        <legend className="mb-2 font-semibold">
          Owned products to include
        </legend>
        {!owned.length && (
          <Link className="text-link" to="/owned">
            Add owned products
          </Link>
        )}
        {owned.map((item) => (
          <div key={item.id} className="rounded-lg border border-slate-200 p-2">
            <label className="flex gap-2">
              <input
                type="checkbox"
                checked={Boolean(selected[item.id])}
                onChange={(event) => {
                  const checked = event.target.checked;
                  setSelected((current) => {
                    const next = { ...current };
                    if (checked) next[item.id] = {};
                    else delete next[item.id];
                    return next;
                  });
                }}
              />{" "}
              {item.name}
            </label>
            {domain === "home" && selected[item.id] && (
              <details className="mt-2">
                <summary className="cursor-pointer">
                  Placement and clearances for {item.name}
                </summary>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  {offsets.map((key) => (
                    <Field
                      key={key}
                      label={fieldLabel(key)}
                      type="number"
                      min="0"
                      max="100000"
                      step="any"
                      value={selected[item.id][key] ?? ""}
                      onChange={(event) => {
                        const value = event.target.value
                          ? Number(event.target.value)
                          : key === "x_cm" || key === "y_cm"
                            ? null
                            : 0;
                        setSelected((current) => ({
                          ...current,
                          [item.id]: { ...current[item.id], [key]: value },
                        }));
                      }}
                    />
                  ))}
                  <label>
                    <input
                      type="checkbox"
                      checked={selected[item.id].rotate ?? false}
                      onChange={(event) => {
                        const rotate = event.target.checked;
                        setSelected((current) => ({
                          ...current,
                          [item.id]: { ...current[item.id], rotate },
                        }));
                      }}
                    />{" "}
                    Rotate footprint 90°
                  </label>
                </div>
              </details>
            )}
          </div>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2">
        <button className="action" disabled={action.busy}>
          Save configuration
        </button>
        {config && (
          <button
            className="secondary"
            type="button"
            disabled={action.busy}
            onClick={() =>
              void action.run(async () => {
                await api(`${base}/configurations/${config.id}`, "DELETE");
                onRemove();
              })
            }
          >
            Delete configuration
          </button>
        )}
      </div>
      <Feedback error={action.error} message={action.message} />
    </form>
  );
}

function Evidence({ value }: { value: unknown }) {
  if (value === null || value === undefined) return <>Unknown</>;
  if (Array.isArray(value))
    return (
      <>
        {value.length
          ? value.map((item) => String(item ?? "unknown")).join(", ")
          : "No recorded evidence"}
      </>
    );
  if (typeof value === "object")
    return (
      <dl className="ml-2 border-l border-slate-300 pl-2">
        {Object.entries(value).map(([key, entry]) => (
          <div key={key}>
            <dt className="font-medium">{fieldLabel(key)}</dt>
            <dd>
              <Evidence value={entry} />
            </dd>
          </div>
        ))}
      </dl>
    );
  return <>{String(value)}</>;
}

function ReportView({
  report,
  products,
}: {
  report: Report;
  products: Owned[];
}) {
  const names = (ids: string[]) =>
    ids
      .map((id) => products.find((item) => item.id === id)?.name)
      .filter(Boolean)
      .join(", ");
  return (
    <div className="grid gap-3">
      <p className="text-lg font-semibold capitalize" role="status">
        {report.status}
      </p>
      {report.missing_information.length > 0 && (
        <div>
          <h3 className="font-semibold">Missing information</h3>
          <ul className="list-disc pl-5">
            {report.missing_information.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      {report.reusable_items.length > 0 && (
        <p>
          Reusable products with passing checks · {names(report.reusable_items)}
        </p>
      )}
      {report.preferences.length > 0 && (
        <ul className="list-disc pl-5">
          {report.preferences.map((item) => (
            <li key={`${item.item}:${item.attribute}`}>
              {names([item.item])} · {fieldLabel(item.attribute)} ·{" "}
              {item.matches ? "Matches" : "Differs from"} {item.preferred}
            </li>
          ))}
        </ul>
      )}
      <ul className="divide-y divide-slate-200">
        {report.findings.map((finding, index) => (
          <li key={`${finding.rule}:${index}`} className="py-2">
            <details>
              <summary className="cursor-pointer">
                <strong className="capitalize">{finding.status}</strong> ·{" "}
                {finding.explanation}
              </summary>
              {names(finding.items) && (
                <p className="mt-1">{names(finding.items)}</p>
              )}
              <Evidence value={finding.attributes} />
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ChangePanel({
  config,
  owned,
}: {
  config: Configuration;
  owned: Owned[];
}) {
  const [selected, setSelected] = useState("");
  const [mode, setMode] = useState("remove");
  const [replacement, setReplacement] = useState<Product>();
  const [result, setResult] = useState<Impact>();
  const action = useAction();
  const members = owned.filter((item) =>
    config.items.some((member) => member.owned_product_id === item.id),
  );
  const current = members.find((item) => item.id === selected);
  return (
    <form
      className="panel"
      onSubmit={(event) => {
        event.preventDefault();
        const fields = new FormData(event.currentTarget);
        setResult(undefined);
        void action.run(async () => {
          setResult(
            await api<Impact>(
              `${base}/configurations/${config.id}/impact`,
              "POST",
              {
                owned_product_id: selected,
                ...(mode === "replace"
                  ? { replacement_product_id: replacement?.id }
                  : {}),
                ...(mode === "change"
                  ? {
                      attributes: {
                        [String(fields.get("attribute"))]: String(
                          fields.get("value"),
                        ),
                      },
                    }
                  : {}),
              },
            ),
          );
        });
      }}
    >
      <h2 className="text-2xl font-bold text-slate-900">
        Replacement impact and upgrades
      </h2>
      <label className="field">
        Product to assess
        <select
          required
          value={selected}
          onChange={(event) => {
            setSelected(event.target.value);
            setReplacement(undefined);
            setResult(undefined);
          }}
        >
          <option value="">Choose a configuration member</option>
          {members.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        Change to preview
        <select
          value={mode}
          onChange={(event) => {
            setMode(event.target.value);
            setReplacement(undefined);
            setResult(undefined);
          }}
        >
          <option value="remove">Remove the product</option>
          <option value="replace">Replace with a catalogue product</option>
          <option value="change">Change a specification</option>
        </select>
      </label>
      {mode === "replace" && current && (
        <CataloguePicker
          key={current.id}
          label="Replacement product"
          category={current.category}
          onSelect={setReplacement}
        />
      )}
      {mode === "change" && (
        <>
          <Field
            label="Specification key"
            name="attribute"
            list="impact-attributes"
            required
            maxLength={80}
            pattern="[a-z][a-z0-9_\-]*"
          />
          <datalist id="impact-attributes">
            {Object.keys(current?.attributes ?? {}).map((key) => (
              <option key={key} value={key} />
            ))}
          </datalist>
          <Field label="New value" name="value" required maxLength={500} />
        </>
      )}
      <button
        className="action"
        disabled={
          action.busy || !current || (mode === "replace" && !replacement)
        }
      >
        Preview impact
      </button>
      <Feedback error={action.error} />
      {result && (
        <div className="grid gap-3">
          <p>
            Before · {result.before_status}. After · {result.after.status}.
          </p>
          <p>
            Revalidate {result.revalidate_items.length} configuration members.
          </p>
          {result.affected_relationships.length > 0 && (
            <ul className="list-disc pl-5">
              {result.affected_relationships.map((edge) => (
                <li key={edge.id}>
                  {fieldLabel(edge.kind)} · {edge.explanation}
                </li>
              ))}
            </ul>
          )}
          {result.new_conflicts.length > 0 && (
            <div>
              <h3 className="font-semibold">New conflicts</h3>
              <ul className="list-disc pl-5">
                {result.new_conflicts.map((finding, index) => (
                  <li key={index}>{finding.explanation}</li>
                ))}
              </ul>
            </div>
          )}
          <ReportView
            report={result.after}
            products={
              replacement
                ? [
                    ...owned,
                    {
                      ...replacement,
                      product_id: replacement.id,
                      photo_url: null,
                    },
                  ]
                : owned
            }
          />
          <h3 className="text-xl font-bold text-slate-900">
            Compatible replacement candidates
          </h3>
          <p>
            Checked {result.tested} stocked products. {result.unknown_count}{" "}
            lacked enough evidence for a compatibility verdict.
          </p>
          {result.truncated && (
            <p>Results are limited to a subset of the available catalogue.</p>
          )}
          {result.candidates.length ? (
            <ul className="grid gap-2">
              {result.candidates.map((item) => (
                <li key={item.product_id}>
                  <Link className="text-link" to={`/shop/${item.slug}`}>
                    {item.name}
                  </Link>{" "}
                  · {inr(item.price)}
                  {item.relationships.map((edge) => (
                    <p key={edge.id}>{edge.explanation}</p>
                  ))}
                </li>
              ))}
            </ul>
          ) : (
            <p>No verified compatible stocked replacements found.</p>
          )}
        </div>
      )}
    </form>
  );
}

export function ConfigurationPage({ domain }: { domain: Domain }) {
  const owned = useRemote<Owned[]>(`${base}/owned`);
  const categories = useRemote<Category[]>("/catalog/categories");
  const configs = useRemote<Configuration[]>(`${base}/configurations`);
  const [selected, setSelected] = useState<Configuration>();
  const [report, setReport] = useState<Report>();
  const [revision, setRevision] = useState(0);
  const action = useAction();
  const categoriesInDomain =
    categories.data?.filter((category) => category.domain === domain) ?? [];
  const domainOwned =
    owned.data?.filter((item) =>
      categoriesInDomain.some((category) => category.slug === item.category),
    ) ?? [];
  const setConfig = (config?: Configuration) => {
    setSelected(config);
    setReport(undefined);
    setRevision((value) => value + 1);
  };
  return (
    <Workspace
      title={
        domain === "pc" ? "PC Compatibility Builder" : "Room Configuration"
      }
    >
      <div className="flex flex-wrap items-end gap-4">
        <label className="field max-w-sm">
          Saved configurations
          <select
            value={selected?.id ?? ""}
            onChange={(event) =>
              setConfig(
                configs.data?.find(
                  (config) => config.id === event.target.value,
                ),
              )
            }
          >
            <option value="">New configuration</option>
            {configs.data
              ?.filter((config) => config.domain === domain)
              .map((config) => (
                <option key={config.id} value={config.id}>
                  {config.name}
                </option>
              ))}
          </select>
        </label>
        {selected && (
          <button className="secondary" onClick={() => setConfig()}>
            New configuration
          </button>
        )}
      </div>
      <Feedback
        error={configs.error ?? owned.error ?? categories.error ?? ""}
      />
      <div className="detail-layout">
        {owned.data && categories.data && (
          <ConfigurationEditor
            key={revision}
            config={selected}
            domain={domain}
            owned={domainOwned}
            categories={categoriesInDomain}
            onSave={(config) => {
              setConfig(config);
              configs.reload();
            }}
            onRemove={() => {
              setConfig();
              configs.reload();
            }}
          />
        )}
        {selected && (
          <section className="panel">
            <h2 className="text-2xl font-bold text-slate-900">
              Compatibility report
            </h2>
            <button
              className="action"
              disabled={action.busy}
              onClick={() =>
                void action.run(async () => {
                  setReport(
                    await api<Report>(
                      `${base}/configurations/${selected.id}/report`,
                    ),
                  );
                })
              }
            >
              Validate saved configuration
            </button>
            <Feedback error={action.error} />
            {report && <ReportView report={report} products={domainOwned} />}
          </section>
        )}
      </div>
      {selected && selected.items.length > 0 && (
        <ChangePanel key={revision} config={selected} owned={domainOwned} />
      )}
    </Workspace>
  );
}

export function HarmonyPage() {
  const owned = useRemote<Owned[]>(`${base}/owned`);
  const categories = useRemote<Category[]>("/catalog/categories");
  const [picks, setPicks] = useState<
    ({ id: string; source: "owned" | "catalogue" } | undefined)[]
  >([undefined, undefined]);
  const [result, setResult] = useState<Harmony>();
  const action = useAction();
  const items = owned.data?.filter((item) =>
    categories.data?.some(
      (category) =>
        category.slug === item.category && category.domain === "home",
    ),
  );
  function select(index: number, source: "owned" | "catalogue", id?: string) {
    setResult(undefined);
    setPicks((current) =>
      current.map((item, slot) =>
        slot === index ? (id ? { id, source } : undefined) : item,
      ),
    );
  }
  return (
    <Workspace title="Visual Harmony">
      <form
        className="panel"
        onSubmit={(event) => {
          event.preventDefault();
          void action.run(async () =>
            setResult(
              await api<Harmony>(`${base}/harmony`, "POST", {
                owned_product_ids: picks
                  .filter((pick) => pick?.source === "owned")
                  .map((pick) => pick?.id),
                product_ids: picks
                  .filter((pick) => pick?.source === "catalogue")
                  .map((pick) => pick?.id),
              }),
            ),
          );
        }}
      >
        <div className="grid gap-4 lg:grid-cols-2">
          {["First", "Second"].map((label, index) => (
            <fieldset className="grid gap-2" key={label}>
              <legend className="font-semibold">{label} furnishing</legend>
              <label className="field">
                {label} owned furnishing
                <select
                  value={
                    picks[index]?.source === "owned" ? picks[index]?.id : ""
                  }
                  onChange={(event) =>
                    select(index, "owned", event.target.value)
                  }
                >
                  <option value="">Choose an owned furnishing</option>
                  {items?.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </select>
              </label>
              <CataloguePicker
                label={`${label} catalogue furnishing`}
                domain="home"
                active={picks[index]?.source !== "owned"}
                onSelect={(item) => select(index, "catalogue", item?.id)}
              />
            </fieldset>
          ))}
        </div>
        <button
          className="action"
          disabled={action.busy || !picks.every(Boolean)}
        >
          Compare visual harmony
        </button>
        <Feedback
          error={action.error || owned.error || categories.error || ""}
        />
      </form>
      {result && (
        <section className="panel" aria-label="Harmony result">
          <h2 className="text-2xl font-bold text-slate-900">Harmony result</h2>
          <p>
            {result.score === null
              ? "Insufficient evidence"
              : `Harmony score ${Math.round(100 * result.score)} / 100`}{" "}
            · Evidence coverage {Math.round(100 * result.evidence_coverage)}%
          </p>
          <ul className="divide-y divide-slate-200">
            {result.components.map((component) => (
              <li className="py-2" key={component.feature}>
                <strong className="capitalize">
                  {fieldLabel(component.feature)}
                </strong>{" "}
                ·{" "}
                {component.score === null
                  ? "Unknown"
                  : Math.round(100 * component.score)}
                <p>{component.explanation}</p>
                <Evidence value={component.evidence} />
              </li>
            ))}
          </ul>
          <p>Embedding cosine</p>
          <Evidence
            value={
              Object.keys(result.embedding_similarity).length
                ? result.embedding_similarity
                : null
            }
          />
        </section>
      )}
    </Workspace>
  );
}

export function DependencyPage() {
  const { productId } = useParams();
  const [depth, setDepth] = useState(2);
  const remote = useRemote<Graph>(
    `${base}/products/${productId}/graph?depth=${depth}`,
  );
  const nodes = new Map(remote.data?.nodes.map((item) => [item.id, item]));
  return (
    <section className="space-y-6 py-10">
      <h1 className="nx-page-title">Product Dependency Graph</h1>
      <label className="field max-w-64">
        Relationship distance
        <select
          value={depth}
          onChange={(event) => setDepth(Number(event.target.value))}
        >
          {[1, 2, 3, 4].map((value) => (
            <option key={value}>{value}</option>
          ))}
        </select>
      </label>
      {!remote.data ? (
        <Loading error={remote.error} retry={remote.reload} />
      ) : (
        <>
          <Link
            className="text-link"
            to={`/shop/${nodes.get(remote.data.root)?.slug}`}
          >
            {nodes.get(remote.data.root)?.name}
          </Link>
          {remote.data.truncated && (
            <p>Showing up to 150 connected products.</p>
          )}
          {remote.data.edges.length ? (
            <ol className="grid gap-3">
              {remote.data.edges.map((edge) => (
                <li key={edge.id} className="panel">
                  <div className="flex flex-wrap items-center gap-3">
                    <Link
                      className="secondary"
                      to={`/dependency/${edge.source_id}`}
                    >
                      {nodes.get(edge.source_id)?.name}
                    </Link>
                    <span>{fieldLabel(edge.kind)} →</span>
                    <Link
                      className="secondary"
                      to={`/dependency/${edge.target_id}`}
                    >
                      {nodes.get(edge.target_id)?.name}
                    </Link>
                  </div>
                  <p>{edge.explanation}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p>No curated relationships are recorded for this product.</p>
          )}
        </>
      )}
    </section>
  );
}
