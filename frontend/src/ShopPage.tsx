import { useState, type FormEvent, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  categoryName,
  plural,
  price,
  specLabel,
  specValue,
  useRemote,
  type Browse,
  type Category,
  type Facets,
} from "./commerce";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Sheet } from "./overlay";
import { Loading, Pagination, ProductGrid } from "./products";

const sorts = [
  ["relevance", "Best match"],
  ["price_asc", "Price, low to high"],
  ["price_desc", "Price, high to low"],
  ["newest", "Newest"],
  ["rating", "Rating"],
] as const;

function Group({
  title,
  open = true,
  children,
}: {
  title: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="facet" open={open}>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

function Choices({
  options,
  chosen,
  toggle,
  label,
}: {
  options: { value: string; count: number }[];
  chosen: string[];
  toggle: (value: string) => void;
  label: (value: string) => string;
}) {
  const [all, setAll] = useState(false);
  const known = new Set(options.map((option) => option.value.toLowerCase()));
  // A chosen value stays in view even when nothing matches it any more.
  const rows = [
    ...chosen
      .filter((value) => !known.has(value.toLowerCase()))
      .map((value) => ({ value, count: 0 })),
    ...options,
  ];
  const shown = all ? rows : rows.slice(0, 7);
  return (
    <>
      <ul>
        {shown.map((option) => (
          <li key={option.value}>
            <label>
              <input
                type="checkbox"
                checked={chosen.some(
                  (value) => value.toLowerCase() === option.value.toLowerCase(),
                )}
                onChange={() => toggle(option.value)}
              />
              <span className="flex-1">{label(option.value)}</span>
              <span className="nx-num text-faint">{option.count}</span>
            </label>
          </li>
        ))}
      </ul>
      {rows.length > 7 && (
        <button
          type="button"
          className="text-link text-sm"
          onClick={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </button>
      )}
    </>
  );
}

export function ShopPage() {
  const [params, setParams] = useSearchParams();
  const [sheet, setSheet] = useState(false);
  const categories = useRemote<Category[]>("/catalog/categories");
  const address = params.toString();
  const records = useRemote<Browse>(`/catalog/products?${address}`);
  const narrowed = new URLSearchParams(params);
  narrowed.delete("page");
  narrowed.delete("sort");
  const facets = useRemote<Facets>(`/catalog/facets?${narrowed}`, true);
  const category = params.get("category") ?? "";
  const domain = params.get("domain") ?? "";
  const q = params.get("q") ?? "";
  const attributes = params.getAll("attribute");
  const brands = params.getAll("brand");
  const current = categories.data?.find((item) => item.slug === category);
  const title = q
    ? `“${q}”`
    : current
      ? current.name
      : domain === "pc"
        ? "All PC parts"
        : domain === "home"
          ? "All furniture"
          : "Everything in the shop";
  useMeta({
    title: q ? `Search: ${q}` : title,
    index: !q && !attributes.length && !brands.length,
    canonical: category ? `/shop?category=${category}` : "/shop",
  });

  function edit(change: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(params);
    change(next);
    next.delete("page");
    setParams(next, { preventScrollReset: true });
  }
  function toggle(name: "attribute" | "brand", value: string) {
    edit((next) => {
      const kept = next.getAll(name);
      const had = kept.some(
        (entry) => entry.toLowerCase() === value.toLowerCase(),
      );
      next.delete(name);
      for (const entry of had
        ? kept.filter((entry) => entry.toLowerCase() !== value.toLowerCase())
        : [...kept, value])
        next.append(name, entry);
    });
  }
  const drop = (name: string) => edit((next) => next.delete(name));

  const chips: { label: string; remove: () => void }[] = [
    ...(q ? [{ label: `“${q}”`, remove: () => drop("q") }] : []),
    ...brands.map((value) => ({
      label: value,
      remove: () => toggle("brand", value),
    })),
    ...attributes.map((entry) => {
      const [key, ...rest] = entry.split(":");
      return {
        label: `${specLabel(key)}: ${specValue(key, rest.join(":"))}`,
        remove: () => toggle("attribute", entry),
      };
    }),
    ...(params.has("minimum")
      ? [
          {
            label: `From ${price(params.get("minimum")!)}`,
            remove: () => drop("minimum"),
          },
        ]
      : []),
    ...(params.has("maximum")
      ? [
          {
            label: `Up to ${price(params.get("maximum")!)}`,
            remove: () => drop("maximum"),
          },
        ]
      : []),
    ...(params.get("available") === "true"
      ? [{ label: "In stock", remove: () => drop("available") }]
      : []),
    ...(params.has("rating")
      ? [
          {
            label: `${params.get("rating")}★ and up`,
            remove: () => drop("rating"),
          },
        ]
      : []),
  ];
  const reset = () => {
    const next = new URLSearchParams();
    if (domain) next.set("domain", domain);
    if (category) next.set("category", category);
    setParams(next, { preventScrollReset: true });
  };

  function applyPrice(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    edit((next) => {
      for (const key of ["minimum", "maximum"]) {
        const value = String(form.get(key) ?? "").trim();
        if (value) next.set(key, value);
        else next.delete(key);
      }
    });
  }

  const filters = (
    <div className="facets">
      <label className="field">
        Category
        <select
          value={category}
          onChange={(event) =>
            edit((next) => {
              next.delete("attribute");
              next.delete("brand");
              if (event.target.value) next.set("category", event.target.value);
              else next.delete("category");
            })
          }
        >
          <option value="">All categories</option>
          {categories.data
            ?.filter((item) => !domain || item.domain === domain)
            .map((item) => (
              <option key={item.slug} value={item.slug}>
                {item.name}
              </option>
            ))}
        </select>
      </label>
      <label className="switch">
        <input
          type="checkbox"
          checked={params.get("available") === "true"}
          onChange={(event) =>
            edit((next) =>
              event.target.checked
                ? next.set("available", "true")
                : next.delete("available"),
            )
          }
        />
        <span className="flex-1">In stock only</span>
        {facets.data && (
          <span className="nx-num text-faint">{facets.data.in_stock}</span>
        )}
      </label>
      <Group title="Price">
        <form
          key={`${params.get("minimum")}-${params.get("maximum")}`}
          className="price-range"
          onSubmit={applyPrice}
        >
          {(["minimum", "maximum"] as const).map((key) => (
            <label key={key} className="field">
              {key === "minimum" ? "From ₹" : "To ₹"}
              <input
                name={key}
                type="number"
                inputMode="numeric"
                min="0"
                step="0.01"
                placeholder={
                  facets.data?.price[key]
                    ? String(Math.round(Number(facets.data.price[key])))
                    : ""
                }
                defaultValue={params.get(key) ?? ""}
              />
            </label>
          ))}
          <button className="secondary" type="submit">
            Set
          </button>
        </form>
      </Group>
      {facets.data && facets.data.brands.length > 0 && (
        <Group title="Brand">
          <Choices
            options={facets.data.brands}
            chosen={brands}
            toggle={(value) => toggle("brand", value)}
            label={(value) => value}
          />
        </Group>
      )}
      {facets.data &&
        Object.entries(facets.data.attributes).map(([key, options], index) => (
          <Group
            key={key}
            title={specLabel(key)}
            open={
              index < 3 ||
              attributes.some((entry) => entry.startsWith(`${key}:`))
            }
          >
            <Choices
              options={options}
              chosen={attributes
                .filter((entry) => entry.startsWith(`${key}:`))
                .map((entry) => entry.slice(key.length + 1))}
              toggle={(value) => toggle("attribute", `${key}:${value}`)}
              label={(value) => specValue(key, value)}
            />
          </Group>
        ))}
      <Group title="Rating" open={params.has("rating")}>
        <ul>
          {[4, 3].map((stars) => (
            <li key={stars}>
              <label>
                <input
                  type="radio"
                  name="rating"
                  checked={params.get("rating") === String(stars)}
                  onChange={() =>
                    edit((next) => next.set("rating", String(stars)))
                  }
                />
                {stars}★ and up
              </label>
            </li>
          ))}
        </ul>
        <p className="text-sm text-faint">
          Ratings come only from delivered orders.
        </p>
      </Group>
      {!category && (
        <p className="text-sm text-soft">
          Pick a category to filter by size, socket, material or colour.
        </p>
      )}
    </div>
  );

  const recovery = records.data?.recovery;
  return (
    <section className="shop-page">
      <header className="shop-head">
        {(q || category || domain) && (
          <nav aria-label="Breadcrumb" className="crumbs">
            <Link to="/shop">Shop</Link>
            {(current || domain) && (
              <Link
                to={
                  (current?.domain ?? domain) === "pc" ? "/pcs" : "/furniture"
                }
              >
                {(current?.domain ?? domain) === "pc"
                  ? "PC parts"
                  : "Furniture"}
              </Link>
            )}
          </nav>
        )}
        <h1 className="nx-page-title">{title}</h1>
      </header>
      <div className="shop-layout">
        <aside className="shop-side" aria-label="Filters">
          {filters}
        </aside>
        <div className="min-w-0">
          <div className="shop-bar">
            <button
              type="button"
              className="secondary shop-filter"
              onClick={() => setSheet(true)}
            >
              <Icon name="filter" size={20} />
              Filters
              {chips.length > 0 && ` (${chips.length})`}
            </button>
            <p className="nx-num" role="status">
              {records.data
                ? plural(records.data.total, "product")
                : records.error
                  ? ""
                  : "Loading products"}
            </p>
            <label className="sort">
              <span>Sort by</span>
              <select
                value={params.get("sort") ?? "relevance"}
                onChange={(event) =>
                  edit((next) => next.set("sort", event.target.value))
                }
              >
                {sorts.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {chips.length > 0 && (
            <ul className="chips" aria-label="Applied filters">
              {chips.map((chip) => (
                <li key={chip.label}>
                  <button type="button" onClick={chip.remove}>
                    {chip.label}
                    <Icon name="close" size={15} />
                    <span className="sr-only">Remove filter</span>
                  </button>
                </li>
              ))}
              <li>
                <button type="button" className="clear" onClick={reset}>
                  Clear all
                </button>
              </li>
            </ul>
          )}
          {params.get("loose") === "true" && (
            <p className="note">
              Showing products that match any of your words.
            </p>
          )}
          <h2 className="sr-only">Products</h2>
          {!records.data ? (
            <Loading
              variant="grid"
              error={records.error}
              retry={records.reload}
            />
          ) : records.data.items.length ? (
            <>
              <ProductGrid items={records.data.items} eager={4} />
              <Pagination
                {...records.data}
                change={(page) => {
                  const next = new URLSearchParams(params);
                  next.set("page", String(page));
                  setParams(next);
                }}
              />
            </>
          ) : (
            <div className="nothing">
              <h2>
                {q
                  ? `Nothing matches “${q}” with these filters`
                  : "Nothing matches these filters"}
              </h2>
              {recovery && (
                <button
                  type="button"
                  className="action"
                  onClick={() =>
                    edit((next) => {
                      next.set("q", recovery.query);
                      if (recovery.kind === "partial")
                        next.set("loose", "true");
                    })
                  }
                >
                  {recovery.kind === "spelling"
                    ? `Search for “${recovery.query}” instead (${recovery.total})`
                    : `Show ${plural(recovery.total, "product")} matching any of these words`}
                </button>
              )}
              <ul>
                {chips.map((chip) => (
                  <li key={chip.label}>
                    <button
                      type="button"
                      className="text-link"
                      onClick={chip.remove}
                    >
                      Remove {chip.label}
                    </button>
                  </li>
                ))}
                {category && (
                  <li>
                    <button
                      type="button"
                      className="text-link"
                      onClick={() => drop("category")}
                    >
                      Look outside {categoryName(category).toLowerCase()}
                    </button>
                  </li>
                )}
                <li>
                  <Link className="text-link" to="/discover">
                    Describe it in your own words
                  </Link>
                </li>
              </ul>
            </div>
          )}
        </div>
      </div>
      <Sheet
        open={sheet}
        title="Filters"
        side="right"
        onClose={() => setSheet(false)}
        footer={
          <>
            <button type="button" className="secondary" onClick={reset}>
              Clear all
            </button>
            <button
              type="button"
              className="action flex-1"
              onClick={() => setSheet(false)}
            >
              Show{" "}
              {records.data ? plural(records.data.total, "product") : "results"}
            </button>
          </>
        }
      >
        {filters}
      </Sheet>
    </section>
  );
}
