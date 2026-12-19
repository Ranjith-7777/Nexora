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
import { Badge, EmptyState, Feedback, Field, Skeleton } from "./forms";

export function Loading({
  error,
  retry,
  variant = "list",
}: {
  error?: string;
  retry: () => void;
  variant?: "grid" | "detail" | "list";
}) {
  if (error) {
    return (
      <div className="panel flex-row items-center justify-between" role="alert">
        <span className="text-sm text-red-700">{error}</span>
        <button type="button" className="secondary" onClick={retry}>
          Retry request
        </button>
      </div>
    );
  }
  if (variant === "grid") {
    return (
      <div className="catalog-grid" role="status" aria-label="Loading products">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index} className="product-card p-3">
            <Skeleton className="aspect-[4/3] w-full rounded-lg" />
            <div className="mt-3 space-y-2">
              <Skeleton className="h-3 w-1/3" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-4 w-1/2" />
            </div>
          </div>
        ))}
      </div>
    );
  }
  if (variant === "detail") {
    return (
      <div
        className="detail-layout py-6"
        role="status"
        aria-label="Loading product details"
      >
        <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
        <div className="space-y-4">
          <Skeleton className="h-8 w-2/3" />
          <Skeleton lines={3} className="h-4 w-full" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      </div>
    );
  }
  return (
    <div className="py-6" role="status" aria-label="Loading">
      <Skeleton lines={3} className="h-4 w-full" />
    </div>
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
      className="mt-8 flex items-center justify-between gap-4 border-t border-slate-200 pt-5 text-sm"
      aria-label="Pagination"
    >
      <button
        type="button"
        className="secondary"
        disabled={page <= 1}
        onClick={() => change(page - 1)}
      >
        Previous
      </button>
      <span className="nx-num text-slate-600">
        Page {page} of {last}
      </span>
      <button
        type="button"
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
          <span aria-hidden="true" className="placeholder-mark text-slate-400">
            {product.domain === "pc" ? "▤" : "◫"}
          </span>
          <span>Photo unavailable</span>
        </div>
      )}
      {product.synthetic && (
        <span className="absolute left-2.5 top-2.5 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-medium text-slate-700 shadow-xs ring-1 ring-slate-200">
          Illustrative
        </span>
      )}
    </div>
  );
}

