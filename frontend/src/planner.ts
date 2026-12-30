import { useEffect, useRef, useState } from "react";
import { api, errorMessage } from "./api";
import { type Product } from "./commerce";

/* A setup planned against one budget. The server's optimizer picks the
   products. This hook keeps the choices, the last good answer and its history,
   and ignores answers that arrive after a newer question. */

export type Choice = {
  category: string;
  /** "choose": the optimizer picks. "keep": this product is fixed.
      "own": the shopper has one, so it costs nothing here. */
  mode: "choose" | "keep" | "own";
  product?: { id: string; name: string; slug: string };
};
export type PlanLine = {
  listing_id: string;
  product_id: string;
  name: string;
  slug: string;
  seller: string;
  unit_price: string;
  subtotal: string;
  quantity: number;
  delivery_days: number;
  category: string;
};
export type PlanResult = {
  status: "feasible" | "over_budget" | "no_match";
  cost?: string;
  left?: string;
  floor: string | null;
  short_by?: string;
  delivery_days?: number;
  lines: PlanLine[];
  checks?: { compatible: number; unknown: number; incompatible: number };
  out_of_stock: string[];
  conflicts: string[];
};
export type Priority = "price" | "delivery" | "quality";
export type Plan = {
  name: string;
  budget: number;
  priority: Priority;
  items: Choice[];
};
type Version = { plan: Plan; result: PlanResult };

const choose = (...categories: string[]): Choice[] =>
  categories.map((category) => ({ category, mode: "choose" }));
export const computer = [
  "processors",
  "motherboards",
  "ram",
  "storage",
  "power-supplies",
  "cabinets",
  "cooling-systems",
];
export const plans = {
  coding: {
    name: "A quiet coding setup",
    budget: 80000,
    priority: "price",
    items: [
      { category: "monitors", mode: "own" },
      ...choose(...computer, "tables", "chairs"),
    ],
  },
  pc: {
    name: "A PC from scratch",
    budget: 90000,
    priority: "price",
    items: choose(...computer, "graphics-cards", "monitors"),
  },
  room: {
    name: "The desk by the window",
    budget: 80000,
    priority: "price",
    items: [
      { category: "monitors", mode: "own" },
      // The lamp from the home page. Its id is looked up when it is needed.
      {
        category: "lighting",
        mode: "keep",
        product: { id: "", name: "Red pendant lamp", slug: "demo-lighting-02" },
      },
      ...choose("tables", "chairs", "rugs", ...computer),
    ],
  },
  desk: {
    name: "A desk corner",
    budget: 20000,
    priority: "price",
    items: choose("tables", "chairs", "lighting"),
  },
} satisfies Record<string, Plan>;
export type PlanKey = keyof typeof plans;

const KEY = "nexora.plan";
function stored(): Version[] | null {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
}

/** Products known only by their address, such as the lamp above. */
async function named(items: Choice[]) {
  const slugs = items.flatMap(({ mode, product }) =>
    mode === "keep" && product && !product.id ? [product.slug] : [],
  );
  if (!slugs.length) return new Map<string, string>();
  const cards = await api<Product[]>(
    `/catalog/cards?${slugs.map((slug) => `slug=${slug}`).join("&")}`,
  );
  return new Map(cards.map((card) => [card.slug, card.id]));
}

