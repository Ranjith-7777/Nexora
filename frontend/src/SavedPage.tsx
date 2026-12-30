import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "./api";
import {
  plural,
  price,
  useRemote,
  type Product,
  type SavedList,
  small,
} from "./commerce";
import { ConfirmDialog, EmptyState } from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Sheet } from "./overlay";
import { Loading, ProductCard, RecentRow } from "./products";
import { useShopper, type GuestSetup } from "./shopper";

function GuestSetupCard({ setup }: { setup: GuestSetup }) {
  const { removeGuestSetup } = useShopper();
  const cards = useRemote<Product[]>(
    `/catalog/cards?${setup.items.map((item) => `id=${item.product_id}`).join("&")}`,
  );
  return (
    <article className="setup-card">
      <h3>{setup.name}</h3>
      <div className="setup-photos">
        {cards.data?.slice(0, 5).map((product) => (
          <Link key={product.id} to={`/shop/${product.slug}`}>
            {product.images[0] ? (
              <img src={small(product.images[0].url)} alt={product.name} />
            ) : (
              <span>{product.name}</span>
            )}
          </Link>
        ))}
      </div>
      <p>{plural(setup.items.length, "item")}, kept in this browser</p>
      <button
        type="button"
        className="text-link"
        onClick={() => removeGuestSetup(setup.name)}
      >
        Delete {setup.name}
      </button>
    </article>
  );
}

