import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "./api";
import {
  plural,
  specLabel,
  useRemote,
  type Category,
  type PageResult,
  type Product,
} from "./commerce";
import { EmptyState, Feedback, Field, useAction } from "./forms";
import { Icon } from "./icons";
import { useMeta } from "./meta";
import { Loading, Pagination, ProductCard } from "./products";

type Box = [left: number, top: number, right: number, bottom: number];
type Detection = {
  label: string;
  category: string;
  box: Box;
  confidence: number;
  colour_estimate: string;
};
type Match = Product & {
  evidence: {
    score: number;
    semantic_similarity: number | null;
    visual_similarity: number | null;
    keyword_overlap: number;
    matching_attributes: string[];
    hard_filters_satisfied: boolean;
    eligible_offers: number;
  };
};
type Answer = PageResult<Match> & { eligible: number; notice: string };
type ServiceStatus = { model: { state: string } };

const whole: Box = [0, 0, 1, 1];
const sides = ["Left edge", "Top edge", "Right edge", "Bottom edge"];

/** The photo with a frame to drag. The sliders below move the same frame. */
function Cropper({
  source,
  box,
  objects,
  change,
  pick,
}: {
  source: string;
  box: Box;
  objects: Detection[];
  change: (box: Box) => void;
  pick: (object: Detection) => void;
}) {
  const stage = useRef<HTMLDivElement>(null);
  const start = useRef<[number, number] | null>(null);
  function at(event: { clientX: number; clientY: number }): [number, number] {
    const edge = stage.current!.getBoundingClientRect();
    const inside = (value: number) => Math.min(1, Math.max(0, value));
    return [
      inside((event.clientX - edge.left) / edge.width),
      inside((event.clientY - edge.top) / edge.height),
    ];
  }
  return (
    <div>
      <div
        className="cropper"
        ref={stage}
        onPointerDown={(event) => {
          if ((event.target as HTMLElement).closest("button")) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = at(event);
        }}
        onPointerMove={(event) => {
          if (!start.current) return;
          const [x, y] = at(event);
          const [a, b] = start.current;
          if (Math.abs(x - a) > 0.04 && Math.abs(y - b) > 0.04)
            change([
              Math.min(x, a),
              Math.min(y, b),
              Math.max(x, a),
              Math.max(y, b),
            ]);
        }}
        onPointerUp={() => (start.current = null)}
        onPointerCancel={() => (start.current = null)}
      >
        <img src={source} alt="Your photo" draggable={false} />
        <span
          className="crop-frame"
          style={{
            left: `${box[0] * 100}%`,
            top: `${box[1] * 100}%`,
            width: `${(box[2] - box[0]) * 100}%`,
            height: `${(box[3] - box[1]) * 100}%`,
          }}
        />
        {objects.map((object, index) => (
          <button
            key={index}
            type="button"
            className="found"
            style={{
              left: `${((object.box[0] + object.box[2]) / 2) * 100}%`,
              top: `${((object.box[1] + object.box[3]) / 2) * 100}%`,
            }}
            aria-pressed={object.box.join() === box.join()}
            onClick={() => pick(object)}
          >
            {object.label}
          </button>
        ))}
      </div>
      <details className="mt-2">
        <summary className="cursor-pointer py-2 text-sm">
          Adjust the area without dragging
        </summary>
        <div className="grid grid-cols-2 gap-3">
          {sides.map((side, index) => (
            <label className="field" key={side}>
              {side}
              <input
                type="range"
                min="0"
                max="100"
                value={Math.round(box[index] * 100)}
                onChange={(event) => {
                  const next = [...box] as Box;
                  const value = Number(event.target.value) / 100;
                  // Opposite edges never cross.
                  next[index] =
                    index < 2
                      ? Math.min(value, box[index + 2] - 0.05)
                      : Math.max(value, box[index - 2] + 0.05);
                  change(next);
                }}
              />
            </label>
          ))}
        </div>
      </details>
    </div>
  );
}

function why({ evidence }: Match) {
  const parts = [];
  if ((evidence.visual_similarity ?? 0) > 0)
    parts.push("looks like your photo");
  if (evidence.matching_attributes.length)
    parts.push(`has ${evidence.matching_attributes.join(", ")}`);
  else if ((evidence.semantic_similarity ?? 0) > 0)
    parts.push("is close to your words");
  const text = parts.join(" and ");
  return text ? `${text.charAt(0).toUpperCase()}${text.slice(1)}` : "";
}

