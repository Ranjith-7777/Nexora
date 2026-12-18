import { useState, type FormEvent } from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { api, errorMessage } from "./api";
import { useAuth } from "./auth";
import {
  fieldLabel,
  inr,
  useRemote,
  type Category,
  type PageResult,
  type Product,
  type ProductDetail,
} from "./commerce";
import { Feedback, Field } from "./forms";

export function Loading({
  error,
  retry,
}: {
  error?: string;
  retry: () => void;
}) {
  return error ? (
    <div className="panel" role="alert">
      {error}
      <button className="text-link" onClick={retry}>
        Retry request
      </button>
    </div>
  ) : (
    <p className="py-8 text-stone-600" role="status">
      Loading…
    </p>
  );
}

export function Pagination({
  page,
  total,
  size,
  change,
}: {
  page: number;
  total: number;
  size: number;
  change: (page: number) => void;
}) {
  const last = Math.max(1, Math.ceil(total / size));
  return last > 1 || page > 1 ? (
    <nav
      className="mt-8 flex items-center gap-4 text-sm"
      aria-label="Pagination"
    >
      <button
        className="secondary"
        disabled={page <= 1}
        onClick={() => change(page - 1)}
      >
        Previous
      </button>
      <span>
        Page {page} of {last}
      </span>
      <button
        className="secondary"
        disabled={page >= last}
        onClick={() => change(page + 1)}
      >
        Next
      </button>
    </nav>
  ) : null;
}

function ProductMedia({ product }: { product: Product }) {
  const [failed, setFailed] = useState(false);
  const image = product.images[0];
  return (
    <div
      className={`product-media ${product.domain === "pc" ? "media-pc" : "media-home"}`}
    >
      {image && !failed ? (
        <img
          src={image.url}
          alt={image.alt_text}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
        />
      ) : (
        <div className="placeholder">
          <span aria-hidden="true" className="placeholder-mark">
            {product.domain === "pc" ? "▤" : "◫"}
          </span>
          <span>Photo unavailable</span>
        </div>
      )}
    </div>
  );
}

function ProductGrid({ items }: { items: Product[] }) {
  return (
    <div className="catalog-grid">
      {items.map((product) => (
        <article className="product-card" key={product.id}>
          <Link to={`/shop/${product.slug}`} className="group block">
            <ProductMedia product={product} />
            <div className="p-4">
              <p className="text-xs capitalize text-stone-600">
                {product.category.replaceAll("-", " ")}
              </p>
              <h3 className="mt-1 font-semibold group-hover:underline">
                {product.name}
              </h3>
              <p className="mt-2 text-sm">
                {product.from_price
                  ? `From ${inr(product.from_price)}`
                  : "No active offers"}
              </p>
            </div>
          </Link>
        </article>
      ))}
    </div>
  );
}

export function ShopHome() {
  const products = useRemote<PageResult<Product>>(
    "/catalog/products?size=8&available=true",
  );
  const navigate = useNavigate();
  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate(
      `/shop?${new URLSearchParams({ q: String(new FormData(event.currentTarget).get("q") ?? "") })}`,
    );
  }
  return (
    <div className="py-7 sm:py-10">
      <section className="shop-hero">
        <div className="hero-copy">
          <h1 className="font-serif text-[clamp(3rem,6vw,6.3rem)] leading-[0.94] tracking-tight">
            Start with what you want to build.
          </h1>
          <p className="mt-5 max-w-sm leading-relaxed text-[#d5ded3]">
            Find the right parts for your workstation or bring a room together.
            Compare offers from independent sellers.
          </p>
          <form className="hero-search mt-7" onSubmit={search}>
            <input
              aria-label="Search marketplace"
              name="q"
              placeholder="Try a processor or an oak table"
            />
            <button type="submit">Search</button>
          </form>
        </div>
        <img
          className="hero-image"
          src="/marketplace-cover.jpg"
          alt="Sunlit oak workspace with a custom PC and a leather chair"
          fetchPriority="high"
        />
      </section>
      <div className="domain-grid mt-5">
        <Link className="domain-tile" to="/shop?domain=pc">
          <span>PC &amp; Workstations</span>
          <span aria-hidden="true">↗</span>
        </Link>
        <Link className="domain-tile domain-home" to="/shop?domain=home">
          <span>Furniture &amp; Interiors</span>
          <span aria-hidden="true">↗</span>
        </Link>
      </div>
      <section className="mt-12">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="font-serif text-4xl">Browse the marketplace</h2>
          <Link className="text-link" to="/shop">
            View all products
          </Link>
        </div>
        {products.data ? (
          products.data.items.length ? (
            <ProductGrid items={products.data.items} />
          ) : (
            <p>No products are available yet.</p>
          )
        ) : (
          <Loading error={products.error} retry={products.reload} />
        )}
      </section>
    </div>
  );
}

