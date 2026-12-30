import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, errorMessage } from "./api";
import {
  categoryName,
  day,
  plural,
  price,
  specLabel,
  specValue,
  useRemote,
  type PageResult,
  type Product,
  type ProductDetail,
  type PublicOffer,
  small,
} from "./commerce";
import { FitFindings, FitBadge, OwnedHint, useFit } from "./FitCheck";
import { Feedback, Field } from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Sheet } from "./overlay";
import {
  Loading,
  Pagination,
  ProductPhoto,
  ProductRow,
  RecentRow,
  SaveButton,
  Stars,
} from "./products";
import { useShopper } from "./shopper";

function Gallery({ product }: { product: Product }) {
  const [shown, setShown] = useState(0);
  const [open, setOpen] = useState(false);
  const [close, setClose] = useState(false);
  const image = product.images[shown];
  return (
    <div className="gallery">
      <div className="relative">
        <ProductPhoto
          product={product}
          index={shown}
          eager
          sizes="(max-width: 64rem) 92vw, 40rem"
          name="product-photo"
        />
        {image && (
          <button
            type="button"
            className="icon-button zoom"
            aria-label="Look closer"
            onClick={() => setOpen(true)}
          >
            <Icon name="zoom" />
          </button>
        )}
      </div>
      {product.images.length > 1 && (
        <div className="thumbs" role="group" aria-label="Pictures">
          {product.images.map((entry, index) => (
            <button
              key={entry.url}
              type="button"
              aria-pressed={index === shown}
              aria-label={`Picture ${index + 1}: ${entry.alt_text}`}
              onClick={() => setShown(index)}
            >
              <img src={small(entry.url)} alt="" />
            </button>
          ))}
        </div>
      )}
      {product.synthetic && (
        <p className="mt-3 text-sm text-faint">
          Illustration of a synthetic demo product. It is not a photo of an item
          for sale.
        </p>
      )}
      {image && (
        <Sheet
          open={open}
          title={product.name}
          side="wide"
          onClose={() => {
            setOpen(false);
            setClose(false);
          }}
        >
          <button
            type="button"
            className={`closer ${close ? "near" : ""}`}
            aria-label={close ? "Zoom out" : "Zoom in"}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              event.currentTarget.style.setProperty(
                "--at",
                event.detail
                  ? `${((event.clientX - box.left) / box.width) * 100}% ${((event.clientY - box.top) / box.height) * 100}%`
                  : "50% 50%",
              );
              setClose(!close);
            }}
            onPointerMove={(event) => {
              if (!close) return;
              const box = event.currentTarget.getBoundingClientRect();
              event.currentTarget.style.setProperty(
                "--at",
                `${((event.clientX - box.left) / box.width) * 100}% ${((event.clientY - box.top) / box.height) * 100}%`,
              );
            }}
          >
            <img src={image.url} alt={image.alt_text} />
          </button>
        </Sheet>
      )}
    </div>
  );
}

function Delivery({ slug, offer }: { slug: string; offer: PublicOffer }) {
  const { terms, setTerms } = useShopper();
  const [entry, setEntry] = useState(terms.pin);
  const [error, setError] = useState("");
  const answer = useRemote<
    { listing_id: string; serviceable: boolean | null }[]
  >(
    terms.pin
      ? `/catalog/products/${slug}/serviceability?pin=${terms.pin}`
      : null,
  );
  const reach = answer.data?.find((row) => row.listing_id === offer.id);
  return (
    <div className="promise">
      <Icon name="truck" />
      <div className="min-w-0 flex-1">
        <p>
          <strong>
            Standard delivery is free, about{" "}
            {plural(offer.delivery_days, "day")}
          </strong>
          {offer.express_fee && offer.express_days! < offer.delivery_days && (
            <>
              <br />
              Express in {plural(offer.express_days!, "day")} for{" "}
              {price(offer.express_fee)}
            </>
          )}
        </p>
        <form
          className="pin"
          onSubmit={(event) => {
            event.preventDefault();
            if (!/^[1-9]\d{5}$/.test(entry))
              return setError("Enter a six-digit PIN code.");
            setError("");
            setTerms({ pin: entry });
          }}
        >
          <label>
            <span className="sr-only">Delivery PIN code</span>
            <input
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={6}
              placeholder="PIN code"
              value={entry}
              onChange={(event) => setEntry(event.target.value.trim())}
            />
          </label>
          <button className="secondary">Check PIN</button>
        </form>
        <p role="status" className="text-sm">
          {error ? (
            <span className="text-danger">{error}</span>
          ) : !terms.pin ? (
            ""
          ) : answer.error ? (
            <span className="text-danger">{answer.error}</span>
          ) : !reach ? (
            "Checking…"
          ) : reach.serviceable === null ? (
            `${offer.seller} has not published where they deliver. Checkout will tell you.`
          ) : reach.serviceable ? (
            `${offer.seller} delivers to ${terms.pin}.`
          ) : (
            <span className="text-danger">
              {offer.seller} does not deliver to {terms.pin}. Try another
              seller.
            </span>
          )}
        </p>
      </div>
    </div>
  );
}

