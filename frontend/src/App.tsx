import { useEffect, useState } from "react";
import {
  Link,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { AccessPage, Unauthorized } from "./AccessPages";
import { AccountPage } from "./AccountPage";
import { BundlePage } from "./BundlePage";
import {
  MissionDetailPage,
  MissionListPage,
  NewMissionPage,
} from "./MissionPages";
import { MissionHistoryPage } from "./MissionHistoryPage";
import { TwinPage } from "./TwinPage";
import { RecoveryPage } from "./RecoveryPage";
import { ContractsPage } from "./ContractsPage";
import { SellerSourcingPage, SourcingPage } from "./SourcingPage";
import { IntelligencePage } from "./IntelligencePage";
import { CataloguePage, ProductPage, ShopHome } from "./CatalogPages";
import {
  ConfigurationPage,
  DependencyPage,
  HarmonyPage,
  OwnedProductsPage,
} from "./CompatibilityPages";
import { AdminPage, Dashboard, SellerPage } from "./MarketplacePages";
import { CartPage, CheckoutPage, OrderPage, OrdersPage } from "./OrderPages";
import { AdminCatalogue, SellerMarket } from "./SellerMarket";
import { errorMessage } from "./api";
import { Protected, useAuth } from "./auth";
import { Page } from "./forms";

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
            <Route path="/admin/seller-applications" element={<AdminPage />} />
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