export function CataloguePage() {
  const [params, setParams] = useSearchParams();
  const categories = useRemote<Category[]>("/catalog/categories");
  const records = useRemote<PageResult<Product>>(`/catalog/products?${params}`);
  const selected = params.get("category") ?? "";
  const domain = params.get("domain") ?? "";
  const fields =
    categories.data?.find((item) => item.slug === selected)?.fields ?? {};
  const applied = Object.fromEntries(
    params
      .getAll("attribute")
      .map((entry) => [
        entry.split(":", 1)[0],
        entry.slice(entry.indexOf(":") + 1),
      ]),
  );

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (domain) next.set("domain", domain);
    for (const [key, value] of new FormData(event.currentTarget)) {
      const text = String(value).trim();
      if (!text) continue;
      if (key.startsWith("attribute."))
        next.append("attribute", `${key.slice(10)}:${text}`);
      else next.set(key, text);
    }
    setParams(next);
  }

  return (
    <section className="py-10">
      <h1 className="font-serif text-5xl sm:text-6xl">
        {domain === "pc"
          ? "PC & Workstations"
          : domain === "home"
            ? "Furniture & Interiors"
            : "Marketplace"}
      </h1>
      <nav
        className="my-5 flex flex-wrap gap-3"
        aria-label="Catalogue departments"
      >
        <Link className="secondary" to="/shop">
          All products
        </Link>
        <Link className="secondary" to="/shop?domain=pc">
          PC &amp; Workstations
        </Link>
        <Link className="secondary" to="/shop?domain=home">
          Furniture &amp; Interiors
        </Link>
      </nav>
      <div className="shop-layout">
        <form
          className="panel catalog-filters"
          key={params.toString()}
          onSubmit={apply}
        >
          <Field
            label="Search products"
            name="q"
            maxLength={120}
            defaultValue={params.get("q") ?? ""}
          />
          <label className="field">
            Category
            <select
              value={selected}
              onChange={(event) => {
                const next = new URLSearchParams(params);
                if (event.target.value)
                  next.set("category", event.target.value);
                else next.delete("category");
                next.delete("attribute");
                next.delete("page");
                setParams(next);
              }}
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
          <input type="hidden" name="category" value={selected} />
          {categories.error && (
            <Loading error={categories.error} retry={categories.reload} />
          )}
          <div className="grid w-full grid-cols-2 gap-2">
            <Field
              label="Min ₹"
              name="minimum"
              type="number"
              min="0"
              step="0.01"
              defaultValue={params.get("minimum") ?? ""}
            />
            <Field
              label="Max ₹"
              name="maximum"
              type="number"
              min="0"
              step="0.01"
              defaultValue={params.get("maximum") ?? ""}
            />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              name="available"
              type="checkbox"
              value="true"
              defaultChecked={params.has("available")}
            />{" "}
            In stock
          </label>
          {Object.keys(fields).length > 0 && (
            <details className="w-full" open={params.has("attribute")}>
              <summary className="cursor-pointer font-semibold">
                Specifications
              </summary>
              <div className="mt-3 grid gap-2">
                {Object.entries(fields).map(([key, kind]) => (
                  <Field
                    key={key}
                    label={fieldLabel(key)}
                    name={`attribute.${key}`}
                    type={kind === "number" ? "number" : "text"}
                    min={kind === "number" ? "0.001" : undefined}
                    step={kind === "number" ? "0.001" : undefined}
                    defaultValue={applied[key] ?? ""}
                  />
                ))}
              </div>
            </details>
          )}
          <label className="field">
            Sort
            <select
              name="sort"
              defaultValue={params.get("sort") ?? "relevance"}
            >
              <option value="relevance">Relevance</option>
              <option value="newest">Newest</option>
              <option value="price_asc">Price, low to high</option>
              <option value="price_desc">Price, high to low</option>
            </select>
          </label>
          <button className="action" type="submit">
            Apply filters
          </button>
        </form>
        <div>
          {!records.data ? (
            <Loading error={records.error} retry={records.reload} />
          ) : (
            <>
              <p className="mb-4 text-sm text-stone-700" role="status">
                {records.data.total} products
              </p>
              {records.data.items.length ? (
                <ProductGrid items={records.data.items} />
              ) : (
                <p>No products match these filters.</p>
              )}
              <Pagination
                {...records.data}
                change={(page) => {
                  const next = new URLSearchParams(params);
                  next.set("page", String(page));
                  setParams(next);
                }}
              />
            </>
          )}
        </div>
      </div>
    </section>
  );
}