/** Nothing is asked of the server until `ready`. */
export function usePlanner(start: Plan, persist = false, ready = true) {
  const [versions, setVersions] = useState<Version[]>(() => {
    const kept = persist ? stored() : null;
    return kept?.length && kept.at(-1)!.plan.name === start.name ? kept : [];
  });
  const [plan, setPlan] = useState<Plan>(() => versions.at(-1)?.plan ?? start);
  const [state, setState] = useState<{
    busy: boolean;
    error: string;
    problem?: PlanResult;
  }>({ busy: false, error: "" });
  const [round, setRound] = useState(0);
  const question = useRef(0);
  const solved = useRef(
    versions.length ? JSON.stringify(versions.at(-1)!.plan) : "",
  );
  const key = JSON.stringify(plan);

  useEffect(() => {
    if (!ready || key === solved.current) return;
    const mine = ++question.current;
    const asked = JSON.parse(key) as Plan;
    const wanted = asked.items.filter((item) => item.mode !== "own");
    if (!wanted.length || !(asked.budget > 0)) {
      setState({ busy: false, error: "" });
      return;
    }
    setState((old) => ({ ...old, busy: true, error: "" }));
    const timer = setTimeout(() => {
      void (async () => {
        const known = await named(wanted);
        return api<PlanResult>("/bundles/preview", "POST", {
          budget: String(asked.budget),
          priority: asked.priority,
          items: wanted.map(({ category, mode, product }) => ({
            category,
            product_id:
              mode === "keep" && product
                ? product.id || known.get(product.slug) || null
                : null,
          })),
        });
      })().then(
        (result) => {
          if (mine !== question.current) return;
          if (result.status !== "feasible") {
            setState({ busy: false, error: "", problem: result });
            return;
          }
          solved.current = key;
          setState({ busy: false, error: "" });
          setVersions((old) => [...old, { plan: asked, result }].slice(-12));
        },
        (failure: unknown) => {
          if (mine === question.current)
            setState({ busy: false, error: errorMessage(failure) });
        },
      );
    }, 300);
    return () => {
      clearTimeout(timer);
      question.current++;
    };
  }, [key, round, ready]);

  useEffect(() => {
    if (!persist) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(versions));
    } catch {
      // Without storage a reload simply starts from the preset.
    }
  }, [versions, persist]);

  const edit = (category: string, change: Partial<Choice>) =>
    setPlan((old) => ({
      ...old,
      items: old.items.map((item) =>
        item.category === category ? { ...item, ...change } : item,
      ),
    }));
  const current = versions.at(-1);
  const previous = versions.at(-2);
  return {
    plan,
    setPlan,
    edit,
    keep: (category: string, product: Pick<Product, "id" | "name" | "slug">) =>
      edit(category, {
        mode: "keep",
        product: { id: product.id, name: product.name, slug: product.slug },
      }),
    result: current?.result,
    previous: previous?.result,
    versions,
    ...state,
    retry: () => setRound((value) => value + 1),
    canUndo: versions.length > 1 || Boolean(state.problem && current),
    undo: () => {
      question.current++;
      // An impossible request is undone first; then the last answer is.
      const back = state.problem ? versions : versions.slice(0, -1);
      const target = back.at(-1);
      if (!target) return;
      solved.current = JSON.stringify(target.plan);
      setState({ busy: false, error: "" });
      setVersions(back);
      setPlan(target.plan);
    },
    restore: (index: number) => {
      const target = versions[index];
      question.current++;
      solved.current = JSON.stringify(target.plan);
      setState({ busy: false, error: "" });
      setVersions([...versions, target].slice(-12));
      setPlan(target.plan);
    },
    open: (next: Plan) => {
      question.current++;
      solved.current = "";
      setState({ busy: false, error: "" });
      setVersions([]);
      setPlan(next);
    },
  };
}
export type Planner = ReturnType<typeof usePlanner>;

export type Change = {
  category: string;
  before?: PlanLine;
  after?: PlanLine;
};
export function changes(before?: PlanResult, after?: PlanResult): Change[] {
  if (!before || !after) return [];
  const categories = new Set(
    [...before.lines, ...after.lines].map((line) => line.category),
  );
  return [...categories].flatMap((category) => {
    const old = before.lines.find((line) => line.category === category);
    const next = after.lines.find((line) => line.category === category);
    return old?.listing_id === next?.listing_id &&
      old?.unit_price === next?.unit_price
      ? []
      : [{ category, before: old, after: next }];
  });
}
