import { Suspense, lazy, useEffect, useRef, useState } from "react";
import {
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { AccessPage, Unauthorized } from "./AccessPages";
import { CataloguePage, ProductPage, ShopHome } from "./CatalogPages";
import { errorMessage } from "./api";
import { Protected, useAuth } from "./auth";
import { Page } from "./forms";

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
    <div className="flex min-h-9 items-center gap-3 text-sm">
      <span role="status" className="flex items-center gap-2">
        <span aria-hidden="true" className={`status-dot ${health}`} />
        {healthLabel[health]}
      </span>
      {health === "unavailable" && (
        <button
          className="rounded-full border border-slate-300 px-3 py-1 font-semibold hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2"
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

export function App() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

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

  return (
    <div className="mx-auto flex min-h-svh w-full max-w-[1440px] flex-col px-4 sm:px-8">
      <header className="store-header">
        <Link to="/" className="brand shrink-0">
          <span className="brand-mark" aria-hidden="true">
            ✳
          </span>
          <span>Nexora</span>
        </Link>

        <div className="ml-6 hidden flex-1 items-center justify-between gap-4 lg:flex">
          <nav
            aria-label="Primary navigation"
            className="flex items-center gap-1"
          >
            <NavLink className="header-link" to="/shop">
              Shop
            </NavLink>
            <NavLink className="header-link" to="/discover">
              Discover
            </NavLink>
            {auth.user?.role_name === "CUSTOMER" && (
              <>
                <NavLink className="header-link" to="/owned">
                  My Products
                </NavLink>
                <NavLink className="header-link" to="/missions">
                  Shopping Missions
                </NavLink>
              </>
            )}
          </nav>

          <nav
            aria-label="Account navigation"
            className="flex items-center gap-1"
          >
            <NavLink className="header-link" to="/cart">
              Cart
            </NavLink>
            {auth.user ? (
              <>
                <NavLink className="header-link" to="/orders">
                  Orders
                </NavLink>
                <NavLink className="header-link" to="/dashboard">
                  Dashboard
                </NavLink>
                <NavLink className="header-link" to="/account">
                  Account
                </NavLink>
                <button
                  type="button"
                  className="header-link text-slate-600"
                  disabled={leaving}
                  onClick={() => void signOut()}
                >
                  Sign out
                </button>
              </>
            ) : (
              <>
                <NavLink className="header-link" to="/login">
                  Sign in
                </NavLink>
                <NavLink
                  className="ml-1 inline-flex items-center rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-700"
                  to="/register"
                >
                  Create account
                </NavLink>
              </>
            )}
          </nav>
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <NavLink className="header-link" to="/cart">
            Cart
          </NavLink>
          <button
            ref={menuButtonRef}
            type="button"
            className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 transition-colors hover:bg-slate-50"
            aria-expanded={navOpen}
            aria-controls="mobile-nav-drawer"
            aria-label={
              navOpen ? "Close navigation menu" : "Open navigation menu"
            }
            onClick={() => setNavOpen((prev) => !prev)}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <line x1="3" y1="6" x2="21" y2="6" />
              <line x1="3" y1="12" x2="21" y2="12" />
              <line x1="3" y1="18" x2="21" y2="18" />
            </svg>
          </button>
        </div>
      </header>

      {navOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/35 lg:hidden"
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
            className="flex h-full w-full max-w-xs flex-col border-l border-slate-200 bg-white p-5 shadow-xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 pb-4">
              <span className="brand text-base">
                <span className="brand-mark" aria-hidden="true">
                  ✳
                </span>
                <span>Nexora</span>
              </span>
              <button
                ref={closeButtonRef}
                type="button"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                aria-label="Close navigation menu"
                onClick={() => {
                  setNavOpen(false);
                  menuButtonRef.current?.focus();
                }}
              >
                ✕
              </button>
            </div>

            <nav
              aria-label="Mobile navigation links"
              className="mt-5 flex flex-1 flex-col gap-6 overflow-y-auto"
            >
              <div className="space-y-1">
                <p className="px-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Browse
                </p>
                <NavLink className="header-link flex w-full" to="/shop">
                  Shop
                </NavLink>
                <NavLink className="header-link flex w-full" to="/discover">
                  Discover
                </NavLink>
                <NavLink className="header-link flex w-full" to="/cart">
                  Cart
                </NavLink>
              </div>

              {auth.user && (
                <div className="space-y-1">
                  <p className="px-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Workspace
                  </p>
                  {auth.user.role_name === "CUSTOMER" && (
                    <>
                      <NavLink className="header-link flex w-full" to="/owned">
                        My Products
                      </NavLink>
                      <NavLink
                        className="header-link flex w-full"
                        to="/missions"
                      >
                        Shopping Missions
                      </NavLink>
                    </>
                  )}
                  <NavLink className="header-link flex w-full" to="/orders">
                    Orders
                  </NavLink>
                  <NavLink className="header-link flex w-full" to="/dashboard">
                    Dashboard
                  </NavLink>
                </div>
              )}

              <div className="space-y-1 border-t border-slate-200 pt-4">
                <p className="px-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Account
                </p>
                {auth.user ? (
                  <>
                    <NavLink className="header-link flex w-full" to="/account">
                      Account
                    </NavLink>
                    <button
                      type="button"
                      className="header-link flex w-full text-left text-slate-600"
                      disabled={leaving}
                      onClick={() => void signOut()}
                    >
                      Sign out
                    </button>
                  </>
                ) : (
                  <>
                    <NavLink className="header-link flex w-full" to="/login">
                      Sign in
                    </NavLink>
                    <NavLink className="header-link flex w-full" to="/register">
                      Create account
                    </NavLink>
                  </>
                )}
              </div>
            </nav>
          </div>
        </div>
      )}
      <main className="flex flex-1 flex-col">
        {error && (
          <p className="feedback error mt-4" role="alert">
            {error}
          </p>
        )}
        <Suspense
          fallback={
            <Page title="Loading">
              <p className="text-sm text-slate-600">Loading view…</p>
            </Page>
          }
        >
          <Routes>
            <Route path="/" element={<ShopHome />} />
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
              <Route
                path="/admin/seller-applications"
                element={<AdminPage />}
              />
              <Route path="/admin/catalog" element={<AdminCatalogue />} />
            </Route>
            <Route
              path="*"
              element={
                <Page title="Page not found">
                  <Link className="text-link" to="/">
                    Return to Nexora
                  </Link>
                </Page>
              }
            />
          </Routes>
        </Suspense>
      </main>
      <footer className="mt-12 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 py-5 text-sm text-slate-600">
        <Link to="/" className="font-semibold text-slate-900">
          Nexora
        </Link>
        <HealthIndicator />
      </footer>
    </div>
  );
}
