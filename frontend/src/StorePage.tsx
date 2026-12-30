import { useParams } from "react-router-dom";
import { day, plural, price, useRemote, type Product } from "./commerce";
import { EmptyState } from "./forms";
import { useMeta } from "./meta";
import { Loading, ProductGrid } from "./products";

export type Policy = {
  return_days: number | null;
  express_fee: string | null;
  express_days: number | null;
  pin_prefixes: string[] | null;
  warranty: string | null;
  support_note: string | null;
};
type Store = {
  id: string;
  name: string;
  description: string;
  synthetic: boolean;
  since: string | null;
  policy: Policy;
  products: Product[];
};

export function StorePage() {
  const { sellerId = "" } = useParams();
  const store = useRemote<Store>(`/sellers/${encodeURIComponent(sellerId)}`);
  useMeta({
    title: store.data?.name ?? "Seller",
    description: store.data?.description,
    index: Boolean(store.data && !store.data.synthetic),
  });
  if (!store.data)
    return (
      <div className="py-8">
        <h1 className="nx-page-title mb-6">Seller</h1>
        <Loading error={store.error} retry={store.reload} />
      </div>
    );
  const { name, description, synthetic, since, policy, products } = store.data;
  return (
    <section className="store-page">
      <h1 className="nx-page-title">{name}</h1>
      {description && <p className="lead">{description}</p>}
      <p className="text-soft">
        {synthetic
          ? "A made-up seller for this demonstration."
          : since && `On Nexora since ${day(since)}.`}
      </p>
      <dl className="policy">
        <div>
          <dt>Returns</dt>
          <dd>
            {policy.return_days === null
              ? "Not stated"
              : policy.return_days
                ? `Within ${plural(policy.return_days, "day")} of delivery`
                : "Not accepted"}
          </dd>
        </div>
        <div>
          <dt>Express delivery</dt>
          <dd>
            {policy.express_fee === null
              ? "Not offered"
              : `${Number(policy.express_fee) ? price(policy.express_fee) : "Free"}, within ${plural(policy.express_days ?? 1, "day")}`}
          </dd>
        </div>
        <div>
          <dt>Delivers to</dt>
          <dd>
            {policy.pin_prefixes
              ? `PIN codes starting ${policy.pin_prefixes.join(", ")}`
              : "Every PIN code in India"}
          </dd>
        </div>
        <div>
          <dt>Warranty</dt>
          <dd>{policy.warranty ?? "Not stated"}</dd>
        </div>
        {policy.support_note && (
          <div>
            <dt>Help after you buy</dt>
            <dd>{policy.support_note}</dd>
          </div>
        )}
      </dl>
      <h2 className="mb-5 mt-10 text-2xl">From this seller</h2>
      {products.length ? (
        <ProductGrid items={products} />
      ) : (
        <EmptyState title="Nothing listed right now" />
      )}
    </section>
  );
}
