import { Suspense, lazy, useEffect, useState } from "react";
import {
  Link,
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
          className="rounded-full border border-stone-400 px-3 py-1 font-semibold hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2"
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

  async function signOut() {
    setLeaving(true);
    setError("");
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
    <div className="mx-auto flex min-h-svh w-full max-w-[1440px] flex-col px-5 sm:px-9">
      <header className="store-header">
        <Link to="/" className="brand">
          <span className="brand-mark" aria-hidden="true">
            ✳
          </span>{" "}
          Nexora
        </Link>
        <nav
          aria-label="Account navigation"
          className="flex flex-wrap items-center gap-4 text-sm"
        >
          <Link className="header-link" to="/shop">
            Shop
          </Link>
          <Link className="header-link" to="/discover">
            Discover
          </Link>
          <Link className="header-link" to="/cart">
            Cart
          </Link>
          {auth.user ? (
            <>
              {auth.user.role_name === "CUSTOMER" && (
                <>
                  <Link className="header-link" to="/owned">
                    My Products
                  </Link>
                  <Link className="header-link" to="/missions">
                    Shopping Missions
                  </Link>
                </>
              )}
              <Link className="header-link" to="/orders">
                Orders
              </Link>
              <Link className="text-link" to="/dashboard">
                Dashboard
              </Link>
              <Link className="text-link" to="/account">
                Account
              </Link>
              <button
                className="text-link"
                disabled={leaving}
                onClick={() => void signOut()}
              >
                Sign out
              </button>
            </>
          ) : (
            <>
              <Link className="text-link" to="/login">
                Sign in
              </Link>
              <Link className="text-link" to="/register">
                Create account
              </Link>
            </>
          )}
        </nav>
      </header>
      <main className="flex flex-1 flex-col">
        {error && (
          <p className="feedback error mt-4" role="alert">
            {error}
          </p>
        )}
        <Suspense
          fallback={
            <Page title="Loading">
              <p className="text-sm text-stone-600">Loading view…</p>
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
      <footer className="mt-10 flex flex-wrap items-center justify-between gap-3 border-t border-stone-300 py-5">
        <Link to="/" className="font-semibold">
          Nexora
        </Link>
        <HealthIndicator />
      </footer>
    </div>
  );
}
