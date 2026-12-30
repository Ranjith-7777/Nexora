import { useState } from "react";
import { Link } from "react-router-dom";
import { api } from "./api";
import { inr, plural, price, useRemote } from "./commerce";
import { Feedback, Field, useAction } from "./forms";
import { useMeta } from "./meta";
import { Loading } from "./products";
import type { Policy } from "./StorePage";

type Report = {
  days: number;
  orders: number;
  units: number;
  takings: string;
  refunded: string;
  net: string;
  daily: { date: string; orders: number; takings: string }[];
  top_products: { name: string; units: number; sales: string }[];
  low_stock: { name: string; sku: string; available: number }[];
  to_ship: number;
  in_transit: number;
  open_returns: number;
};

const dayName = (date: Date) =>
  date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Fills the days without a sale, so a quiet week looks quiet. */
function everyDay(report: Report) {
  const known = new Map(report.daily.map((row) => [row.date, row]));
  const days = [];
  for (let back = report.days - 1; back >= 0; back--) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - back);
    const key = date.toLocaleDateString("en-CA");
    const row = known.get(key);
    days.push({
      key,
      label: dayName(date),
      orders: row?.orders ?? 0,
      takings: Number(row?.takings ?? 0),
    });
  }
  return days;
}

/** The next round number above the largest bar. */
function ceiling(value: number) {
  if (!value) return 1000;
  const step = 10 ** Math.floor(Math.log10(value));
  return Math.ceil(value / (step / 2)) * (step / 2);
}

