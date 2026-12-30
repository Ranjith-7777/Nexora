import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  categoryName,
  plural,
  price,
  specLabel,
  specValue,
  useRemote,
  type ProductDetail,
} from "./commerce";
import { EmptyState } from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Loading, ProductPhoto } from "./products";
import { useShopper } from "./shopper";

type Row = { label: string; values: (string | null)[]; best?: number };

function rows(products: ProductDetail[]): Row[] {
  const offer = (product: ProductDetail) =>
    product.offers.find((entry) => entry.available > 0);
  const prices = products.map((product) => offer(product)?.unit_price ?? null);
  const real = prices.filter((value) => value !== null).map(Number);
  const cheapest =
    real.length > 1
      ? prices.findIndex((v) => v !== null && Number(v) === Math.min(...real))
      : -1;
  const keys = [
    ...new Set(products.flatMap((product) => Object.keys(product.attributes))),
  ];
  return [
    {
      label: "Best price",
      values: prices.map((value) => (value ? price(value) : "Out of stock")),
      best: new Set(real).size > 1 ? cheapest : -1,
    },
    {
      label: "Sellers in stock",
      values: products.map((product) =>
        String(product.offers.filter((entry) => entry.available > 0).length),
      ),
    },
    {
      label: "Fastest delivery",
      values: products.map((product) => {
        const days = product.offers
          .filter((entry) => entry.available > 0)
          .map((entry) => entry.delivery_days);
        return days.length ? plural(Math.min(...days), "day") : null;
      }),
    },
    {
      label: "Returns",
      values: products.map((product) => {
        const days = offer(product)?.return_days;
        return days ? plural(days, "day") : days === 0 ? "Not accepted" : null;
      }),
    },
    {
      label: "Reviews",
      values: products.map((product) =>
        product.rating
          ? `${product.rating.average} of 5 (${product.rating.count})`
          : "No reviews yet",
      ),
    },
    {
      label: "Brand",
      values: products.map((product) => product.manufacturer ?? null),
    },
    ...keys.map((key) => ({
      label: specLabel(key),
      values: products.map((product) =>
        product.attributes[key]
          ? specValue(key, product.attributes[key])
          : null,
      ),
    })),
  ];
}

export function ComparePage() {
  useMeta({ title: "Compare" });
  const [params, setParams] = useSearchParams();
  const [differences, setDifferences] = useState(false);
  const { compared, add, toggleCompared } = useShopper();
  const slugs = [...new Set(params.getAll("slug"))].slice(0, 4);
  const chosen = slugs.length ? slugs : compared.map((product) => product.slug);
  const result = useRemote<ProductDetail[]>(
    chosen.length > 1
      ? `/catalog/compare?${chosen.map((slug) => `slug=${encodeURIComponent(slug)}`).join("&")}`
      : null,
    true,
  );
  const products = result.data ?? [];
  const mixed = new Set(products.map((product) => product.category)).size > 1;
  const table = rows(products).filter(
    (row) => !differences || new Set(row.values).size > 1,
  );
  return (
    <section className="compare">
      <h1 className="nx-page-title">Compare</h1>
      {chosen.length < 2 ? (
        <EmptyState
          title="Choose two to four products"
          description="Tick Compare on products of the same kind. They will wait at the bottom of the page until you are ready."
          action={
            <Link className="action" to="/shop">
              Go to the shop
            </Link>
          }
        />
      ) : !result.data ? (
        <Loading error={result.error} retry={result.reload} variant="grid" />
      ) : (
        <>
          {mixed && (
            <p className="note">
              These are different kinds of product, so many rows will not line
              up.
            </p>
          )}
          <label className="switch max-w-xs">
            <input
              type="checkbox"
              checked={differences}
              onChange={(event) => setDifferences(event.target.checked)}
            />
            Differences only
          </label>
          <div
            className="compare-scroll"
            tabIndex={0}
            role="region"
            aria-label="Comparison table"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">
                    <span className="sr-only">Detail</span>
                  </th>
                  {products.map((product) => {
                    const offer = product.offers.find(
                      (entry) => entry.available > 0,
                    );
                    return (
                      <th scope="col" key={product.id}>
                        <Link to={`/shop/${product.slug}`}>
                          <ProductPhoto product={product} eager />
                          {product.name}
                        </Link>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            className="action compact"
                            disabled={!offer}
                            onClick={(event) =>
                              offer &&
                              void add(
                                offer.id,
                                1,
                                product.name,
                                event.currentTarget
                                  .closest("th")
                                  ?.querySelector(".product-media"),
                              )
                            }
                          >
                            {offer ? "Add to cart" : "Out of stock"}
                          </button>
                          {products.length > 2 && (
                            <button
                              type="button"
                              className="icon-button small"
                              aria-label={`Remove ${product.name}`}
                              onClick={() => {
                                const next = new URLSearchParams();
                                for (const slug of chosen)
                                  if (slug !== product.slug)
                                    next.append("slug", slug);
                                setParams(next, {
                                  replace: true,
                                  preventScrollReset: true,
                                });
                                if (compared.some((e) => e.id === product.id))
                                  toggleCompared(product);
                              }}
                            >
                              <Icon name="close" size={16} />
                            </button>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {table.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    {row.values.map((value, index) => (
                      <td
                        key={products[index].id}
                        className={row.best === index ? "best" : undefined}
                      >
                        {value ?? (
                          <span className="unknown">Not published</span>
                        )}
                        {row.best === index && (
                          <span className="best-mark">Lowest</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
                {!table.length && (
                  <tr>
                    <td colSpan={products.length + 1}>
                      Every published detail is the same.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="mt-4 text-sm text-soft">
            “Not published” means the seller has not given that detail. Do not
            read it as a yes or a no.
          </p>
          <Link
            className="text-link mt-4 inline-block"
            to={`/shop?category=${products[0].category}`}
          >
            See more {categoryName(products[0].category).toLowerCase()}
          </Link>
        </>
      )}
    </section>
  );
}
