import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { api, errorMessage } from "./api";
import { useAuth } from "./auth";
import { plural, type Cart, type Product } from "./commerce";

/* What a shopper is carrying: cart, saved products, recently viewed products
   and the comparison tray. Before sign-in it lives in this browser. At sign-in
   it is handed to the account once and the browser copy is removed. */

export type GuestSetup = {
  name: string;
  items: { product_id: string; quantity: number }[];
};
type Guest = {
  cart: Record<string, number>;
  saved: string[];
  viewed: string[];
  setups: GuestSetup[];
};
export type Terms = {
  delivery: "standard" | "express";
  promo: string;
  pin: string;
};
export type Compared = Pick<
  Product,
  "id" | "slug" | "name" | "category" | "images" | "domain"
>;
export type Toast = {
  id: number;
  text: string;
  tone: "done" | "problem";
  action?: { label: string; run?: () => void; to?: string };
};

const KEY = "nexora.guest";
const empty: Guest = { cart: {}, saved: [], viewed: [], setups: [] };

function readGuest(): Guest {
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    return empty;
  }
}
function writeGuest(value: Guest) {
  try {
    if (JSON.stringify(value) === JSON.stringify(empty))
      localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // Private windows can refuse storage. The visit still works in memory.
  }
}

type Shopper = {
  /** False until guest items have been handed to a new session. */
  ready: boolean;
  signedIn: boolean;
  cart?: Cart;
  cartError: string;
  cartCount: number;
  terms: Terms;
  setTerms: (next: Partial<Terms>) => void;
  reloadCart: () => void;
  replaceCart: (cart: Cart) => void;
  add: (
    listing: string,
    quantity: number,
    name: string,
    from?: Element | null,
  ) => Promise<boolean>;
  /** Adds a whole setup once. Adding it again does not double it. */
  addMany: (
    lines: { listing_id: string; quantity: number }[],
    from?: Element | null,
  ) => Promise<boolean>;
  setQuantity: (listing: string, quantity: number) => Promise<void>;
  remove: (listing: string) => Promise<void>;
  saved: Set<string>;
  toggleSaved: (product: { id: string; name: string }) => Promise<void>;
  viewed: string[];
  see: (product: string) => void;
  forgetViewed: () => Promise<void>;
  setups: GuestSetup[];
  saveSetup: (setup: GuestSetup) => Promise<void>;
  removeGuestSetup: (name: string) => void;
  compared: Compared[];
  toggleCompared: (product: Compared) => void;
  clearCompared: () => void;
  unread: number;
  setUnread: (count: number) => void;
  toasts: Toast[];
  say: (
    text: string,
    options?: { tone?: Toast["tone"]; action?: Toast["action"] },
  ) => void;
  dismiss: (id: number) => void;
};

const ShopperContext = createContext<Shopper | null>(null);
export function useShopper() {
  const value = useContext(ShopperContext);
  if (!value) throw new Error("ShopperProvider is required");
  return value;
}

const query = (terms: Terms) => {
  const params = new URLSearchParams({ delivery: terms.delivery });
  if (terms.promo) params.set("promo_code", terms.promo);
  if (terms.pin) params.set("pin", terms.pin);
  return params.toString();
};

/** A small copy of the picture travels to the bag, so the eye follows it. */
function toBag(from?: Element | null) {
  const bag = [...document.querySelectorAll("[data-bag]")].find(
    (node) => node.getBoundingClientRect().width > 0,
  );
  const image = from?.querySelector("img, svg") ?? from;
  if (!image || !bag || matchMedia("(prefers-reduced-motion: reduce)").matches)
    return;
  const start = image.getBoundingClientRect();
  const end = bag.getBoundingClientRect();
  if (!start.width || start.bottom < 0) return;
  const copy = image.cloneNode(true) as HTMLElement;
  copy.setAttribute("class", "bag-flight");
  copy.setAttribute("aria-hidden", "true");
  copy.removeAttribute("id");
  Object.assign(copy.style, {
    left: `${start.left + start.width / 2 - 48}px`,
    top: `${start.top + start.height / 2 - 48}px`,
  });
  document.body.append(copy);
  const dx = end.left + end.width / 2 - (start.left + start.width / 2);
  const dy = end.top + end.height / 2 - (start.top + start.height / 2);
  copy
    .animate(
      [
        { transform: "none", opacity: 1 },
        {
          transform: `translate(${dx * 0.55}px, ${dy * 0.5 - 60}px) scale(.8)`,
          opacity: 1,
          offset: 0.5,
        },
        { transform: `translate(${dx}px, ${dy}px) scale(.18)`, opacity: 0.4 },
      ],
      { duration: 620, easing: "cubic-bezier(.45,.05,.3,1)" },
    )
    .finished.finally(() => copy.remove());
}

