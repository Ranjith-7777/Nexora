import {
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AddressForm, addressText } from "./AddressForm";
import { api, errorMessage, type Address } from "./api";
import {
  plural,
  price,
  inr,
  useRemote,
  type Cart,
  type CartGroup,
  type CartLine,
  small,
} from "./commerce";
import { CordSteps } from "./cord";
import { FitFindings, useFit } from "./FitCheck";
import { EmptyState, Feedback } from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { PartArt } from "./parts";
import { Loading, RecentRow } from "./products";
import { useShopper } from "./shopper";

const pcParts = new Set([
  "processors",
  "graphics-cards",
  "motherboards",
  "ram",
  "storage",
  "power-supplies",
  "cabinets",
  "cooling-systems",
]);

function Thumb({ line }: { line: CartLine }) {
  return (
    <Link
      to={`/shop/${line.product_slug}`}
      className="cart-thumb"
      tabIndex={-1}
      aria-hidden="true"
    >
      {line.image ? (
        <img src={small(line.image)} alt="" />
      ) : (
        <PartArt
          category={line.category ?? ""}
          domain={pcParts.has(line.category ?? "") ? "pc" : "home"}
        />
      )}
    </Link>
  );
}

function Receipt({
  cart,
  title,
  children,
}: {
  cart: Cart;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div className="receipt-wrap">
      <div className="receipt-slot" />
      <div className="mx-1 overflow-hidden">
        <div className="receipt">
          <h2>{title}</h2>
          <dl className="spec-list w-full">
            <div>
              <dt>
                {plural(
                  cart.lines.reduce((sum, line) => sum + line.quantity, 0),
                  "item",
                )}
              </dt>
              <dd>{inr(cart.subtotal)}</dd>
            </div>
            {Number(cart.discount) > 0 && (
              <div>
                <dt>{cart.promotion?.code}</dt>
                <dd>−{inr(cart.discount)}</dd>
              </div>
            )}
            <div>
              <dt>
                {cart.delivery === "express" ? "Express delivery" : "Delivery"}
              </dt>
              <dd>
                {Number(cart.delivery_charge)
                  ? inr(cart.delivery_charge)
                  : "Free"}
              </dd>
            </div>
            <div>
              <dt>Tax</dt>
              <dd>Not calculated in this demo</dd>
            </div>
            <div className="total">
              <dt>Total</dt>
              <dd>{inr(cart.total)}</dd>
            </div>
          </dl>
          {children}
        </div>
      </div>
    </div>
  );
}

