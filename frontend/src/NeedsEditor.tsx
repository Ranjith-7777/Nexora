import { useState } from "react";
import { singular } from "./BuildPage";
import {
  specLabel,
  specValue,
  useRemote,
  type Category,
  type Facets,
  type Product,
} from "./commerce";
import {
  arrange,
  ExactPlace,
  FloorPlan,
  footprint,
  RoomSize,
  type Piece,
} from "./FloorPlan";
import { Icon } from "./icons";
import type { Domain, Placement, Room, Slot } from "./setups";

export type Wish = { key: string; value: string; must: boolean };
export type Need = {
  key: number;
  category: string;
  wishes: Wish[];
  placement: Placement;
  owned_product_id?: string | null;
  product_id?: string | null;
  listing_id?: string | null;
};
export type Mine = {
  id: string;
  name: string;
  category: string;
  product_id: string | null;
  photo_url?: string | null;
  attributes: Record<string, string>;
};

export const wishesOf = (
  must?: Record<string, string>,
  prefer?: Record<string, string>,
): Wish[] => [
  ...Object.entries(must ?? {}).map(([key, value]) => ({
    key,
    value,
    must: true,
  })),
  ...Object.entries(prefer ?? {}).map(([key, value]) => ({
    key,
    value,
    must: false,
  })),
];
const pick = (wishes: Wish[], must: boolean) =>
  Object.fromEntries(
    wishes
      .filter((wish) => wish.must === must && wish.key && wish.value)
      .map((wish) => [wish.key, wish.value]),
  );
export const rulesOf = (wishes: Wish[]) => ({
  must_match: pick(wishes, true),
  prefer: pick(wishes, false),
});

let serial = 0;
export const newNeed = (category: string): Need => ({
  key: ++serial,
  category,
  wishes: [],
  placement: {},
});
export const needsOf = (slots: Slot[]): Need[] =>
  slots.map((slot) => ({
    ...newNeed(slot.category),
    wishes: wishesOf(slot.must_match, slot.prefer),
    placement: slot.placement ?? {},
    owned_product_id: slot.owned_product_id,
    product_id: slot.product_id,
    listing_id: slot.listing_id,
  }));

const pieceOf = (need: Need, mine: Mine[]): Piece => {
  const own = mine.find((item) => item.id === need.owned_product_id);
  return {
    key: String(need.key),
    name: own?.name ?? singular(need.category),
    category: need.category,
    placement: need.placement,
    ...footprint(need.category, own?.attributes),
  };
};
/** Pieces with a place for everything that was not placed by hand. */
const laidOut = (needs: Need[], room: Room, mine: Mine[]) =>
  arrange(
    needs.map((need) => pieceOf(need, mine)),
    room,
  );

/** What the API expects, with every piece standing somewhere. */
export function slotsOf(
  needs: Need[],
  domain: Domain,
  room: Room,
  mine: Mine[],
): Slot[] {
  const pieces = domain === "home" ? laidOut(needs, room, mine) : [];
  return needs.map((need, index) => ({
    category: need.category,
    owned_product_id: need.owned_product_id || null,
    product_id: need.product_id ?? null,
    listing_id: need.listing_id ?? null,
    ...rulesOf(need.wishes),
    ...(domain === "home" ? { placement: pieces[index].placement } : {}),
  }));
}

