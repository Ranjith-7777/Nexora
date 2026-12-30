import { expect, type Page } from "@playwright/test";

const { NEXORA_E2E_ORIGIN, NEXORA_E2E_PASSWORD } = process.env;
if (!NEXORA_E2E_ORIGIN || !NEXORA_E2E_PASSWORD)
  throw new Error(
    "Run infra/test-marketplace.ps1 to start the disposable browser stack",
  );
export const origin = NEXORA_E2E_ORIGIN;
export const password = NEXORA_E2E_PASSWORD;
/** What the API asks of every change that a browser sends. */
export const headers = { Origin: origin, "X-Nexora-Request": "1" };

export async function signIn(page: Page, who: string) {
  // From a fresh page: signing in returns to a page that asked for it.
  await page.goto("/help");
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill(who.includes("@") ? who : `${who}-e2e@example.com`);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
}

/** A new shopper. Creating an account signs them in and opens the shop. */
export async function register(page: Page, email: string, name: string) {
  await page.goto("/register");
  await page.getByLabel("Display name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: /^Build your PC/ }),
  ).toBeVisible();
}

export const noSidewaysScroll = async (page: Page) =>
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);

export const dayFromNow = (days: number) =>
  new Date(Date.now() + days * 86_400_000).toISOString();

export const testAddress = (recipient: string, line1: string) => ({
  recipient,
  line1,
  city: "Kochi",
  postal_code: "682001",
  country_code: "IN",
});

/** One approved product of the test seller, on sale. The names must be new. */
export async function putOnSale(
  seller: Page,
  admin: Page,
  name: string,
  listing: { price: string; stock: number },
) {
  const made = await seller.request.post("/api/v1/seller/products", {
    headers,
    data: {
      name,
      category: "chairs",
      sku: name.toUpperCase().replaceAll(" ", "-"),
      description: "A documented browser fixture.",
      attributes: {
        colour: "Olive",
        material: "Ash",
        style: "Minimal",
        texture: "Smooth",
        width_cm: "50",
        height_cm: "80",
        depth_cm: "50",
        weight_kg: "8",
        seat_height_cm: "43",
      },
    },
  });
  expect(made.status()).toBe(201);
  const product = await made.json();
  const review = await admin.request.put(
    `/api/v1/admin/catalog/${product.id}/review`,
    { headers, data: { decision: "approved" } },
  );
  expect(review.ok()).toBeTruthy();
  const offer = await seller.request.post("/api/v1/seller/listings", {
    headers,
    data: {
      variant_id: product.variants[0].id,
      unit_price: listing.price,
      stock: listing.stock,
      delivery_days: 3,
    },
  });
  expect(offer.status()).toBe(201);
  return product as { id: string; slug: string };
}