export function ProductPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const product = useRemote<ProductDetail>(
    `/catalog/products/${encodeURIComponent(slug ?? "")}`,
  );
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [replaceImage, setReplaceImage] = useState<number | null>(null);

  async function add(id: string, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) {
      navigate("/login", { state: { from: location.pathname } });
      return;
    }
    const quantity = Number(new FormData(event.currentTarget).get("quantity"));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await api(`/cart/items/${id}`, "PUT", { quantity });
      setMessage("Cart quantity updated.");
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  if (!product.data)
    return <Loading error={product.error} retry={product.reload} />;
  const item = product.data;
  return (
    <section className="py-10">
      <Link to={`/shop?category=${item.category}`} className="text-link">
        Browse {item.category.replaceAll("-", " ")}
      </Link>
      <div className="detail-layout mt-5">
        <div>
          <ProductMedia
            key={item.images[replaceImage ?? 0]?.url ?? item.id}
            product={
              replaceImage === null
                ? item
                : { ...item, images: [item.images[replaceImage]] }
            }
          />
          {item.images.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-2">
              {item.images.map((image, index) => (
                <button
                  key={`${image.url}-${index}`}
                  className="secondary"
                  aria-pressed={(replaceImage ?? 0) === index}
                  onClick={() => setReplaceImage(index)}
                >
                  Image {index + 1}
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          {item.synthetic && (
            <p className="text-sm text-stone-600">Synthetic demo product</p>
          )}
          <h1 className="font-serif text-5xl sm:text-6xl">{item.name}</h1>
          <p className="mt-4 text-stone-700">{item.description}</p>
          <Link
            to={`/dependency/${item.id}`}
            className="text-link mt-4 inline-block"
          >
            Product dependency graph
          </Link>
          <h2 className="mt-8 font-serif text-3xl">Specifications</h2>
          <dl className="spec-list mt-3">
            {Object.entries(item.attributes).map(([key, value]) => (
              <div key={key}>
                <dt className="capitalize">{fieldLabel(key)}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
      <section className="mt-10">
        <h2 className="mb-4 font-serif text-4xl">Compare sellers</h2>
        <Feedback error={error} message={message} />
        {message && (
          <Link className="mb-4 inline-block text-link" to="/cart">
            View cart
          </Link>
        )}
        {!item.offers.length && <p>No active sellers for this product.</p>}
        <div className="grid gap-3">
          {item.offers.map((offer) => (
            <article key={offer.id} className="offer-row">
              <div>
                <h3 className="font-semibold">{offer.seller}</h3>
                <p className="text-sm text-stone-600">
                  {offer.sku} · {offer.delivery_days} delivery days
                </p>
              </div>
              <strong>{inr(offer.unit_price)}</strong>
              {offer.available > 0 ? (
                <form
                  className="flex items-end gap-3"
                  onSubmit={(event) => void add(offer.id, event)}
                >
                  <Field
                    label="Quantity"
                    className="max-w-20"
                    name="quantity"
                    type="number"
                    min="1"
                    max={Math.min(999, offer.available)}
                    defaultValue="1"
                    required
                  />
                  <button className="action whitespace-nowrap" disabled={busy}>
                    Add to cart
                  </button>
                </form>
              ) : (
                <span>Out of stock</span>
              )}
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}
