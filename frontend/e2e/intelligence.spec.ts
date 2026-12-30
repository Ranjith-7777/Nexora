import { expect, test } from "@playwright/test";
import path from "node:path";

test("discovery exposes honest availability and preserves conventional search", async ({
  page,
}) => {
  await page.goto("/discover");
  const status = await page.request.get("/api/v1/intelligence/status");
  const body = await status.json();
  await expect(page.getByText("Intelligence:", { exact: false })).toBeVisible();
  if (body.model.state === "disabled") {
    await page.getByLabel("What are you looking for?").fill("A coding chair");
    await page.getByRole("button", { name: "Find products" }).click();
    await expect(page.getByRole("alert")).toContainText(
      "Intelligence is unavailable",
    );
  }
  await page.getByRole("link", { name: "Conventional catalogue" }).click();
  await expect(
    page.getByRole("heading", { name: "Marketplace", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("status").getByText("208 products", { exact: true }),
  ).toBeVisible();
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
  await page.goto("/register");
  await page.getByLabel("Display name").fill("Discovery Buyer");
  await page
    .getByLabel("Email", { exact: true })
    .fill("discovery-e2e@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.NEXORA_E2E_PASSWORD!);
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByText("Account created. Sign in to continue."),
  ).toBeVisible();
  await page
    .getByLabel("Email", { exact: true })
    .fill("discovery-e2e@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.NEXORA_E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
  await page.goto("/discover");
  await page
    .getByLabel("What are you looking for?")
    .fill("comfortable chair for coding");
  await page.getByRole("combobox", { name: "Category" }).selectOption("chairs");
  await page.getByLabel("Max ₹").fill("5000");
  await page.getByRole("button", { name: "Find products" }).click();
  await expect(
    page.getByText("Semantic cosine", { exact: false }).first(),
  ).toBeVisible();
  await page
    .getByRole("link", { name: /Chairs/ })
    .first()
    .click();
  await expect(
    page.getByRole("heading", { name: "Compare sellers" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await page.getByRole("link", { name: "View cart" }).click();
  await expect(
    page.getByRole("heading", { name: "Shopping cart" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Continue to checkout" }),
  ).toBeVisible();

  await page.goto("/discover");
  await page.getByRole("button", { name: "Visual & text" }).click();
  await page
    .getByLabel("Reference image")
    .setInputFiles(path.resolve("public/marketplace-cover.jpg"));
  await expect(page.getByAltText("Reference preview")).toBeVisible();
  await page.getByRole("combobox", { name: "Category" }).selectOption("chairs");
  await page.getByLabel("Max ₹").fill("5000");
  await page.getByRole("button", { name: "Find products" }).click();
  await expect(
    page.getByText("Visual cosine", { exact: false }).first(),
  ).toBeVisible();
  await page.getByLabel("Text refinement").fill("a wooden chair");
  await page.getByRole("button", { name: "Find products" }).click();
  await expect(
    page.getByText("Semantic cosine", { exact: false }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Scene discovery" }).click();
  await page
    .getByLabel("Reference image")
    .setInputFiles(path.resolve("public/marketplace-cover.jpg"));
  await page.getByRole("button", { name: "Analyze scene" }).click();
  await expect(
    page.getByRole("button", { name: /^chair · detector score/ }),
  ).toBeVisible({ timeout: 120_000 });
  await page.getByRole("button", { name: /^chair · detector score/ }).click();
  await page.getByRole("button", { name: "Find products" }).click();
  await expect(
    page.getByText("Visual cosine", { exact: false }).first(),
  ).toBeVisible();
});
