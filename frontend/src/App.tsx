import { Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useNavigationType,
} from "react-router-dom";
import { AccessPage, Unauthorized } from "./AccessPages";
import { CataloguePage, ProductPage } from "./CatalogPages";
import { HomePage } from "./HomePage";
import { errorMessage } from "./api";
import { Protected, useAuth } from "./auth";
import { Page } from "./forms";
import { Mark, SceneBand, sceneFor } from "./scenery";

const AccountPage = lazy(() =>
  import("./AccountPage").then((m) => ({ default: m.AccountPage })),
);
const BundlePage = lazy(() =>
  import("./BundlePage").then((m) => ({ default: m.BundlePage })),
);
const MissionDetailPage = lazy(() =>
  import("./MissionPages").then((m) => ({ default: m.MissionDetailPage })),
);
const MissionListPage = lazy(() =>
  import("./MissionPages").then((m) => ({ default: m.MissionListPage })),
);
const NewMissionPage = lazy(() =>
  import("./MissionPages").then((m) => ({ default: m.NewMissionPage })),
);
const MissionHistoryPage = lazy(() =>
  import("./MissionHistoryPage").then((m) => ({
    default: m.MissionHistoryPage,
  })),
);
const TwinPage = lazy(() =>
  import("./TwinPage").then((m) => ({ default: m.TwinPage })),
);
const RecoveryPage = lazy(() =>
  import("./RecoveryPage").then((m) => ({ default: m.RecoveryPage })),
);
const ContractsPage = lazy(() =>
  import("./ContractsPage").then((m) => ({ default: m.ContractsPage })),
);
const SourcingPage = lazy(() =>
  import("./SourcingPage").then((m) => ({ default: m.SourcingPage })),
);
const SellerSourcingPage = lazy(() =>
  import("./SourcingPage").then((m) => ({ default: m.SellerSourcingPage })),
);
const IntelligencePage = lazy(() =>
  import("./IntelligencePage").then((m) => ({ default: m.IntelligencePage })),
);
const ConfigurationPage = lazy(() =>
  import("./CompatibilityPages").then((m) => ({
    default: m.ConfigurationPage,
  })),
);
const DependencyPage = lazy(() =>
  import("./CompatibilityPages").then((m) => ({ default: m.DependencyPage })),
);
const HarmonyPage = lazy(() =>
  import("./CompatibilityPages").then((m) => ({ default: m.HarmonyPage })),
);
const OwnedProductsPage = lazy(() =>
  import("./CompatibilityPages").then((m) => ({
    default: m.OwnedProductsPage,
  })),
);
const AdminPage = lazy(() =>
  import("./MarketplacePages").then((m) => ({ default: m.AdminPage })),
);
const Dashboard = lazy(() =>
  import("./MarketplacePages").then((m) => ({ default: m.Dashboard })),
);
const SellerPage = lazy(() =>
  import("./MarketplacePages").then((m) => ({ default: m.SellerPage })),
);
const CartPage = lazy(() =>
  import("./OrderPages").then((m) => ({ default: m.CartPage })),
);
const CheckoutPage = lazy(() =>
  import("./OrderPages").then((m) => ({ default: m.CheckoutPage })),
);
const OrderPage = lazy(() =>
  import("./OrderPages").then((m) => ({ default: m.OrderPage })),
);
const OrdersPage = lazy(() =>
  import("./OrderPages").then((m) => ({ default: m.OrdersPage })),
);
const AdminCatalogue = lazy(() =>
  import("./SellerMarket").then((m) => ({ default: m.AdminCatalogue })),
);
const SellerMarket = lazy(() =>
  import("./SellerMarket").then((m) => ({ default: m.SellerMarket })),
);

type Health = "checking" | "online" | "unavailable";

const healthLabel: Record<Health, string> = {
  checking: "Checking API…",
  online: "API online",
  unavailable: "API unavailable",
};

function HealthIndicator() {
  const [health, setHealth] = useState<Health>("checking");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function checkHealth() {
      try {
        const response = await fetch("/api/v1/health", {
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(5000),
          ]),
        });
        if (!response.ok) throw new Error("Health check failed");

        const body = await response.json();
        if (!controller.signal.aborted) {
          setHealth(
            body?.status === "ok" && body?.service === "nexora-api"
              ? "online"
              : "unavailable",
          );
        }
      } catch {
        if (!controller.signal.aborted) setHealth("unavailable");
      }
    }

    void checkHealth();
    return () => controller.abort();
  }, [attempt]);

  return (
    <div className="flex min-h-11 items-center gap-3">
      <span role="status" className="flex items-center gap-2">
        <span aria-hidden="true" className={`status-dot ${health}`} />
        {healthLabel[health]}
      </span>
      {health === "unavailable" && (
        <button
          className="secondary"
          onClick={() => {
            setHealth("checking");
            setAttempt((previous) => previous + 1);
          }}
        >
          Retry
        </button>
      )}
    </div>
  );
}

