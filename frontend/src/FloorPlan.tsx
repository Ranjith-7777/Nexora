import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { categoryName } from "./commerce";
import type { Placement, Room } from "./setups";

export type Piece = {
  key: string;
  name: string;
  category: string;
  /** Unturned size on the floor, in centimetres. */
  width: number;
  depth: number;
  /** The size is a guess until a product is chosen. */
  rough?: boolean;
  placement: Placement;
  tone?: "good" | "warning" | "bad";
};

/* What a piece usually takes up, until the real one is known. */
const usual: Record<string, [number, number]> = {
  chairs: [55, 55],
  tables: [120, 60],
  beds: [200, 210],
  sofas: [230, 105],
  wardrobes: [160, 60],
  shelves: [85, 55],
  rugs: [200, 290],
  lighting: [45, 55],
  "decorative-accessories": [30, 55],
};
export function footprint(
  category: string,
  attributes?: Record<string, string>,
): Pick<Piece, "width" | "depth" | "rough"> {
  const width = Number(attributes?.width_cm);
  const depth = Number(attributes?.depth_cm);
  if (width > 0 && depth > 0) return { width, depth };
  const [w, d] = usual[category] ?? [60, 60];
  return { width: w, depth: d, rough: true };
}

const turned = (piece: Piece) =>
  piece.placement.rotate
    ? { w: piece.depth, d: piece.width }
    : { w: piece.width, d: piece.depth };
const taken = (piece: Piece) => {
  const { w, d } = turned(piece);
  return {
    x: piece.placement.x_cm ?? 0,
    y: piece.placement.y_cm ?? 0,
    w: w + (piece.placement.clearance_width_cm ?? 0),
    d: d + (piece.placement.clearance_depth_cm ?? 0),
  };
};
const standing = (piece: Piece) =>
  piece.placement.x_cm != null && piece.placement.y_cm != null;
/** A rug may lie under things. Lifted things are left to the full check. */
const shares = (a: Piece, b: Piece) =>
  (a.category === "rugs") !== (b.category === "rugs") ||
  Boolean(a.placement.z_cm) ||
  Boolean(b.placement.z_cm);
function clash(a: Piece, b: Piece) {
  if (shares(a, b)) return false;
  const [p, q] = [taken(a), taken(b)];
  return (
    p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.d && q.y < p.y + p.d
  );
}

/** The first free place along the walls, turned if it only fits that way. */
export function arrange(pieces: Piece[], room: Room) {
  const { width_cm: width, depth_cm: depth } = room;
  if (!width || !depth) return pieces;
  const done: Piece[] = pieces.filter(standing);
  return pieces.map((piece) => {
    if (standing(piece)) return piece;
    for (const rotate of [
      piece.placement.rotate ?? false,
      !piece.placement.rotate,
    ])
      for (let y = 0; y < depth; y += 10)
        for (let x = 0; x < width; x += 10) {
          const next = {
            ...piece,
            placement: { ...piece.placement, x_cm: x, y_cm: y, rotate },
          };
          const box = taken(next);
          if (box.x + box.w > width || box.y + box.d > depth) continue;
          if (done.some((other) => clash(next, other))) continue;
          done.push(next);
          return next;
        }
    return piece;
  });
}

