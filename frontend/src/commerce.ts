import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";

export type Category = {
  slug: string;
  name: string;
  domain: "pc" | "home";
  fields: Record<string, "text" | "number">;
  optional_fields: Record<string, "text" | "number" | "list">;
  products?: number;
  hidden?: boolean;
};
export type ProductImage = { url: string; alt_text: string };
export type Variant = {
  id: string;
  sku: string;
  name: string;
  options?: Record<string, string>;
};
export type Product = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  domain: "pc" | "home" | null;
  status: string;
  synthetic: boolean;
  manufacturer?: string | null;
  model_name?: string | null;
  images: ProductImage[];
  attributes: Record<string, string>;
  variants: Variant[];
  from_price: string | null;
  /** Storefront answers only. Undefined means the caller did not ask. */
  in_stock?: boolean;
  /** The cheapest offer in stock, on cards that can be added directly. */
  offer?: { id: string; unit_price: string } | null;
  rating?: { average: string; count: number } | null;
};
export type Offer = {
  id: string;
  variant_id: string;
  sku: string;
  product_slug: string;
  category?: string;
  name: string;
  seller: string;
  seller_id: string;
  unit_price: string;
  delivery_days: number;
  available: number;
  active: boolean;
  published: boolean;
  on_hand: number;
  reserved: number;
};
export type PublicOffer = Omit<Offer, "on_hand" | "reserved"> & {
  return_days: number | null;
  warranty: string | null;
  express_fee: string | null;
  express_days: number | null;
};
export type ProductDetail = Product & { offers: PublicOffer[] };
export type PageResult<T> = {
  items: T[];
  total: number;
  page: number;
  size: number;
};
export type Browse = PageResult<Product> & {
  recovery: {
    kind: "spelling" | "partial";
    query: string;
    total: number;
  } | null;
};
type Count = { value: string; count: number };
export type Facets = {
  categories: Count[];
  brands: Count[];
  attributes: Record<string, Count[]>;
  price: { minimum: string | null; maximum: string | null };
  in_stock: number;
};
export type CartLine = {
  id: string;
  name: string;
  product_id: string;
  product_slug: string;
  category: string | null;
  image: string | null;
  sku: string;
  seller: string;
  seller_id: string;
  unit_price: string;
  delivery_days: number;
  quantity: number;
  available: number;
  subtotal: string;
  can_buy: boolean;
};
export type CartGroup = {
  seller_id: string;
  seller: string;
  line_ids: string[];
  subtotal: string;
  delivery: "standard" | "express";
  delivery_charge: string;
  delivery_days: number;
  standard_days: number;
  express: { fee: string; days: number } | null;
  serviceable: boolean | null;
  return_days: number | null;
};
export type Cart = {
  lines: CartLine[];
  groups: CartGroup[];
  saved: CartLine[];
  subtotal: string;
  delivery: "standard" | "express";
  delivery_charge: string;
  discount: string;
  promotion: {
    code: string;
    applied: boolean;
    description: string | null;
    problem: string | null;
  } | null;
  tax: string;
  total: string;
  quote: string;
  checkout_available: boolean;
};
export type ReturnRequest = {
  id: string;
  order_item_id: string;
  kind: "return" | "replacement";
  status: string;
  quantity: number;
  reason: string;
  details: string | null;
  resolution: string | null;
  refund_amount: string;
  refund_reference: string | null;
  created_at: string;
};
export type Order = {
  id: string;
  status: string;
  checkout_id: string;
  seller: string;
  seller_id: string;
  created_at: string;
  delivery_days: number | null;
  delivery_option: string;
  subtotal: string;
  discount: string;
  delivery_charge: string;
  total: string;
  return_days: number | null;
  return_closes_at: string | null;
  shipping_address: Record<string, string>;
  items: {
    id: string;
    listing_id: string | null;
    product_id: string | null;
    product_slug: string | null;
    name: string;
    sku: string;
    quantity: number;
    unit_price: string;
    subtotal: string;
  }[];
  shipments: {
    status: string;
    carrier: string | null;
    tracking_number: string | null;
  }[];
  payments: {
    status: string;
    reference: string;
    provider: string;
    amount: string;
  }[];
  events: { kind: string; actor: string; note: string | null; at: string }[];
  returns: ReturnRequest[];
};
export type SavedList = {
  id: string;
  name: string;
  kind: "list" | "setup";
  created_at: string;
  total: string;
  items: {
    quantity: number;
    saved_at: string;
    available: boolean;
    listed: boolean;
    offer: {
      id: string;
      unit_price: string;
      seller: string;
      delivery_days: number;
      available: number;
    } | null;
    product: Product;
  }[];
};
export type FitReport = {
  status: "compatible" | "incompatible" | "unknown" | "not_checked";
  checked: { id: string; name: string; owned: boolean }[];
  findings: {
    rule: string;
    status: "compatible" | "incompatible" | "unknown";
    explanation: string;
    items: {
      id: string;
      name: string;
      category: string;
      values: Record<string, string | null>;
    }[];
    missing: string[];
  }[];
};

