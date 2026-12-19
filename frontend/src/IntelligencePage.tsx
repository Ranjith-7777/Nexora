import { useEffect, useRef, useState, type FormEvent } from "react";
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
import { Badge, EmptyState, Feedback, Field } from "./forms";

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
  const [imageWeight, setImageWeight] = useState(0.65);
  const [category, setCategory] = useState("");
  const [objects, setObjects] = useState<Detection[]>([]);
  const [crop, setCrop] = useState("");
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<SearchResponse>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [criteria, setCriteria] = useState<Record<string, unknown>>({});
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const categories = useRemote<Category[]>("/catalog/categories");
  const status = useRemote<ServiceStatus>("/intelligence/status");
  const fields =
    categories.data?.find((item) => item.slug === category)?.fields ?? {};

  useEffect(() => {
    if (!file) {
      setPreview("");
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  function clearImage() {
    setFile(null);
    setObjects([]);
    setCrop("");
    setResult(undefined);
    setError("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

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
        image_weight: Number(form.get("weight") ?? imageWeight),
      }),
    };
    setCriteria(filters);
    void run(filters);
  }

  async function analyze() {
    if (!file) return;
    setError("");
    setAnalyzing(true);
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
      if (!data.objects.length) {
        setError(
          "No supported objects were detected. Select a crop manually or use the whole image.",
        );
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setAnalyzing(false);
      setBusy(false);
    }
  }

  const modelState =
    status.data?.model.state ?? (status.error ? "unavailable" : "checking");
  const modelTone =
    modelState === "ready"
      ? "success"
      : modelState === "disabled" || modelState === "unavailable"
        ? "warning"
        : "neutral";

  return (
    <section className="py-8 sm:py-10">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="nx-page-title">Discover by intent</h1>
          <p className="mt-2 max-w-2xl text-base text-slate-600">
            Search by functional goal, upload a reference photo, or detect
            individual objects inside a room scene.
          </p>
        </div>
        <Link className="secondary" to="/shop">
          Conventional catalogue
        </Link>
      </div>

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={modelTone}>
            <span role="status">
              Intelligence: {modelState.replaceAll("_", " ")}
            </span>
          </Badge>
          {status.data?.model.model && (
            <span className="text-xs font-medium text-slate-500">
              {status.data.model.model}
            </span>
          )}
          {status.data?.embeddings
            .filter((item) => item.status === "ready")
            .map((item) => (
              <span
                key={item.modality}
                className="nx-num rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700"
              >
                {item.count} {item.modality} embeddings
              </span>
            ))}
        </div>
        <button
          type="button"
          className="text-link text-xs"
          onClick={status.reload}
        >
          Refresh status
        </button>
      </div>

      <div
        className="mb-6 inline-flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-1.5"
        role="group"
        aria-label="Search mode"
      >
        {(["text", "image", "scene"] as Mode[]).map((value) => (
          <button
            key={value}
            type="button"
            className={mode === value ? "action" : "secondary border-0"}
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

      <div className="grid items-start gap-6 lg:grid-cols-[24rem_minmax(0,1fr)]">
        <form className="panel lg:sticky lg:top-20" onSubmit={submit}>
          {mode !== "text" && (
            <div className="w-full space-y-3">
              <label className="field">
                Reference image
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  required={!file}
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
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                  <div className="relative aspect-[4/3] w-full overflow-hidden">
                    <img
                      className="h-full w-full object-cover"
                      src={preview}
                      alt="Reference preview"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2 text-xs">
                    <span className="truncate font-medium text-slate-700">
                      {file.name}
                    </span>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        className="text-link text-xs"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        Replace
                      </button>
                      <button
                        type="button"
                        className="text-xs font-medium text-red-600 hover:underline"
                        onClick={clearImage}
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {mode === "scene" && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <button
                    className="secondary w-full"
                    type="button"
                    disabled={busy || !file}
                    onClick={() => void analyze()}
                  >
                    {analyzing ? "Analyzing scene…" : "Analyze scene"}
                  </button>
                  {objects.length > 0 && (
                    <div className="grid w-full gap-2">
                      <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                        Detected objects
                      </p>
                      {objects.map((object, index) => {
                        const serialized = object.box
                          .map((coordinate) => coordinate.toFixed(3))
                          .join(",");
                        const isSelected = crop === serialized;
                        return (
                          <button
                            key={index}
                            type="button"
                            className={`${isSelected ? "action" : "secondary"} justify-start text-left text-xs`}
                            aria-pressed={isSelected}
                            onClick={() => {
                              setCrop(serialized);
                              setCategory(object.category);
                            }}
                          >
                            {object.label} · detector score{" "}
                            {object.confidence.toFixed(2)} ·{" "}
                            {object.colour_estimate}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      className="text-link text-left text-xs"
                      type="button"
                      onClick={() => setCrop("")}
                    >
                      Use whole image
                    </button>
                  </div>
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
              )}

              <label className="field">
                <span className="flex items-center justify-between">
                  <span>Image weight</span>
                  <span className="nx-num text-xs font-semibold text-indigo-700">
                    {imageWeight.toFixed(2)}
                  </span>
                </span>
                <input
                  name="weight"
                  type="range"
                  min="0"
                  max="1"
                  step=".05"
                  value={imageWeight}
                  onChange={(event) =>
                    setImageWeight(Number(event.target.value))
                  }
                />
              </label>
            </div>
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
            Category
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

          <details className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold text-slate-800">
              Hard attribute and dimension constraints
            </summary>
            <div className="mt-3 grid gap-2.5">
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
            </div>
          </details>

          <label className="field">
            Sort
            <select name="sort">
              <option value="relevance">Relevance</option>
              <option value="price_asc">Price ascending</option>
              <option value="price_desc">Price descending</option>
            </select>
          </label>

          <button className="action w-full" disabled={busy}>
            {busy ? "Searching…" : "Find products"}
          </button>

          <p className="text-xs leading-relaxed text-slate-500">
            Only available seller offers qualify. Reference uploads are held
            only for the discovery request.
          </p>
        </form>

        <div className="min-w-0 space-y-4">
          <Feedback error={error} />
          {busy && <Loading variant="grid" retry={() => undefined} />}
          {!busy && !result && !error && (
            <EmptyState
              title="Ready for multimodal discovery"
              description="Describe what you need in natural language, or upload a photo to retrieve verified, in-stock products with ranking evidence."
            />
          )}
          {result && (
            <>
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
                <p
                  role="status"
                  className="nx-num text-sm font-semibold text-slate-900"
                >
                  {result.total} indexed results · {result.eligible} eligible
                  products
                </p>
                <p className="mt-1 text-sm text-slate-600">{result.notice}</p>
              </div>
              {!result.items.length ? (
                <EmptyState
                  title="No indexed products satisfy these constraints"
                  description="Try relaxing your price ceiling, category, or dimension constraints."
                />
              ) : (
                <div className="grid gap-4">
                  {result.items.map((item) => (
                    <article
                      className="panel flex-col gap-4 sm:flex-row sm:items-start"
                      key={item.id}
                    >
                      <div className="relative aspect-[4/3] w-full shrink-0 overflow-hidden rounded-xl bg-slate-100 sm:w-44">
                        {item.images[0] ? (
                          <img
                            className="h-full w-full object-cover"
                            src={item.images[0].url}
                            alt={item.images[0].alt_text}
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="placeholder h-full">
                            <span
                              aria-hidden="true"
                              className="text-2xl text-slate-400"
                            >
                              {item.domain === "pc" ? "▤" : "◫"}
                            </span>
                            <span>Photo unavailable</span>
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-medium capitalize text-slate-500">
                              {item.category.replaceAll("-", " ")}
                            </p>
                            <Link
                              className="text-lg font-semibold text-slate-900 hover:text-indigo-700 hover:underline"
                              to={`/shop/${item.slug}`}
                            >
                              {item.name}
                            </Link>
                          </div>
                          {item.from_price && (
                            <strong className="nx-num text-base font-bold text-slate-900">
                              {inr(item.from_price)}
                            </strong>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="success">
                            In stock · {item.evidence.eligible_offers} eligible
                            offers
                          </Badge>
                          {item.evidence.hard_filters_satisfied && (
                            <Badge tone="accent">Constraints satisfied</Badge>
                          )}
                          {item.evidence.matching_attributes.map((attr) => (
                            <Badge key={attr} tone="neutral">
                              {attr}
                            </Badge>
                          ))}
                        </div>
                        <p className="nx-num text-xs text-slate-600">
                          {item.evidence.semantic_similarity !== null &&
                            `Semantic cosine ${item.evidence.semantic_similarity.toFixed(3)}. `}
                          {item.evidence.visual_similarity !== null &&
                            `Visual cosine ${item.evidence.visual_similarity.toFixed(3)}. `}
                          {`Fusion score ${item.evidence.score.toFixed(3)}.`}
                        </p>
                      </div>
                    </article>
                  ))}
                </div>
              )}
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
