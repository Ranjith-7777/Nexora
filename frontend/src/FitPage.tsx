import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  categoryName,
  price,
  useRemote,
  type Browse,
  type Category,
  type Product,
  small,
} from "./commerce";
import { FitBadge, FitFindings, OwnedHint, useFit } from "./FitCheck";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { PartArt } from "./parts";
import { Loading } from "./products";
import { useShopper } from "./shopper";

const example = ["demo-graphics-cards-02", "demo-cabinets-06"];

function Slot({
  slug,
  remove,
  found,
}: {
  slug: string;
  remove: () => void;
  found: (slug: string, id: string) => void;
}) {
  const product = useRemote<Product>(
    `/catalog/products/${encodeURIComponent(slug)}`,
  );
  const id = product.data?.id;
  useEffect(() => {
    if (id) found(slug, id);
  }, [slug, id, found]);
  if (!product.data)
    return (
      <li>
        <Loading error={product.error} retry={product.reload} />
        {product.error && (
          <button type="button" className="text-link" onClick={remove}>
            Take it out
          </button>
        )}
      </li>
    );
  const item = product.data;
  return (
    <li className="fit-part">
      <span className="tray-thumb">
        {item.images[0] ? (
          <img src={small(item.images[0].url)} alt="" />
        ) : (
          <PartArt category={item.category} domain={item.domain} />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <Link className="text-link" to={`/shop/${item.slug}`}>
          {item.name}
        </Link>
        <span className="block text-sm text-soft">
          {categoryName(item.category)}
          {item.from_price && ` · ${price(item.from_price)}`}
        </span>
      </span>
      <button
        type="button"
        className="icon-button small"
        aria-label={`Take out ${item.name}`}
        onClick={remove}
      >
        <Icon name="close" size={16} />
      </button>
    </li>
  );
}

export function PartPicker({
  category,
  pick,
  exclude = [],
  attribute,
  all = false,
}: {
  category: string;
  /** Also offer what is out of stock, for things a shopper already owns. */
  all?: boolean;
  pick: (product: Product) => void;
  exclude?: string[];
  attribute?: string;
}) {
  const [q, setQ] = useState("");
  const params = new URLSearchParams({
    category,
    ...(all ? {} : { available: "true" }),
    size: "12",
    sort: "price_asc",
  });
  if (q.trim()) params.set("q", q.trim());
  if (attribute) params.set("attribute", attribute);
  const found = useRemote<Browse>(`/catalog/products?${params}`, true);
  return (
    <div className="picker">
      <label className="field">
        Find {categoryName(category).toLowerCase()}
        <input
          type="search"
          value={q}
          maxLength={120}
          onChange={(event) => setQ(event.target.value)}
        />
      </label>
      {!found.data ? (
        <Loading error={found.error} retry={found.reload} />
      ) : !found.data.items.length ? (
        <p role="status">
          {all ? "Nothing" : "Nothing in stock"} matches that.
        </p>
      ) : (
        <ul>
          {found.data.items
            .filter((item) => !exclude.includes(item.id))
            .map((item) => (
              <li key={item.id}>
                <button type="button" onClick={() => pick(item)}>
                  <span className="tray-thumb">
                    {item.images[0] ? (
                      <img src={small(item.images[0].url)} alt="" />
                    ) : (
                      <PartArt category={item.category} domain={item.domain} />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">{item.name}</span>
                  <span className="nx-num">
                    {item.from_price && price(item.from_price)}
                  </span>
                </button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

export function FitPage() {
  useMeta({
    title: "Will it fit?",
    description:
      "Check PC parts against each other: sockets, sizes, connectors and power.",
    index: true,
  });
  const [params, setParams] = useSearchParams();
  const { signedIn, compared, cart } = useShopper();
  const [category, setCategory] = useState("graphics-cards");
  const [owned, setOwned] = useState(true);
  const slugs = [...new Set(params.getAll("add"))].slice(0, 10);
  const categories = useRemote<Category[]>("/catalog/categories");
  const [known, setKnown] = useState<Record<string, string>>({});
  const learn = useCallback(
    (slug: string, id: string) =>
      setKnown((old) => (old[slug] === id ? old : { ...old, [slug]: id })),
    [],
  );
  const chosen = slugs.map((slug) => known[slug]).filter(Boolean);
  const include = signedIn && owned;
  const fit = useFit(
    chosen.length > 1 || (chosen.length && include) ? chosen : [],
    include,
  );
  const set = (next: string[]) =>
    setParams(next.map((slug) => ["add", slug]) as [string, string][], {
      preventScrollReset: true,
    });
  const fromCart = (cart?.lines ?? []).filter(
    (line) => !slugs.includes(line.product_slug),
  );
  return (
    <section className="fit-page">
      <header className="lead">
        <h1 className="nx-page-title">Will it fit?</h1>
        <p>
          Put PC parts side by side. Nexora compares the sizes, sockets,
          connectors and power figures the sellers published, and says when one
          is missing.
        </p>
      </header>
      <div className="detail-layout">
        <div className="panel">
          <h2>Parts to check</h2>
          {!slugs.length ? (
            <div className="grid gap-3">
              <p className="text-soft">Pick the first part below, or:</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => set(example)}
                >
                  Try an example
                </button>
                {fromCart.length > 1 && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() =>
                      set(fromCart.map((line) => line.product_slug))
                    }
                  >
                    Use my cart
                  </button>
                )}
                {compared.length > 1 && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => set(compared.map((item) => item.slug))}
                  >
                    Use my comparison
                  </button>
                )}
              </div>
            </div>
          ) : (
            <ul className="grid w-full gap-3">
              {slugs.map((slug) => (
                <Slot
                  key={slug}
                  slug={slug}
                  found={learn}
                  remove={() => set(slugs.filter((entry) => entry !== slug))}
                />
              ))}
            </ul>
          )}
          {signedIn && (
            <label className="switch">
              <input
                type="checkbox"
                checked={owned}
                onChange={(event) => setOwned(event.target.checked)}
              />
              Include the PC parts I own
            </label>
          )}
          <hr className="w-full border-line" />
          <label className="field">
            Add a part
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              {categories.data
                ?.filter((entry) => entry.domain === "pc")
                .map((entry) => (
                  <option key={entry.slug} value={entry.slug}>
                    {entry.name}
                  </option>
                ))}
            </select>
          </label>
          <PartPicker
            key={category}
            category={category}
            exclude={chosen}
            pick={(item) => {
              learn(item.slug, item.id);
              set([...slugs, item.slug]);
            }}
          />
        </div>
        <div className="panel" aria-live="polite">
          <h2>The answer</h2>
          {fit.error ? (
            <Loading error={fit.error} retry={fit.retry} />
          ) : fit.loading ? (
            <p role="status">Checking…</p>
          ) : !fit.report ? (
            <p className="text-soft">
              Add at least two parts and the answer appears here.
            </p>
          ) : (
            <>
              <p className="flex flex-wrap items-center gap-3 text-lg">
                <FitBadge status={fit.report.status} />
                {fit.report.status === "compatible"
                  ? "Every published value agrees."
                  : fit.report.status === "incompatible"
                    ? "At least one pair will not work."
                    : fit.report.status === "unknown"
                      ? "Something needed is not published, so this is not a yes."
                      : ""}
              </p>
              <FitFindings report={fit.report} />
            </>
          )}
          {!signedIn && <OwnedHint />}
          <Link className="text-link" to="/builder/pc">
            Check a complete build instead
          </Link>
        </div>
      </div>
    </section>
  );
}
