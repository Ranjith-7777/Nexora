import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "./api";
import { Loading, Pagination } from "./CatalogPages";
import {
  fieldLabel,
  useRemote,
  type Category,
  type Offer,
  type PageResult,
  type Product,
  type ProductImage,
} from "./commerce";
import { Badge, Feedback, Field } from "./forms";

type SellerData = { products: Product[]; listings: Offer[] };
function values(event: FormEvent<HTMLFormElement>) {
  event.preventDefault();
  return Object.fromEntries(new FormData(event.currentTarget));
}

function ImageFields({ initial = [] }: { initial?: ProductImage[] }) {
  const [rows, setRows] = useState(initial.map((image, id) => ({ id, image })));
  const [next, setNext] = useState(initial.length);
  return (
    <fieldset className="grid w-full gap-2">
      <legend className="mb-2 font-semibold">Product images</legend>
      {rows.map(({ id, image }) => (
        <div
          className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3"
          key={id}
        >
          <Field
            label="HTTPS image URL"
            name={`image.${id}`}
            type="url"
            maxLength={500}
            defaultValue={image.url}
            required
          />
          <Field
            label="Image description"
            name={`alt.${id}`}
            maxLength={160}
            defaultValue={image.alt_text}
            required
          />
          <button
            type="button"
            className="text-link justify-self-start"
            onClick={() => setRows((old) => old.filter((row) => row.id !== id))}
          >
            Remove image
          </button>
        </div>
      ))}
      {rows.length < 6 && (
        <button
          className="secondary justify-self-start"
          type="button"
          onClick={() => {
            setRows((old) => [
              ...old,
              { id: next, image: { url: "", alt_text: "" } },
            ]);
            setNext(next + 1);
          }}
        >
          Add image
        </button>
      )}
    </fieldset>
  );
}

function images(fields: Record<string, FormDataEntryValue>) {
  return Object.keys(fields)
    .filter((key) => key.startsWith("image."))
    .map((key) => ({
      url: String(fields[key]),
      alt_text: String(fields[`alt.${key.slice(6)}`]),
    }));
}

