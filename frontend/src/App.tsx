import { Suspense, lazy, type ComponentType, type ReactNode } from "react";
import {
  Link,
  Navigate,
  Route,
  Routes,
  ScrollRestoration,
  useLocation,
} from "react-router-dom";
import { AccessPage, Unauthorized } from "./AccessPages";
import { Protected } from "./auth";
import { Desk } from "./Desk";
import { DepartmentPage } from "./DepartmentPage";
import { Page } from "./forms";
import { HomePage } from "./HomePage";
import { useMeta } from "./meta";
import { SceneBand, sceneFor } from "./scenery";
import { ProductPage } from "./ProductPage";
import {
  CompareTray,
  MobileNav,
  PageFrame,
  SiteFooter,
  SiteHeader,
  Toasts,
} from "./Shell";
import { ShopPage } from "./ShopPage";

/** Loads a page's code the first time someone opens it. */
function page<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  type View = M[K] extends (props: infer P) => ReactNode
    ? ComponentType<P>
    : never;
  return lazy(() =>
    load().then((module) => ({ default: module[name] as View })),
  );
}

const access = () => import("./AccessPages");
const ForgotPage = page(access, "ForgotPage");
const RecoverPage = page(access, "RecoverPage");
const AccountPage = page(() => import("./AccountPage"), "AccountPage");
const admin = () => import("./AdminDesk");
const AdminAudit = page(admin, "AdminAudit");
const AdminCategories = page(admin, "AdminCategories");
const AdminHealth = page(admin, "AdminHealth");
const AdminPromotions = page(admin, "AdminPromotions");
const AdminRecovery = page(admin, "AdminRecovery");
const AdminReviews = page(admin, "AdminReviews");
const BuildPage = page(() => import("./BuildPage"), "BuildPage");
const BundlePage = page(() => import("./BundlePage"), "BundlePage");
const cart = () => import("./CartPages");
const CartPage = page(cart, "CartPage");
const CheckoutPage = page(cart, "CheckoutPage");
const ComparePage = page(() => import("./ComparePage"), "ComparePage");
const parts = () => import("./CompatibilityPages");
const ConfigurationPage = page(parts, "ConfigurationPage");
const DependencyPage = page(parts, "DependencyPage");
const HarmonyPage = page(parts, "HarmonyPage");
const OwnedProductsPage = page(parts, "OwnedProductsPage");
const ContractsPage = page(() => import("./ContractsPage"), "ContractsPage");
const FitPage = page(() => import("./FitPage"), "FitPage");
const help = () => import("./HelpPages");
const HelpArticle = page(help, "HelpArticle");
const HelpPage = page(help, "HelpPage");
const IntelligencePage = page(
  () => import("./IntelligencePage"),
  "IntelligencePage",
);
const market = () => import("./MarketplacePages");
const AdminPage = page(market, "AdminPage");
const Dashboard = page(market, "Dashboard");
const SellerPage = page(market, "SellerPage");
const MissionHistoryPage = page(
  () => import("./MissionHistoryPage"),
  "MissionHistoryPage",
);
const missions = () => import("./MissionPages");
const MissionDetailPage = page(missions, "MissionDetailPage");
const MissionListPage = page(missions, "MissionListPage");
const NewMissionPage = page(missions, "NewMissionPage");
const NotificationsPage = page(
  () => import("./NotificationsPage"),
  "NotificationsPage",
);
const orders = () => import("./OrderPages");
const OrderPage = page(orders, "OrderPage");
const OrdersPage = page(orders, "OrdersPage");
const RecoveryPage = page(() => import("./RecoveryPage"), "RecoveryPage");
const SavedPage = page(() => import("./SavedPage"), "SavedPage");
const seller = () => import("./SellerDesk");
const SellerPolicyPage = page(seller, "SellerPolicyPage");
const SellerReports = page(seller, "SellerReports");
const stock = () => import("./SellerMarket");
const AdminCatalogue = page(stock, "AdminCatalogue");
const SellerMarket = page(stock, "SellerMarket");
const sourcing = () => import("./SourcingPage");
const SellerSourcingPage = page(sourcing, "SellerSourcingPage");
const SourcingPage = page(sourcing, "SourcingPage");
const StorePage = page(() => import("./StorePage"), "StorePage");
const support = () => import("./SupportPages");
const SupportPage = page(support, "SupportPage");
const TicketDesk = page(support, "TicketDesk");
const TicketPage = page(support, "TicketPage");
const TwinPage = page(() => import("./TwinPage"), "TwinPage");

function NotFound() {
  useMeta({ title: "Page not found" });
  return (
    <Page title="Page not found">
      <p className="mb-5">
        The address may be wrong, or the page may have moved.
      </p>
      <div className="flex gap-3">
        <Link className="action" to="/shop">
          Go to the shop
        </Link>
        <Link className="secondary" to="/">
          Home page
        </Link>
      </div>
    </Page>
  );
}