/** What still works when the matching service does not. */
function Plain({
  categories,
  query,
  photo,
}: {
  categories: Category[];
  query: string;
  photo: boolean;
}) {
  const navigate = useNavigate();
  return (
    <div className="outage calm">
      <Icon name="question" size={26} />
      <div className="grid gap-4">
        <div>
          <strong>
            {photo
              ? "Nexora can’t read photos right now"
              : "Matching by meaning is off right now"}
          </strong>
          <p>
            The normal shop search is working.{" "}
            {photo
              ? "Tell us what is in the photo and we will take you there."
              : "It matches the words you type."}
          </p>
        </div>
        <form
          role="search"
          aria-label="Shop search"
          className="promo"
          onSubmit={(event) => {
            event.preventDefault();
            const q = String(new FormData(event.currentTarget).get("q")).trim();
            navigate(`/shop?${new URLSearchParams({ q })}`);
          }}
        >
          <label className="field">
            {photo ? "What is in the photo?" : "Search the shop"}
            <input name="q" key={query} defaultValue={query} required />
          </label>
          <button className="action">Search the shop</button>
        </form>
        {photo && (
          <ul className="chips">
            {categories.map((entry) => (
              <li key={entry.slug}>
                <Link to={`/shop?category=${entry.slug}`}>{entry.name}</Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function IntelligencePage() {
  const [params, setParams] = useSearchParams();
  const photo = params.get("mode") !== "text";
  useMeta({
    title: photo ? "Find it from a photo" : "Describe what you need",
    description:
      "Search Nexora with a photo of a room, a desk or a part, or with a sentence.",
    index: true,
    canonical: "/discover",
  });
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState("");
  const [box, setBox] = useState<Box>(whole);
  const [objects, setObjects] = useState<Detection[]>([]);
  const [looked, setLooked] = useState(false);
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [answer, setAnswer] = useState<Answer>();
  const [filters, setFilters] = useState<object>({});
  const input = useRef<HTMLInputElement>(null);
  const categories = useRemote<Category[]>("/catalog/categories");
  const status = useRemote<ServiceStatus>("/intelligence/status");
  const search = useAction();
  const scan = useAction();
  const [problem, setProblem] = useState("");
  const state = status.data?.model.state;
  const off = Boolean(status.error) || state === "disabled";
  const fields =
    categories.data?.find((entry) => entry.slug === category)?.fields ?? {};

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  function take(next?: File) {
    setProblem("");
    if (!next) return;
    if (!/^image\/(jpeg|png|webp)$/.test(next.type))
      return setProblem("Choose a JPEG, PNG or WebP picture.");
    if (next.size > 8_000_000)
      return setProblem("Choose a picture smaller than 8 MB.");
    setFile(next);
    setBox(whole);
    setObjects([]);
    setLooked(false);
    setAnswer(undefined);
  }

  function find(limits: object, page = 1) {
    void search.run(async () => {
      if (!photo) {
        setAnswer(
          await api<Answer>("/intelligence/text", "POST", {
            ...limits,
            page,
            query,
          }),
        );
        return;
      }
      const payload = new FormData();
      payload.append("image", file!);
      payload.append(
        "filters",
        JSON.stringify({
          ...limits,
          page,
          query,
          crop: box.join() === whole.join() ? null : box,
        }),
      );
      setAnswer(await api<Answer>("/intelligence/image", "POST", payload));
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (photo && !file) return setProblem("Choose a photo first.");
    const form = new FormData(event.currentTarget);
    const given = (key: string) => String(form.get(key) ?? "").trim();
    const limits = {
      category: category || null,
      minimum: given("minimum") || null,
      maximum: given("maximum") || null,
      attributes: Object.keys(fields).flatMap((key) =>
        given(`attribute.${key}`)
          ? [`${key}:${given(`attribute.${key}`)}`]
          : [],
      ),
      minimum_dimensions_cm: Object.fromEntries(
        ["width_cm", "height_cm", "depth_cm"].flatMap((key) =>
          given(key) ? [[key, given(key)]] : [],
        ),
      ),
      sort: given("sort") || "relevance",
      ...(photo && { image_weight: Number(given("weight")) / 100 }),
    };
    setFilters(limits);
    find(limits);
  }

  const lookAround = () =>
    void scan
      .run(async () => {
        const body = new FormData();
        body.append("image", file!);
        const found = await api<{ objects: Detection[] }>(
          "/intelligence/scene",
          "POST",
          body,
        );
        setObjects(found.objects);
      })
      .then(setLooked);

  return (
    <section className="discover">
      <h1 className="nx-page-title">
        {photo ? "Find it from a photo" : "Describe what you need"}
      </h1>
      <div className="segments" role="group" aria-label="How to search">
        {(
          [
            ["image", "With a photo"],
            ["text", "With a sentence"],
          ] as const
        ).map(([mode, label]) => (
          <button
            key={mode}
            type="button"
            aria-pressed={photo === (mode === "image")}
            disabled={search.busy}
            onClick={() => {
              setParams({ mode }, { replace: true, preventScrollReset: true });
              setAnswer(undefined);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {off && !categories.data ? (
        <Loading
          error={categories.error}
          retry={() => {
            status.reload();
            categories.reload();
          }}
        />
      ) : off ? (
        <Plain categories={categories.data ?? []} query={query} photo={photo} />
      ) : (
        <div className="discover-layout">
          <form onSubmit={submit}>
            {photo && (
              <>
                <input
                  ref={input}
                  id="photo"
                  type="file"
                  className="sr-only"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(event) => take(event.target.files?.[0])}
                />
                {file && preview ? (
                  <>
                    <Cropper
                      source={preview}
                      box={box}
                      objects={objects}
                      change={setBox}
                      pick={(object) => {
                        setBox(object.box);
                        setCategory(object.category);
                      }}
                    />
                    <p className="text-sm text-soft">
                      Drag over the thing you want.{" "}
                      <label htmlFor="photo" className="text-link">
                        Use another photo
                      </label>
                    </p>
                    <button
                      type="button"
                      className="secondary"
                      disabled={scan.busy || search.busy}
                      onClick={lookAround}
                    >
                      {scan.busy
                        ? "Looking at the room…"
                        : "Point out what is in the photo"}
                    </button>
                    <Feedback
                      error={scan.error}
                      message={
                        looked && !objects.length
                          ? "Nothing we sell was recognised. Drag a frame yourself, or search with the whole photo."
                          : undefined
                      }
                    />
                  </>
                ) : (
                  <label
                    htmlFor="photo"
                    className="drop"
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      take(event.dataTransfer.files[0]);
                    }}
                  >
                    <Icon name="camera" size={40} />
                    <strong>Choose or drop a photo</strong>
                    <span>JPEG, PNG or WebP, up to 8 MB</span>
                  </label>
                )}
              </>
            )}
            <Feedback error={problem} />
            <label className="field">
              {photo
                ? "Anything different? (optional)"
                : "What are you looking for?"}
              <textarea
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                required={!photo}
                maxLength={500}
                rows={photo ? 2 : 3}
                placeholder={
                  photo
                    ? "The same, but in a lighter wood"
                    : "A comfortable chair for long coding sessions"
                }
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="field">
                Category
                <select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                >
                  <option value="">Any</option>
                  {categories.data?.map((entry) => (
                    <option key={entry.slug} value={entry.slug}>
                      {entry.name}
                    </option>
                  ))}
                </select>
              </label>
              <Field
                label="Most you would pay ₹"
                name="maximum"
                type="number"
                min="0"
              />
            </div>
            <details>
              <summary className="cursor-pointer py-2 font-semibold">
                More limits
              </summary>
              <div className="grid gap-3 pt-2 sm:grid-cols-2">
                <Field
                  label="Least you would pay ₹"
                  name="minimum"
                  type="number"
                  min="0"
                />
                <label className="field">
                  Order
                  <select name="sort">
                    <option value="relevance">Closest first</option>
                    <option value="price_asc">Cheapest first</option>
                    <option value="price_desc">Most expensive first</option>
                  </select>
                </label>
                {["width_cm", "height_cm", "depth_cm"].map((key) => (
                  <Field
                    key={key}
                    label={`Smallest ${specLabel(key).toLowerCase()} in cm`}
                    name={key}
                    type="number"
                    min=".01"
                    step=".01"
                  />
                ))}
                {Object.keys(fields).map((key) => (
                  <Field
                    key={key}
                    label={`${specLabel(key)} must be`}
                    name={`attribute.${key}`}
                  />
                ))}
                {photo && (
                  <label className="field sm:col-span-2">
                    Follow the photo more than the words
                    <input
                      name="weight"
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      defaultValue="65"
                    />
                  </label>
                )}
              </div>
            </details>
            <button className="action w-full" disabled={search.busy}>
              {search.busy ? "Searching…" : "Find products"}
            </button>
            {photo && (
              <p className="text-sm text-soft">
                Your photo is used for this search and is not kept.
              </p>
            )}
          </form>
          <div className="min-w-0" aria-busy={search.busy}>
            {search.error && (
              <>
                <Feedback error={search.error} />
                {categories.data && (
                  <Plain
                    categories={categories.data}
                    query={query}
                    photo={photo}
                  />
                )}
              </>
            )}
            {search.busy && <Loading variant="grid" retry={() => undefined} />}
            {!search.busy && !search.error && !answer && (
              <p className="discover-hint">
                {photo
                  ? "Products that look like your photo appear here. Everything shown is in stock."
                  : "Products that suit your sentence appear here. Everything shown is in stock."}
              </p>
            )}
            {!search.busy && answer && (
              <>
                <p role="status" className="mb-5 text-lg">
                  {plural(answer.total, "match", "matches")}
                </p>
                {answer.items.length ? (
                  <div className="catalog-grid">
                    {answer.items.map((item) => (
                      <ProductCard key={item.id} product={item}>
                        <details className="why">
                          <summary>{why(item) || "Why this one"}</summary>
                          <p className="nx-num">
                            {item.evidence.visual_similarity !== null &&
                              `Photo likeness ${item.evidence.visual_similarity.toFixed(3)}. `}
                            {item.evidence.semantic_similarity !== null &&
                              `Word likeness ${item.evidence.semantic_similarity.toFixed(3)}. `}
                            Combined {item.evidence.score.toFixed(3)}.
                          </p>
                        </details>
                      </ProductCard>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    title="Nothing in stock is close enough"
                    description="Raise the price, choose any category, or drag a larger area."
                  />
                )}
                <Pagination
                  {...answer}
                  change={(page) => find(filters, page)}
                />
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