function NavItem({
  to,
  children,
  className = "",
}: {
  to: string;
  children: string;
  className?: string;
}) {
  return (
    <NavLink className={`header-link ${className}`.trim()} to={to}>
      {children}
    </NavLink>
  );
}

/** New pages open at the top; going back keeps the browser's own position. */
function useScrollToTop() {
  const { pathname } = useLocation();
  const kind = useNavigationType();
  useEffect(() => {
    if (kind !== "POP") window.scrollTo(0, 0);
  }, [pathname, kind]);
}

/** True while the pinned story on the home page is still under the header. */
/** On the home page, the colour of the section under the header ("" over the story). */
function useHeaderColour(home: boolean) {
  const [colour, setColour] = useState("");
  useEffect(() => {
    if (!home) return;
    const update = () => {
      const under = [
        ...document.querySelectorAll<HTMLElement>(".home > section"),
      ].find((section) => section.getBoundingClientRect().bottom > 40);
      setColour(
        under ? getComputedStyle(under).getPropertyValue("--top").trim() : "",
      );
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [home]);
  return home ? colour : "";
}

export function App() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const home = location.pathname === "/";
  const headerColour = useHeaderColour(home);
  const { scene, art } = sceneFor(location.pathname, location.search);
  const isCustomer = auth.user?.role_name === "CUSTOMER";
  useScrollToTop();

  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!navOpen) return;
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setNavOpen(false);
        menuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [navOpen]);

  async function signOut() {
    setLeaving(true);
    setError("");
    setNavOpen(false);
    try {
      await auth.signOut();
      navigate("/login", { replace: true });
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setLeaving(false);
    }
  }

  const views = (
    <Suspense
      fallback={
        <Page title="Loading">
          <p>Loading view…</p>
        </Page>
      }
    >
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/shop" element={<CataloguePage />} />
        <Route path="/discover" element={<IntelligencePage />} />
        <Route path="/dependency/:productId" element={<DependencyPage />} />
        <Route
          path="/shop/:slug"
          element={<ProductPage key={location.pathname} />}
        />
        <Route
          path="/register"
          element={<AccessPage key="register" register />}
        />
        <Route path="/login" element={<AccessPage key="login" />} />
        <Route path="/unauthorized" element={<Unauthorized />} />
        <Route element={<Protected />}>
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route
            path="/orders"
            element={<OrdersPage key="customer-orders" />}
          />
          <Route
            path="/orders/:orderId"
            element={<OrderPage key="customer-order" />}
          />
        </Route>
        <Route element={<Protected roles={["CUSTOMER", "SELLER"]} />}>
          <Route path="/seller/onboarding" element={<SellerPage />} />
        </Route>
        <Route element={<Protected roles={["CUSTOMER"]} />}>
          <Route path="/bundles" element={<BundlePage />} />
          <Route path="/missions" element={<MissionListPage />} />
          <Route path="/missions/new" element={<NewMissionPage />} />
          <Route
            path="/missions/:missionId/twin"
            element={<TwinPage key={location.pathname} />}
          />
          <Route
            path="/missions/:missionId/recovery"
            element={<RecoveryPage key={location.pathname} />}
          />
          <Route
            path="/missions/:missionId/contracts"
            element={<ContractsPage key={location.pathname} />}
          />
          <Route
            path="/missions/:missionId/sourcing"
            element={<SourcingPage key={location.pathname} />}
          />
          <Route
            path="/missions/:missionId/history"
            element={<MissionHistoryPage key={location.pathname} />}
          />
          <Route
            path="/missions/:missionId"
            element={<MissionDetailPage key={location.pathname} />}
          />
          <Route path="/owned" element={<OwnedProductsPage />} />
          <Route
            path="/builder/pc"
            element={<ConfigurationPage domain="pc" key="pc" />}
          />
          <Route
            path="/builder/room"
            element={<ConfigurationPage domain="home" key="home" />}
          />
          <Route path="/harmony" element={<HarmonyPage />} />
        </Route>
        <Route element={<Protected roles={["SELLER"]} />}>
          <Route path="/seller/marketplace" element={<SellerMarket />} />
          <Route path="/seller/sourcing" element={<SellerSourcingPage />} />
          <Route
            path="/seller/inventory"
            element={<SellerMarket inventoryOnly />}
          />
          <Route
            path="/seller/orders"
            element={<OrdersPage seller key="seller-orders" />}
          />
          <Route
            path="/seller/orders/:orderId"
            element={<OrderPage seller key="seller-order" />}
          />
        </Route>
        <Route element={<Protected roles={["ADMIN"]} />}>
          <Route path="/admin/seller-applications" element={<AdminPage />} />
          <Route path="/admin/catalog" element={<AdminCatalogue />} />
        </Route>
        <Route
          path="*"
          element={
            <Page title="Page not found">
              <Link className="secondary" to="/">
                Return to Nexora
              </Link>
            </Page>
          }
        />
      </Routes>
    </Suspense>
  );

  return (
    <div className="flex min-h-svh flex-col">
      <header
        className={`site-header ${home ? "floating" : ""} ${home && !headerColour ? "over-story" : ""}`}
        style={headerColour ? { background: headerColour } : undefined}
        data-header-scene={home ? "day" : scene}
      >
        <div className="wrap site-bar">
          <div className="flex items-center gap-3 xl:gap-6">
            <Link to="/" className="brand">
              <Mark />
              <span>Nexora</span>
            </Link>
            <nav
              aria-label="Primary navigation"
              className="nav-pill hidden border-transparent lg:flex"
            >
              <NavItem to="/shop">Shop</NavItem>
              <NavItem to="/discover">Discover</NavItem>
              {isCustomer && (
                <>
                  <NavItem to="/owned">My Products</NavItem>
                  <NavItem to="/missions">Shopping Missions</NavItem>
                </>
              )}
            </nav>
          </div>

          <nav
            aria-label="Account navigation"
            className="nav-pill hidden lg:flex"
          >
            <NavItem to="/cart">Cart</NavItem>
            {auth.user ? (
              <>
                <NavItem to="/orders">Orders</NavItem>
                <NavItem to="/dashboard">Dashboard</NavItem>
                <NavItem to="/account">Account</NavItem>
                <button
                  type="button"
                  className="header-link"
                  disabled={leaving}
                  onClick={() => void signOut()}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <NavItem to="/login">Sign in</NavItem>
                <NavItem to="/register" className="join">
                  Create account
                </NavItem>
              </>
            )}
          </nav>

          <button
            ref={menuButtonRef}
            type="button"
            className="menu-button lg:hidden"
            aria-expanded={navOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={
              navOpen ? "Close navigation menu" : "Open navigation menu"
            }
            onClick={() => setNavOpen((prev) => !prev)}
          >
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M4 8h16M4 16h16" />
            </svg>
          </button>
        </div>
      </header>

      {navOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-plum/45 lg:hidden"
          onClick={(event) => {
            if (event.target === event.currentTarget) {
              setNavOpen(false);
              menuButtonRef.current?.focus();
            }
          }}
        >
          <div
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation"
            className="flex h-full w-full max-w-xs flex-col p-5"
            data-scene="evening"
          >
            <div className="flex items-center justify-between">
              <span className="brand">
                <Mark />
                <span>Nexora</span>
              </span>
              <button
                ref={closeButtonRef}
                type="button"
                className="menu-button"
                aria-label="Close navigation menu"
                onClick={() => {
                  setNavOpen(false);
                  menuButtonRef.current?.focus();
                }}
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth="2.6"
                  strokeLinecap="round"
                  aria-hidden="true"
                >
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>

            <nav
              aria-label="Mobile navigation links"
              className="drawer-links mt-6 flex flex-1 flex-col items-start gap-1 overflow-y-auto"
            >
              <NavItem to="/shop">Shop</NavItem>
              <NavItem to="/discover">Discover</NavItem>
              <NavItem to="/cart">Cart</NavItem>
              {isCustomer && (
                <>
                  <NavItem to="/owned">My Products</NavItem>
                  <NavItem to="/missions">Shopping Missions</NavItem>
                </>
              )}
              <hr />
              {auth.user ? (
                <>
                  <NavItem to="/orders">Orders</NavItem>
                  <NavItem to="/dashboard">Dashboard</NavItem>
                  <NavItem to="/account">Account</NavItem>
                  <button
                    type="button"
                    className="header-link"
                    disabled={leaving}
                    onClick={() => void signOut()}
                  >
                    Sign out
                  </button>
                </>
              ) : (
                <>
                  <NavItem to="/login">Sign in</NavItem>
                  <NavItem to="/register">Create account</NavItem>
                </>
              )}
            </nav>
          </div>
        </div>
      )}

      <main className="flex flex-1 flex-col">
        {error && (
          <p className="feedback error wrap mt-4" role="alert">
            {error}
          </p>
        )}
        {home ? (
          views
        ) : (
          <div className="workspace">
            <SceneBand scene={scene} art={art} />
            <div className="wrap flex-1 pb-20">{views}</div>
          </div>
        )}
      </main>

      <footer className="site-footer">
        <div className="wrap flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-6">
          <Link to="/" className="brand text-xl">
            <Mark />
            <span>Nexora</span>
          </Link>
          <p>Simulated sellers, stock and payments.</p>
          <HealthIndicator />
        </div>
      </footer>
    </div>
  );
}
