import { expect, test } from "@playwright/test";
import { headers, origin, signIn } from "./shop";

test("owned furnishings use real room validation, harmony, impact and graph APIs", async ({
  page,
  browser,
}) => {
  const admin = await browser.newPage({ baseURL: origin });
  try {
    await signIn(admin, "admin");
    const chair = await (
      await admin.request.get("/api/v1/catalog/products/demo-chairs-01")
    ).json();
    const table = await (
      await admin.request.get("/api/v1/catalog/products/demo-tables-01")
    ).json();
    const relationship = await admin.request.put(
      "/api/v1/compatibility/relationships",
      {
        headers,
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

    await signIn(page, "buyer");
    await page.goto("/owned");
    await page.getByRole("button", { name: "Add something" }).click();
    const sheet = page.getByRole("dialog");
    await sheet
      .getByRole("combobox", { name: "What is it?" })
      .selectOption("chairs");
    await sheet.getByRole("button", { name: new RegExp(chair.name) }).click();
    await sheet.getByLabel("What do you call it?").fill("Reading chair");
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Reading chair" }),
    ).toBeVisible();
    await page
      .getByLabel("Add a photo of Reading chair")
      .setInputFiles("public/demo/chair.jpg");
    await expect(page.getByText("Photo saved.")).toBeVisible();
    await expect(page.getByAltText("Reading chair")).toBeVisible();

    await page
      .getByRole("link", { name: /^What goes with it ?, Reading chair/ })
      .click();
    await expect(
      page.getByText(
        "Curated chair and table pairing for the browser fixture.",
      ),
    ).toBeVisible();

    await page.goto("/harmony");
    const first = page.locator("section").filter({
      has: page.getByRole("heading", { name: "The first piece" }),
    });
    await first
      .last()
      .getByRole("button", { name: /Reading chair/ })
      .click();
    const second = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "The second piece" }) })
      .last();
    await second.getByRole("combobox").selectOption("tables");
    await second.getByRole("button", { name: new RegExp(table.name) }).click();
    await expect(
      page.getByText(/out of 100\. Based on \d+% of what Nexora compares/),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Curated chair and table pairing for the browser fixture.",
      ),
    ).toBeVisible();

    await page.getByRole("link", { name: "My rooms", exact: true }).click();
    await page.getByLabel("Name of the room").fill("Reading room browser");
    await page.getByLabel("Width (cm)", { exact: true }).fill("450");
    await page.getByLabel("Depth (cm)", { exact: true }).fill("380");
    await page.getByLabel("Height (cm)", { exact: true }).fill("260");
    await page.getByRole("checkbox", { name: /Reading chair/ }).check();
    await page.getByText("Exact place and free space").click();
    await page.getByLabel(/^From the left wall/).fill("10");
    await page.getByLabel(/^From the back wall/).fill("10");
    await page.getByRole("button", { name: "Save and check" }).click();
    await expect(page.getByText("Everything fits in the room.")).toBeVisible();
    await page
      .getByRole("combobox", { name: "The item" })
      .selectOption({ label: "Reading chair" });
    await page.getByText("Take it out", { exact: true }).click();
    await page.getByRole("button", { name: "Show me" }).click();
    await expect(
      page.getByText(/Checked [1-9][0-9]* products in stock/),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "In stock and sure to work here" }),
    ).toBeVisible();
    await expect(page.getByText("Afterwards:")).toBeAttached();

    await page.getByRole("link", { name: "My PCs", exact: true }).click();
    await expect(page).toHaveURL(/\/builder\/pc$/);
    await page.getByLabel("Name of the PC").fill("Workstation browser");
    await page.getByRole("button", { name: "Save and check" }).click();
    await expect(
      page.getByRole("heading", { name: "Still needed" }),
    ).toBeVisible();
  } finally {
    await admin.close();
  }
});
