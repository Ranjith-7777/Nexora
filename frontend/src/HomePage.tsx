import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type PointerEvent,
} from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "./auth";
import { startCable, type Room } from "./cable";
import { Loading, ProductGrid } from "./CatalogPages";
import {
  useRemote,
  type Category,
  type PageResult,
  type Product,
} from "./commerce";
import { EmptyState } from "./forms";
import {
  Armchair,
  FanBlades,
  FloorLamp,
  Hills,
  Monitor,
  Pendant,
  Plant,
  Tower,
} from "./scenery";
import "./home.css";

function Story() {
  const navigate = useNavigate();
  const story = useRef<HTMLElement>(null);
  const cable = useRef<ReturnType<typeof startCable>>(null);
  const [room, setRoom] = useState<Room>("workstation");

  useEffect(() => {
    const root = story.current;
    if (!root || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    root.classList.add("live");
    cable.current = startCable({
      story: root,
      pin: root.querySelector<HTMLElement>(".pin")!,
      canvas: root.querySelector("canvas")!,
      lamp: root.querySelector<SVGSVGElement>(".lamp")!,
      glow: root.querySelector<HTMLElement>(".glow")!,
      land: root.querySelector<SVGSVGElement>(".hills")!,
      beats: [...root.querySelectorAll<HTMLElement>(".beat")],
    });
    if (!cable.current) root.classList.remove("live");
    return () => {
      cable.current?.stop();
      cable.current = null;
      root.classList.remove("live");
    };
  }, []);

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = String(new FormData(event.currentTarget).get("q") ?? "").trim();
    navigate(`/shop?${new URLSearchParams({ q })}`);
  }

  function choose(next: Room) {
    setRoom(next);
    cable.current?.show(next);
  }

  return (
    <section className="story" ref={story}>
      <div className="pin">
        <div className="glow" />
        <Hills />
        <canvas aria-hidden="true" />
        <Pendant className="lamp" />
        <div className="beat first">
          <h1>Start with what you want to build.</h1>
          <p className="lead">
            A quiet workstation, a calmer living room. Nexora finds the parts,
            checks that they fit together and keeps them inside your budget.
          </p>
          <form className="ask" role="search" onSubmit={search}>
            <input
              aria-label="Search marketplace"
              name="q"
              placeholder="Try “graphics card”"
            />
            <button className="big-button main" type="submit">
              Search
            </button>
          </form>
        </div>
        <div className="beat">
          <h2>Then the parts pile up</h2>
          <p className="lead">
            Every dot is a part from a different seller. Nothing on the box says
            whether it fits the one beside it.
          </p>
        </div>
        <div className="beat">
          <h2>Nexora checks each one</h2>
          <p className="lead">
            Socket, wattage, clearance, delivery date. Every part is weighed
            against the others before you order.
          </p>
        </div>
        <div className="beat last">
          <h2>One plan, the whole room</h2>
          <p className="lead">
            You approve it once. If a seller runs out, Nexora looks for a part
            that still fits.
          </p>
          <div className="rooms" role="group" aria-label="Room to draw">
            {(
              [
                ["workstation", "Draw a workstation"],
                ["living", "Draw a living room"],
              ] as const
            ).map(([key, title]) => (
              <button
                key={key}
                type="button"
                className="big-button"
                aria-pressed={room === key}
                onClick={() => choose(key)}
              >
                {title}
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

const halves = [
  { domain: "pc", path: "/shop?domain=pc", title: "PC & Workstations" },
  { domain: "home", path: "/shop?domain=home", title: "Furniture & Interiors" },
] as const;

function RoomPicker() {
  const categories = useRemote<Category[]>("/catalog/categories");
  const [half, setHalf] = useState<"pc" | "home">("pc");
  return (
    <>
      <section
        className="room"
        data-scene={half === "pc" ? "dawn" : "evening"}
        data-half={half}
        aria-label="Primary shopping journeys"
      >
        <Hills />
        <div className="sun" />
        <div className="shelf" />
        <div className="wrap words">
          <h2>
            Your turn.
            <br />
            Pick a corner.
          </h2>
          <p className="lead mt-5">
            Build the machine or furnish the room around it. Both go in one
            cart.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            {halves.map(({ domain, path, title }) => (
              <Link
                key={domain}
                to={path}
                className={`big-button ${half === domain ? "deep" : ""}`}
                onPointerEnter={() => setHalf(domain)}
                onFocus={() => setHalf(domain)}
              >
                {title}
              </Link>
            ))}
          </div>
        </div>
        <div className="objects" aria-hidden="true">
          <div
            className="group home-half"
            onPointerEnter={() => setHalf("home")}
          >
            <FloorLamp className="h-52 sm:h-72 lg:h-[21rem]" />
            <Armchair className="-ml-6 h-32 sm:h-44 lg:h-56" />
            <Plant className="hidden h-36 lg:block" />
          </div>
          <div className="group pc" onPointerEnter={() => setHalf("pc")}>
            <Monitor className="hidden h-52 lg:block" />
            <Tower className="h-44 sm:h-72 lg:h-[23rem]" />
          </div>
        </div>
      </section>
      {categories.data && categories.data.length > 0 && (
        <section className="bg-shelf" aria-label="Browse categories">
          <div className="wrap drawers">
            {halves.map(({ domain }) => (
              <div key={domain}>
                <h3>{domain === "pc" ? "For the desk" : "For the room"}</h3>
                <ul className="slips">
                  {categories.data
                    ?.filter((category) => category.domain === domain)
                    .map((category) => (
                      <li key={category.slug}>
                        <Link
                          className="slip"
                          to={`/shop?category=${category.slug}`}
                        >
                          {category.name}
                        </Link>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

const steps = [
  ["You say what you want", "You"],
  ["It reads the words and the photo", "OpenCLIP"],
  ["It finds listings that match", "pgvector"],
  ["It checks that every part fits", "Compatibility graph"],
  ["It balances cost and delivery", "OR-Tools CP-SAT"],
  ["It watches the order for trouble", "Digital twin"],
];

function Receipt() {
  return (
    <section className="how">
      <div className="slot-bar" />
      <div className="unroll">
        <div className="receipt">
          <h2>Receipt for one shopping mission</h2>
          <table>
            <tbody>
              {steps.map(([step, worker]) => (
                <tr key={step}>
                  <th scope="row">{step}</th>
                  <td>{worker}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Left for you to do</th>
                <td>Approve the plan</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </section>
  );
}

const budgets = [2000, 4000, 6000, 8000, 12000, 0];
const short = (amount: number) => (amount ? `₹${amount / 1000}k` : "Any");
const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

function Tuner() {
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

function Finish() {
  const { user } = useAuth();
  return (
    <section className="finish">
      <div className="shelf" />
      <div className="words">
        <h2>Now furnish your corner.</h2>
        <div className="mt-7 flex flex-wrap justify-center gap-3">
          <Link
            className="big-button main"
            to={user ? "/missions/new" : "/register"}
          >
            {user ? "Start a mission" : "Join Nexora"}
          </Link>
          <Link className="big-button" to="/shop">
            Browse everything
          </Link>
        </div>
      </div>
      <div className="objects" aria-hidden="true">
        <Armchair className="h-32 sm:h-56" />
        <Tower className="h-48 sm:h-80" />
        <FloorLamp className="hidden h-96 sm:block" />
      </div>
    </section>
  );
}

export function HomePage() {
  return (
    <div className="home">
      <Story />
      <RoomPicker />
      <Receipt />
      <Tuner />
      <section className="honest">
        <div className="wrap">
          <img
            src="/marketplace-cover.jpg"
            alt="Sunlit oak workspace with a custom PC and a leather chair"
            loading="lazy"
            width="1536"
            height="1024"
          />
          <div className="space-y-5">
            <h2>Nothing here costs real money</h2>
            <p>
              Nexora is a software engineering project. The demo sellers, their
              stock and their prices are made up, and checkout only simulates a
              payment.
            </p>
            <p>
              The checking is real. Fit, budget and delivery are worked out on
              the server from each product’s specifications.
            </p>
          </div>
        </div>
      </section>
      <Finish />
    </div>
  );
}
