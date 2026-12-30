import { useEffect, useMemo, useRef } from "react";
import { NavLink, Link } from "react-router-dom";
import {
  categoryName,
  plural,
  specLabel,
  specValue,
  useRemote,
  type Order,
  type Product,
  small,
} from "./commerce";
import { FitBadge } from "./FitCheck";
import { Badge, type BadgeTone } from "./forms";
import { PartArt } from "./parts";

/* "My setups": what the shopper sees of shopping missions. Types follow the
   API; every word a shopper reads for them lives here. */

export type Domain = "pc" | "home";
export type Placement = {
  x_cm?: number | null;
  y_cm?: number | null;
  z_cm?: number;
  rotate?: boolean;
  clearance_width_cm?: number;
  clearance_depth_cm?: number;
  clearance_height_cm?: number;
};
export type Room = {
  width_cm?: number | null;
  depth_cm?: number | null;
  height_cm?: number | null;
};
export type Slot = {
  category: string;
  placement?: Placement;
  must_match?: Record<string, string>;
  prefer?: Record<string, string>;
  product_id?: string | null;
  listing_id?: string | null;
  owned_product_id?: string | null;
};
export type Requirements = {
  configuration_id?: string | null;
  slots: Slot[];
  room?: Room | null;
  reuse_owned?: boolean;
  priority?: string;
  max_vendors?: number;
};
export type MissionHeader = {
  id: string;
  title: string;
  intent: string;
  domain: Domain;
  budget: string;
  state: string;
  revision: number;
  deadline: string;
};
export type Selection = {
  slot: number;
  category: string;
  name?: string;
  product_id?: string;
  listing_id?: string;
  owned_product_id?: string;
  status?: string;
};
export type Finding = {
  rule: string;
  status: string;
  explanation: string;
  attributes?: Record<string, unknown>;
  missing?: string[];
};
export type Version = {
  number: number;
  revision: number;
  generation: string;
  reason: string;
  solver_status: string;
  created_at: string;
  budget: string;
  deadline: string;
  bundle: {
    cost: string;
    delivery_days: number;
    vendor_count: number;
    preference_matches: number;
    selections: Selection[];
    lines: {
      listing_id: string;
      name: string;
      seller: string;
      subtotal: string;
      slug: string;
      quantity: number;
      delivery_days: number;
    }[];
    reused_products: { id: string; name: string }[];
    compatibility: { status: string; findings: Finding[] };
  } | null;
  result: {
    possible_relaxations: string[];
    complete_within_scope: boolean;
    diagnostics: {
      missing_specifications: string[];
      frequent_conflicts: string[];
    };
  };
};
export type Mission = MissionHeader & {
  requirements: Requirements;
  approved_version: number | null;
  missing_requirements: string[];
  reference: {
    colour: string;
    width: number;
    height: number;
    detections: { category: string; confidence: number }[];
  } | null;
  budget_tracking: Record<
    | "authorized"
    | "estimated"
    | "reserved"
    | "confirmed"
    | "remaining"
    | "refunds",
    string
  > & { potential_violation: boolean };
  versions: Version[];
  orders: Order[];
  progress: Selection[];
  events: {
    id: string;
    sequence: number;
    kind: string;
    created_at: string;
    details: Record<string, unknown>;
  }[];
};

const states: Record<string, [string, BadgeTone]> = {
  DRAFT: ["Draft", "neutral"],
  PLANNING: ["Making a plan", "accent"],
  AWAITING_APPROVAL: ["Ready to approve", "accent"],
  APPROVED: ["Approved", "success"],
  PURCHASING: ["Ordered", "accent"],
  PARTIALLY_FULFILLED: ["On its way", "accent"],
  AT_RISK: ["Needs attention", "warning"],
  FULFILLED: ["Complete", "success"],
  FAILED: ["Payment declined", "danger"],
  CANCELLED: ["Closed", "neutral"],
};
export const stateWord = (state: string) => states[state]?.[0] ?? state;
export function StateBadge({ state }: { state: string }) {
  return (
    <Badge tone={states[state]?.[1] ?? "neutral"}>{stateWord(state)}</Badge>
  );
}
/** Where a setup stands on the way from idea to delivered. */
/** The shopper's own note on a version, without the words used when there is none. */
export const note = (reason?: string) =>
  reason && reason !== "Customer requested a plan" ? reason : "";

export const stages = ["Draft", "Plan", "Approved", "Ordered", "Delivered"];
export function stageOf(state: string) {
  return (
    {
      AWAITING_APPROVAL: 1,
      APPROVED: 2,
      FAILED: 2,
      PURCHASING: 3,
      PARTIALLY_FULFILLED: 3,
      AT_RISK: 3,
      FULFILLED: 5,
    }[state] ?? 0
  );
}
export const editable = (state: string) =>
  ["DRAFT", "AWAITING_APPROVAL", "APPROVED", "FAILED"].includes(state);
export const finished = (state: string) =>
  ["FULFILLED", "CANCELLED"].includes(state);

const events: Record<string, string> = {
  MissionCreated: "Setup started",
  RequirementsUpdated: "Details changed",
  ReferenceUpdated: "Photo added",
  ProductLocked: "Item locked",
  StateChanged: "Status changed",
  BundleGenerated: "Plan made",
  BundleApproved: "Plan approved",
  RequirementFulfilled: "Item in place",
  BudgetReserved: "Payment started",
  BudgetConfirmed: "Payment confirmed (simulated)",
  BudgetReleased: "Money set aside returned",
  PurchaseFailed: "Payment declined",
  OrderPlaced: "Order placed",
  OrderShipped: "Order sent",
  OrderDelivered: "Order delivered",
  OrderCancelled: "Order cancelled",
  ShipmentDelayed: "Delivery late",
  MissionAtRisk: "Needs attention",
  MissionCompleted: "Setup complete",
  MissionCancelled: "Setup closed",
  SourcingRequestPublished: "Sellers asked",
};
export const eventWord = (kind: string) =>
  events[kind] ??
  kind.replace(/([a-z])([A-Z])/g, (_, a: string, b: string) => {
    return `${a} ${b.toLowerCase()}`;
  });