export function FloorPlan({
  room,
  pieces,
  move,
  selected,
  select,
}: {
  room: Room;
  pieces: Piece[];
  move?: (key: string, placement: Placement) => void;
  selected?: string;
  select?: (key: string) => void;
}) {
  const floor = useRef<HTMLDivElement>(null);
  const grip = useRef<{ key: string; dx: number; dy: number } | null>(null);
  const [said, setSaid] = useState("");
  const { width_cm: width, depth_cm: depth } = room;
  if (!width || !depth)
    return (
      <p className="text-soft">
        Enter the width and depth of the room to see its floor plan.
      </p>
    );
  const placed = pieces.filter(standing);
  const waiting = pieces.filter((piece) => !standing(piece));
  function put(piece: Piece, x: number, y: number, rotate?: boolean) {
    if (!move || !width || !depth) return;
    const next = {
      ...piece,
      placement: {
        ...piece.placement,
        rotate: rotate ?? piece.placement.rotate,
      },
    };
    const { w, d } = turned(next);
    const snap = (value: number, limit: number) =>
      Math.max(0, Math.min(Math.round(value / 5) * 5, Math.max(0, limit)));
    const placement = {
      ...next.placement,
      x_cm: snap(x, width - w),
      y_cm: snap(y, depth - d),
    };
    move(piece.key, placement);
    setSaid(
      `${piece.name}: ${placement.x_cm} cm from the left wall, ${placement.y_cm} cm from the back wall.`,
    );
  }
  const spot = (event: PointerEvent) => {
    const box = floor.current!.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * width,
      y: ((event.clientY - box.top) / box.height) * depth,
    };
  };
  function keys(event: KeyboardEvent, piece: Piece) {
    const step = event.shiftKey ? 25 : 5;
    const { x_cm: x, y_cm: y } = piece.placement;
    const way = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    }[event.key];
    if (way) {
      event.preventDefault();
      put(piece, x! + way[0], y! + way[1]);
    } else if (event.key.toLowerCase() === "r" && !event.ctrlKey) {
      event.preventDefault();
      put(piece, x!, y!, !piece.placement.rotate);
    }
  }
  const order = [...placed].sort(
    (a, b) => Number(b.category === "rugs") - Number(a.category === "rugs"),
  );
  const chosen = placed.find((piece) => piece.key === selected);
  const span = `min(100%, ${(32 * width) / depth}rem)`;
  return (
    <div className="floor-plan">
      <p className="floor-size" style={{ width: span }}>
        <span>Back wall, {width} cm</span>
        <span>{depth} cm deep</span>
      </p>
      <div
        ref={floor}
        className="floor"
        role="group"
        aria-label={`Floor plan, ${width} by ${depth} cm`}
        style={{
          aspectRatio: `${width} / ${depth}`,
          width: span,
          backgroundSize: `${10000 / width}% ${10000 / depth}%`,
        }}
      >
        {order.map((piece) => {
          const { w, d } = turned(piece);
          const box = taken(piece);
          const off =
            box.x + box.w > width + 0.01 || box.y + box.d > depth + 0.01;
          const hit = placed.filter(
            (other) => other.key !== piece.key && clash(piece, other),
          );
          const at = {
            left: `${(100 * box.x) / width}%`,
            top: `${(100 * box.y) / depth}%`,
          };
          return (
            <div key={piece.key} style={{ display: "contents" }}>
              {(box.w > w || box.d > d) && (
                <span
                  className="floor-space"
                  aria-hidden="true"
                  style={{
                    ...at,
                    width: `${(100 * box.w) / width}%`,
                    height: `${(100 * box.d) / depth}%`,
                  }}
                />
              )}
              <button
                type="button"
                className="floor-piece"
                data-kind={piece.category}
                data-tone={off || hit.length ? "bad" : piece.tone}
                data-rough={piece.rough || undefined}
                aria-pressed={selected === piece.key}
                aria-label={`${piece.name}, ${w} by ${d} cm, ${box.x} cm from the left, ${box.y} cm from the back${off ? ". Goes past the wall" : ""}${hit.length ? `. Overlaps ${hit.map((other) => other.name).join(", ")}` : ""}`}
                style={{
                  ...at,
                  width: `${(100 * w) / width}%`,
                  height: `${(100 * d) / depth}%`,
                  cursor: move ? "grab" : "pointer",
                  touchAction: move ? "none" : undefined,
                }}
                onClick={() => select?.(piece.key)}
                onKeyDown={(event) => move && keys(event, piece)}
                onPointerDown={(event) => {
                  if (!move || event.button) return;
                  const start = spot(event);
                  grip.current = {
                    key: piece.key,
                    dx: start.x - box.x,
                    dy: start.y - box.y,
                  };
                  event.currentTarget.setPointerCapture(event.pointerId);
                  select?.(piece.key);
                }}
                onPointerMove={(event) => {
                  if (grip.current?.key !== piece.key) return;
                  const now = spot(event);
                  put(piece, now.x - grip.current.dx, now.y - grip.current.dy);
                }}
                onPointerUp={() => (grip.current = null)}
                onPointerCancel={() => (grip.current = null)}
              >
                <span>{piece.name}</span>
                <b aria-hidden="true">{placed.indexOf(piece) + 1}</b>
              </button>
            </div>
          );
        })}
      </div>
      <ol className="floor-key" aria-hidden="true">
        {placed.map((piece) => (
          <li key={piece.key}>{piece.name}</li>
        ))}
      </ol>
      {move && (
        <p className="sr-only" role="status">
          {said}
        </p>
      )}
      {move && placed.length > 0 && (
        <div className="floor-tools">
          {chosen ? (
            <>
              <strong>{chosen.name}</strong>
              <button
                type="button"
                className="secondary"
                onClick={() =>
                  put(
                    chosen,
                    chosen.placement.x_cm!,
                    chosen.placement.y_cm!,
                    !chosen.placement.rotate,
                  )
                }
              >
                Turn it
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  const others = pieces.filter(
                    (piece) => piece.key !== chosen.key,
                  );
                  const spotted = arrange(
                    [
                      ...others,
                      {
                        ...chosen,
                        placement: {
                          ...chosen.placement,
                          x_cm: null,
                          y_cm: null,
                        },
                      },
                    ],
                    room,
                  ).at(-1)!;
                  if (standing(spotted)) move(chosen.key, spotted.placement);
                }}
              >
                Find a free place
              </button>
            </>
          ) : (
            <p className="text-soft">
              Drag a piece, or select it and use the arrow keys. R turns it.
            </p>
          )}
        </div>
      )}
      {waiting.length > 0 && (
        <p className="note">
          {waiting.map((piece) => piece.name).join(", ")}{" "}
          {waiting.length === 1 ? "has" : "have"} no place yet
          {move ? ". There is not enough free floor left." : "."}
        </p>
      )}
      {placed.some((piece) => piece.rough) && (
        <p className="text-sm text-soft">
          Dashed pieces show a usual size for{" "}
          {[
            ...new Set(
              placed
                .filter((piece) => piece.rough)
                .map((piece) => categoryName(piece.category).toLowerCase()),
            ),
          ].join(", ")}
          . The plan uses the real size of each product.
        </p>
      )}
    </div>
  );
}