function DailyTakings({ report }: { report: Report }) {
  const days = everyDay(report);
  const top = ceiling(Math.max(...days.map((day) => day.takings)));
  const [at, setAt] = useState<number>();
  const width = 720;
  const height = 200;
  const slot = width / days.length;
  const bar = Math.min(24, slot - 2);
  const shown = at === undefined ? undefined : days[at];
  return (
    <figure className="chart">
      <figcaption>
        <strong>Takings by day</strong>
        <span aria-live="polite">
          {shown
            ? `${shown.label}: ${price(shown.takings)}, ${plural(shown.orders, "order")}`
            : `Last ${plural(report.days, "day")}`}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height + 26}`}
        role="img"
        aria-label={`Takings by day for the last ${report.days} days. The table below has every value.`}
        onPointerLeave={() => setAt(undefined)}
      >
        {[0, 0.5, 1].map((share) => (
          <g key={share}>
            <line
              className="grid-line"
              x1="0"
              x2={width}
              y1={height - share * (height - 20)}
              y2={height - share * (height - 20)}
            />
            {share > 0 && (
              <text x="0" y={height - share * (height - 20) - 5}>
                {price(top * share)}
              </text>
            )}
          </g>
        ))}
        {days.map((day, index) => {
          const tall = (day.takings / top) * (height - 20);
          const x = index * slot + (slot - bar) / 2;
          const round = Math.min(4, bar / 2, tall);
          return (
            <g key={day.key} onPointerEnter={() => setAt(index)}>
              <rect
                x={index * slot}
                y="0"
                width={slot}
                height={height}
                fill="transparent"
              />
              {tall > 0 && (
                <path
                  className={at === index ? "column on" : "column"}
                  d={`M${x} ${height}v${-(tall - round)}q0 ${-round} ${round} ${-round}h${bar - 2 * round}q${round} 0 ${round} ${round}v${tall - round}z`}
                />
              )}
            </g>
          );
        })}
        <text x="0" y={height + 20}>
          {days[0].label}
        </text>
        <text x={width} y={height + 20} textAnchor="end">
          {days.at(-1)!.label}
        </text>
      </svg>
      <details>
        <summary>Show as a table</summary>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th scope="col">Day</th>
                <th scope="col">Orders</th>
                <th scope="col">Takings</th>
              </tr>
            </thead>
            <tbody>
              {days
                .filter((day) => day.orders)
                .map((day) => (
                  <tr key={day.key}>
                    <th scope="row">{day.label}</th>
                    <td>{day.orders}</td>
                    <td>{price(day.takings)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

export function SellerReports() {
  useMeta({ title: "Reports" });
  const [days, setDays] = useState(30);
  const report = useRemote<Report>(`/seller/reports?days=${days}`);
  return (
    <section>
      <div className="desk-head">
        <h1 className="nx-page-title">Reports</h1>
        <label className="field">
          Period
          <select
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
          >
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </select>
        </label>
      </div>
      {!report.data ? (
        <Loading error={report.error} retry={report.reload} />
      ) : (
        <>
          <ul className="todo">
            <li>
              <Link to="/seller/orders">
                <strong>{report.data.to_ship}</strong> to ship
              </Link>
            </li>
            <li>
              <strong>{report.data.in_transit}</strong> on the way
            </li>
            <li>
              <strong>{report.data.open_returns}</strong> open{" "}
              {report.data.open_returns === 1 ? "return" : "returns"}
            </li>
          </ul>
          <p className="takings">
            <span className="nx-num">{inr(report.data.net)}</span>
            <small>
              after refunds, from {plural(report.data.orders, "order")} and{" "}
              {plural(report.data.units, "item")}. {inr(report.data.takings)}{" "}
              taken, {inr(report.data.refunded)} refunded. All payments are
              simulated.
            </small>
          </p>
          <DailyTakings report={report.data} />
          <div className="split mt-10">
            <section>
              <h2 className="mb-3 text-xl">Sold most</h2>
              {report.data.top_products.length ? (
                <ol className="plain-rows">
                  {report.data.top_products.map((row) => (
                    <li key={row.name}>
                      <span>
                        <strong>{row.name}</strong>
                        <small>{plural(row.units, "item")}</small>
                      </span>
                      <span className="nx-num">{price(row.sales)}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-soft">No sales in this period.</p>
              )}
            </section>
            <section>
              <h2 className="mb-3 text-xl">Nearly sold out</h2>
              {report.data.low_stock.length ? (
                <ul className="plain-rows">
                  {report.data.low_stock.map((row) => (
                    <li key={row.sku}>
                      <span>
                        <strong>{row.name}</strong>
                        <small>{row.sku}</small>
                      </span>
                      <Link className="text-link" to="/seller/inventory">
                        {row.available ? `${row.available} left` : "None left"}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-soft">Every listing has enough stock.</p>
              )}
            </section>
          </div>
        </>
      )}
    </section>
  );
}

export function SellerPolicyPage() {
  useMeta({ title: "Store policies" });
  const policy = useRemote<Policy>("/seller/policy", true);
  const { busy, error, message, run } = useAction();
  const saved = policy.data;
  return (
    <section>
      <h1 className="nx-page-title mb-3">Store policies</h1>
      <p className="mb-6 max-w-prose text-soft">
        Shoppers see these before they buy. An order keeps the return terms it
        was placed under.
      </p>
      <Feedback error={error} message={message} />
      {!saved ? (
        <Loading error={policy.error} retry={policy.reload} />
      ) : (
        <form
          className="grid max-w-lg gap-5"
          onSubmit={(event) => {
            event.preventDefault();
            const form = Object.fromEntries(new FormData(event.currentTarget));
            const text = (key: string) => String(form[key]).trim();
            const number = (key: string) =>
              text(key) === "" ? null : Number(text(key));
            const pins = text("pin_prefixes")
              .split(/[\s,]+/)
              .filter(Boolean);
            void run(async () => {
              await api("/seller/policy", "PUT", {
                return_days: number("return_days"),
                express_fee: text("express_fee") || null,
                express_days: number("express_days"),
                pin_prefixes: pins.length ? pins : null,
                warranty: text("warranty") || null,
                support_note: text("support_note") || null,
              });
              policy.reload();
            }, "Policies saved.");
          }}
        >
          <Field
            label="Days to return an item (0 means no returns)"
            name="return_days"
            type="number"
            min={0}
            max={90}
            defaultValue={saved.return_days ?? ""}
          />
          <fieldset className="grid gap-3 sm:grid-cols-2">
            <legend className="mb-2 font-semibold">
              Express delivery. Leave both empty if you do not offer it.
            </legend>
            <Field
              label="Fee ₹"
              name="express_fee"
              type="number"
              min={0}
              step="0.01"
              defaultValue={saved.express_fee ?? ""}
            />
            <Field
              label="Days"
              name="express_days"
              type="number"
              min={1}
              max={30}
              defaultValue={saved.express_days ?? ""}
            />
          </fieldset>
          <Field
            label="PIN codes you deliver to, by their first digits. Empty means everywhere."
            name="pin_prefixes"
            placeholder="560, 562, 11"
            pattern="[1-9][0-9]{0,5}([\s,]+[1-9][0-9]{0,5})*"
            defaultValue={saved.pin_prefixes?.join(", ") ?? ""}
          />
          <Field
            label="Warranty"
            name="warranty"
            maxLength={300}
            defaultValue={saved.warranty ?? ""}
          />
          <Field
            label="Help after a purchase"
            name="support_note"
            maxLength={300}
            defaultValue={saved.support_note ?? ""}
          />
          <button className="action justify-self-start" disabled={busy}>
            Save policies
          </button>
        </form>
      )}
    </section>
  );
}
