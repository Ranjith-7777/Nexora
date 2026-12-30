import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import { Link } from "react-router-dom";
import {
  BudgetControl,
  PlanDelta,
  PlanList,
  PlanProblem,
  singular,
  SwapSheet,
  usePlanActions,
} from "./BuildPage";
import {
  plural,
  price,
  specValue,
  useRemote,
  type Browse,
  type Product,
  small,
} from "./commerce";
import { FitBadge, useFit } from "./FitCheck";
import { Icon } from "./icons";
import { plans, usePlanner } from "./planner";
import { Loading, ProductPhoto } from "./products";
import { Hills } from "./scenery";
import { SearchBox } from "./SearchBox";
import { useShopper } from "./shopper";
import type { HomeScene, Palette, Part, View } from "./three/scene";

/* The home page's story. The words, products and controls are ordinary page
   content that scrolls past a fixed stage. The stage shows a 3D scene when the
   browser can draw one; otherwise each chapter shows its own still picture. */

/** The desk in the first picture. The shop's owner chooses these. */
const DESK = [
  "demo-tables-01",
  "demo-chairs-01",
  "demo-lighting-02",
  "demo-rugs-03",
  "demo-cabinets-02",
  "demo-monitors-01",
  "demo-peripherals-04",
];
const chapters = [
  { id: "light", scene: "day", title: "Light on" },
  { id: "cord", scene: "pc", title: "Follow the cord" },
  { id: "fit", scene: "pc", title: "See what fits" },
  { id: "room", scene: "home", title: "Pull back" },
  { id: "budget", scene: "home", title: "Make it yours" },
  { id: "parcel", scene: "closing", title: "Take it home" },
] as const;