export function ShopperProvider({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const account = user?.id ?? null;
  const [guest, setGuest] = useState(readGuest);
  const [settled, setSettled] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{ cart?: Cart; error: string }>({
    error: "",
  });
  const [terms, updateTerms] = useState<Terms>({
    delivery: "standard",
    promo: "",
    pin: "",
  });
  const [accountSaved, setAccountSaved] = useState<string[]>([]);
  const [compared, setCompared] = useState<Compared[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [unread, setUnread] = useState(0);
  const [round, setRound] = useState(0);
  const count = useRef(0);
  const merging = useRef<string | null>(null);
  const signedIn = account !== null;
  const ready = !loading && (!signedIn || settled === account);

  const change = useCallback((edit: (value: Guest) => Guest) => {
    setGuest((old) => {
      const next = edit(old);
      writeGuest(next);
      return next;
    });
  }, []);

  const dismiss = useCallback(
    (id: number) => setToasts((old) => old.filter((item) => item.id !== id)),
    [],
  );
  const say = useCallback<Shopper["say"]>(
    (text, options = {}) => {
      const id = ++count.current;
      setToasts((old) => [
        ...old.slice(-2),
        { id, text, tone: options.tone ?? "done", action: options.action },
      ]);
      setTimeout(() => dismiss(id), options.action ? 7000 : 4500);
    },
    [dismiss],
  );

  // Hand the browser's cart, saved products and setups to the account, once.
  useEffect(() => {
    if (!account || merging.current === account) return;
    merging.current = account;
    const carried = readGuest();
    void (async () => {
      try {
        const lines = Object.entries(carried.cart);
        if (lines.length || carried.saved.length || carried.viewed.length) {
          const result = await api<{
            changes: { result: string }[];
            saved: number;
          }>("/account/merge", "POST", {
            cart: lines
              .slice(0, 60)
              .map(([listing_id, quantity]) => ({ listing_id, quantity })),
            saved: carried.saved.slice(0, 200),
            viewed: carried.viewed.slice(0, 24),
          });
          if (lines.length || result.saved) {
            const missed = result.changes.length;
            say(
              [
                lines.length &&
                  `${plural(lines.length, "item")} from this browser ${lines.length === 1 ? "is" : "are"} in your cart`,
                result.saved &&
                  `${plural(result.saved, "saved product")} moved`,
                missed && `${plural(missed, "item")} changed because stock did`,
              ]
                .filter(Boolean)
                .join(". ") + ".",
            );
          }
        }
        for (const setup of carried.setups)
          await api("/lists", "POST", { ...setup, kind: "setup" }).catch(
            () => undefined,
          );
        change(() => empty);
      } catch (failure) {
        // The browser copy stays, so the next visit can try again.
        say(errorMessage(failure), { tone: "problem" });
      }
      setSettled(account);
      void api<string[]>("/lists/product-ids").then(
        setAccountSaved,
        () => undefined,
      );
      void api<{ unread: number }>("/notifications").then(
        (value) => setUnread(value.unread),
        () => undefined,
      );
    })();
  }, [account, change, say]);

  useEffect(() => {
    if (account) return;
    merging.current = null;
    setAccountSaved([]);
    setUnread(0);
  }, [account]);

  const guestLines = JSON.stringify(guest.cart);
  const termQuery = query(terms);
  useEffect(() => {
    if (!ready) return;
    let active = true;
    const lines = Object.entries(JSON.parse(guestLines) as Guest["cart"]);
    if (!signedIn && !lines.length) {
      setAnswer({ error: "" });
      return;
    }
    const params = new URLSearchParams(termQuery);
    void (
      signedIn
        ? api<Cart>(`/cart?${termQuery}`)
        : api<Cart>("/cart/quote", "POST", {
            items: lines.map(([listing_id, quantity]) => ({
              listing_id,
              quantity,
            })),
            delivery: params.get("delivery"),
            promo_code: params.get("promo_code"),
            pin: params.get("pin"),
          })
    ).then(
      (cart) => active && setAnswer({ cart, error: "" }),
      (failure: unknown) =>
        active &&
        setAnswer((old) => ({ cart: old.cart, error: errorMessage(failure) })),
    );
    return () => {
      active = false;
    };
  }, [ready, signedIn, account, guestLines, termQuery, round]);

  const cart = answer.cart;
  const reloadCart = useCallback(() => setRound((value) => value + 1), []);

  async function setQuantity(listing: string, quantity: number) {
    if (!signedIn) {
      change((old) => ({ ...old, cart: { ...old.cart, [listing]: quantity } }));
      return;
    }
    await api(`/cart/items/${listing}`, "PUT", { quantity });
    reloadCart();
  }

  async function remove(listing: string) {
    const line = cart?.lines.find((entry) => entry.id === listing);
    if (signedIn) {
      await api(`/cart/items/${listing}`, "DELETE");
      reloadCart();
    } else
      change((old) => {
        const rest = { ...old.cart };
        delete rest[listing];
        return { ...old, cart: rest };
      });
    if (line)
      say(`${line.name} removed.`, {
        action: {
          label: "Undo",
          run: () => void setQuantity(listing, line.quantity),
        },
      });
  }

  async function add(
    listing: string,
    quantity: number,
    name: string,
    from?: Element | null,
  ) {
    try {
      if (signedIn) await api(`/cart/items/${listing}`, "POST", { quantity });
      else
        change((old) => ({
          ...old,
          cart: {
            ...old.cart,
            [listing]: Math.min(999, (old.cart[listing] ?? 0) + quantity),
          },
        }));
      toBag(from);
      if (signedIn) reloadCart();
      say(`${name} is in your cart.`, {
        action: { label: "View cart", to: "/cart" },
      });
      return true;
    } catch (failure) {
      say(errorMessage(failure), { tone: "problem" });
      return false;
    }
  }

  async function addMany(
    lines: { listing_id: string; quantity: number }[],
    from?: Element | null,
  ) {
    try {
      let missed = 0;
      if (signedIn) {
        const result = await api<{ changes: unknown[] }>(
          "/account/merge",
          "POST",
          { cart: lines },
        );
        missed = result.changes.length;
        reloadCart();
      } else
        change((old) => {
          const next = { ...old.cart };
          for (const line of lines)
            next[line.listing_id] = Math.max(
              next[line.listing_id] ?? 0,
              line.quantity,
            );
          return { ...old, cart: next };
        });
      toBag(from);
      say(
        missed
          ? `Added to your cart, except ${plural(missed, "item")} whose stock changed.`
          : `${plural(lines.length, "item")} added to your cart.`,
        { action: { label: "View cart", to: "/cart" } },
      );
      return true;
    } catch (failure) {
      say(errorMessage(failure), { tone: "problem" });
      return false;
    }
  }

  const saved = useMemo(
    () => new Set(signedIn ? accountSaved : guest.saved),
    [signedIn, accountSaved, guest.saved],
  );
  async function toggleSaved(product: { id: string; name: string }) {
    const had = saved.has(product.id);
    if (!signedIn)
      change((old) => ({
        ...old,
        saved: had
          ? old.saved.filter((id) => id !== product.id)
          : [product.id, ...old.saved].slice(0, 200),
      }));
    else
      try {
        setAccountSaved(
          await api<string[]>(`/saved/${product.id}`, had ? "DELETE" : "PUT"),
        );
      } catch (failure) {
        say(errorMessage(failure), { tone: "problem" });
        return;
      }
    say(
      had ? `${product.name} is no longer saved.` : `${product.name} saved.`,
      {
        action: had ? undefined : { label: "View saved", to: "/saved" },
      },
    );
  }

  const see = useCallback(
    (product: string) => {
      if (!ready) return;
      if (signedIn)
        void api(`/recent/${product}`, "PUT").catch(() => undefined);
      else
        change((old) =>
          old.viewed[0] === product
            ? old
            : {
                ...old,
                viewed: [
                  product,
                  ...old.viewed.filter((id) => id !== product),
                ].slice(0, 24),
              },
        );
    },
    [ready, signedIn, change],
  );

  function toggleCompared(product: Compared) {
    if (compared.some((entry) => entry.id === product.id))
      setCompared(compared.filter((entry) => entry.id !== product.id));
    else if (compared.length && compared[0].category !== product.category) {
      setCompared([product]);
      say("Comparison started again with this kind of product.");
    } else if (compared.length >= 4)
      say("You can compare up to four products.", { tone: "problem" });
    else setCompared([...compared, product]);
  }

  async function saveSetup(setup: GuestSetup) {
    if (signedIn) await api("/lists", "POST", { ...setup, kind: "setup" });
    else
      change((old) => ({
        ...old,
        setups: [
          setup,
          ...old.setups.filter((entry) => entry.name !== setup.name),
        ].slice(0, 12),
      }));
  }

  return (
    <ShopperContext.Provider
      value={{
        ready,
        signedIn,
        cart,
        cartError: answer.error,
        cartCount: signedIn
          ? (cart?.lines.reduce((sum, line) => sum + line.quantity, 0) ?? 0)
          : Object.values(guest.cart).reduce((sum, value) => sum + value, 0),
        terms,
        setTerms: (next) => updateTerms((old) => ({ ...old, ...next })),
        reloadCart,
        replaceCart: (value) => setAnswer({ cart: value, error: "" }),
        add,
        addMany,
        setQuantity,
        remove,
        saved,
        toggleSaved,
        viewed: guest.viewed,
        see,
        forgetViewed: async () => {
          if (signedIn) await api("/recent", "DELETE");
          else change((old) => ({ ...old, viewed: [] }));
        },
        setups: guest.setups,
        saveSetup,
        removeGuestSetup: (name) =>
          change((old) => ({
            ...old,
            setups: old.setups.filter((entry) => entry.name !== name),
          })),
        compared,
        toggleCompared,
        clearCompared: () => setCompared([]),
        unread,
        setUnread,
        toasts,
        say,
        dismiss,
      }}
    >
      {children}
    </ShopperContext.Provider>
  );
}