/** Details an item must have, or would ideally have, from what is on sale. */
export function Wishes({
  category,
  wishes,
  change,
}: {
  category: string;
  wishes: Wish[];
  change: (wishes: Wish[]) => void;
}) {
  const facets = useRemote<Facets>(
    `/catalog/facets?category=${encodeURIComponent(category)}`,
  );
  const known = facets.data?.attributes ?? {};
  const name = singular(category).toLowerCase();
  const set = (index: number, next: Partial<Wish>) =>
    change(
      wishes.map((wish, slot) =>
        slot === index ? { ...wish, ...next } : wish,
      ),
    );
  return (
    <div className="wishes">
      {wishes.map((wish, index) => {
        const values = known[wish.key]?.map((entry) => entry.value) ?? [];
        return (
          <div key={index} className="wish" role="group">
            <select
              aria-label={`Detail ${index + 1} of the ${name}`}
              value={wish.key}
              onChange={(event) =>
                set(index, { key: event.target.value, value: "" })
              }
            >
              <option value="">Choose a detail</option>
              {[
                ...new Set([
                  ...Object.keys(known),
                  ...(wish.key ? [wish.key] : []),
                ]),
              ]
                .filter(
                  (key) =>
                    key === wish.key ||
                    !wishes.some((other) => other.key === key),
                )
                .map((key) => (
                  <option key={key} value={key}>
                    {specLabel(key)}
                  </option>
                ))}
            </select>
            <select
              aria-label={`Value ${index + 1} of the ${name}`}
              value={wish.value}
              required={Boolean(wish.key)}
              disabled={!wish.key}
              onChange={(event) => set(index, { value: event.target.value })}
            >
              <option value="">Any</option>
              {[
                ...new Set([...values, ...(wish.value ? [wish.value] : [])]),
              ].map((value) => (
                <option key={value} value={value}>
                  {specValue(wish.key, value)}
                </option>
              ))}
            </select>
            <select
              aria-label={`How firm is detail ${index + 1} of the ${name}`}
              value={wish.must ? "must" : "like"}
              onChange={(event) =>
                set(index, { must: event.target.value === "must" })
              }
            >
              <option value="must">Must have</option>
              <option value="like">Would like</option>
            </select>
            <button
              type="button"
              className="icon-button small"
              aria-label={`Remove detail ${index + 1} of the ${name}`}
              onClick={() =>
                change(wishes.filter((_, position) => position !== index))
              }
            >
              <Icon name="close" size={16} />
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className="text-link"
        disabled={wishes.length >= 8}
        onClick={() =>
          change([...wishes, { key: "", value: "", must: wishes.length === 0 }])
        }
      >
        {wishes.length ? "Add another detail" : "Say what it should be like"}
        <span className="sr-only"> for the {name}</span>
      </button>
      {facets.error && (
        <p className="text-sm text-soft">
          The list of details could not be loaded.{" "}
          <button type="button" className="text-link" onClick={facets.reload}>
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

const complete = [
  "processors",
  "motherboards",
  "ram",
  "storage",
  "power-supplies",
  "cabinets",
  "cooling-systems",
];

/** The items of a setup: what, what it must be like, and where it stands. */
export function NeedsEditor({
  domain,
  needs,
  change,
  room,
  setRoom,
  savedRoom,
  mine = [],
  seen = [],
  locked,
}: {
  domain: Domain;
  needs: Need[];
  change: (needs: Need[]) => void;
  room: Room;
  setRoom: (room: Room) => void;
  /** The size comes from a saved room unless another one is entered. */
  savedRoom?: Room;
  mine?: Mine[];
  /** Kinds of furniture found in the reference photo. */
  seen?: string[];
  locked?: Map<string, Product>;
}) {
  const categories = useRemote<Category[]>("/catalog/categories");
  const [open, setOpen] = useState<string>();
  const kinds = categories.data?.filter((item) => item.domain === domain) ?? [];
  const size = { ...savedRoom, ...pickSet(room) };
  const pieces = laidOut(needs, size, mine);
  const edit = (key: number, next: Partial<Need>) =>
    change(
      needs.map((need) => (need.key === key ? { ...need, ...next } : need)),
    );
  // Dragging one piece fixes the others where they are drawn.
  const move = (key: string, placement: Placement) =>
    change(
      needs.map((need, index) => ({
        ...need,
        placement:
          String(need.key) === key ? placement : pieces[index].placement,
      })),
    );
  const suggestions = seen.filter(
    (kind) =>
      kinds.some((item) => item.slug === kind) &&
      !needs.some((need) => need.category === kind),
  );
  return (
    <div className="needs">
      <div className="chips" role="group" aria-label="Add an item">
        {kinds.map((kind) => (
          <button
            key={kind.slug}
            type="button"
            disabled={needs.length >= 8}
            onClick={() => {
              const next = newNeed(kind.slug);
              change([...needs, next]);
              setOpen(String(next.key));
            }}
          >
            <Icon name="plus" size={16} />
            {singular(kind.slug)}
          </button>
        ))}
      </div>
      {suggestions.length > 0 && (
        <p className="note">
          Your photo seems to show{" "}
          {suggestions
            .map((kind) => singular(kind).toLowerCase())
            .join(" and ")}
          .{" "}
          <button
            type="button"
            className="text-link"
            onClick={() =>
              change([...needs, ...suggestions.map(newNeed)].slice(0, 8))
            }
          >
            Add {suggestions.length === 1 ? "it" : "them"}
          </button>
        </p>
      )}
      {needs.length >= 8 && (
        <p className="text-sm text-soft">A setup can hold eight items.</p>
      )}
      {!needs.length && domain === "pc" && (
        <button
          type="button"
          className="secondary justify-self-start"
          onClick={() => change(complete.map(newNeed))}
        >
          Add the parts of a complete PC
        </button>
      )}
      {!needs.length && domain === "home" && (
        <p className="text-soft">Press an item above to add it.</p>
      )}
      <ol className="need-list">
        {needs.map((need, index) => {
          const own = mine.filter((item) => item.category === need.category);
          const name = singular(need.category);
          const fixed = need.product_id ? locked?.get(need.product_id) : null;
          return (
            <li key={need.key}>
              <header>
                <strong>{name}</strong>
                <button
                  type="button"
                  className="text-link"
                  onClick={() =>
                    change(needs.filter((item) => item.key !== need.key))
                  }
                >
                  Remove<span className="sr-only"> {name}</span>
                </button>
              </header>
              {(need.product_id || need.listing_id) && (
                <p className="lock-line">
                  <Icon name="lock" size={18} />
                  <span>Locked to {fixed?.name ?? "one product"}</span>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() =>
                      edit(need.key, { product_id: null, listing_id: null })
                    }
                  >
                    Unlock
                  </button>
                </p>
              )}
              {own.length > 0 && (
                <label className="field">
                  <span>
                    Buy one, or use yours?
                    <span className="sr-only"> {name}</span>
                  </span>
                  <select
                    value={need.owned_product_id ?? ""}
                    onChange={(event) =>
                      edit(need.key, {
                        owned_product_id: event.target.value || null,
                        product_id: null,
                        listing_id: null,
                      })
                    }
                  >
                    <option value="">Find one for me</option>
                    {own.map((item) => (
                      <option key={item.id} value={item.id}>
                        Use my {item.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {!need.owned_product_id && !need.product_id && (
                <Wishes
                  category={need.category}
                  wishes={need.wishes}
                  change={(wishes) => edit(need.key, { wishes })}
                />
              )}
              {domain === "home" && (
                <ExactPlace
                  name={name}
                  placement={pieces[index].placement}
                  change={(placement) => move(String(need.key), placement)}
                />
              )}
            </li>
          );
        })}
      </ol>
      {domain === "home" && (
        <>
          <RoomSize room={room} change={setRoom} />
          {savedRoom?.width_cm && (
            <p className="text-sm text-soft">
              Left empty, the size of the saved room is used:{" "}
              {savedRoom.width_cm} by {savedRoom.depth_cm} by{" "}
              {savedRoom.height_cm} cm.
            </p>
          )}
          {needs.length > 0 && (
            <FloorPlan
              room={size}
              pieces={pieces}
              move={move}
              selected={open}
              select={setOpen}
            />
          )}
        </>
      )}
      {categories.error && (
        <p className="text-soft">
          The kinds of items could not be loaded.{" "}
          <button
            type="button"
            className="text-link"
            onClick={categories.reload}
          >
            Try again
          </button>
        </p>
      )}
    </div>
  );
}

/** Only the measurements that were entered. */
export const pickSet = (room: Room): Room =>
  Object.fromEntries(Object.entries(room).filter(([, value]) => value));
