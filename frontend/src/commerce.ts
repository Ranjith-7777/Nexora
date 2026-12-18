import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";

export type Category = {
  slug: string;
  name: string;
  domain: "pc" | "home";
  fields: Record<string, "text" | "number">;
  optional_fields: Record<string, "text" | "number" | "list">;
};
export type ProductImage = { url: string; alt_text: string };
export type Variant = { id: string; sku: string; name: string };
export type Product = {
  id: string;
  slug: string;
  name: string;
  description: string;
  category: string;
  domain: "pc" | "home" | null;
  status: string;
  synthetic: boolean;
  model_name?: string | null;
  images: ProductImage[];
  attributes: Record<string, string>;
  variants: Variant[];
  from_price: string | null;
};
export type Offer = {
  id: string;
  variant_id: string;
  sku: string;
  product_slug: string;
  category?: string;
  name: string;
  seller: string;
  unit_price: string;
  delivery_days: number;
  available: number;
  active: boolean;
  published: boolean;
  on_hand: number;
  reserved: number;
};
export type ProductDetail = Product & {
  offers: Omit<Offer, "on_hand" | "reserved">[];
};
export type PageResult<T> = {
  items: T[];
  total: number;
  page: number;
  size: number;
};
export type CartLine = {
  id: string;
  name: string;
  product_slug: string;
  seller: string;
  unit_price: string;
  delivery_days: number;
  quantity: number;
  available: number;
  subtotal: string;
  can_buy: boolean;
};
export type Cart = {
  lines: CartLine[];
  subtotal: string;
  delivery_charge: string;
  tax: string;
  total: string;
  quote: string;
  checkout_available: boolean;
};
export type Order = {
  id: string;
  status: string;
  seller: string;
  created_at: string;
  delivery_days: number | null;
  total: string;
  shipping_address: Record<string, string>;
  items: {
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
};

const currency = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
export const inr = (value: string) => currency.format(Number(value));
export const fieldLabel = (key: string) => key.replaceAll("_", " ");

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
  return {
    data:
      result?.request === request ||
      (retainDuringReload && result?.request.startsWith(`${path}|`))
        ? result?.data
        : undefined,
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
