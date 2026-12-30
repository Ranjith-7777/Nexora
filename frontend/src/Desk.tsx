import { NavLink, Outlet } from "react-router-dom";

const links = {
  seller: [
    ["/seller/marketplace", "Products and listings"],
    ["/seller/inventory", "Inventory"],
    ["/seller/orders", "Orders"],
    ["/seller/tickets", "Support"],
    ["/seller/sourcing", "Buyer requests"],
    ["/seller/reports", "Reports"],
    ["/seller/policy", "Store policies"],
  ],
  admin: [
    ["/admin/catalog", "Catalogue review"],
    ["/admin/categories", "Categories"],
    ["/admin/seller-applications", "Seller applications"],
    ["/admin/orders", "Orders and returns"],
    ["/admin/tickets", "Support"],
    ["/admin/recovery", "Account recovery"],
    ["/admin/reviews", "Reviews"],
    ["/admin/promotions", "Promotions"],
    ["/admin/audit", "History"],
    ["/admin/health", "Service health"],
  ],
} as const;

/** The frame round every seller and staff page. */
export function Desk({ role }: { role: keyof typeof links }) {
  return (
    <div className="desk">
      <nav
        aria-label={role === "seller" ? "Seller workspace" : "Administration"}
      >
        {links[role].map(([to, label]) => (
          <NavLink key={to} to={to}>
            {label}
          </NavLink>
        ))}
      </nav>
      <div className="min-w-0">
        <Outlet />
      </div>
    </div>
  );
}