export const priorities: Record<string, string> = {
  price: "Lowest price",
  delivery: "Fastest delivery",
  vendors: "Fewest sellers",
  preferences: "Closest to what I like",
  reuse: "Reuse what I own",
  quality: "Best performance",
  harmony: "Items that go together",
};

/** Says how far the search went. Only a finished search is called complete. */
export function searchWord(status: string, complete: boolean) {
  if (status === "OPTIMAL")
    return complete
      ? "Every combination in stock was compared."
      : "Compared a shortlist of what is in stock. A better mix may exist.";
  if (status === "INFEASIBLE") return "No combination met every condition.";
  if (status === "FEASIBLE")
    return "This works, but the search stopped before every combination was compared.";
  return "The search stopped before it found an answer.";
}

export const itemStatus: Record<string, string> = {
  pending: "Not ordered yet",
  unplanned: "Not chosen yet",
  owned: "You own this",
  ordered: "Ordered",
  shipped: "On its way",
  fulfilled: "Delivered",
  cancelled: "Cancelled",
  missing: "No longer in your account",
};

export const moment = (value: string) =>
  new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

/** Pictures for the items of a plan, by product id. */
export function usePictures(ids: (string | null | undefined)[]) {
  const wanted = [...new Set(ids.filter(Boolean) as string[])]
    .sort()
    .slice(0, 60);
  const cards = useRemote<Product[]>(
    wanted.length
      ? `/catalog/cards?${wanted.map((id) => `id=${id}`).join("&")}`
      : null,
    true,
  );
  return useMemo(
    () => new Map(cards.data?.map((item) => [item.id, item])),
    [cards.data],
  );
}

export function Thumb({
  product,
  category,
}: {
  product?: Product;
  category: string;
}) {
  return (
    <span className="tray-thumb">
      {product?.images[0] ? (
        <img src={small(product.images[0].url)} alt="" />
      ) : (
        <PartArt category={category} domain={null} />
      )}
    </span>
  );
}

export const wish = (key: string, value: string) =>
  `${specLabel(key).toLowerCase()} ${specValue(key, value)}`;

export const slotTitle = (slot: { category: string }) =>
  categoryName(slot.category);

const tabs = [
  ["", "Overview"],
  ["/history", "Versions"],
  ["/twin", "Right now"],
  ["/recovery", "Fixes"],
  ["/contracts", "Rules"],
  ["/sourcing", "Ask sellers"],
];

/** Views that belong together. The open one is kept in sight on a phone. */
function Tabs({ label, links }: { label: string; links: string[][] }) {
  const bar = useRef<HTMLElement>(null);
  useEffect(() => {
    const open = bar.current?.querySelector<HTMLElement>("[aria-current]");
    if (open) bar.current!.scrollLeft = open.offsetLeft - 24;
  }, []);
  return (
    <nav ref={bar} className="tabs" aria-label={label}>
      {links.map(([path, name]) => (
        <NavLink key={path} to={path} end>
          {name}
        </NavLink>
      ))}
    </nav>
  );
}

/** The views of one setup. */
export const SetupTabs = ({ id }: { id: string }) => (
  <Tabs
    label="This setup"
    links={tabs.map(([path, name]) => [`/missions/${id}${path}`, name])}
  />
);

export function SetupHead({
  id,
  name,
  title,
  text,
}: {
  id: string;
  name?: string;
  title: string;
  text: string;
}) {
  return (
    <header className="setup-head">
      <p className="crumbs">
        <Link to="/missions">My setups</Link>
        <Link to={`/missions/${id}`}>{name ?? "This setup"}</Link>
      </p>
      <h1 className="nx-page-title">{title}</h1>
      <p className="lead">{text}</p>
      <SetupTabs id={id} />
    </header>
  );
}

const tools = [
  ["/owned", "What I own"],
  ["/builder/room", "My rooms"],
  ["/builder/pc", "My PCs"],
  ["/harmony", "Do these match?"],
  ["/bundles", "Best combination"],
];
export function ToolHead({ title, text }: { title: string; text: string }) {
  return (
    <header className="setup-head">
      <h1 className="nx-page-title">{title}</h1>
      <p className="lead">{text}</p>
      <Tabs label="Planning tools" links={tools} />
    </header>
  );
}

/** What was compared for a plan, worst news first. */
export function Checks({
  findings,
  title = "What was checked",
}: {
  findings: Finding[];
  title?: string;
}) {
  if (!findings.length) return null;
  const rank = ["incompatible", "unknown", "compatible"];
  const list = [...findings].sort(
    (a, b) => rank.indexOf(a.status) - rank.indexOf(b.status),
  );
  const passed = findings.filter((item) => item.status === "compatible").length;
  return (
    <details className="checks">
      <summary>
        {title}: {passed} of {plural(findings.length, "check")} passed
      </summary>
      <ul className="findings">
        {list.map((item, index) => (
          <li key={`${item.rule}-${index}`}>
            <FitBadge
              status={item.status as "compatible" | "incompatible" | "unknown"}
            />
            <p>{item.explanation}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}
