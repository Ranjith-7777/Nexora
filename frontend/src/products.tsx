import { useState, type ReactNode } from "react";
import { Link, useHref, useViewTransitionState } from "react-router-dom";
import {
  categoryName,
  price,
  specValue,
  useRemote,
  type Product,
  small,
} from "./commerce";
import { Skeleton } from "./forms";
import { Icon } from "./icons";
import { PartArt } from "./parts";
import { useShopper } from "./shopper";

export function Loading({
  error,
  retry,
  variant = "list",
}: {
  error?: string;
  retry: () => void;
  variant?: "grid" | "detail" | "list";
}) {
  if (error)
    return (
      <div className="outage" role="alert">
        <Icon name="alert" size={26} />
        <div>
          <strong>{error}</strong>
          <p>Nothing you entered is lost.</p>
        </div>
        <button type="button" className="secondary" onClick={retry}>
          Try again
        </button>
      </div>
    );
  if (variant === "grid")
    return (
      <div className="catalog-grid" role="status" aria-label="Loading products">
        {Array.from({ length: 8 }, (_, index) => (
          <div key={index}>
            <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
            <Skeleton className="mt-3 h-4 w-3/4" />
            <Skeleton className="mt-2 h-4 w-1/3" />
          </div>
        ))}
      </div>
    );
  if (variant === "detail")
    return (
      <div
        className="detail-layout py-6"
        role="status"
        aria-label="Loading product details"
      >
        <Skeleton className="aspect-[4/3] w-full rounded-2xl" />
        <div className="space-y-4">
          <Skeleton className="h-10 w-2/3" />
          <Skeleton lines={3} className="h-4 w-full" />
          <Skeleton className="h-40 w-full rounded-xl" />
        </div>
      </div>
    );
  return (
    <div className="min-h-64 py-6" role="status" aria-label="Loading">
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
      className="mt-10 flex items-center justify-center gap-5"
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
      <span className="nx-num text-soft">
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

export function ProductPhoto({
  product,
  index = 0,
  eager = false,
  name,
  sizes = "(max-width: 40rem) 45vw, 20rem",
}: {
  product: Pick<Product, "images" | "category" | "domain">;
  index?: number;
  eager?: boolean;
  /** Shared by the card and the detail page, so the picture carries over. */
  name?: string;
  sizes?: string;
}) {
  const [failed, setFailed] = useState<string>();
  const image = product.images[index];
  return (
    <div
      className="product-media"
      style={name ? { viewTransitionName: name } : undefined}
    >
      {image && failed !== image.url ? (
        <img
          src={image.url}
          srcSet={
            small(image.url) === image.url
              ? undefined
              : `${small(image.url)} 440w, ${image.url} 800w`
          }
          sizes={sizes}
          alt={image.alt_text}
          loading={eager ? "eager" : "lazy"}
          fetchPriority={eager ? "high" : undefined}
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(image.url)}
        />
      ) : (
        <div className="placeholder">
          <PartArt category={product.category} domain={product.domain} />
          <span className="sr-only">Photo unavailable</span>
        </div>
      )}
    </div>
  );
}

export function Stars({ rating }: { rating: NonNullable<Product["rating"]> }) {
  return (
    <span className="stars">
      <span aria-hidden="true">★</span> {rating.average}{" "}
      <span className="text-faint">
        ({rating.count}
        <span className="sr-only"> verified reviews</span>)
      </span>
    </span>
  );
}

const telling: Record<string, string[]> = {
  processors: ["cores", "socket"],
  "graphics-cards": ["memory_gb", "length_mm"],
  motherboards: ["socket", "form_factor"],
  ram: ["capacity_gb", "memory_type"],
  storage: ["capacity_gb", "interface"],
  "power-supplies": ["power_w", "efficiency_rating"],
  cabinets: ["form_factor", "gpu_clearance_mm"],
  "cooling-systems": ["cooling_type", "height_mm"],
  monitors: ["diagonal_in", "resolution"],
  peripherals: ["device_type", "interface"],
  beds: ["bed_size", "material"],
  sofas: ["seats", "colour"],
  rugs: ["colour", "width_cm"],
};
/** The two facts a shopper compares first in each category. */
export function keyFacts(product: Product) {
  return (telling[product.category] ?? ["colour", "material"])
    .filter((key) => product.attributes[key])
    .map((key) => {
      const value = specValue(key, product.attributes[key]);
      if (key === "cores") return `${value} cores`;
      if (key === "seats") return `${value} seats`;
      if (key === "gpu_clearance_mm") return `cards to ${value}`;
      return value;
    })
    .join(" · ");
}

export function SaveButton({
  product,
  withLabel = false,
}: {
  product: { id: string; name: string };
  withLabel?: boolean;
}) {
  const { saved, toggleSaved } = useShopper();
  const on = saved.has(product.id);
  return (
    <button
      type="button"
      className={withLabel ? "secondary" : "icon-button save"}
      aria-pressed={on}
      aria-label={withLabel ? undefined : `Save ${product.name}`}
      onClick={() => void toggleSaved(product)}
    >
      <Icon name="heart" filled={on} />
      {withLabel && (on ? "Saved" : "Save")}
    </button>
  );
}

export function ProductCard({
  product,
  eager = false,
  children,
}: {
  product: Product;
  eager?: boolean;
  children?: ReactNode;
}) {
  const to = `/shop/${product.slug}`;
  const moving = useViewTransitionState(useHref(to));
  const { compared, toggleCompared } = useShopper();
  const comparing = compared.some((entry) => entry.id === product.id);
  const stock =
    product.in_stock === undefined
      ? null
      : product.in_stock
        ? "In stock"
        : product.from_price
          ? "Out of stock"
          : "No seller yet";
  return (
    <article className="product-card" data-domain={product.domain}>
      <Link
        to={to}
        className="product-link"
        viewTransition
        state={{ preview: product }}
      >
        <ProductPhoto
          product={product}
          eager={eager}
          name={moving ? "product-photo" : undefined}
        />
        <h3>{product.name}</h3>
        <p className="product-facts">
          {keyFacts(product) || categoryName(product.category)}
        </p>
        <p className="product-price">
          {product.from_price ? (
            <>
              <span className="nx-num">{price(product.from_price)}</span>
              {product.rating && <Stars rating={product.rating} />}
            </>
          ) : (
            <span className="text-faint">Not sold right now</span>
          )}
        </p>
        {stock && (
          <p className={`stock ${product.in_stock ? "in" : "out"}`}>{stock}</p>
        )}
      </Link>
      <SaveButton product={product} />
      <button
        type="button"
        className="compare-toggle"
        aria-pressed={comparing}
        onClick={() => toggleCompared(product)}
      >
        <span className="tick" aria-hidden="true">
          {comparing && <Icon name="check" size={14} />}
        </span>
        Compare
        <span className="sr-only"> {product.name}</span>
      </button>
      {children}
    </article>
  );
}

export function ProductGrid({
  items,
  eager = 0,
}: {
  items: Product[];
  eager?: number;
}) {
  return (
    <div className="catalog-grid">
      {items.map((product, index) => (
        <ProductCard key={product.id} product={product} eager={index < eager} />
      ))}
    </div>
  );
}

/** One row that scrolls sideways on small screens. */
export function ProductRow({
  title,
  items,
  action,
}: {
  title: string;
  items: Product[];
  action?: ReactNode;
}) {
  if (!items.length) return null;
  return (
    <section className="product-row">
      <div className="row-head">
        <h2>{title}</h2>
        {action}
      </div>
      <div className="row-track" tabIndex={0} role="group" aria-label={title}>
        {items.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </section>
  );
}

export function RecentRow({ except }: { except?: string }) {
  const { signedIn, ready, viewed, forgetViewed } = useShopper();
  const [cleared, setCleared] = useState(false);
  const own = useRemote<Product[]>(ready && signedIn ? "/recent" : null);
  const local = useRemote<Product[]>(
    ready && !signedIn && viewed.length
      ? `/catalog/cards?${viewed.map((id) => `id=${id}`).join("&")}`
      : null,
  );
  const items = ((signedIn ? own.data : local.data) ?? []).filter(
    (product) => product.id !== except,
  );
  if (cleared || !items.length) return null;
  return (
    <ProductRow
      title="You looked at"
      items={items.slice(0, 10)}
      action={
        <button
          type="button"
          className="text-link"
          onClick={() => void forgetViewed().then(() => setCleared(true))}
        >
          Clear this list
        </button>
      }
    />
  );
}
