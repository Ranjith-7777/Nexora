import { useEffect, useState, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { errorMessage } from "./api";
import { useAuth } from "./auth";
import { useRemote, type Category, small } from "./commerce";
import { Icon, type IconName } from "./icons";
import { Menu, Sheet } from "./overlay";
import { PartArt } from "./parts";
import { Mark } from "./scenery";
import { SearchBox } from "./SearchBox";
import { useShopper } from "./shopper";

export const buildLinks: { to: string; title: string; text: string }[] = [
  {
    to: "/build",
    title: "Build within my budget",
    text: "Set an amount, keep what you like, and swap the rest.",
  },
  {
    to: "/fit",
    title: "Will it fit?",
    text: "Check PC parts against each other before you buy.",
  },
  {
    to: "/discover?mode=image",
    title: "Find it from a photo",
    text: "Search with a picture of a room, a desk or a part.",
  },
  {
    to: "/missions",
    title: "My setups",
    text: "Longer projects with a budget, a deadline and versions.",
  },
  {
    to: "/builder/room",
    title: "Plan a room",
    text: "Place furniture on a floor plan with real sizes.",
  },
  {
    to: "/owned",
    title: "What I already own",
    text: "Record parts and furniture so checks include them.",
  },
];

function MenuLinks({ items }: { items: typeof buildLinks }) {
  return (
    <ul className="menu-list">
      {items.map((item) => (
        <li key={item.to}>
          <Link to={item.to}>
            <strong>{item.title}</strong>
            <span>{item.text}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function Departments({ large = false }: { large?: boolean }) {
  const categories = useRemote<Category[]>("/catalog/categories");
  return (
    <div className={`menu-departments ${large ? "grid-cols-2" : ""}`}>
      {(
        [
          ["pc", "/pcs", "PC parts"],
          ["home", "/furniture", "Furniture"],
        ] as const
      ).map(([domain, to, title]) => (
        <section key={domain}>
          <Link to={to} className="menu-title">
            {title}
            <Icon name="right" size={18} />
          </Link>
          <ul>
            {categories.data
              ?.filter((entry) => entry.domain === domain)
              .map((entry) => (
                <li key={entry.slug}>
                  <Link to={`/shop?category=${entry.slug}`}>{entry.name}</Link>
                </li>
              ))}
          </ul>
        </section>
      ))}
      <Link to="/shop" className="menu-all">
        See everything in the shop
      </Link>
    </div>
  );
}

type Entry = { to: string; label: string };
export function accountLinks(role?: string): Entry[] {
  if (role === "SELLER")
    return [
      { to: "/seller/marketplace", label: "Products and listings" },
      { to: "/seller/orders", label: "Orders to fulfil" },
      { to: "/seller/reports", label: "Reports" },
      { to: "/account", label: "Account" },
    ];
  if (role === "ADMIN")
    return [
      { to: "/admin/catalog", label: "Catalogue review" },
      { to: "/admin/orders", label: "Orders and returns" },
      { to: "/admin/tickets", label: "Support requests" },
      { to: "/admin/health", label: "Service health" },
      { to: "/account", label: "Account" },
    ];
  return [
    { to: "/orders", label: "Orders" },
    { to: "/missions", label: "My setups" },
    { to: "/account", label: "Account" },
    { to: "/support", label: "Support requests" },
  ];
}

function AccountPanel({ leave }: { leave: () => void }) {
  const { user } = useAuth();
  const { unread } = useShopper();
  if (!user)
    return (
      <ul className="menu-plain">
        <li>
          <Link className="action w-full" to="/login">
            Sign in
          </Link>
        </li>
        <li>
          <Link to="/register">Create account</Link>
        </li>
        <li>
          <Link to="/help">Help centre</Link>
        </li>
      </ul>
    );
  return (
    <ul className="menu-plain">
      <li className="px-3 pb-1 text-sm text-soft">{user.display_name}</li>
      <li>
        <Link to="/dashboard">Dashboard</Link>
      </li>
      <li>
        <Link to="/notifications">
          Notifications
          {unread > 0 && <span className="count">{unread}</span>}
        </Link>
      </li>
      {accountLinks(user.role_name).map((entry) => (
        <li key={entry.to}>
          <Link to={entry.to}>{entry.label}</Link>
        </li>
      ))}
      <li>
        <Link to="/help">Help centre</Link>
      </li>
      <li>
        <button type="button" onClick={leave}>
          Sign out
        </button>
      </li>
    </ul>
  );
}

function useLeave() {
  const auth = useAuth();
  const navigate = useNavigate();
  const { say } = useShopper();
  return () =>
    void auth
      .signOut()
      .then(() => navigate("/login", { replace: true }))
      .catch((failure: unknown) =>
        say(errorMessage(failure), { tone: "problem" }),
      );
}

const bagLabel = (count: number) =>
  count ? `Cart, ${count} ${count === 1 ? "item" : "items"}` : "Cart";

function useScrolled(limit: number) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const update = () => setPast(scrollY > limit);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [limit]);
  return past;
}

export function SiteHeader({ home, scene }: { home: boolean; scene: string }) {
  const { user } = useAuth();
  const shopper = useShopper();
  const leave = useLeave();
  const scrolled = useScrolled(home ? 420 : 8);
  return (
    <header
      className={`site-header ${home ? "floating" : ""} ${scrolled ? "settled" : ""}`}
      data-scene={home ? undefined : scene}
    >
      <div className="wrap site-bar">
        <Link to="/" className="brand" aria-label="Nexora home">
          <Mark />
          <span>Nexora</span>
        </Link>
        <div
          className="site-search"
          // The home page opens with its own large search field.
          inert={home && !scrolled}
        >
          <SearchBox />
        </div>
        <nav aria-label="Primary" className="site-links">
          <Menu label="Shop">
            <Departments large />
          </Menu>
          <Menu label="Build">
            <MenuLinks items={buildLinks} />
          </Menu>
          <NavLink to="/saved" className="header-link">
            <Icon name="heart" filled={shopper.saved.size > 0} />
            Saved
          </NavLink>
          <Menu
            align="right"
            name={
              shopper.unread
                ? `Account, ${shopper.unread} unread notifications`
                : "Account"
            }
            label={
              <span className="relative inline-flex">
                <Icon name="user" />
                {shopper.unread > 0 && <span className="dot" />}
              </span>
            }
          >
            <AccountPanel leave={leave} />
          </Menu>
          <NavLink
            to="/cart"
            className="header-link bag"
            aria-label={bagLabel(shopper.cartCount)}
            data-bag
          >
            <Icon name="bag" />
            Cart
            {shopper.cartCount > 0 && (
              <span className="count" key={shopper.cartCount}>
                {shopper.cartCount}
              </span>
            )}
          </NavLink>
        </nav>
        {!user && (
          <Link to="/login" className="header-link join">
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}

export function MobileNav() {
  const { pathname } = useLocation();
  const shopper = useShopper();
  const leave = useLeave();
  const [sheet, setSheet] = useState<"shop" | "build" | "account" | null>(null);
  const close = () => setSheet(null);
  const tab = (
    key: "shop" | "build" | "account",
    icon: IconName,
    label: string,
    current: boolean,
  ) => (
    <button
      type="button"
      aria-expanded={sheet === key}
      aria-haspopup="dialog"
      data-current={current || undefined}
      onClick={() => setSheet(key)}
    >
      <Icon name={icon} />
      {label}
    </button>
  );
  return (
    <>
      <nav className="tab-bar" aria-label="Mobile">
        {tab("shop", "shop", "Shop", /^\/(shop|pcs|furniture)/.test(pathname))}
        {tab(
          "build",
          "build",
          "Build",
          /^\/(build|fit|discover|missions|owned)/.test(pathname),
        )}
        <NavLink to="/saved">
          <Icon name="heart" filled={shopper.saved.size > 0} />
          Saved
        </NavLink>
        {tab(
          "account",
          "user",
          "Account",
          /^\/(account|orders|dashboard|login)/.test(pathname),
        )}
        <NavLink to="/cart" data-bag aria-label={bagLabel(shopper.cartCount)}>
          <Icon name="bag" />
          Cart
          {shopper.cartCount > 0 && (
            <span className="count" key={shopper.cartCount}>
              {shopper.cartCount}
            </span>
          )}
        </NavLink>
      </nav>
      <Sheet open={sheet === "shop"} title="Shop" onClose={close} scene="day">
        <Departments large />
      </Sheet>
      <Sheet open={sheet === "build"} title="Build" onClose={close} scene="pc">
        <MenuLinks items={buildLinks} />
      </Sheet>
      <Sheet
        open={sheet === "account"}
        title="Account"
        onClose={close}
        scene="saved"
      >
        <AccountPanel
          leave={() => {
            close();
            leave();
          }}
        />
      </Sheet>
    </>
  );
}

const footer: [string, Entry[]][] = [
  [
    "Shop",
    [
      { to: "/pcs", label: "PC parts" },
      { to: "/furniture", label: "Furniture" },
      { to: "/shop", label: "Everything" },
      { to: "/saved", label: "Saved" },
      { to: "/compare", label: "Compare" },
    ],
  ],
  [
    "Build",
    [
      { to: "/build", label: "Build within my budget" },
      { to: "/fit", label: "Will it fit?" },
      { to: "/discover?mode=image", label: "Find it from a photo" },
      { to: "/missions", label: "My setups" },
    ],
  ],
  [
    "Help",
    [
      { to: "/help", label: "Help centre" },
      { to: "/help/delivery", label: "Delivery" },
      { to: "/help/returns", label: "Returns and refunds" },
      { to: "/support", label: "Contact support" },
      { to: "/orders", label: "Track an order" },
    ],
  ],
  [
    "Nexora",
    [
      { to: "/help/demo", label: "About this demo" },
      { to: "/help/privacy", label: "Privacy" },
      { to: "/help/terms", label: "Terms" },
      { to: "/help/accessibility", label: "Accessibility" },
      { to: "/seller/onboarding", label: "Sell on Nexora" },
    ],
  ],
];

export function SiteFooter() {
  return (
    <footer className="site-footer" data-scene="closing">
      <div className="wrap footer-grid">
        <div className="footer-brand">
          <Link to="/" className="brand">
            <Mark />
            <span>Nexora</span>
          </Link>
          <p>
            This is a demonstration shop. Sellers, stock and payments are
            simulated, and no order here is delivered or charged.
          </p>
        </div>
        {footer.map(([title, links]) => (
          <nav key={title} aria-label={title}>
            <h2>{title}</h2>
            <ul>
              {links.map((entry) => (
                <li key={entry.to}>
                  <Link to={entry.to}>{entry.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  );
}

export function Toasts() {
  const { toasts, dismiss } = useShopper();
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast ${toast.tone}`}>
          <Icon name={toast.tone === "done" ? "check" : "alert"} size={20} />
          <span className="flex-1">{toast.text}</span>
          {toast.action &&
            (toast.action.to ? (
              <Link to={toast.action.to} onClick={() => dismiss(toast.id)}>
                {toast.action.label}
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  toast.action?.run?.();
                  dismiss(toast.id);
                }}
              >
                {toast.action.label}
              </button>
            ))}
        </div>
      ))}
    </div>
  );
}

export function CompareTray() {
  const { compared, toggleCompared, clearCompared } = useShopper();
  const { pathname } = useLocation();
  if (!compared.length || pathname === "/compare") return null;
  return (
    <aside className="tray" aria-label="Comparison">
      <ul>
        {compared.map((item) => (
          <li key={item.id}>
            <span className="tray-thumb">
              {item.images[0] ? (
                <img src={small(item.images[0].url)} alt="" />
              ) : (
                <PartArt category={item.category} domain={item.domain} />
              )}
            </span>
            <span className="tray-name">{item.name}</span>
            <button
              type="button"
              className="icon-button small"
              aria-label={`Remove ${item.name} from comparison`}
              onClick={() => toggleCompared(item)}
            >
              <Icon name="close" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex shrink-0 gap-2">
        <button type="button" className="secondary" onClick={clearCompared}>
          Clear
        </button>
        {compared.length > 1 ? (
          <Link
            className="action"
            to={`/compare?${compared.map((item) => `slug=${item.slug}`).join("&")}`}
          >
            Compare {compared.length}
          </Link>
        ) : (
          <span className="self-center text-sm">Add one more to compare</span>
        )}
      </div>
    </aside>
  );
}

export function PageFrame({ children }: { children: ReactNode }) {
  return <div className="wrap flex-1 pb-20">{children}</div>;
}