function ListingEditor({
  listing,
  inventoryOnly,
  save,
}: {
  listing: Offer;
  inventoryOnly: boolean;
  save: (
    path: string,
    body: object,
    message: string,
    method?: string,
  ) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>, stock: boolean) {
    const fields = values(event);
    setBusy(true);
    setError("");
    try {
      const path = `/seller/listings/${listing.id}`;
      if (stock)
        await save(
          `${path}/inventory`,
          { stock: Number(fields.stock) },
          "Inventory updated.",
          "PUT",
        );
      else
        await save(
          path,
          {
            unit_price: fields.unit_price,
            delivery_days: Number(fields.delivery_days),
            active: fields.active === "active",
          },
          "Listing updated.",
          "PUT",
        );
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="panel">
      <div>
        <h3 className="font-semibold">{listing.name}</h3>
        <p className="mt-1 text-sm text-slate-600">
          {listing.sku} ·{" "}
          {listing.published && listing.active
            ? "Published"
            : listing.active
              ? "Awaiting catalogue approval"
              : "Inactive"}
        </p>
      </div>
      <Feedback error={error} />
      {!inventoryOnly && (
        <form
          className="grid w-full items-end gap-3 sm:grid-cols-4"
          onSubmit={(event) => void submit(event, false)}
        >
          <Field
            label="Price ₹"
            name="unit_price"
            type="number"
            step="0.01"
            min="0"
            defaultValue={listing.unit_price}
            required
          />
          <Field
            label="Delivery days"
            name="delivery_days"
            type="number"
            min="1"
            max="60"
            defaultValue={listing.delivery_days}
            required
          />
          <label className="field">
            Listing status
            <select
              name="active"
              defaultValue={listing.active ? "active" : "inactive"}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
          <button className="action" disabled={busy}>
            Save listing
          </button>
        </form>
      )}
      <form
        className="flex flex-wrap items-end gap-3"
        onSubmit={(event) => void submit(event, true)}
      >
        <Field
          label="On-hand stock"
          name="stock"
          className="max-w-36"
          type="number"
          min={listing.reserved}
          max="1000000"
          defaultValue={listing.on_hand}
          required
        />
        <button className="secondary" disabled={busy}>
          Adjust stock
        </button>
        <p className="w-full text-sm text-slate-700">
          {listing.available} available · {listing.reserved} reserved
        </p>
      </form>
    </article>
  );
}

export function SellerMarket({
  inventoryOnly = false,
}: {
  inventoryOnly?: boolean;
}) {
  const catalogue = useRemote<SellerData>("/seller/catalog");
  const categories = useRemote<Category[]>("/catalog/categories");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const visible = useRemote<PageResult<Product>>(
    `/catalog/products?size=12&q=${encodeURIComponent(search)}`,
  );
  async function save(
    path: string,
    body: object,
    confirmation: string,
    method = "POST",
  ) {
    await api(path, method, body);
    setMessage(confirmation);
    catalogue.reload();
    visible.reload();
  }
  async function run(callback: () => Promise<void>) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await callback();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  const categorySpec = categories.data?.find((item) => item.slug === category);
  const variants = new Map(
    [
      ...(catalogue.data?.products ?? []),
      ...(visible.data?.items ?? []),
    ].flatMap((product) =>
      product.variants.map(
        (variant) => [variant.id, `${product.name} · ${variant.sku}`] as const,
      ),
    ),
  );

  return (
    <section className="space-y-6 py-8 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="nx-page-title">
            {inventoryOnly ? "Inventory" : "Seller marketplace"}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Manage canonical product submissions, active offers, stock levels,
            and buyer requests.
          </p>
        </div>
      </div>
      <nav
        className="flex flex-wrap gap-2 border-b border-slate-200 pb-4"
        aria-label="Seller marketplace"
      >
        <Link
          className={!inventoryOnly ? "action" : "secondary"}
          to="/seller/marketplace"
        >
          Products and listings
        </Link>
        <Link
          className={inventoryOnly ? "action" : "secondary"}
          to="/seller/inventory"
        >
          Inventory
        </Link>
        <Link className="secondary" to="/seller/orders">
          Seller orders
        </Link>
        <Link className="secondary" to="/seller/sourcing">
          Buyer requests
        </Link>
      </nav>
      <Feedback error={error} message={message} />
      {!catalogue.data ? (
        <Loading error={catalogue.error} retry={catalogue.reload} />
      ) : (
        <>
          {!inventoryOnly && (
            <>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="panel p-4">
                  <span className="text-xs font-medium text-slate-500">
                    Submitted products
                  </span>
                  <strong className="nx-num text-2xl font-bold text-slate-900">
                    {catalogue.data.products.length}
                  </strong>
                </div>
                <div className="panel p-4">
                  <span className="text-xs font-medium text-slate-500">
                    Published listings
                  </span>
                  <strong className="nx-num text-2xl font-bold text-slate-900">
                    {
                      catalogue.data.listings.filter(
                        (item) => item.active && item.published,
                      ).length
                    }
                  </strong>
                </div>
              </div>
              <div className="detail-layout">
                <form
                  className="panel"
                  onSubmit={(event) => {
                    const data = values(event);
                    const attributes = Object.fromEntries(
                      Object.entries(data)
                        .filter(
                          ([key, value]) =>
                            key.startsWith("spec.") && String(value).trim(),
                        )
                        .map(([key, value]) => [key.slice(5), String(value)]),
                    );
                    void run(() =>
                      save(
                        "/seller/products",
                        {
                          name: data.name,
                          sku: data.sku,
                          description: data.description,
                          manufacturer: data.manufacturer || null,
                          model_name: data.model_name || null,
                          category,
                          attributes,
                          images: images(data),
                        },
                        "Product submitted for review.",
                      ),
                    );
                  }}
                >
                  <h2 className="text-2xl font-bold text-slate-900">
                    Submit a product
                  </h2>
                  <Field
                    label="Product name"
                    name="name"
                    required
                    minLength={2}
                    maxLength={160}
                  />
                  <Field
                    label="Canonical SKU"
                    name="sku"
                    required
                    pattern="[A-Z0-9][A-Z0-9_\-]{2,79}"
                    placeholder="NX-DESK-100"
                  />
                  <label className="field">
                    Description
                    <textarea
                      name="description"
                      required
                      minLength={5}
                      maxLength={4000}
                      rows={3}
                    />
                  </label>
                  <Field
                    label="Manufacturer (optional)"
                    name="manufacturer"
                    maxLength={120}
                  />
                  <Field
                    label="Model (optional)"
                    name="model_name"
                    maxLength={120}
                  />
                  <label className="field">
                    Category
                    <select
                      value={category}
                      onChange={(event) => setCategory(event.target.value)}
                      required
                    >
                      <option value="">Choose a category</option>
                      {categories.data?.map((item) => (
                        <option key={item.slug} value={item.slug}>
                          {item.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  {categories.error && (
                    <Loading
                      error={categories.error}
                      retry={categories.reload}
                    />
                  )}
                  {categorySpec && (
                    <fieldset
                      key={category}
                      className="grid w-full grid-cols-2 gap-2"
                    >
                      <legend className="mb-2 font-semibold">
                        Specifications
                      </legend>
                      {Object.entries({
                        ...categorySpec.fields,
                        ...categorySpec.optional_fields,
                      }).map(([key, kind]) => (
                        <Field
                          key={key}
                          label={
                            fieldLabel(key) +
                            (key in categorySpec.fields ? "" : " (optional)")
                          }
                          name={`spec.${key}`}
                          type={kind === "number" ? "number" : "text"}
                          min={kind === "number" ? "0.001" : undefined}
                          step={kind === "number" ? "0.001" : undefined}
                          maxLength={kind === "list" ? 500 : 100}
                          required={key in categorySpec.fields}
                        />
                      ))}
                    </fieldset>
                  )}
                  <ImageFields />
                  <button className="action" disabled={busy || !category}>
                    Submit product
                  </button>
                </form>
                <form
                  className="panel"
                  onSubmit={(event) => {
                    const data = values(event);
                    void run(() =>
                      save(
                        "/seller/listings",
                        {
                          variant_id: data.variant_id,
                          unit_price: data.unit_price,
                          delivery_days: Number(data.delivery_days),
                          stock: Number(data.stock),
                        },
                        "Listing created.",
                      ),
                    );
                  }}
                >
                  <h2 className="text-2xl font-bold text-slate-900">
                    Add a seller listing
                  </h2>
                  <Field
                    label="Find a canonical product"
                    type="search"
                    maxLength={120}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                  {visible.error && (
                    <Loading error={visible.error} retry={visible.reload} />
                  )}
                  <label className="field">
                    Product variant
                    <select name="variant_id" required defaultValue="">
                      <option value="">Choose a variant</option>
                      {[...variants].map(([id, label]) => (
                        <option key={id} value={id}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Field
                    label="Price ₹"
                    name="unit_price"
                    type="number"
                    min="0"
                    step="0.01"
                    required
                  />
                  <Field
                    label="Delivery days"
                    name="delivery_days"
                    type="number"
                    min="1"
                    max="60"
                    required
                  />
                  <Field
                    label="Initial stock"
                    name="stock"
                    type="number"
                    min="0"
                    max="1000000"
                    required
                  />
                  <button className="action" disabled={busy || !variants.size}>
                    Create listing
                  </button>
                </form>
              </div>
              <section>
                <h2 className="mb-3 text-2xl font-bold text-slate-900">
                  Your canonical submissions
                </h2>
                {!catalogue.data.products.length && (
                  <p>No submitted products yet.</p>
                )}
                <div className="grid gap-3">
                  {catalogue.data.products.map((product) => (
                    <article className="panel" key={product.id}>
                      <h3 className="font-semibold">{product.name}</h3>
                      <p className="capitalize">{product.status}</p>
                      <form
                        className="grid w-full gap-3"
                        onSubmit={(event) => {
                          const data = values(event);
                          void run(() =>
                            save(
                              `/seller/products/${product.id}/description`,
                              { description: data.description },
                              "Description submitted for review.",
                              "PUT",
                            ),
                          );
                        }}
                      >
                        <label className="field">
                          Product description
                          <textarea
                            name="description"
                            defaultValue={product.description}
                            minLength={5}
                            maxLength={4000}
                            required
                          />
                        </label>
                        <button
                          className="secondary justify-self-start"
                          disabled={busy}
                        >
                          Update description
                        </button>
                      </form>
                      <form
                        className="grid w-full gap-3"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const body = new FormData(event.currentTarget);
                          void run(() =>
                            save(
                              `/seller/products/${product.id}/upload-image`,
                              body,
                              "Photo submitted for review.",
                            ),
                          );
                        }}
                      >
                        <label className="field">
                          Upload reviewed photo
                          <input
                            type="file"
                            name="image"
                            accept="image/jpeg,image/png,image/webp"
                            required
                          />
                        </label>
                        <Field
                          label="Photo description"
                          name="alt_text"
                          minLength={2}
                          maxLength={160}
                          required
                        />
                        <button
                          className="secondary justify-self-start"
                          disabled={busy}
                        >
                          Upload photo
                        </button>
                      </form>
                      {product.images
                        .filter((image) =>
                          image.url.startsWith("/api/v1/catalog/images/"),
                        )
                        .map((image) => (
                          <div
                            key={image.url}
                            className="flex gap-3 items-center"
                          >
                            <span>{image.alt_text}</span>
                            <button
                              className="text-link"
                              disabled={busy}
                              onClick={() =>
                                void run(async () => {
                                  await api(
                                    `/seller/products/${product.id}/images/${image.url.split("/").pop()}`,
                                    "DELETE",
                                  );
                                  catalogue.reload();
                                })
                              }
                            >
                              Remove uploaded photo
                            </button>
                          </div>
                        ))}
                      {product.status === "approved" && (
                        <Link
                          className="text-link"
                          to={`/shop/${product.slug}`}
                        >
                          View product
                        </Link>
                      )}
                      <button
                        className="secondary"
                        onClick={() =>
                          setEditing(editing === product.id ? null : product.id)
                        }
                      >
                        {editing === product.id
                          ? "Close image editor"
                          : "Manage images"}
                      </button>
                      {editing === product.id && (
                        <form
                          className="w-full"
                          onSubmit={(event) => {
                            const data = values(event);
                            void run(async () => {
                              await save(
                                `/seller/products/${product.id}/images`,
                                { images: images(data) },
                                "Images submitted for review.",
                                "PUT",
                              );
                              setEditing(null);
                            });
                          }}
                        >
                          <p className="mb-3 text-sm">
                            Image changes return an approved product to
                            catalogue review.
                          </p>
                          <ImageFields
                            initial={product.images.filter((image) =>
                              image.url.startsWith("https://"),
                            )}
                          />
                          <button className="action mt-3" disabled={busy}>
                            Save images
                          </button>
                        </form>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </>
          )}
          <section>
            <h2 className="mb-3 text-2xl font-bold text-slate-900">
              {inventoryOnly ? "On-hand and reserved stock" : "Your listings"}
            </h2>
            {catalogue.data.listings.length ? (
              <div className="grid gap-3">
                {catalogue.data.listings.map((listing) => (
                  <ListingEditor
                    key={listing.id}
                    listing={listing}
                    inventoryOnly={inventoryOnly}
                    save={save}
                  />
                ))}
              </div>
            ) : (
              <p>No listings yet.</p>
            )}
          </section>
        </>
      )}
    </section>
  );
}

export function AdminCatalogue() {
  const [status, setStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [indexMessage, setIndexMessage] = useState("");
  const overview = useRemote<{
    products: number;
    pending: number;
    approved_sellers: number;
    active_listings: number;
    orders: number;
  }>("/admin/marketplace");
  const catalogue = useRemote<PageResult<Product>>(
    `/admin/catalog?status=${status}&page=${page}`,
  );
  async function review(id: string, decision: string) {
    setBusy(true);
    setError("");
    try {
      await api(`/admin/catalog/${id}/review`, "PUT", { decision });
      catalogue.reload();
      overview.reload();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-6 py-8 sm:py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="nx-page-title">Marketplace administration</h1>
        <Link className="secondary" to="/admin/seller-applications">
          Review seller applications
        </Link>
      </div>
      <div className="panel">
        <h2 className="text-xl font-bold text-slate-900">Intelligence index</h2>
        <button
          className="secondary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setIndexMessage("");
            setError("");
            try {
              await api("/admin/intelligence/reindex", "POST");
              setIndexMessage("Catalogue index scan requested.");
            } catch (failure) {
              setError(errorMessage(failure));
            } finally {
              setBusy(false);
            }
          }}
        >
          Request index scan
        </button>
        <Feedback error="" message={indexMessage} />
        <Link className="text-link" to="/discover">
          View discovery status
        </Link>
      </div>
      {overview.data ? (
        <dl className="platform-metrics">
          {Object.entries(overview.data).map(([key, value]) => (
            <div key={key}>
              <dt className="capitalize">{fieldLabel(key)}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <Loading error={overview.error} retry={overview.reload} />
      )}
      <h2 className="text-2xl font-bold text-slate-900">Catalogue review</h2>
      <label className="field max-w-xs">
        Review status
        <select
          value={status}
          onChange={(event) => {
            setStatus(event.target.value);
            setPage(1);
          }}
        >
          <option value="pending">Pending</option>
          <option value="approved">Approved</option>
          <option value="rejected">Rejected</option>
          <option value="archived">Archived</option>
        </select>
      </label>
      <Feedback error={error} />
      {catalogue.data ? (
        <>
          {!catalogue.data.items.length && (
            <p>No products in this review state.</p>
          )}
          <div className="grid gap-4">
            {catalogue.data.items.map((product) => (
              <article className="panel" key={product.id}>
                <div className="flex w-full flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xl font-bold text-slate-900">
                    {product.name}
                  </h3>
                  <Badge
                    tone={
                      product.status === "approved"
                        ? "success"
                        : product.status === "rejected"
                          ? "danger"
                          : product.status === "archived"
                            ? "neutral"
                            : "warning"
                    }
                  >
                    <span className="capitalize">{product.status}</span>
                  </Badge>
                </div>
                <p>{product.description}</p>
                <p className="text-sm">
                  {product.variants.map((variant) => variant.sku).join(", ")}
                </p>
                <dl className="spec-list w-full">
                  {Object.entries(product.attributes).map(([key, value]) => (
                    <div key={key}>
                      <dt>{fieldLabel(key)}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                {product.images.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {product.images.map((image, index) => (
                      <img
                        className="h-24 w-24 rounded object-cover"
                        key={index}
                        src={image.url}
                        alt={image.alt_text}
                        referrerPolicy="no-referrer"
                      />
                    ))}
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  {product.status !== "approved" && (
                    <button
                      className="action"
                      disabled={busy}
                      onClick={() => void review(product.id, "approved")}
                    >
                      Approve product
                    </button>
                  )}
                  {product.status === "pending" && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => void review(product.id, "rejected")}
                    >
                      Reject product
                    </button>
                  )}
                  {product.status === "approved" && (
                    <button
                      className="secondary"
                      disabled={busy}
                      onClick={() => void review(product.id, "archived")}
                    >
                      Archive product
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
          <Pagination {...catalogue.data} change={setPage} />
        </>
      ) : (
        <Loading error={catalogue.error} retry={catalogue.reload} />
      )}
    </section>
  );
}
