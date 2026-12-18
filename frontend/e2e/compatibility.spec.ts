import { expect, test, type Page } from "@playwright/test";

const password = process.env.NEXORA_E2E_PASSWORD!;
const origin = process.env.NEXORA_E2E_ORIGIN!;

async function logIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
}

test("owned furnishings use real room validation, harmony, impact and graph APIs", async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage({ baseURL: origin });
  try {
    await logIn(admin, "admin-e2e@example.com");
    const chair = await (
      await admin.request.get("/api/v1/catalog/products/demo-chairs-01")
    ).json();
    const table = await (
      await admin.request.get("/api/v1/catalog/products/demo-tables-01")
    ).json();
    const relationship = await admin.request.put(
      "/api/v1/compatibility/relationships",
      {
        headers: { Origin: origin, "X-Nexora-Request": "1" },
        data: {
          source_id: chair.id,
          target_id: table.id,
          kind: "complements",
          explanation:
            "Curated chair and table pairing for the browser fixture.",
        },
      },
    );
    expect(relationship.ok()).toBeTruthy();

    await logIn(page, "buyer-e2e@example.com");
    await page.getByRole("link", { name: "My Products", exact: true }).click();
    await page
      .getByRole("combobox", { name: "Source", exact: true })
      .selectOption("linked");
    await page
      .getByLabel("Search catalogue product", { exact: true })
      .fill(chair.name);
    await page.getByRole("button", { name: "Find products" }).click();
    await page
      .getByRole("combobox", { name: "Catalogue product", exact: true })
      .selectOption(chair.id);
    await page.getByLabel("Owned product name").fill("Reading chair");
    await page.getByRole("button", { name: "Save owned product" }).click();
    await expect(
      page.getByRole("heading", { name: "Reading chair" }),
    ).toBeVisible();
    await page
      .getByLabel("Photo for Reading chair")
      .setInputFiles("public/demo/chair.jpg");
    await page.getByRole("button", { name: "Upload private photo" }).click();
    await expect(page.getByAltText("Reading chair")).toBeVisible();

    await page.getByRole("link", { name: "Product dependency graph" }).click();
    await expect(
      page.getByText(
        "Curated chair and table pairing for the browser fixture.",
      ),
    ).toBeVisible();
    await page.goto("/harmony");
    await page
      .getByRole("combobox", { name: "First owned furnishing" })
      .selectOption({ label: "Reading chair" });
    await page
      .getByLabel("Search second catalogue furnishing")
      .fill(table.name);
    await page.getByLabel("Search second catalogue furnishing").press("Enter");
    await page
      .getByRole("combobox", {
        name: "Second catalogue furnishing",
        exact: true,
      })
      .selectOption(table.id);
    await page.getByRole("button", { name: "Compare visual harmony" }).click();
    await expect(
      page.getByRole("heading", { name: "Harmony result" }),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Curated chair and table pairing for the browser fixture.",
      ),
    ).toBeVisible();

    await page.getByRole("link", { name: "Room Configuration" }).click();
    await page.getByLabel("Configuration name").fill("Reading room browser");
    await page.getByLabel("width cm", { exact: true }).fill("450");
    await page.getByLabel("depth cm", { exact: true }).fill("380");
    await page.getByLabel("height cm", { exact: true }).fill("260");
    await page.getByLabel("Reading chair", { exact: true }).check();
    await page.getByText("Placement and clearances for Reading chair").click();
    await page.getByLabel("x cm", { exact: true }).fill("10");
    await page.getByLabel("y cm", { exact: true }).fill("10");
    await page.getByRole("button", { name: "Save configuration" }).click();
    await page
      .getByRole("button", { name: "Validate saved configuration" })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: /^compatible$/ }),
    ).toBeVisible();
    await page
      .getByRole("combobox", { name: "Product to assess" })
      .selectOption({ label: "Reading chair" });
    await page.getByRole("button", { name: "Preview impact" }).click();
    await expect(
      page.getByRole("heading", { name: "Compatible replacement candidates" }),
    ).toBeVisible();
    await expect(
      page.getByText("Before · compatible. After · unknown."),
    ).toBeVisible();
    await expect(
      page.getByText(/Checked [1-9][0-9]* stocked products/),
    ).toBeVisible();

    await page.getByRole("link", { name: "PC Compatibility Builder" }).click();
    await expect(page).toHaveURL(/\/builder\/pc$/);
    await expect(
      page.getByRole("heading", { name: "PC Compatibility Builder" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Create configuration" }),
    ).toBeVisible();
    await page.getByLabel("Configuration name").fill("Workstation browser");
    await expect(page.getByLabel("Configuration name")).toHaveValue(
      "Workstation browser",
    );
    await page.getByRole("button", { name: "Save configuration" }).click();
    await page
      .getByRole("button", { name: "Validate saved configuration" })
      .click();
    await expect(
      page.getByRole("heading", { name: "Missing information" }),
    ).toBeVisible();
  } finally {
    await admin.close();
  }
});