function canPlay() {
  // The ready-made document shows the picture that the scene opens on.
  if (typeof window === "undefined") return true;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const line = (navigator as { connection?: { saveData?: boolean } })
    .connection;
  if (line?.saveData) return false;
  try {
    const test = document.createElement("canvas");
    const gl = test.getContext("webgl2", {
      failIfMajorPerformanceCaveat: true,
    });
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

/** Runs the scene and keeps it in step with the page. */
function useStage(root: RefObject<HTMLElement | null>, live: boolean) {
  const [scene, setScene] = useState<HomeScene | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [broken, setBroken] = useState(false);
  const [at, setAt] = useState(0);
  const on = live && !broken;

  useEffect(() => {
    const tale = root.current;
    if (!tale) return;
    const stage = tale.querySelector<HTMLElement>(".stage")!;
    const parts = [...tale.querySelectorAll<HTMLElement>(".chapter")];
    let stopped = false;
    let running: HomeScene | null = null;
    let stops: { from: number; to: number }[] = [];
    let near = -1;

    function where() {
      const y = scrollY;
      for (let index = 0; index < stops.length; index++) {
        if (y <= stops[index].to) {
          if (y >= stops[index].from || index === 0) return index;
          const before = stops[index - 1].to;
          return index - 1 + (y - before) / (stops[index].from - before);
        }
      }
      return stops.length - 1;
    }
    function move() {
      const t = where();
      running?.seek(t);
      const next = Math.round(t * 20) / 20;
      if (next !== near) {
        near = next;
        stage.dataset.scene = chapters[Math.round(t)].scene;
        setAt(next);
      }
    }
    function measure() {
      const high = stage.clientHeight;
      const top = tale!.getBoundingClientRect().top + scrollY;
      stops = parts.map((part) => {
        const from = top + part.offsetTop;
        return { from, to: from + Math.max(0, part.offsetHeight - high) };
      });
      const views = parts.map((part): View => {
        const box = part
          .querySelector<HTMLElement>(".view")!
          .getBoundingClientRect();
        const own = part.getBoundingClientRect();
        return {
          x: box.left - stage.getBoundingClientRect().left,
          y: box.top - own.top,
          width: box.width,
          height: box.height,
        };
      });
      const palettes = parts.map((part) => {
        const style = getComputedStyle(part);
        const read = (key: string) => style.getPropertyValue(`--${key}`).trim();
        return {
          sky: read("sky"),
          low: read("low"),
          far: read("far"),
          mid: read("mid"),
          near: read("near"),
        } satisfies Palette;
      });
      running?.layout(stage.clientWidth, high, views, palettes);
      move();
    }

    const sizes = new ResizeObserver(measure);
    sizes.observe(stage);
    parts.forEach((part) => sizes.observe(part));
    addEventListener("scroll", move, { passive: true });
    measure();

    // The words, the first picture and the products come first.
    const start = () => {
      if (stopped || !on) return;
      void import("./three/scene")
        .then(({ HomeScene }) => {
          if (stopped) return;
          running = new HomeScene(
            stage,
            stage.querySelector("canvas")!,
            false,
            () => setBroken(true),
            () => !stopped && setDrawn(true),
          );
          measure();
          setScene(running);
        })
        .catch(() => !stopped && setBroken(true));
    };
    const wait = setTimeout(
      () =>
        "requestIdleCallback" in window
          ? requestIdleCallback(start, { timeout: 1500 })
          : start(),
      250,
    );
    return () => {
      stopped = true;
      clearTimeout(wait);
      sizes.disconnect();
      removeEventListener("scroll", move);
      running?.dispose();
      setScene(null);
      setDrawn(false);
    };
  }, [root, on]);

  return { scene, drawn, on, at };
}

const toPart = ({ slug, category, attributes }: Product): Part => ({
  slug,
  category,
  attributes,
});

/** A card that is too long for one case, and a case that takes it. */
function useExample(wanted: boolean, preferred?: Product) {
  const cards = useRemote<Browse>(
    wanted ? "/catalog/products?category=graphics-cards&size=48" : null,
    true,
  );
  const cases = useRemote<Browse>(
    wanted ? "/catalog/products?category=cabinets&size=48" : null,
    true,
  );
  const example = useMemo(() => {
    const long = (product: Product) => Number(product.attributes.length_mm);
    const room = (product: Product) =>
      Number(product.attributes.gpu_clearance_mm);
    const card = [...(cards.data?.items ?? [])].sort(
      (a, b) => long(b) - long(a) || a.slug.localeCompare(b.slug),
    )[0];
    if (!card) return;
    const all = cases.data?.items ?? [];
    const tight = all
      .filter((item) => room(item) < long(card))
      .sort((a, b) => room(b) - room(a) || b.slug.localeCompare(a.slug));
    const enough = all
      .filter((item) => room(item) >= long(card))
      .sort((a, b) => Number(a.from_price) - Number(b.from_price));
    const small =
      tight.find((item) => item.slug === "demo-cabinets-06") ?? tight[0];
    const right =
      enough.find((item) => item.slug === preferred?.slug) ?? enough[0];
    return small && right ? { card, small, right } : undefined;
  }, [cards.data, cases.data, preferred?.slug]);
  return {
    example,
    error: cards.error ?? cases.error,
    retry: () => {
      cards.reload();
      cases.reload();
    },
  };
}

function Chapter({
  index,
  children,
  before,
}: {
  index: number;
  children: ReactNode;
  before?: ReactNode;
}) {
  const { id, scene } = chapters[index];
  return (
    <section
      className="chapter"
      id={id}
      data-scene={scene}
      aria-labelledby={`${id}-title`}
    >
      <div className="words">{children}</div>
      <div className="view">
        <img
          src={`/story/${id}.webp`}
          srcSet={
            index
              ? undefined
              : `/story/${id}-800.webp 800w, /story/${id}.webp 1100w`
          }
          sizes="(max-width: 64rem) 100vw, 44rem"
          alt=""
          width={960}
          height={960}
          decoding="async"
          loading={index ? "lazy" : "eager"}
          fetchPriority={index ? undefined : "high"}
        />
      </div>
      {before}
    </section>
  );
}

function AddButton({ product }: { product: Product }) {
  const { add } = useShopper();
  const [busy, setBusy] = useState(false);
  if (!product.offer) return <span className="text-faint">Out of stock</span>;
  return (
    <button
      type="button"
      className="icon-button add-one"
      disabled={busy}
      aria-label={`Add ${product.name} to cart`}
      title="Add to cart"
      onClick={(event) => {
        setBusy(true);
        void add(
          product.offer!.id,
          1,
          product.name,
          event.currentTarget.closest("li"),
        ).finally(() => setBusy(false));
      }}
    >
      <Icon name="plus" />
    </button>
  );
}

const cost = (product: Product) =>
  product.offer?.unit_price ?? product.from_price ?? "";

/** A price tag that hangs on the thing it belongs to. */
function Tag({ product, show }: { product?: Product; show: string }) {
  if (!product) return null;
  return (
    <Link
      to={`/shop/${product.slug}`}
      viewTransition
      state={{ preview: product }}
      className="spot"
      data-name={product.category}
      data-show={show}
      aria-label={`${product.name}, ${price(cost(product))}`}
    >
      <span>
        <b>{product.name}</b>
        {price(cost(product))}
      </span>
    </Link>
  );
}

export function Story() {
  const root = useRef<HTMLElement>(null);
  const [live] = useState(canPlay);
  const { scene, drawn, on, at } = useStage(root, live);
  const [lit, setLit] = useState(false);
  const [fixed, setFixed] = useState(false);
  const [swap, setSwap] = useState<string | null>(null);
  const [planning, setPlanning] = useState(false);

  const desk = useRemote<Product[]>(
    `/catalog/cards?${DESK.map((slug) => `slug=${slug}`).join("&")}`,
    true,
  );
  const of = (category: string) =>
    desk.data?.find((product) => product.category === category);
  const {
    example,
    error: exampleError,
    retry,
  } = useExample(at > 0.4 || !on, of("cabinets"));
  const chosen = example && (fixed ? example.right : example.small);
  const check = useFit(example ? [example.card.id, chosen!.id] : [], false);
  const finding = check.report?.findings.find((entry) =>
    entry.items.some((item) => item.category === "graphics-cards"),
  );
  const fits = check.report?.status === "compatible";

  // The optimizer is asked only once the shopper is near the budget.
  const planner = usePlanner(plans.room, true, planning);
  const actions = usePlanActions(planner);
  const { plan, result, problem, busy, error } = planner;
  const lines = useRemote<Product[]>(
    result?.lines.length
      ? `/catalog/cards?${result.lines.map((line) => `id=${line.product_id}`).join("&")}`
      : null,
    true,
  );
  useEffect(() => {
    const part = root.current?.querySelector("#room");
    if (!part) return;
    const watch = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setPlanning(true),
      { rootMargin: "40% 0px" },
    );
    watch.observe(part);
    return () => watch.disconnect();
  }, []);

  /* what stands in the scene */
  const measuring = at > 1.15 && at < 2.6;
  const shown = useMemo(() => {
    const mine = lines.data?.length
      ? [
          ...lines.data,
          ...(desk.data ?? []).filter((product) =>
            ["monitors", "peripherals"].includes(product.category),
          ),
        ]
      : (desk.data ?? []);
    const parts = (at > 2.6 ? mine : (desk.data ?? [])).map(toPart);
    return measuring && example && chosen
      ? [
          ...parts.filter((part) => part.category !== "cabinets"),
          toPart(chosen),
          toPart(example.card),
        ]
      : parts;
  }, [at > 2.6, measuring, desk.data, lines.data, example, chosen]);
  const stood = useRef({ measuring, late: at > 2.6 });
  useEffect(() => {
    if (!scene || (!shown.length && !desk.error)) return;
    // Entering a chapter is not a change of product, so nothing pops then.
    const late = at > 2.6;
    const moved =
      stood.current.measuring !== measuring || stood.current.late !== late;
    stood.current = { measuring, late };
    scene.place(shown, moved);
  }, [scene, shown, desk.error]);
  useEffect(() => scene?.fit(fits), [scene, fits]);
  useEffect(() => scene?.light(lit), [scene, lit]);
  useEffect(() => {
    scene?.follow(
      [...root.current!.querySelectorAll<HTMLElement>(".spot")].map(
        (element) => ({ element, name: element.dataset.name! }),
      ),
    );
  }, [scene, desk.data, example, lit]);
  const point = useCallback(
    (name: string) => () => scene?.point(name),
    [scene],
  );

  const now = Math.round(at);
  const heroSpots = lit ? "0 0.42" : "9 9";
  return (
    <section
      ref={root}
      className={`tale ${on ? "live" : ""} ${drawn ? "ready" : ""}`}
      aria-label="How a setup comes together"
    >
      <div className="stage-track">
        <div className="stage" data-scene="day">
          <Hills />
          <canvas aria-hidden="true" />
          {scene && (
            <div className="spots">
              <button
                type="button"
                className="spot lamp-switch"
                data-name="switch"
                data-show="0 0.28"
                aria-pressed={lit}
                onClick={() => setLit(!lit)}
              >
                <span>{lit ? "Lamp off" : "Turn on the lamp"}</span>
              </button>
              {[
                "lighting",
                "monitors",
                "cabinets",
                "tables",
                "peripherals",
              ].map((name) => (
                <Tag key={name} product={of(name)} show={heroSpots} />
              ))}
              {["chairs", "rugs", "lighting", "tables", "cabinets"].map(
                (name) => (
                  <Tag
                    key={`room-${name}`}
                    product={(lines.data ?? desk.data)?.find(
                      (product) => product.category === name,
                    )}
                    show="2.9 3.9"
                  />
                ),
              )}
              {example && (
                <>
                  <span
                    className={`spot measure ${fits ? "good" : "bad"}`}
                    data-name="card"
                    data-show="1.8 2.2"
                  >
                    <span>
                      Card{" "}
                      {specValue(
                        "length_mm",
                        example.card.attributes.length_mm,
                      )}
                    </span>
                  </span>
                  <span
                    className="spot measure below"
                    data-name="space"
                    data-show="1.8 2.2"
                  >
                    <span>
                      Space{" "}
                      {specValue(
                        "gpu_clearance_mm",
                        chosen!.attributes.gpu_clearance_mm,
                      )}
                    </span>
                  </span>
                </>
              )}
            </div>
          )}
          <nav className="beads" aria-label="Story chapters">
            <ol>
              {chapters.map(({ id, title }, index) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    aria-current={index === now ? "step" : undefined}
                  >
                    <span>{title}</span>
                  </a>
                </li>
              ))}
            </ol>
            <a className="skip" href="#departments">
              Skip to the shop
            </a>
          </nav>
        </div>
      </div>

      <div className="chapters">
        <Chapter
          index={0}
          before={
            <div className="desk-shelf">
              <div className="wrap">
                <h2 className="sr-only">On this desk</h2>
                {desk.error ? (
                  <Loading error={desk.error} retry={desk.reload} />
                ) : (
                  <ul
                    className="shelf-track"
                    tabIndex={0}
                    aria-label="Products on this desk"
                  >
                    {desk.data
                      ? desk.data.map((product) => (
                          <li key={product.id}>
                            <Link
                              to={`/shop/${product.slug}`}
                              viewTransition
                              state={{ preview: product }}
                              onPointerEnter={point(product.category)}
                            >
                              <ProductPhoto product={product} eager />
                              <span>
                                <b>{product.name}</b>
                                <span className="nx-num">
                                  {price(cost(product))}
                                </span>
                              </span>
                            </Link>
                            <AddButton product={product} />
                          </li>
                        ))
                      : DESK.map((slug) => (
                          <li key={slug} className="blank" aria-hidden="true" />
                        ))}
                  </ul>
                )}
                <Link className="action" to="/build?plan=room">
                  Shop this setup
                </Link>
              </div>
            </div>
          }
        >
          <h1 id="light-title">
            Build your PC.
            <br />
            Bring the room together.
          </h1>
          <p className="lead">
            Choose a part, set a budget, or start with a photo. See what fits
            before you buy.
          </p>
          <SearchBox large />
          <p className="doors">
            <Link className="secondary" to="/pcs">
              Shop PCs
            </Link>
            <Link className="secondary" to="/furniture">
              Shop furniture
            </Link>
            <Link className="secondary" to="/build">
              Build a setup
            </Link>
          </p>
          {!on && (
            <a className="text-link" href="#departments">
              Skip to the shop
            </a>
          )}
        </Chapter>

        <Chapter index={1}>
          <h2 id="cord-title">Start with one thing</h2>
          <p>
            A graphics card, a chair, a lamp. Nexora sells the computer and the
            room it stands in, so whatever you pick first leads to the rest.
          </p>
          <p>
            Everything goes in one cart, even when it comes from different
            sellers.
          </p>
          <Link className="text-link" to="/shop">
            Browse the whole shop
          </Link>
        </Chapter>

        <Chapter index={2}>
          <h2 id="fit-title">See what fits</h2>
          {exampleError || check.error ? (
            <Loading
              error={exampleError ?? check.error}
              retry={exampleError ? retry : check.retry}
            />
          ) : !example || !check.report ? (
            <p role="status">Measuring a card and a case…</p>
          ) : (
            <div className="check" aria-live="polite">
              <p>
                Will the{" "}
                <Link to={`/shop/${example.card.slug}`}>
                  {example.card.name}
                </Link>{" "}
                go in the{" "}
                <Link to={`/shop/${chosen!.slug}`}>{chosen!.name}</Link>?
              </p>
              <FitBadge status={check.report.status} />
              {finding && <p>{finding.explanation}</p>}
              <dl className="spec-list">
                <div>
                  <dt>Card length</dt>
                  <dd>
                    {specValue("length_mm", example.card.attributes.length_mm)}
                  </dd>
                </div>
                <div>
                  <dt>Space in the case</dt>
                  <dd>
                    {specValue(
                      "gpu_clearance_mm",
                      chosen!.attributes.gpu_clearance_mm,
                    )}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                className="action"
                onClick={() => setFixed(!fixed)}
              >
                {fixed
                  ? "Put the smaller case back"
                  : `Swap in the ${example.right.name}`}
              </button>
            </div>
          )}
          <p className="text-soft">
            The answer comes from the sizes sellers publish. If one is missing,
            Nexora says so and does not guess.
          </p>
          <Link className="text-link" to="/fit">
            Check your own parts
          </Link>
        </Chapter>

        <Chapter index={3}>
          <h2 id="room-title">Now the whole room</h2>
          <p>
            The same desk, with a chair, a rug and the lamp. Each one is on sale
            here.
          </p>
          <ul className="mini-list">
            {(desk.data ?? []).map((product) => (
              <li
                key={product.id}
                onPointerEnter={point(product.category)}
                onFocus={point(product.category)}
              >
                <span className="tray-thumb">
                  {product.images[0] && (
                    <img
                      src={small(product.images[0].url)}
                      alt=""
                      loading="lazy"
                    />
                  )}
                </span>
                <Link
                  to={`/shop/${product.slug}`}
                  viewTransition
                  state={{ preview: product }}
                >
                  {product.name}
                </Link>
                <span className="nx-num">{price(cost(product))}</span>
                <AddButton product={product} />
              </li>
            ))}
          </ul>
          <p className="text-soft">
            The models are drawings. Colours and card lengths follow the
            listing; the desk and the room are not to scale.
          </p>
          <Link className="text-link" to="/builder/room">
            Plan your own room
          </Link>
        </Chapter>

        <Chapter index={4}>
          <h2 id="budget-title">Make it yours</h2>
          <p>
            Set an amount. Lock what you like, swap the rest, and the total is
            worked out again. Your monitor is not counted.
          </p>
          <BudgetControl planner={planner} compact />
          {error && <Loading error={error} retry={planner.retry} />}
          {problem && <PlanProblem result={problem} planner={planner} />}
          {!problem && <PlanDelta planner={planner} />}
          {result ? (
            <PlanList planner={planner} onSwap={setSwap} />
          ) : (
            !error &&
            !problem && (
              <p role="status">Choosing products that work together…</p>
            )
          )}
        </Chapter>

        <Chapter index={5}>
          <div className="receipt-slot" />
          <div className="receipt" aria-busy={busy}>
            <h2 id="parcel-title">Take it home</h2>
            {result ? (
              <>
                <ul className="receipt-lines">
                  {result.lines.map((line) => (
                    <li key={line.listing_id}>
                      <span>
                        {singular(line.category)}
                        <small>{line.name}</small>
                      </span>
                      <span className="nx-num">{price(line.subtotal)}</span>
                    </li>
                  ))}
                </ul>
                <dl className="spec-list">
                  <div className="total">
                    <dt>{plural(result.lines.length, "item")}</dt>
                    <dd>{price(result.cost!)}</dd>
                  </div>
                </dl>
                <p className="text-sm text-soft">
                  Before delivery. Nothing is ordered until you check out.
                </p>
                <button
                  type="button"
                  className="action w-full"
                  disabled={busy || actions.busy || Boolean(problem)}
                  onClick={(event) => void actions.addAll(event.currentTarget)}
                >
                  Add {plural(result.lines.length, "item")} to cart
                </button>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="secondary"
                    disabled={busy || actions.busy || Boolean(problem)}
                    onClick={() => void actions.save(plan.name)}
                  >
                    Save setup
                  </button>
                  <Link className="secondary" to="/build?plan=room">
                    Review items
                  </Link>
                </div>
              </>
            ) : (
              <p role="status">
                {error || "Your setup appears here once it is worked out."}
              </p>
            )}
          </div>
        </Chapter>
      </div>
      <SwapSheet
        planner={planner}
        category={swap}
        onClose={() => setSwap(null)}
      />
    </section>
  );
}