const measures = [
  ["x_cm", "From the left wall"],
  ["y_cm", "From the back wall"],
  ["z_cm", "Above the floor"],
  ["clearance_width_cm", "Free space beside it"],
  ["clearance_depth_cm", "Free space in front"],
  ["clearance_height_cm", "Free space above"],
] as const;

/** The same placement as numbers, for measuring rather than dragging. */
export function ExactPlace({
  name,
  placement,
  change,
}: {
  name: string;
  placement: Placement;
  change: (placement: Placement) => void;
}) {
  return (
    <details>
      <summary>Exact place and free space</summary>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {measures.map(([key, title]) => (
          <label className="field" key={key}>
            <span>
              {title} (cm)<span className="sr-only"> for {name}</span>
            </span>
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max="100000"
              step="any"
              value={placement[key] ?? ""}
              onChange={(event) => {
                const value = event.target.value;
                const floor = key === "x_cm" || key === "y_cm";
                const next = {
                  ...placement,
                  [key]: value ? Number(value) : floor ? null : 0,
                };
                if (floor && value) {
                  next.x_cm ??= 0;
                  next.y_cm ??= 0;
                }
                if (floor && !value) next.x_cm = next.y_cm = null;
                change(next);
              }}
            />
          </label>
        ))}
      </div>
    </details>
  );
}

export function RoomSize({
  room,
  change,
}: {
  room: Room;
  change: (room: Room) => void;
}) {
  const names = [
    ["width_cm", "Width"],
    ["depth_cm", "Depth"],
    ["height_cm", "Height"],
  ] as const;
  return (
    <fieldset className="w-full">
      <legend className="mb-2 font-semibold">Room size</legend>
      <div className="grid grid-cols-3 gap-3">
        {names.map(([key, title]) => (
          <label className="field" key={key}>
            {title} (cm)
            <input
              type="number"
              inputMode="decimal"
              min="1"
              max="100000"
              step="any"
              value={room[key] ?? ""}
              onChange={(event) =>
                change({
                  ...room,
                  [key]: event.target.value ? Number(event.target.value) : null,
                })
              }
            />
          </label>
        ))}
      </div>
    </fieldset>
  );
}