function GuestSaved() {
  const { saved, setups } = useShopper();
  const ids = [...saved];
  const cards = useRemote<Product[]>(
    ids.length
      ? `/catalog/cards?${ids
          .slice(0, 60)
          .map((id) => `id=${id}`)
          .join("&")}`
      : null,
  );
  return (
    <>
      <p className="note">
        Saved in this browser.{" "}
        <Link className="text-link" to="/login" state={{ from: "/saved" }}>
          Sign in
        </Link>{" "}
        to keep it on every device and make named lists.
      </p>
      {setups.length > 0 && (
        <section>
          <h2>Setups</h2>
          <div className="setup-grid">
            {setups.map((setup) => (
              <GuestSetupCard key={setup.name} setup={setup} />
            ))}
          </div>
        </section>
      )}
      <section>
        <h2>Items</h2>
        {!ids.length ? (
          <EmptyState
            title="Nothing saved yet"
            description="Press the heart on any product to keep it here."
            action={
              <Link className="action" to="/shop">
                Go to the shop
              </Link>
            }
          />
        ) : !cards.data ? (
          <Loading variant="grid" error={cards.error} retry={cards.reload} />
        ) : (
          <div className="catalog-grid">
            {cards.data
              .filter((product) => saved.has(product.id))
              .map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
          </div>
        )}
      </section>
    </>
  );
}

function ListCard({
  list,
  others,
  run,
  busy,
}: {
  list: SavedList;
  others: SavedList[];
  run: (work: () => Promise<unknown>, done?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const { reloadCart, add } = useShopper();
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const ready = list.items.filter((item) => item.offer);
  return (
    <section className={`list-block ${list.kind}`}>
      <header>
        {renaming ? (
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const name = new FormData(event.currentTarget).get("name");
              void run(() => api(`/lists/${list.id}`, "PUT", { name })).then(
                (done) => done && setRenaming(false),
              );
            }}
          >
            <label className="field">
              Name
              <input
                name="name"
                defaultValue={list.name}
                maxLength={80}
                required
                autoFocus
              />
            </label>
            <button className="action" disabled={busy}>
              Save name
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setRenaming(false)}
            >
              Cancel
            </button>
          </form>
        ) : (
          <div>
            <h2>{list.name}</h2>
            <p className="text-soft">
              {plural(list.items.length, "item")}
              {ready.length > 0 && `, ${price(list.total)} in stock today`}
            </p>
          </div>
        )}
        {!renaming && (
          <div className="flex flex-wrap gap-2">
            {ready.length > 0 && (
              <button
                type="button"
                className="action"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    const result = await api<{ skipped: string[] }>(
                      `/lists/${list.id}/cart`,
                      "POST",
                    );
                    reloadCart();
                    return result.skipped.length
                      ? `Added. Not in stock: ${result.skipped.join(", ")}.`
                      : undefined;
                  }, "Added to your cart.")
                }
              >
                Add {ready.length === list.items.length ? "all" : ready.length}{" "}
                to cart
              </button>
            )}
            <button
              type="button"
              className="secondary"
              onClick={() => setRenaming(true)}
            >
              Rename<span className="sr-only"> {list.name}</span>
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => setRemoving(true)}
            >
              Delete<span className="sr-only"> {list.name}</span>
            </button>
          </div>
        )}
      </header>
      {!list.items.length ? (
        <p className="text-soft">
          This list is empty. Open a saved item and move it here.
        </p>
      ) : (
        <div className="catalog-grid">
          {list.items.map((item) => (
            <ProductCard key={item.product.id} product={item.product}>
              <div className="list-tools">
                {item.quantity > 1 && <span>{item.quantity} of these</span>}
                {item.offer ? (
                  <button
                    type="button"
                    className="text-link"
                    onClick={(event) =>
                      void add(
                        item.offer!.id,
                        item.quantity,
                        item.product.name,
                        event.currentTarget
                          .closest("article")
                          ?.querySelector(".product-media"),
                      )
                    }
                  >
                    Add to cart
                  </button>
                ) : (
                  <span className="text-faint">
                    {item.listed ? "Out of stock" : "No longer listed"}
                  </span>
                )}
                {others.length > 0 && (
                  <label>
                    <span className="sr-only">
                      Move {item.product.name} to another list
                    </span>
                    <select
                      value=""
                      disabled={busy}
                      onChange={(event) => {
                        const target = event.target.value;
                        if (!target) return;
                        void run(async () => {
                          await api(`/lists/${target}/items`, "PUT", {
                            product_id: item.product.id,
                            quantity: item.quantity,
                          });
                          await api(
                            `/lists/${list.id}/items/${item.product.id}`,
                            "DELETE",
                          );
                        }, "Moved.");
                      }}
                    >
                      <option value="">Move to…</option>
                      {others.map((other) => (
                        <option key={other.id} value={other.id}>
                          {other.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <button
                  type="button"
                  className="text-link"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () =>
                        api(
                          `/lists/${list.id}/items/${item.product.id}`,
                          "DELETE",
                        ),
                      `${item.product.name} removed from ${list.name}.`,
                    )
                  }
                >
                  Remove
                </button>
              </div>
            </ProductCard>
          ))}
        </div>
      )}
      <ConfirmDialog
        open={removing}
        title={`Delete “${list.name}”?`}
        description="The products stay in the shop. Only this list goes away."
        confirmLabel="Delete list"
        tone="danger"
        busy={busy}
        onCancel={() => setRemoving(false)}
        onConfirm={() =>
          void run(
            () => api(`/lists/${list.id}`, "DELETE"),
            `“${list.name}” deleted.`,
          ).then(() => setRemoving(false))
        }
      />
    </section>
  );
}

function AccountSaved() {
  const { say, saved } = useShopper();
  const lists = useRemote<SavedList[]>("/lists", true);
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  async function run(work: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      const answer = await work();
      const text = typeof answer === "string" ? answer : done;
      if (text) say(text);
      lists.reload();
      return true;
    } catch (failure) {
      say(errorMessage(failure), { tone: "problem" });
      return false;
    } finally {
      setBusy(false);
    }
  }
  if (!lists.data)
    return <Loading variant="grid" error={lists.error} retry={lists.reload} />;
  // An unsaved heart takes the product off the page before the list reloads.
  const shown = lists.data.map((list) => ({
    ...list,
    items: list.items.filter(
      (item) => saved.size === 0 || saved.has(item.product.id),
    ),
  }));
  const plain = shown.filter((list) => list.kind === "list");
  const setups = shown.filter((list) => list.kind === "setup");
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="secondary"
          onClick={() => setCreating(true)}
        >
          Make a list
        </button>
        <Link className="secondary" to="/build">
          Plan a setup
        </Link>
        <Link className="secondary" to="/notifications">
          Price and stock alerts
        </Link>
      </div>
      {!shown.some((list) => list.items.length) && !shown.length && (
        <EmptyState
          title="Nothing saved yet"
          description="Press the heart on any product to keep it here."
          action={
            <Link className="action" to="/shop">
              Go to the shop
            </Link>
          }
        />
      )}
      {[...setups, ...plain].map((list) => (
        <ListCard
          key={list.id}
          list={list}
          others={plain.filter((other) => other.id !== list.id)}
          run={run}
          busy={busy}
        />
      ))}
      <Sheet
        open={creating}
        title="Make a list"
        onClose={() => setCreating(false)}
      >
        <form
          className="grid gap-4"
          onSubmit={(event: FormEvent<HTMLFormElement>) => {
            event.preventDefault();
            const name = new FormData(event.currentTarget).get("name");
            void run(() => api("/lists", "POST", { name }), "List made.").then(
              (done) => done && setCreating(false),
            );
          }}
        >
          <label className="field">
            Name
            <input
              name="name"
              maxLength={80}
              placeholder="Living room"
              required
            />
          </label>
          <p className="flex items-center gap-2 text-soft">
            <Icon name="lock" size={18} /> Only you can see your lists.
          </p>
          <button className="action" disabled={busy}>
            Make list
          </button>
        </form>
      </Sheet>
    </>
  );
}

export function SavedPage() {
  useMeta({ title: "Saved" });
  const { ready, signedIn } = useShopper();
  return (
    <section className="saved-page">
      <h1 className="nx-page-title">Saved</h1>
      {!ready ? (
        <Loading variant="grid" retry={() => undefined} />
      ) : signedIn ? (
        <AccountSaved />
      ) : (
        <GuestSaved />
      )}
      <RecentRow />
    </section>
  );
}
