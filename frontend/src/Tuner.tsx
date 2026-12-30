import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { Link } from "react-router-dom";
import { useRemote, type PageResult, type Product } from "./commerce";
import { EmptyState } from "./forms";
import { Loading, ProductGrid } from "./products";
import { FanBlades } from "./scenery";

const budgets = [2000, 4000, 6000, 8000, 12000, 0];
const short = (amount: number) => (amount ? `₹${amount / 1000}k` : "Any");
const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

/** A radio dial for the price. The shelf below follows it. */
export function Tuner() {
  const [at, setAt] = useState(3);
  const drag = useRef<{ x: number; y: number; at: number } | null>(null);
  const station = Math.min(5, Math.max(0, Math.round(at)));
  const maximum = budgets[station];
  const query = new URLSearchParams({ available: "true" });
  if (maximum) query.set("maximum", String(maximum));
  const products = useRemote<PageResult<Product>>(
    `/catalog/products?size=8&${query}`,
    true,
  );
  const total = products.data?.total;

  function turn(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const moved =
      event.clientX - drag.current.x - (event.clientY - drag.current.y);
    setAt(Math.min(5, Math.max(0, drag.current.at + moved / 45)));
  }
  function release() {
    drag.current = null;
    setAt((value) => Math.round(value));
  }

  return (
    <section className="tuner">
      <div className="wrap">
        <h2>Tune it to your budget</h2>
        <p className="lead mt-4">
          Drag the needle or turn the knob. The shelf below restocks itself.
        </p>
        <div className="bubble" aria-live="polite">
          {total === undefined
            ? products.error
              ? "The shop isn’t answering right now."
              : "Counting the shelves…"
            : maximum
              ? `${total} products under ${rupees(maximum)}`
              : `All ${total} products in stock`}
          {total !== undefined && (
            <>
              <br />
              <Link className="text-link" to={`/shop?${query}`}>
                See every one
              </Link>
            </>
          )}
        </div>
        <div className="console" style={{ "--at": at } as CSSProperties}>
          <svg
            className="fan"
            viewBox="-118 -118 236 236"
            aria-hidden="true"
            style={{ "--fan": `${3.6 - station * 0.6}s` } as CSSProperties}
          >
            <circle r="116" fill="#6e2436" />
            <circle r="109" fill="#fff1c9" />
            <circle r="101" fill="#6e2436" />
            <FanBlades fill="#f3d79b" />
          </svg>
          <div className="glass">
            <ol aria-hidden="true">
              {budgets.map((amount, index) => (
                <li key={amount} className={index === station ? "on" : ""}>
                  {short(amount)}
                </li>
              ))}
            </ol>
            <i className="needle" />
            <input
              type="range"
              min="0"
              max="5"
              step="1"
              value={station}
              aria-label="Budget"
              aria-valuetext={
                maximum ? `Under ${rupees(maximum)}` : "Any price"
              }
              onChange={(event) => setAt(Number(event.target.value))}
            />
          </div>
          <div
            className="knob"
            aria-hidden="true"
            onPointerDown={(event) => {
              event.currentTarget.setPointerCapture(event.pointerId);
              drag.current = { x: event.clientX, y: event.clientY, at };
            }}
            onPointerMove={turn}
            onPointerUp={release}
            onPointerCancel={release}
          />
        </div>
      </div>
      <div className="counter">
        <div className="wrap">
          {products.data ? (
            products.data.items.length ? (
              <ProductGrid items={products.data.items} />
            ) : (
              <EmptyState
                title="Nothing at this price yet"
                description="Turn the knob up a little, or browse the whole marketplace."
              />
            )
          ) : (
            <Loading
              variant="grid"
              error={products.error}
              retry={products.reload}
            />
          )}
        </div>
      </div>
    </section>
  );
}