function Views() {
  const { pathname } = useLocation();
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/shop" element={<ShopPage />} />
      <Route path="/pcs" element={<DepartmentPage domain="pc" key="pc" />} />
      <Route
        path="/furniture"
        element={<DepartmentPage domain="home" key="home" />}
      />
      <Route path="/shop/:slug" element={<ProductPage key={pathname} />} />
      <Route path="/sellers/:sellerId" element={<StorePage key={pathname} />} />
      <Route path="/compare" element={<ComparePage />} />
      <Route path="/saved" element={<SavedPage />} />
      <Route path="/build" element={<BuildPage />} />
      <Route path="/fit" element={<FitPage />} />
      <Route path="/discover" element={<IntelligencePage />} />
      <Route path="/dependency/:productId" element={<DependencyPage />} />
      <Route path="/cart" element={<CartPage />} />
      <Route path="/help" element={<HelpPage />} />
      <Route path="/help/:topic" element={<HelpArticle key={pathname} />} />
      <Route
        path="/register"
        element={<AccessPage key="register" register />}
      />
      <Route path="/login" element={<AccessPage key="login" />} />
      <Route path="/forgot" element={<ForgotPage />} />
      <Route path="/recover" element={<RecoverPage />} />
      <Route path="/unauthorized" element={<Unauthorized />} />
      <Route element={<Protected />}>
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/account" element={<AccountPage />} />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="/checkout" element={<CheckoutPage />} />
        <Route path="/orders" element={<OrdersPage />} />
        <Route path="/orders/:orderId" element={<OrderPage key={pathname} />} />
        <Route path="/support" element={<SupportPage />} />
        <Route
          path="/support/:ticketId"
          element={<TicketPage key={pathname} />}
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
          element={<TwinPage key={pathname} />}
        />
        <Route
          path="/missions/:missionId/recovery"
          element={<RecoveryPage key={pathname} />}
        />
        <Route
          path="/missions/:missionId/contracts"
          element={<ContractsPage key={pathname} />}
        />
        <Route
          path="/missions/:missionId/sourcing"
          element={<SourcingPage key={pathname} />}
        />
        <Route
          path="/missions/:missionId/history"
          element={<MissionHistoryPage key={pathname} />}
        />
        <Route
          path="/missions/:missionId"
          element={<MissionDetailPage key={pathname} />}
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
        <Route path="/seller" element={<Desk role="seller" />}>
          <Route index element={<Navigate to="marketplace" replace />} />
          <Route path="marketplace" element={<SellerMarket key="market" />} />
          <Route path="sourcing" element={<SellerSourcingPage />} />
          <Route
            path="inventory"
            element={<SellerMarket inventoryOnly key="inventory" />}
          />
          <Route path="orders" element={<OrdersPage view="seller" />} />
          <Route
            path="orders/:orderId"
            element={<OrderPage view="seller" key={pathname} />}
          />
          <Route path="tickets" element={<TicketDesk role="seller" />} />
          <Route path="reports" element={<SellerReports />} />
          <Route path="policy" element={<SellerPolicyPage />} />
        </Route>
      </Route>
      <Route element={<Protected roles={["ADMIN"]} />}>
        <Route path="/admin" element={<Desk role="admin" />}>
          <Route index element={<Navigate to="catalog" replace />} />
          <Route path="seller-applications" element={<AdminPage />} />
          <Route path="catalog" element={<AdminCatalogue />} />
          <Route path="categories" element={<AdminCategories />} />
          <Route path="orders" element={<OrdersPage view="admin" />} />
          <Route
            path="orders/:orderId"
            element={<OrderPage view="admin" key={pathname} />}
          />
          <Route path="tickets" element={<TicketDesk role="admin" />} />
          <Route path="recovery" element={<AdminRecovery />} />
          <Route path="reviews" element={<AdminReviews />} />
          <Route path="promotions" element={<AdminPromotions />} />
          <Route path="audit" element={<AdminAudit />} />
          <Route path="health" element={<AdminHealth />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

/** `opening` is the frame alone, for the document that any address can start from. */
export function App({ opening = false }: { opening?: boolean }) {
  const { pathname, search } = useLocation();
  const home = pathname === "/";
  const { scene, art } = sceneFor(pathname, search);
  const views = (
    <Suspense
      fallback={
        <p className="py-16 text-lg" role="status">
          Opening the page…
        </p>
      }
    >
      <Views />
    </Suspense>
  );
  return (
    <div className="flex min-h-svh flex-col">
      <a className="skip-link" href="#main">
        Skip to the content
      </a>
      <SiteHeader home={home} scene={scene} />
      {/* A full screen tall, so the footer never jumps while a page loads. */}
      <main id="main" tabIndex={-1} className="flex min-h-svh flex-1 flex-col">
        {home ? (
          views
        ) : (
          <div className="workspace">
            <SceneBand scene={scene} art={art} />
            <PageFrame>{!opening && views}</PageFrame>
          </div>
        )}
      </main>
      <SiteFooter />
      <CompareTray />
      <MobileNav />
      <Toasts />
      <ScrollRestoration />
    </div>
  );
}