function Quantity({ line }: { line: CartLine }) {
  const { setQuantity, say } = useShopper();
  const [busy, setBusy] = useState(false);
  async function change(next: number) {
    setBusy(true);
    try {
      await setQuantity(line.id, next);
    } catch (failure) {
      say(errorMessage(failure), { tone: "problem" });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      className="stepper"
      role="group"
      aria-label={`Quantity of ${line.name}`}
    >
      <button
        type="button"
        aria-label="One fewer"
        disabled={busy || line.quantity <= 1}
        onClick={() => void change(line.quantity - 1)}
      >
        −
      </button>
      <input
        key={line.quantity}
        type="number"
        min="1"
        max="999"
        aria-label={`Quantity of ${line.name}`}
        defaultValue={line.quantity}
        disabled={busy}
        onBlur={(event) => {
          const next = Math.round(Number(event.target.value));
          if (next >= 1 && next <= 999 && next !== line.quantity)
            void change(next);
          else event.target.value = String(line.quantity);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur();
        }}
      />
      <button
        type="button"
        aria-label="One more"
        disabled={busy || line.quantity >= line.available}
        onClick={() => void change(line.quantity + 1)}
      >
        +
      </button>
    </div>
  );
}

function Line({ line }: { line: CartLine }) {
  const shopper = useShopper();
  async function later() {
    try {
      if (shopper.signedIn) {
        await api(`/cart/items/${line.id}/save`, "POST");
        shopper.reloadCart();
        shopper.say(`${line.name} is saved for later.`);
      } else {
        if (!shopper.saved.has(line.product_id))
          await shopper.toggleSaved({ id: line.product_id, name: line.name });
        await shopper.remove(line.id);
      }
    } catch (failure) {
      shopper.say(errorMessage(failure), { tone: "problem" });
    }
  }
  return (
    <article className="cart-line">
      <Thumb line={line} />
      <div className="min-w-0">
        <h3>
          <Link to={`/shop/${line.product_slug}`}>{line.name}</Link>
        </h3>
        <p className="text-sm text-soft">{price(line.unit_price)} each</p>
        {!line.can_buy && (
          <p className="problem">
            {line.available > 0
              ? `Only ${line.available} left. `
              : "No longer in stock. "}
            {line.available > 0 ? (
              <button
                type="button"
                className="text-link"
                onClick={() =>
                  void shopper.setQuantity(line.id, line.available)
                }
              >
                Take {line.available}
              </button>
            ) : (
              <Link className="text-link" to={`/shop/${line.product_slug}`}>
                Try another seller
              </Link>
            )}
          </p>
        )}
        <div className="cart-tools">
          <Quantity line={line} />
          <button
            type="button"
            className="text-link"
            onClick={() => void later()}
          >
            Save for later<span className="sr-only">: {line.name}</span>
          </button>
          <button
            type="button"
            className="text-link"
            onClick={() =>
              void shopper
                .remove(line.id)
                .catch((failure: unknown) =>
                  shopper.say(errorMessage(failure), { tone: "problem" }),
                )
            }
          >
            Remove<span className="sr-only"> {line.name}</span>
          </button>
        </div>
      </div>
      <strong className="nx-num">{price(line.subtotal)}</strong>
    </article>
  );
}

function CartFit({ cart }: { cart: Cart }) {
  const parts = cart.lines.filter((line) => pcParts.has(line.category ?? ""));
  const fit = useFit(
    parts.length > 1 ? parts.slice(0, 12).map((line) => line.product_id) : [],
    false,
  );
  if (!fit.report || fit.report.status === "not_checked") return null;
  const bad = fit.report.findings.filter((f) => f.status === "incompatible");
  const open = fit.report.findings.filter((f) => f.status === "unknown");
  return (
    <details className={`cart-fit ${fit.report.status}`} open={bad.length > 0}>
      <summary>
        <Icon
          name={bad.length ? "alert" : open.length ? "question" : "check"}
          size={22}
        />
        {bad.length
          ? `${plural(bad.length, "problem")} between the PC parts in this cart`
          : open.length
            ? `The PC parts have no known problem, but ${plural(open.length, "detail")} could not be confirmed`
            : "The PC parts in this cart fit each other"}
      </summary>
      <FitFindings
        report={{
          ...fit.report,
          findings: bad.length ? bad : fit.report.findings,
        }}
      />
      {bad.length > 0 && (
        <p className="text-sm">
          You can still check out. Swap one of these parts to clear the problem.
        </p>
      )}
    </details>
  );
}

function groupNote(group: CartGroup) {
  return [
    `Arrives in about ${plural(group.delivery_days, "day")}`,
    group.return_days
      ? `${group.return_days}-day returns`
      : group.return_days === 0
        ? "no returns"
        : "",
  ]
    .filter(Boolean)
    .join(", ");
}

function DeliveryChoice({ cart }: { cart: Cart }) {
  const { terms, setTerms } = useShopper();
  const fast = cart.groups.filter((group) => group.express);
  if (!fast.length) return null;
  const fee = fast.reduce((sum, group) => sum + Number(group.express!.fee), 0);
  return (
    <fieldset className="choice">
      <legend>Delivery speed</legend>
      <label>
        <input
          type="radio"
          name="delivery"
          checked={terms.delivery === "standard"}
          onChange={() => setTerms({ delivery: "standard" })}
        />
        <span>
          Standard
          <small>
            Free, within{" "}
            {plural(
              Math.max(...cart.groups.map((group) => group.standard_days)),
              "day",
            )}
          </small>
        </span>
      </label>
      <label>
        <input
          type="radio"
          name="delivery"
          checked={terms.delivery === "express"}
          onChange={() => setTerms({ delivery: "express" })}
        />
        <span>
          Express where offered
          <small>
            {price(fee)}, from {fast.map((group) => group.seller).join(", ")}
          </small>
        </span>
      </label>
    </fieldset>
  );
}

function Promo({ cart }: { cart: Cart }) {
  const { terms, setTerms } = useShopper();
  if (cart.promotion?.applied)
    return (
      <p className="promo-on" role="status">
        <Icon name="check" size={18} />
        <span className="flex-1">
          <strong>{cart.promotion.code}</strong> {cart.promotion.description}
        </span>
        <button
          type="button"
          className="text-link"
          onClick={() => setTerms({ promo: "" })}
        >
          Remove code
        </button>
      </p>
    );
  return (
    <form
      className="promo"
      onSubmit={(event) => {
        event.preventDefault();
        setTerms({
          promo: String(new FormData(event.currentTarget).get("code"))
            .trim()
            .toUpperCase(),
        });
      }}
    >
      <label className="field">
        Promotion code
        <input
          name="code"
          defaultValue={terms.promo}
          maxLength={24}
          pattern="[A-Za-z0-9]{3,24}"
          title="Three to 24 letters or numbers"
          autoComplete="off"
          required
        />
      </label>
      <button className="secondary">Apply</button>
      {cart.promotion?.problem && (
        <p role="alert" className="w-full text-sm text-danger">
          {cart.promotion.problem}
        </p>
      )}
    </form>
  );
}

function SavedForLater({ cart }: { cart: Cart }) {
  const { add, reloadCart, say } = useShopper();
  if (!cart.saved.length) return null;
  return (
    <section className="mt-12">
      <h2 className="mb-4 text-2xl">Saved for later</h2>
      <div className="grid gap-3">
        {cart.saved.map((line) => (
          <article key={line.id} className="cart-line">
            <Thumb line={line} />
            <div className="min-w-0">
              <h3>
                <Link to={`/shop/${line.product_slug}`}>{line.name}</Link>
              </h3>
              <div className="cart-tools">
                <button
                  type="button"
                  className="secondary"
                  disabled={!line.can_buy}
                  onClick={() => void add(line.id, line.quantity, line.name)}
                >
                  {line.can_buy ? "Move to cart" : "Out of stock"}
                </button>
                <button
                  type="button"
                  className="text-link"
                  onClick={() =>
                    void api(`/cart/saved/${line.id}`, "DELETE").then(
                      reloadCart,
                      (failure: unknown) =>
                        say(errorMessage(failure), { tone: "problem" }),
                    )
                  }
                >
                  Remove<span className="sr-only"> {line.name}</span>
                </button>
              </div>
            </div>
            <strong className="nx-num">{price(line.unit_price)}</strong>
          </article>
        ))}
      </div>
    </section>
  );
}

export function CartPage() {
  useMeta({ title: "Cart" });
  const { cart, cartError, cartCount, ready, reloadCart, signedIn } =
    useShopper();
  const empty = ready && !cartError && (cart ? !cart.lines.length : !cartCount);
  return (
    <section className="cart-page">
      <h1 className="nx-page-title">Cart</h1>
      {cartError && <Loading error={cartError} retry={reloadCart} />}
      {empty ? (
        <EmptyState
          title="Your cart is empty"
          description="Start with one part or one chair. You can build the rest around it."
          action={
            <Link className="action" to="/shop">
              Go to the shop
            </Link>
          }
        />
      ) : !cart ? (
        !cartError && <Loading retry={reloadCart} />
      ) : (
        cart.lines.length > 0 && (
          <div className="cart-layout">
            <div className="grid min-w-0 content-start gap-5">
              <CartFit cart={cart} />
              {cart.groups.map((group) => (
                <section key={group.seller_id} className="cart-group">
                  <header>
                    <h2>
                      <Link to={`/sellers/${group.seller_id}`}>
                        {group.seller}
                      </Link>
                    </h2>
                    <p className="text-sm text-soft">{groupNote(group)}</p>
                  </header>
                  {cart.lines
                    .filter((line) => group.line_ids.includes(line.id))
                    .map((line) => (
                      <Line key={line.id} line={line} />
                    ))}
                </section>
              ))}
            </div>
            <div className="cart-side">
              <Receipt cart={cart} title="Summary">
                <DeliveryChoice cart={cart} />
                <Promo cart={cart} />
                {cart.checkout_available ? (
                  <Link className="action w-full" to="/checkout">
                    {signedIn ? "Continue to checkout" : "Sign in to check out"}
                  </Link>
                ) : (
                  <p className="text-danger">
                    Fix the marked items to continue.
                  </p>
                )}
                <p className="text-sm text-soft">
                  Prices and stock are checked again before you order.
                </p>
              </Receipt>
            </div>
          </div>
        )
      )}
      {cart && <SavedForLater cart={cart} />}
      <RecentRow />
    </section>
  );
}

const steps = ["Address", "Delivery", "Review and pay"];

export function CheckoutPage() {
  useMeta({ title: "Checkout" });
  const { ready, terms, setTerms, reloadCart } = useShopper();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const addresses = useRemote<Address[]>(
    ready ? "/account/addresses" : null,
    true,
  );
  const [address, setAddress] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [step, setStep] = useState<number>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const attempt = useRef<{ request: string; key: string } | null>(null);
  const chosen =
    addresses.data?.find((entry) => entry.id === address) ??
    addresses.data?.[0];
  const only = params.getAll("only");
  const query = useMemo(() => {
    const next = new URLSearchParams({ delivery: terms.delivery });
    if (terms.promo) next.set("promo_code", terms.promo);
    if (chosen && /^[1-9]\d{5}$/.test(chosen.postal_code))
      next.set("pin", chosen.postal_code);
    return next.toString();
  }, [terms.delivery, terms.promo, chosen]);
  const scope = only.map((id) => `&only=${id}`).join("");
  const request = useRemote<Cart>(
    ready && addresses.data ? `/cart?${query}${scope}` : null,
    true,
  );
  const cart = request.data;
  // Someone with a saved address starts at the review, with nothing to retype.
  const now = !chosen ? 0 : (step ?? 2);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!cart?.checkout_available || !chosen || busy) return;
    const fields = {
      address_id: chosen.id,
      quote: cart.quote,
      simulation: new FormData(event.currentTarget).get("simulation"),
      delivery: terms.delivery,
      ...(cart.promotion?.applied && { promo_code: cart.promotion.code }),
      ...(only.length && { only }),
    };
    // Sending the same order again must not place it twice.
    const signature = JSON.stringify(fields);
    if (attempt.current?.request !== signature)
      attempt.current = { request: signature, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const receipt = await api<{ status: string; order_ids: string[] }>(
        "/checkout",
        "POST",
        { ...fields, idempotency_key: attempt.current.key },
      );
      attempt.current = null;
      reloadCart();
      if (receipt.status === "declined" || receipt.status === "cancelled") {
        setError(
          receipt.status === "declined"
            ? "The simulated payment was declined. Your cart is unchanged, so you can try again."
            : "The simulated payment was cancelled. Your cart is unchanged.",
        );
        request.reload();
        return;
      }
      setTerms({ promo: "" });
      navigate(
        receipt.order_ids.length === 1
          ? `/orders/${receipt.order_ids[0]}`
          : "/orders",
        { replace: true, state: { placed: receipt.order_ids } },
      );
    } catch (failure) {
      setError(errorMessage(failure));
      request.reload();
      reloadCart();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="checkout">
      <h1 className="nx-page-title">Checkout</h1>
      <CordSteps steps={steps} current={now} />
      <Feedback error={error} />
      {!cart || !addresses.data ? (
        <Loading
          error={request.error ?? addresses.error}
          retry={() => {
            request.reload();
            addresses.reload();
          }}
        />
      ) : !cart.lines.length ? (
        <EmptyState
          title="There is nothing to check out"
          action={
            <Link className="action" to="/cart">
              Go to your cart
            </Link>
          }
        />
      ) : (
        <div className="cart-layout">
          <div className="grid min-w-0 content-start gap-4">
            <section className="step" data-open={now === 0 || undefined}>
              <header>
                <h2>Address</h2>
                {now !== 0 && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setStep(0)}
                  >
                    Change address
                  </button>
                )}
              </header>
              {now !== 0 && chosen && <p>{addressText(chosen)}</p>}
              {now === 0 && (
                <>
                  {addresses.data.length > 0 && !adding && (
                    <fieldset className="choice">
                      <legend className="sr-only">Deliver to</legend>
                      {addresses.data.map((entry) => (
                        <label key={entry.id}>
                          <input
                            type="radio"
                            name="address"
                            checked={chosen?.id === entry.id}
                            onChange={() => setAddress(entry.id)}
                          />
                          <span>
                            {entry.recipient}
                            <small>{addressText(entry, false)}</small>
                          </span>
                        </label>
                      ))}
                    </fieldset>
                  )}
                  {adding || !addresses.data.length ? (
                    <AddressForm
                      onCancel={
                        addresses.data.length
                          ? () => setAdding(false)
                          : undefined
                      }
                      onSaved={(saved) => {
                        addresses.reload();
                        setAddress(saved.id);
                        setAdding(false);
                        setStep(1);
                      }}
                    />
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="action"
                        onClick={() => setStep(1)}
                      >
                        Deliver here
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => setAdding(true)}
                      >
                        Use a new address
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
            <section className="step" data-open={now === 1 || undefined}>
              <header>
                <h2>Delivery</h2>
                {now > 1 && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setStep(1)}
                  >
                    Change delivery
                  </button>
                )}
              </header>
              {now === 1 && (
                <>
                  <DeliveryChoice cart={cart} />
                  <button
                    type="button"
                    className="action"
                    onClick={() => setStep(2)}
                  >
                    Review the order
                  </button>
                </>
              )}
              {now >= 1 && (
                <ul className="grid gap-1">
                  {cart.groups.map((group) => (
                    <li key={group.seller_id}>
                      {group.seller}:{" "}
                      {group.serviceable === false ? (
                        <span className="text-danger">
                          does not deliver to {chosen?.postal_code}
                        </span>
                      ) : (
                        `about ${plural(group.delivery_days, "day")}${group.delivery === "express" ? ", express" : ""}`
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="step" data-open={now === 2 || undefined}>
              <header>
                <h2>Review and pay</h2>
              </header>
              {now === 2 && (
                <form
                  className="grid gap-4"
                  onSubmit={(event) => void submit(event)}
                >
                  <ul className="review-lines">
                    {cart.lines.map((line) => (
                      <li key={line.id}>
                        <Thumb line={line} />
                        <span className="flex-1">
                          {line.quantity} × {line.name}
                          <small>{line.seller}</small>
                        </span>
                        <span className="nx-num">{price(line.subtotal)}</span>
                      </li>
                    ))}
                  </ul>
                  {cart.groups.length > 1 && (
                    <p className="text-soft">
                      This becomes {cart.groups.length} orders, one for each
                      seller.
                    </p>
                  )}
                  <CartFit cart={cart} />
                  <label className="field">
                    Payment simulation
                    <select name="simulation">
                      <option value="success">Payment succeeds</option>
                      <option value="failure">Payment is declined</option>
                      <option value="cancelled">I cancel the payment</option>
                      <option value="delayed">
                        Payment is confirmed later
                      </option>
                    </select>
                  </label>
                  <p className="text-soft">
                    Nexora is a demonstration. No card is asked for, no money
                    moves, and nothing is delivered.
                  </p>
                  {!cart.checkout_available ? (
                    <p className="problem" role="alert">
                      {cart.groups.some((group) => group.serviceable === false)
                        ? "A seller cannot deliver to this address. Change the address, or remove their items."
                        : "Something in this order is no longer available."}{" "}
                      <Link className="text-link" to="/cart">
                        Open the cart
                      </Link>
                    </p>
                  ) : (
                    <button
                      className="action"
                      disabled={busy || request.loading}
                    >
                      {busy ? "Placing the order…" : "Place simulated order"}
                    </button>
                  )}
                </form>
              )}
            </section>
          </div>
          <div className="cart-side">
            <Receipt cart={cart} title="Your order">
              <Promo cart={cart} />
            </Receipt>
          </div>
        </div>
      )}
    </section>
  );
}