function BuyBox({ product }: { product: ProductDetail }) {
  const shopper = useShopper();
  const navigate = useNavigate();
  const [variant, setVariant] = useState<string>();
  const [offerId, setOfferId] = useState<string>();
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const offers = product.offers.filter(
    (offer) => !variant || offer.variant_id === variant,
  );
  const offer =
    offers.find((entry) => entry.id === offerId) ??
    offers.find((entry) => entry.available > 0) ??
    offers[0];
  const most = offer ? Math.min(999, offer.available) : 1;
  const amount = Math.min(quantity, Math.max(1, most));

  async function add(after?: string) {
    if (!offer) return;
    setBusy(true);
    const done = await shopper.add(
      offer.id,
      amount,
      product.name,
      document.querySelector(".gallery .product-media"),
    );
    setBusy(false);
    if (done && after) navigate(after);
  }

  return (
    <div className="buy" ref={box}>
      {product.variants.length > 1 && (
        <fieldset className="variants">
          <legend>Version</legend>
          {product.variants.map((entry) => {
            const own = product.offers.filter(
              (row) => row.variant_id === entry.id,
            );
            const active = variant
              ? variant === entry.id
              : offer?.variant_id === entry.id;
            return (
              <label key={entry.id} data-on={active || undefined}>
                <input
                  type="radio"
                  name="variant"
                  checked={active}
                  onChange={() => {
                    setVariant(entry.id);
                    setOfferId(undefined);
                  }}
                />
                {entry.name}
                <small>
                  {own[0] ? price(own[0].unit_price) : "Not sold right now"}
                </small>
              </label>
            );
          })}
        </fieldset>
      )}
      {!offer ? (
        <p className="note">
          No seller lists this product now. Save it, or set a stock alert below.
        </p>
      ) : (
        <>
          <p className="buy-price nx-num">{price(offer.unit_price)}</p>
          <p>
            Sold by{" "}
            <Link className="text-link" to={`/sellers/${offer.seller_id}`}>
              {offer.seller}
            </Link>
          </p>
          <p className={`stock ${offer.available > 0 ? "in" : "out"}`}>
            {offer.available > 5
              ? "In stock"
              : offer.available > 0
                ? `Only ${offer.available} left at this seller`
                : "Out of stock at this seller"}
          </p>
          {offer.available > 0 && (
            <>
              <div className="buy-actions">
                <label className="quantity">
                  <span>Quantity</span>
                  <input
                    type="number"
                    min="1"
                    max={most}
                    value={quantity}
                    onChange={(event) =>
                      setQuantity(Math.max(1, Number(event.target.value) || 1))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="action flex-1"
                  disabled={busy}
                  onClick={() => void add()}
                >
                  Add to cart
                </button>
              </div>
              <button
                type="button"
                className="secondary w-full"
                disabled={busy}
                onClick={() => void add(`/checkout?only=${offer.id}`)}
              >
                Buy now
              </button>
              <p className="text-sm text-soft">
                Buy now opens a final review. Nothing is ordered until you
                confirm there.
              </p>
            </>
          )}
          <Delivery slug={product.slug} offer={offer} />
          <div className="promise">
            <Icon name="undo" />
            <p>
              {offer.return_days
                ? `Return within ${plural(offer.return_days, "day")} of delivery`
                : offer.return_days === 0
                  ? "This seller does not accept returns"
                  : "This seller has not published a return policy"}
            </p>
          </div>
          <div className="promise">
            <Icon name="check" />
            <p>
              {offer.warranty ?? "This seller has not published a warranty"}
            </p>
          </div>
        </>
      )}
      <div className="flex flex-wrap gap-2">
        <SaveButton product={product} withLabel />
        <CompareButton product={product} />
      </div>
      {offers.length > 1 && (
        <section className="sellers" aria-labelledby="compare-sellers">
          <h2 id="compare-sellers">Compare sellers</h2>
          <div className="grid gap-2">
            {offers.map((entry) => (
              <article
                key={entry.id}
                className="offer-row"
                data-on={entry.id === offer?.id || undefined}
              >
                <div className="min-w-0">
                  <h3>{entry.seller}</h3>
                  <p className="text-sm text-soft">
                    {entry.available > 0
                      ? `${plural(entry.delivery_days, "day")} · ${entry.available} available`
                      : "Out of stock"}
                    {entry.return_days
                      ? ` · ${entry.return_days}-day returns`
                      : ""}
                  </p>
                </div>
                <strong className="nx-num">{price(entry.unit_price)}</strong>
                <button
                  type="button"
                  className="secondary"
                  aria-pressed={entry.id === offer?.id}
                  onClick={() => setOfferId(entry.id)}
                >
                  {entry.id === offer?.id ? "Chosen" : "Choose"}
                  <span className="sr-only"> {entry.seller}</span>
                </button>
              </article>
            ))}
          </div>
        </section>
      )}
      {offer && offer.available > 0 && (
        <div className="buy-dock">
          <span className="nx-num">{price(offer.unit_price)}</span>
          <button
            type="button"
            className="action flex-1"
            disabled={busy}
            onClick={() => void add()}
          >
            Add to cart<span className="sr-only">: {product.name}</span>
          </button>
        </div>
      )}
    </div>
  );
}

function CompareButton({ product }: { product: Product }) {
  const { compared, toggleCompared } = useShopper();
  const on = compared.some((entry) => entry.id === product.id);
  return (
    <button
      type="button"
      className="secondary"
      aria-pressed={on}
      onClick={() => toggleCompared(product)}
    >
      {on ? "In comparison" : "Compare"}
    </button>
  );
}

function SetupCheck({ product }: { product: Product }) {
  const { cart, compared, signedIn } = useShopper();
  const [asked, setAsked] = useState(false);
  const inCart = (cart?.lines ?? [])
    .filter((line) => line.product_id !== product.id)
    .map((line) => line.product_id);
  const fit = useFit(
    asked ? [...new Set([product.id, ...inCart])].slice(0, 12) : [],
    signedIn,
  );
  if (product.domain !== "pc")
    return (
      <section className="panel setup-check" data-scene="home">
        <h2>Will it fit your room?</h2>
        <p>
          {["width_cm", "depth_cm", "height_cm"].every(
            (key) => product.attributes[key],
          )
            ? `It needs ${product.attributes.width_cm} × ${product.attributes.depth_cm} cm of floor and stands ${product.attributes.height_cm} cm tall.`
            : "The seller has not published every size."}
        </p>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <Link className="secondary" to="/builder/room">
            Place it on a floor plan
          </Link>
          <Link className="text-link" to={`/dependency/${product.id}`}>
            What goes with it
          </Link>
        </div>
      </section>
    );
  return (
    <section className="panel setup-check" data-scene="pc">
      <h2>Check against my setup</h2>
      <p>
        Compares sizes, sockets, connectors and power with the PC parts in your
        cart{signedIn ? " and the parts you already own" : ""}.
      </p>
      {!asked ? (
        <button type="button" className="action" onClick={() => setAsked(true)}>
          Check fit
        </button>
      ) : fit.error ? (
        <Loading error={fit.error} retry={fit.retry} />
      ) : !fit.report ? (
        <p role="status">Checking…</p>
      ) : fit.report.checked.length < 2 ? (
        <>
          <p role="status">
            There is nothing to compare with yet. Add another PC part to your
            cart{compared.length ? "" : ", or try the fit checker"}.
          </p>
          <Link className="text-link" to={`/fit?add=${product.slug}`}>
            Open the fit checker with this part
          </Link>
        </>
      ) : (
        <div role="status" className="w-full">
          <p className="mb-3 flex flex-wrap items-center gap-2">
            <FitBadge status={fit.report.status} />
            Checked against{" "}
            {plural(fit.report.checked.length - 1, "other part")}
          </p>
          <FitFindings report={fit.report} />
        </div>
      )}
      {!signedIn && asked && <OwnedHint />}
    </section>
  );
}

type History = {
  series: {
    listing_id: string;
    seller: string;
    points: { at: string; price: string }[];
  }[];
  lowest: string | null;
  highest: string | null;
  since: string | null;
  changes: number;
};

function PriceHistory({ slug }: { slug: string }) {
  const history = useRemote<History>(`/catalog/products/${slug}/prices`);
  const data = history.data;
  if (history.error)
    return <Loading error={history.error} retry={history.reload} />;
  if (!data?.since || !data.lowest || !data.highest) return null;
  const start = new Date(data.since).getTime();
  const end = Date.now();
  const low = Number(data.lowest);
  const high = Number(data.highest);
  const x = (at: string | number) =>
    40 + ((new Date(at).getTime() - start) / Math.max(1, end - start)) * 540;
  const y = (value: number) =>
    high === low ? 60 : 100 - ((value - low) / (high - low)) * 80;
  return (
    <section>
      <h2>Price history</h2>
      {data.changes === 0 ? (
        <p className="text-soft">
          The price has not changed since {day(data.since)}, when we started
          recording it.
        </p>
      ) : (
        <>
          <svg
            className="history"
            viewBox="0 0 600 130"
            role="img"
            aria-label={`Prices since ${day(data.since)} ranged from ${price(low)} to ${price(high)}.`}
          >
            <path d="M40 20H580M40 100H580" className="grid-line" />
            {data.series.map((series, index) => {
              const steps = series.points.map((point, at) =>
                at === 0
                  ? `M${x(point.at)} ${y(Number(point.price))}`
                  : `H${x(point.at)}V${y(Number(point.price))}`,
              );
              return (
                <path
                  key={series.listing_id}
                  className={`line-${index % 3}`}
                  d={`${steps.join("")}H580`}
                />
              );
            })}
          </svg>
          <div className="flex justify-between text-sm text-soft">
            <span>{day(data.since)}</span>
            <span>
              Lowest {price(low)}, highest {price(high)}
            </span>
            <span>Today</span>
          </div>
          <ul className="legend">
            {data.series.map((series, index) => (
              <li key={series.listing_id}>
                <span className={`key-${index % 3}`} />
                {series.seller}, now {price(series.points.at(-1)!.price)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function Alerts({ product }: { product: ProductDetail }) {
  const { signedIn, say } = useShopper();
  const location = useLocation();
  const best = product.offers.find((offer) => offer.available > 0);
  const [busy, setBusy] = useState(false);
  async function save(body: object, text: string) {
    setBusy(true);
    try {
      await api("/alerts", "POST", { product_id: product.id, ...body });
      say(text, { action: { label: "See alerts", to: "/notifications" } });
    } catch (failure) {
      say(errorMessage(failure), { tone: "problem" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section>
      <h2>Tell me when it changes</h2>
      <p className="text-soft">
        Alerts appear in your Nexora notifications. We do not send email or
        texts.
      </p>
      {!signedIn ? (
        <Link
          className="text-link"
          to="/login"
          state={{ from: location.pathname }}
        >
          Sign in to set an alert
        </Link>
      ) : best ? (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save(
              {
                kind: "price",
                target: new FormData(event.currentTarget).get("target"),
              },
              "Price alert set.",
            );
          }}
        >
          <Field
            label="When the price reaches ₹"
            name="target"
            type="number"
            min="1"
            step="0.01"
            max={best.unit_price}
            defaultValue={Math.floor(Number(best.unit_price) * 0.9)}
            required
          />
          <button className="secondary" disabled={busy}>
            Set price alert
          </button>
        </form>
      ) : (
        <button
          type="button"
          className="secondary"
          disabled={busy}
          onClick={() => void save({ kind: "stock" }, "Stock alert set.")}
        >
          Tell me when it is back in stock
        </button>
      )}
    </section>
  );
}

type Review = {
  id: string;
  rating: number;
  title: string;
  body: string;
  author: string;
  created_at: string;
};
type Reviews = PageResult<Review> & {
  distribution: Record<string, number>;
  average: string | null;
};

function ReviewSection({ product }: { product: Product }) {
  const { signedIn, ready } = useShopper();
  const [page, setPage] = useState(1);
  const [writing, setWriting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const reviews = useRemote<Reviews>(
    `/catalog/products/${product.slug}/reviews?page=${page}`,
  );
  const mine = useRemote<{ can_review: boolean; review: Review | null }>(
    ready && signedIn ? `/account/reviews/${product.id}` : null,
  );
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      await api("/account/reviews", "PUT", {
        ...form,
        rating: Number(form.rating),
        product_id: product.id,
      });
      setWriting(false);
      setMessage("Your review is published.");
      reviews.reload();
      mine.reload();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  const data = reviews.data;
  return (
    <section id="reviews">
      <h2>Reviews</h2>
      <Feedback error={error} message={message} />
      {!data ? (
        <Loading error={reviews.error} retry={reviews.reload} />
      ) : data.total === 0 ? (
        <p className="text-soft">
          No reviews yet. Only people whose order was delivered can write one.
        </p>
      ) : (
        <div className="reviews">
          <div className="review-sum">
            <p className="text-4xl font-extrabold">{data.average}</p>
            <p>{plural(data.total, "verified review")}</p>
            {Object.entries(data.distribution)
              .sort(([a], [b]) => Number(b) - Number(a))
              .map(([stars, count]) => (
                <p key={stars} className="bar">
                  <span>{stars}★</span>
                  <meter
                    min={0}
                    max={data.total}
                    value={count}
                    aria-label={`${stars} stars`}
                  />
                  <span className="nx-num">{count}</span>
                </p>
              ))}
          </div>
          <div className="grid gap-5">
            {data.items.map((review) => (
              <article key={review.id}>
                <p aria-label={`${review.rating} out of 5`} className="stars">
                  {"★".repeat(review.rating)}
                  <span className="text-line-strong">
                    {"★".repeat(5 - review.rating)}
                  </span>
                </p>
                <h3>{review.title}</h3>
                <p>{review.body}</p>
                <p className="text-sm text-faint">
                  {review.author}, {day(review.created_at)}. Bought on Nexora.
                </p>
              </article>
            ))}
            <Pagination {...data} change={setPage} />
          </div>
        </div>
      )}
      {mine.data?.can_review && !writing && (
        <button
          type="button"
          className="secondary mt-4"
          onClick={() => setWriting(true)}
        >
          {mine.data.review ? "Edit your review" : "Write a review"}
        </button>
      )}
      {writing && (
        <form className="panel mt-4 max-w-xl" onSubmit={submit}>
          <fieldset className="rate">
            <legend>Your rating</legend>
            {[1, 2, 3, 4, 5].map((value) => (
              <label key={value}>
                <input
                  type="radio"
                  name="rating"
                  value={value}
                  required
                  defaultChecked={mine.data?.review?.rating === value}
                />
                {value}★
              </label>
            ))}
          </fieldset>
          <Field
            label="Headline"
            name="title"
            minLength={3}
            maxLength={120}
            defaultValue={mine.data?.review?.title}
            required
          />
          <label className="field">
            What should other shoppers know?
            <textarea
              name="body"
              rows={4}
              minLength={10}
              maxLength={3000}
              defaultValue={mine.data?.review?.body}
              required
            />
          </label>
          <div className="flex gap-2">
            <button className="action" disabled={busy}>
              Publish review
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setWriting(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

export function ProductPage() {
  const { slug = "" } = useParams();
  const location = useLocation();
  const { see } = useShopper();
  const path = `/catalog/products/${encodeURIComponent(slug)}`;
  const detail = useRemote<ProductDetail>(path);
  const related = useRemote<{ similar: Product[]; goes_with: Product[] }>(
    detail.data ? `${path}/related` : null,
  );
  const preview = location.state?.preview as Product | undefined;
  const product: Product | undefined =
    detail.data ?? (preview?.slug === slug ? preview : undefined);
  const id = detail.data?.id;
  useEffect(() => {
    if (id) see(id);
  }, [id, see]);
  useMeta({
    title: product?.name ?? "Product",
    description: product?.description,
    image: product?.images[0]?.url,
    index: Boolean(detail.data),
  });
  if (!product)
    return (
      <div className="py-8">
        <Loading variant="detail" error={detail.error} retry={detail.reload} />
        {detail.error && (
          <Link className="text-link mt-4 inline-block" to="/shop">
            Back to the shop
          </Link>
        )}
      </div>
    );
  const sellable = detail.data?.offers.filter((offer) => offer.available > 0);
  const known = Object.entries(product.attributes);
  return (
    <section className="product-page">
      <nav aria-label="Breadcrumb" className="crumbs">
        <Link to={product.domain === "pc" ? "/pcs" : "/furniture"}>
          {product.domain === "pc" ? "PC parts" : "Furniture"}
        </Link>
        <Link to={`/shop?category=${product.category}`}>
          {categoryName(product.category)}
        </Link>
      </nav>
      <div className="detail-layout">
        <Gallery product={product} />
        <div className="product-info">
          <h1>{product.name}</h1>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-soft">
            {product.manufacturer && <span>By {product.manufacturer}</span>}
            {product.rating && (
              <a href="#reviews" className="text-link">
                <Stars rating={product.rating} />
              </a>
            )}
            {product.synthetic && <span>Synthetic demo product</span>}
          </p>
          <p>{product.description}</p>
          {detail.data ? (
            <BuyBox key={detail.data.id} product={detail.data} />
          ) : (
            <Loading error={detail.error} retry={detail.reload} />
          )}
        </div>
      </div>
      {detail.data && (
        <>
          <div className="product-more">
            <div className="grid content-start gap-10">
              <section>
                <h2>Specifications</h2>
                <dl className="spec-list">
                  {known.map(([key, value]) => (
                    <div key={key}>
                      <dt>{specLabel(key)}</dt>
                      <dd>{specValue(key, value)}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-sm text-faint">
                  SKU {product.variants.map((entry) => entry.sku).join(", ")}
                </p>
              </section>
              <PriceHistory slug={product.slug} />
            </div>
            <div className="grid content-start gap-10">
              <SetupCheck key={product.id} product={product} />
              <Alerts product={detail.data} />
            </div>
          </div>
          <ReviewSection product={product} />
          {related.data && (
            <>
              <ProductRow title="Goes with it" items={related.data.goes_with} />
              <ProductRow title="Similar" items={related.data.similar} />
            </>
          )}
          <RecentRow except={product.id} />
          {/* Synthetic demo products are never described to search engines as goods. */}
          {!product.synthetic && (
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{
                __html: JSON.stringify({
                  "@context": "https://schema.org",
                  "@type": "Product",
                  name: product.name,
                  description: product.description,
                  sku: product.variants[0]?.sku,
                  image: product.images.map(
                    (image) => new URL(image.url, window.location.origin).href,
                  ),
                  ...(product.manufacturer && {
                    brand: { "@type": "Brand", name: product.manufacturer },
                  }),
                  ...(product.rating && {
                    aggregateRating: {
                      "@type": "AggregateRating",
                      ratingValue: product.rating.average,
                      reviewCount: product.rating.count,
                    },
                  }),
                  ...(detail.data.offers.length && {
                    offers: {
                      "@type": "AggregateOffer",
                      priceCurrency: "INR",
                      lowPrice: detail.data.offers[0].unit_price,
                      offerCount: detail.data.offers.length,
                      availability: `https://schema.org/${sellable?.length ? "InStock" : "OutOfStock"}`,
                    },
                  }),
                }).replaceAll("<", "\\u003c"),
              }}
            />
          )}
        </>
      )}
    </section>
  );
}