const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const rounded = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});
export const inr = (value: string) => currency.format(Number(value));
/** Shelf prices drop the paise when there are none. Totals keep them. */
export const price = (value: string | number) =>
  Number.isInteger(Number(value))
    ? rounded.format(Number(value))
    : currency.format(Number(value));
export const categoryName = (slug: string) =>
  slug === "ram"
    ? "Memory"
    : slug.charAt(0).toUpperCase() + slug.slice(1).replaceAll("-", " ");
export const day = (value: string) =>
  new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

const units: Record<string, string> = {
  cm: "cm",
  mm: "mm",
  kg: "kg",
  g: "g",
  w: "W",
  gb: "GB",
  ghz: "GHz",
  hz: "Hz",
  in: "in",
};
const names: Record<string, string> = {
  speed_mt_s: "Speed",
  read_mb_s: "Read speed",
  gpu_clearance_mm: "Longest graphics card",
  cooler_clearance_mm: "Tallest cooler",
  diagonal_in: "Screen size",
  refresh_hz: "Refresh rate",
  boost_ghz: "Boost speed",
  capacity_gb: "Capacity",
  max_memory_gb: "Most memory",
};

/** `length_mm` becomes "Length" with its unit kept for the value. */
export function specLabel(key: string) {
  if (names[key]) return names[key];
  const parts = key.split("_");
  if (parts.length > 1 && units[parts.at(-1)!]) parts.pop();
  const text = parts.join(" ").replace("gpu", "GPU").replace("cpu", "CPU");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
/** The same name with its unit, for a box that is filled in: "Boost speed (GHz)". */
export function specFieldLabel(key: string) {
  const unit =
    { speed_mt_s: "MT/s", read_mb_s: "MB/s" }[key] ??
    units[key.split("_").at(-1)!];
  return unit ? `${specLabel(key)} (${unit})` : specLabel(key);
}
export function specValue(key: string, value: string) {
  if (key === "speed_mt_s") return `${value} MT/s`;
  if (key === "read_mb_s") return `${value} MB/s`;
  if (!/^[\d.]+$/.test(value)) return value;
  const unit = units[key.split("_").at(-1)!];
  return unit ? `${value} ${unit}` : value;
}

/* Public catalogue answers are kept for this visit, so going back shows the
   same shelf at once. The page still asks again and replaces what changed. */
const shelf = new Map<string, unknown>();
const shelved = (path: string) =>
  /^\/(catalog|promotions|sellers)\b/.test(path);
function keep(path: string, data: unknown) {
  if (!shelved(path)) return;
  shelf.delete(path);
  shelf.set(path, data);
  if (shelf.size > 80) shelf.delete(shelf.keys().next().value!);
}

export function useRemote<T>(path: string | null, retainDuringReload = false) {
  const [revision, setRevision] = useState(0);
  const request = path ? `${path}|${revision}` : null;
  const [result, setResult] = useState<{
    request: string;
    data?: T;
    error?: string;
  }>();
  useEffect(() => {
    if (!path || !request) return;
    let active = true;
    void api<T>(path)
      .then((data) => {
        keep(path, data);
        if (active) setResult({ request, data });
      })
      .catch((error: unknown) => {
        if (active) setResult({ request, error: errorMessage(error) });
      });
    return () => {
      active = false;
    };
  }, [path, request]);
  if (!path || !request) {
    return {
      data: undefined,
      error: undefined,
      loading: false,
      reload: () => setRevision((value) => value + 1),
    };
  }
  const earlier =
    result?.request === request
      ? undefined
      : (shelf.get(path) as T | undefined);
  return {
    data:
      result?.request === request ||
      (retainDuringReload && result?.request.startsWith(`${path}|`))
        ? result?.data
        : earlier,
    error: result?.request === request ? result.error : undefined,
    loading: result?.request !== request,
    reload: () => setRevision((value) => value + 1),
  };
}

export function usePolled<T>(
  path: string,
  nextDelayMs: (data: T) => number | null,
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState("");
  const delayRef = useRef(nextDelayMs);
  useEffect(() => {
    delayRef.current = nextDelayMs;
  }, [nextDelayMs]);

  useEffect(() => {
    let alive = true;
    let inFlight = false;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    function schedule(delayMs: number | null) {
      clearTimeout(timer);
      if (
        !alive ||
        stopped ||
        delayMs === null ||
        document.visibilityState === "hidden"
      ) {
        return;
      }
      timer = setTimeout(() => void poll(), delayMs);
    }

    async function poll() {
      if (!alive || inFlight || stopped) return;
      inFlight = true;
      let delayMs: number | null = 2000;
      try {
        const result = await api<T>(path);
        if (!alive) return;
        setData(result);
        setError("");
        delayMs = delayRef.current(result);
        if (delayMs === null) {
          stopped = true;
        }
      } catch (failure) {
        if (alive) setError(errorMessage(failure));
      } finally {
        inFlight = false;
        schedule(delayMs);
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === "hidden") {
        clearTimeout(timer);
      } else {
        void poll();
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange);
    void poll();
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [path]);

  return { data, setData, error, setError };
}

/** The small version of a demo picture. Sellers' own pictures stay as they are. */
export const small = (url: string) =>
  url.replace(/^\/demo\/(.+)\.jpg$/, "/demo/small/$1.webp");
