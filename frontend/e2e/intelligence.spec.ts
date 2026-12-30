import { expect, test } from "@playwright/test";
import path from "node:path";
import { register } from "./shop";

test("discovery exposes honest availability and preserves conventional search", async ({
  page,
}) => {
  await page.goto("/discover?mode=text");
  const status = await page.request.get("/api/v1/intelligence/status");
  const body = await status.json();
  if (body.model.state === "disabled") {
    // An AI outage must say so and hand over to the ordinary search.
    await expect(
      page.getByText("Matching by meaning is off right now"),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Find products" }),
    ).toBeHidden();
    await page.getByRole("button", { name: "With a photo" }).click();
    await expect(
      page.getByText("Nexora can’t read photos right now"),
    ).toBeVisible();
    await page.getByLabel("What is in the photo?").fill("chair");
    await page.getByRole("button", { name: "Search the shop" }).click();
    await expect(page).toHaveURL(/\/shop\?q=chair/);
    await expect(
      page.getByRole("link", { name: /chair/i }).first(),
    ).toBeVisible();
  }
  await page.goto("/shop");
  await expect(
    page.getByRole("heading", { name: "Everything in the shop" }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").getByText("208 products", { exact: true }),
  ).toBeVisible();
});

test("a full outage is not described as a working shop search", async ({
  page,
}) => {
  await page.route("**/api/v1/**", (route) =>
    route.fulfill({
      status: 503,
      json: { error: { code: "http_503", message: "The shop is resting." } },
    }),
  );
  await page.goto("/discover");
  await expect(
    page.getByRole("alert").getByText("The shop is resting."),
  ).toBeVisible();
  await expect(page.getByText("normal shop search is working")).toBeHidden();
  await page.unroute("**/api/v1/**");
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("real text, visual, composed and scene retrieval link to catalogue products", async ({
  page,
}) => {
  test.skip(
    process.env.NEXORA_E2E_INTELLIGENCE !== "1",
    "Run the optional real-model E2E stack",
  );
  test.setTimeout(300_000);
  await expect
    .poll(
      async () => {
        const response = await page.request.get("/api/v1/intelligence/status");
        const status = await response.json();
        const ready = (modality: string) =>
          status.embeddings.find(
            (entry: { modality: string; status: string }) =>
              entry.modality === modality && entry.status === "ready",
          )?.count ?? 0;
        return ready("text") >= 208 && ready("image") >= 210;
      },
      { timeout: 240_000, intervals: [2000] },
    )
    .toBe(true);
  await register(page, "discovery-e2e@example.com", "Discovery Buyer");
  await page.goto("/discover?mode=text");
  await page
    .getByLabel("What are you looking for?")
    .fill("comfortable chair for coding");
  await page.getByRole("combobox", { name: "Category" }).selectOption("chairs");
  await page.getByLabel("Most you would pay ₹").fill("5000");
  await page.getByRole("button", { name: "Find products" }).click();
  const matches = page
    .locator(".discover-layout .catalog-grid")
    .getByRole("link", { name: /chair/i });
  await expect(matches.first()).toBeVisible();
  await matches.first().click();
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await page.goto("/cart");
  await expect(page.getByRole("link", { name: /checkout/i })).toBeVisible();

  await page.goto("/discover");
  await page
    .locator("#photo")
    .setInputFiles(path.resolve("public/marketplace-cover.jpg"));
  await expect(page.getByAltText("Your photo")).toBeVisible();
  await page.getByRole("combobox", { name: "Category" }).selectOption("chairs");
  await page.getByLabel("Most you would pay ₹").fill("5000");
  await page.getByRole("button", { name: "Find products" }).click();
  await expect(matches.first()).toBeVisible();
  await page
    .getByLabel("Anything different? (optional)")
    .fill("a wooden chair");
  await page.getByRole("button", { name: "Find products" }).click();
  await expect(matches.first()).toBeVisible();
  await page
    .getByRole("button", { name: "Point out what is in the photo" })
    .click();
  const found = page.getByRole("button", { name: /^chair/i });
  await expect(found.first()).toBeVisible({ timeout: 120_000 });
  await found.first().click();
  await page.getByRole("button", { name: "Find products" }).click();
  await expect(matches.first()).toBeVisible();
});