function ProductGrid({ items }: { items: Product[] }) {
  return (
    <div className="catalog-grid">
      {items.map((product) => (
        <article className="product-card" key={product.id}>
          <Link
            to={`/shop/${product.slug}`}
            className="group flex flex-1 flex-col"
          >
            <ProductMedia product={product} />
            <div className="flex flex-1 flex-col justify-between p-4">
              <div>
                <p className="text-xs font-medium capitalize text-slate-500">
                  {product.category.replaceAll("-", " ")}
                </p>
                <h3 className="mt-1 text-base font-semibold text-slate-900 group-hover:text-indigo-700">
                  {product.name}
                </h3>
              </div>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <p className="nx-num text-sm font-semibold text-slate-900">
                  {product.from_price
                    ? `From ${inr(product.from_price)}`
                    : "No active offers"}
                </p>
                {product.from_price ? (
                  <Badge tone="success">In stock</Badge>
                ) : (
                  <Badge tone="neutral">Unavailable</Badge>
                )}
              </div>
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
  const categories = useRemote<Category[]>("/catalog/categories");
  const navigate = useNavigate();

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
    navigate(`/shop?${new URLSearchParams({ q })}`);
  }

  return (
    <div className="space-y-12 py-6 sm:py-10">
      <section className="shop-hero">
        <div className="hero-copy">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-indigo-300">
            Nexora Shopping Intelligence
          </p>
          <h1 className="text-[clamp(2.25rem,4.5vw,3.75rem)] font-bold leading-[1.06] tracking-tight text-white">
            Start with what you want to build.
          </h1>
          <p className="mt-4 max-w-md text-base leading-relaxed text-slate-300">
            Search by workstation goal or room aesthetic, verify compatibility,
            and compare offers from independent sellers.
          </p>
          <form className="hero-search mt-6" onSubmit={search}>
            <input
              aria-label="Search marketplace"
              name="q"
              placeholder="Try a silent coding workstation or an oak dining table"
            />
            <button type="submit">Search</button>
          </form>
          <div className="mt-4 flex flex-wrap items-center gap-4 text-sm text-slate-300">
            <Link
              to="/discover"
              className="font-medium text-indigo-300 underline-offset-4 hover:text-white hover:underline"
            >
              Visual &amp; scene discovery →
            </Link>
            <Link
              to="/missions"
              className="font-medium text-slate-300 underline-offset-4 hover:text-white hover:underline"
            >
              Plan a shopping mission →
            </Link>
          </div>
        </div>
        <img
          className="hero-image"
          src="/marketplace-cover.jpg"
          alt="Sunlit oak workspace with a custom PC and a leather chair"
          fetchPriority="high"
        />
      </section>

      <section aria-label="Primary shopping journeys">
        <div className="domain-grid">
          <Link className="domain-tile" to="/shop?domain=pc">
            <div>
              <span className="block">PC &amp; Workstations</span>
              <span className="mt-1 block text-sm font-normal text-slate-600">
                CPUs, GPUs, memory, cooling, and verified builds
              </span>
            </div>
            <span aria-hidden="true" className="text-indigo-600">
              ↗
            </span>
          </Link>
          <Link className="domain-tile domain-home" to="/shop?domain=home">
            <div>
              <span className="block">Furniture &amp; Interiors</span>
              <span className="mt-1 block text-sm font-normal text-slate-600">
                Chairs, desks, tables, lighting, and room harmony
              </span>
            </div>
            <span aria-hidden="true" className="text-indigo-600">
              ↗
            </span>
          </Link>
        </div>
      </section>

      {categories.data && categories.data.length > 0 && (
        <section aria-label="Browse categories">
          <div className="mb-4 flex items-baseline justify-between gap-3">
            <h2 className="text-xl font-semibold text-slate-900">
              Explore categories
            </h2>
            <Link className="text-link text-sm" to="/shop">
              All categories
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {categories.data.map((category) => (
              <Link
                key={category.slug}
                to={`/shop?category=${category.slug}`}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-indigo-300 hover:bg-indigo-50/50 hover:text-indigo-700"
              >
                {category.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section>
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-2xl font-bold text-slate-900">
            Browse the marketplace
          </h2>
          <Link className="text-link text-sm" to="/shop">
            View all products
          </Link>
        </div>
        {products.data ? (
          products.data.items.length ? (
            <ProductGrid items={products.data.items} />
          ) : (
            <EmptyState
              title="No products are available yet"
              description="Check back soon or explore AI Discovery to search indexed items."
            />
          )
        ) : (
          <Loading
            variant="grid"
            error={products.error}
            retry={products.reload}
          />
        )}
      </section>
    </div>
  );
}

export function CataloguePage() {
  const [params, setParams] = useSearchParams();
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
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
    setMobileFiltersOpen(false);
  }

  return (
    <section className="py-8 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="nx-page-title">
            {domain === "pc"
              ? "PC & Workstations"
              : domain === "home"
                ? "Furniture & Interiors"
                : "Marketplace"}
          </h1>
          <nav
            className="mt-4 flex flex-wrap gap-2"
            aria-label="Catalogue departments"
          >
            <Link className={!domain ? "action" : "secondary"} to="/shop">
              All products
            </Link>
            <Link
              className={domain === "pc" ? "action" : "secondary"}
              to="/shop?domain=pc"
            >
              PC &amp; Workstations
            </Link>
            <Link
              className={domain === "home" ? "action" : "secondary"}
              to="/shop?domain=home"
            >
              Furniture &amp; Interiors
            </Link>
          </nav>
        </div>
        <Link className="secondary" to="/discover">
          AI Discovery
        </Link>
      </div>

      <div className="shop-layout mt-6">
        <form
          className="panel catalog-filters"
          key={params.toString()}
          onSubmit={apply}
        >
          <div className="flex w-full items-end gap-2 lg:block">
            <label className="field flex-1">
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
            <button
              type="button"
              className="secondary lg:hidden"
              aria-expanded={mobileFiltersOpen}
              aria-controls="catalog-advanced-filters"
              onClick={() => setMobileFiltersOpen((prev) => !prev)}
            >
              {mobileFiltersOpen ? "Hide filters" : "Filters"}
            </button>
          </div>
          <input type="hidden" name="category" value={selected} />
          {categories.error && (
            <Loading error={categories.error} retry={categories.reload} />
          )}

          <div
            id="catalog-advanced-filters"
            className={`${mobileFiltersOpen ? "flex" : "hidden"} w-full flex-col gap-3.5 border-t border-slate-200 pt-3.5 lg:flex lg:border-t-0 lg:pt-0`}
          >
            <Field
              label="Search products"
              name="q"
              maxLength={120}
              defaultValue={params.get("q") ?? ""}
            />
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
            <label className="flex items-center gap-2 text-sm text-slate-700">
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
                <summary className="cursor-pointer text-sm font-semibold text-slate-800">
                  Specifications
                </summary>
                <div className="mt-3 grid gap-2.5">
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
            <div className="flex flex-wrap gap-2">
              <button className="action flex-1" type="submit">
                Apply filters
              </button>
              {params.toString() && (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setParams(domain ? { domain } : {});
                    setMobileFiltersOpen(false);
                  }}
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </form>

        <div>
          {!records.data ? (
            <Loading
              variant="grid"
              error={records.error}
              retry={records.reload}
            />
          ) : (
            <>
              <p
                className="nx-num mb-4 text-sm font-medium text-slate-600"
                role="status"
              >
                {records.data.total} products
              </p>
              {records.data.items.length ? (
                <ProductGrid items={records.data.items} />
              ) : (
                <EmptyState
                  title="No products match these filters"
                  description="Try clearing a price ceiling or switching categories."
                  action={
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setParams(domain ? { domain } : {})}
                    >
                      Reset filters
                    </button>
                  }
                />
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

  if (!product.data) {
    return (
      <Loading variant="detail" error={product.error} retry={product.reload} />
    );
  }

  const item = product.data;
  const activeOffers = item.offers.filter((offer) => offer.available > 0);
  const lowestPrice = activeOffers.length
    ? Math.min(...activeOffers.map((offer) => Number(offer.unit_price)))
    : null;

  return (
    <section className="py-8 sm:py-10">
      <nav aria-label="Breadcrumb" className="mb-5 text-sm">
        <Link to={`/shop?category=${item.category}`} className="text-link">
          ← Browse {item.category.replaceAll("-", " ")}
        </Link>
      </nav>

      <div className="detail-layout">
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
                  type="button"
                  className={
                    (replaceImage ?? 0) === index ? "action" : "secondary"
                  }
                  aria-pressed={(replaceImage ?? 0) === index}
                  onClick={() => setReplaceImage(index)}
                >
                  Image {index + 1}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <Badge tone="accent">{item.category.replaceAll("-", " ")}</Badge>
              {item.synthetic && (
                <Badge tone="neutral">Synthetic demo product</Badge>
              )}
              {lowestPrice !== null ? (
                <Badge tone="success">
                  {activeOffers.length} in-stock{" "}
                  {activeOffers.length === 1 ? "offer" : "offers"}
                </Badge>
              ) : (
                <Badge tone="warning">Currently out of stock</Badge>
              )}
            </div>
            <h1 className="nx-page-title">{item.name}</h1>
            {lowestPrice !== null && (
              <p className="nx-num mt-2 text-2xl font-bold text-slate-900">
                From {inr(String(lowestPrice))}
              </p>
            )}
            <p className="mt-3 text-base leading-relaxed text-slate-600">
              {item.description}
            </p>
            <div className="mt-4 flex flex-wrap gap-3">
              <Link to={`/dependency/${item.id}`} className="secondary">
                Product dependency graph
              </Link>
              <Link to="/missions/new" className="secondary">
                Plan in Mission Control
              </Link>
            </div>
          </div>

          <div className="panel">
            <h2 className="text-lg font-semibold text-slate-900">
              Specifications
            </h2>
            <dl className="spec-list w-full">
              {Object.entries(item.attributes).map(([key, value]) => (
                <div key={key}>
                  <dt className="capitalize text-slate-600">
                    {fieldLabel(key)}
                  </dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </div>

      <section className="mt-12">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-2xl font-bold text-slate-900">Compare sellers</h2>
          {message && (
            <Link className="text-link text-sm" to="/cart">
              View cart →
            </Link>
          )}
        </div>
        <Feedback error={error} message={message} />
        {!item.offers.length && (
          <EmptyState
            title="No active sellers for this product"
            description="Check back later or search AI Discovery for compatible alternatives."
          />
        )}
        <div className="mt-3 grid gap-3">
          {item.offers.map((offer) => (
            <article key={offer.id} className="offer-row">
              <div>
                <h3 className="font-semibold text-slate-900">{offer.seller}</h3>
                <p className="nx-num mt-0.5 text-sm text-slate-600">
                  {offer.sku} · {offer.delivery_days} delivery days ·{" "}
                  {offer.available} available
                </p>
              </div>
              <strong className="nx-num text-lg font-bold text-slate-900">
                {inr(offer.unit_price)}
              </strong>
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
                <Badge tone="neutral">Out of stock</Badge>
              )}
            </article>
          ))}
        </div>
      </section>
    </section>
  );
}
