import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "./api";
import { Loading, Pagination } from "./CatalogPages";
import {
  fieldLabel,
  inr,
  useRemote,
  type Category,
  type Product,
} from "./commerce";
import { Feedback, Field } from "./forms";

type Mode = "text" | "image" | "scene";
type Detection = {
  label: string;
  category: string;
  box: number[];
  confidence: number;
  colour_estimate: string;
};
type Result = Product & {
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
type SearchResponse = {
  items: Result[];
  total: number;
  page: number;
  size: number;
  eligible: number;
  notice: string;
};
type ServiceStatus = {
  model: { state: string; model: string };
  embeddings: { modality: string; status: string; count: number }[];
};

export function IntelligencePage() {
  const [mode, setMode] = useState<Mode>("text");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [category, setCategory] = useState("");
  const [objects, setObjects] = useState<Detection[]>([]);
  const [crop, setCrop] = useState("");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResponse>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [criteria, setCriteria] = useState<Record<string, unknown>>({});
  const categories = useRemote<Category[]>("/catalog/categories");
  const status = useRemote<ServiceStatus>("/intelligence/status");
  const fields =
    categories.data?.find((item) => item.slug === category)?.fields ?? {};

  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  async function run(filters: Record<string, unknown>, page = 1) {
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      if (mode === "text") {
        setResult(
          await api<SearchResponse>("/intelligence/text", "POST", {
            ...filters,
            page,
            query,
          }),
        );
      } else if (file) {
        const payload = new FormData();
        payload.append("image", file);
        payload.append(
          "filters",
          JSON.stringify({
            ...filters,
            page,
            query,
            crop: crop.trim() ? crop.split(",").map(Number) : null,
          }),
        );
        setResult(
          await api<SearchResponse>("/intelligence/image", "POST", payload),
        );
      } else {
        setError("Select a reference image first.");
      }
      status.reload();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const attributes = Object.keys(fields).flatMap((key) => {
      const value = String(form.get(`attribute.${key}`) ?? "").trim();
      return value ? [`${key}:${value}`] : [];
    });
    const minimum_dimensions_cm = Object.fromEntries(
      ["width_cm", "height_cm", "depth_cm"].flatMap((key) => {
        const value = String(form.get(key) ?? "");
        return value ? [[key, value]] : [];
      }),
    );
    const filters = {
      category: category || null,
      minimum: form.get("minimum") || null,
      maximum: form.get("maximum") || null,
      attributes,
      minimum_dimensions_cm,
      sort: form.get("sort") || "relevance",
      ...(mode !== "text" && {
        image_weight: Number(form.get("weight") ?? 0.65),
      }),
    };
    setCriteria(filters);
    void run(filters);
  }

  async function analyze() {
    if (!file) return;
    setError("");
    setBusy(true);
    setObjects([]);
    setCrop("");
    setResult(undefined);
    try {
      const body = new FormData();
      body.append("image", file);
      const data = await api<{ objects: Detection[] }>(
        "/intelligence/scene",
        "POST",
        body,
      );
      setObjects(data.objects);
      if (!data.objects.length)
        setError(
          "No supported objects were detected. Select a crop manually or use the whole image.",
        );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="py-10">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-serif text-5xl sm:text-6xl">
            Discover by intent
          </h1>
          <p className="mt-3 text-stone-700">
            Search with a goal, a reference photo, or a room you want to
            furnish.
          </p>
        </div>
        <Link className="secondary" to="/shop">
          Conventional catalogue
        </Link>
      </div>
      <div className="mb-5 flex flex-wrap items-center gap-3 text-sm">
        <span role="status">
          Intelligence:{" "}
          {status.data?.model.state.replaceAll("_", " ") ??
            (status.error ? "unavailable" : "checking")}
        </span>
        <button className="text-link" onClick={status.reload}>
          Refresh status
        </button>
        {status.data?.embeddings
          .filter((item) => item.status === "ready")
          .map((item) => (
            <span key={item.modality}>
              {item.count} {item.modality} embeddings
            </span>
          ))}
      </div>
      <div className="mb-5 flex flex-wrap gap-2" aria-label="Search mode">
        {(["text", "image", "scene"] as Mode[]).map((value) => (
          <button
            key={value}
            className={mode === value ? "action" : "secondary"}
            aria-pressed={mode === value}
            disabled={busy}
            onClick={() => {
              setMode(value);
              setResult(undefined);
              setError("");
            }}
          >
            {value === "text"
              ? "Natural language"
              : value === "image"
                ? "Visual & text"
                : "Scene discovery"}
          </button>
        ))}
      </div>
      <div className="detail-layout">
        <form className="panel" onSubmit={submit}>
          {mode !== "text" && (
            <>
              <label className="field">
                Reference image
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  required
                  onChange={(event) => {
                    const selected = event.target.files?.[0];
                    if (selected && selected.size > 8_000_000) {
                      setError("Choose an image below 8 MB.");
                      setFile(null);
                      return;
                    }
                    setFile(selected ?? null);
                    setObjects([]);
                    setCrop("");
                    setResult(undefined);
                    setError("");
                  }}
                />
              </label>
              {file && preview && (
                <div className="relative w-full overflow-hidden rounded-xl bg-stone-200">
                  <img
                    className="w-full"
                    src={preview}
                    alt="Reference preview"
                  />
                </div>
              )}
              {mode === "scene" && (
                <>
                  <button
                    className="secondary"
                    type="button"
                    disabled={busy || !file}
                    onClick={() => void analyze()}
                  >
                    Analyze scene
                  </button>
                  <div className="grid w-full gap-2">
                    {objects.map((object, index) => (
                      <button
                        key={index}
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setCrop(
                            object.box
                              .map((coordinate) => coordinate.toFixed(3))
                              .join(","),
                          );
                          setCategory(object.category);
                        }}
                      >
                        {object.label} · detector score{" "}
                        {object.confidence.toFixed(2)} ·{" "}
                        {object.colour_estimate}
                      </button>
                    ))}
                    <button
                      className="text-link text-left"
                      type="button"
                      onClick={() => setCrop("")}
                    >
                      Use whole image
                    </button>
                    <label className="field">
                      Crop bounds (0–1, left top right bottom)
                      <input
                        value={crop}
                        placeholder="0,0,1,1"
                        onChange={(event) => {
                          setCrop(event.target.value);
                        }}
                      />
                    </label>
                  </div>
                </>
              )}
              <label className="field">
                Image weight{" "}
                <input
                  name="weight"
                  type="range"
                  min="0"
                  max="1"
                  step=".05"
                  defaultValue=".65"
                />
              </label>
            </>
          )}
          <label className="field">
            {mode === "text" ? "What are you looking for?" : "Text refinement"}
            <textarea
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              required={mode === "text"}
              maxLength={500}
              rows={3}
              placeholder="A comfortable chair for long coding sessions"
            />
          </label>
          <label className="field">
            Category{" "}
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option value="">All categories</option>
              {categories.data?.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          <div className="grid w-full grid-cols-2 gap-2">
            <Field
              label="Min ₹"
              name="minimum"
              type="number"
              min="0"
              step=".01"
            />
            <Field
              label="Max ₹"
              name="maximum"
              type="number"
              min="0"
              step=".01"
            />
          </div>
          <details className="w-full">
            <summary className="cursor-pointer">
              Hard attribute and dimension constraints
            </summary>
            {Object.keys(fields).map((key) => (
              <Field
                key={key}
                label={fieldLabel(key)}
                name={`attribute.${key}`}
              />
            ))}
            {["width_cm", "height_cm", "depth_cm"].map((key) => (
              <Field
                key={key}
                label={`Minimum ${fieldLabel(key)}`}
                name={key}
                type="number"
                min=".01"
                step=".01"
              />
            ))}
          </details>
          <label className="field">
            Sort{" "}
            <select name="sort">
              <option value="relevance">Relevance</option>
              <option value="price_asc">Price ascending</option>
              <option value="price_desc">Price descending</option>
            </select>
          </label>
          <button className="action" disabled={busy}>
            {busy ? "Searching…" : "Find products"}
          </button>
          <p className="text-xs text-stone-600">
            Only available seller offers qualify. Reference uploads are held
            only for the discovery request. Provide actual dimensions and price
            constraints above.
          </p>
        </form>
        <div>
          <Feedback error={error} />
          {busy && <Loading retry={() => undefined} />}
          {result && (
            <>
              <p role="status" className="mb-3">
                {result.total} indexed results · {result.eligible} eligible
                products
              </p>
              <p className="mb-4 text-sm text-stone-600">{result.notice}</p>
              {!result.items.length && (
                <p>No indexed products satisfy these constraints.</p>
              )}
              <div className="grid gap-3">
                {result.items.map((item) => (
                  <article className="panel" key={item.id}>
                    {item.images[0] && (
                      <img
                        className="h-32 w-40 rounded object-cover"
                        src={item.images[0].url}
                        alt={item.images[0].alt_text}
                        referrerPolicy="no-referrer"
                      />
                    )}
                    <Link
                      className="text-link text-lg"
                      to={`/shop/${item.slug}`}
                    >
                      {item.name}
                    </Link>
                    <strong>{item.from_price && inr(item.from_price)}</strong>
                    <p className="text-sm">
                      In stock · {item.evidence.eligible_offers} eligible offers
                      · constraints satisfied
                      {item.evidence.matching_attributes.length > 0 &&
                        ` · ${item.evidence.matching_attributes.join(", ")}`}
                    </p>
                    <p className="text-sm text-stone-600">
                      {item.evidence.semantic_similarity !== null &&
                        `Semantic cosine ${item.evidence.semantic_similarity.toFixed(3)}. `}
                      {item.evidence.visual_similarity !== null &&
                        `Visual cosine ${item.evidence.visual_similarity.toFixed(3)}.`}
                    </p>
                  </article>
                ))}
              </div>
              <Pagination
                {...result}
                change={(page) => void run(criteria, page)}
              />
            </>
          )}
        </div>
      </div>
    </section>
  );
}
