import { expect, test, type Page } from "@playwright/test";

const origin = process.env.NEXORA_E2E_ORIGIN!;
const headers = { Origin: origin, "X-Nexora-Request": "1" };

async function login(page: Page, role: string) {
  await page.goto("/login");
  await page
    .getByLabel("Email", { exact: true })
    .fill(`${role}-e2e@example.com`);
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.NEXORA_E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
}

test("a customer versions, approves, purchases and fulfills a shopping mission", async ({
  page,
  browser,
}) => {
  const seller = await browser.newPage({ baseURL: origin });
  const admin = await browser.newPage({ baseURL: origin });
  try {
    await login(seller, "seller");
    await login(admin, "admin");
    const created = await seller.request.post("/api/v1/seller/products", {
      headers,
      data: {
        name: "Mission Workspace Chair",
        category: "chairs",
        sku: "MISSION-E2E-CHAIR",
        description:
          "A locally inventoried chair for the mission lifecycle browser test.",
        attributes: {
          colour: "Olive",
          material: "Mission fixture cedar",
          style: "Minimal",
          texture: "Smooth",
          width_cm: "54",
          height_cm: "86",
          depth_cm: "50",
          weight_kg: "8",
          seat_height_cm: "43",
        },
      },
    });
    expect(created.status()).toBe(201);
    const item = await created.json();
    expect(
      (
        await admin.request.put(`/api/v1/admin/catalog/${item.id}/review`, {
          headers,
          data: { decision: "approved" },
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await seller.request.post("/api/v1/seller/listings", {
          headers,
          data: {
            variant_id: item.variants[0].id,
            unit_price: "1450.00",
            stock: 3,
            delivery_days: 3,
          },
        })
      ).ok(),
    ).toBeTruthy();

    await login(page, "buyer");
    expect(
      (
        await page.request.post("/api/v1/account/addresses", {
          headers,
          data: {
            recipient: "Mission Recipient",
            line1: "123 Test Street",
            city: "Kochi",
            postal_code: "682001",
            country_code: "IN",
          },
        })
      ).status(),
    ).toBe(201);
    await page
      .getByRole("link", { name: "Shopping Missions", exact: true })
      .click();
    await page
      .getByRole("link", { name: "Create mission", exact: true })
      .click();
    await page.getByLabel("Mission title").fill("Workspace reading mission");
    await page
      .getByLabel("Original shopping goal")
      .fill("Find a comfortable reading chair for my room.");
    await page.getByLabel("Authorized budget (INR)").fill("3000");
    const deadline = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    await page.getByLabel("Delivery deadline").fill(deadline);
    await page
      .getByLabel("Reference image (optional)")
      .setInputFiles("public/demo/references/chairs-02.jpg");
    await page
      .getByRole("button", { name: "Continue to requirements" })
      .click();
    await page
      .getByText("Structured requirements and preferences", { exact: true })
      .click();
    await page
      .getByRole("button", { name: "Add requirement", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Category for requirement 1" })
      .selectOption("chairs");
    await page.getByLabel("width cm", { exact: true }).fill("440");
    await page.getByLabel("depth cm", { exact: true }).fill("370");
    await page.getByLabel("height cm", { exact: true }).fill("270");
    await page
      .getByLabel("Hard attributes for requirement 1")
      .fill("material=Mission fixture cedar");
    await page
      .getByText("Placement for requirement 1", { exact: true })
      .click();
    await page.getByLabel("x cm for requirement 1", { exact: true }).fill("10");
    await page.getByLabel("y cm for requirement 1", { exact: true }).fill("10");
    await page
      .getByRole("button", { name: "Create mission", exact: true })
      .click();
    await expect(
      page.getByRole("heading", {
        name: "Workspace reading mission",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Reference image evidence" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Generate shopping plan", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Bundle version 1", exact: true }),
    ).toBeVisible();
    await page
      .getByLabel("Reason for planning (optional)")
      .fill("Confirm the workspace offer");
    await page
      .getByRole("button", { name: "Regenerate plan", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Bundle version 2", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Bundle version 1", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Shopping Time Machine" }).click();
    await page
      .getByRole("combobox", { name: "Replay through event" })
      .selectOption("1");
    await expect(
      page.getByRole("status").filter({ hasText: "DRAFT · Revision 1" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Compare versions" }).click();
    await expect(
      page.getByRole("heading", { name: "Changes from version 1 to 2" }),
    ).toBeVisible();
    await page
      .getByRole("combobox", { name: "Version to restore" })
      .selectOption("1");
    await page.getByRole("button", { name: "Restore as a new draft" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /^DRAFT/ }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Regenerate plan", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Approve bundle version 3", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Delivery address", exact: true })
      .selectOption({ label: "Mission Recipient · 123 Test Street, Kochi" });
    await page
      .getByRole("button", { name: "Place simulated orders", exact: true })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "PURCHASING" }),
    ).toBeVisible();
    const id = new URL(page.url()).pathname.split("/").at(-1);
    const mission = await (
      await page.request.get(`/api/v1/missions/${id}`)
    ).json();
    const order = mission.orders[0].id;
    expect(mission.budget_tracking.confirmed).toBe("1450.00");
    const orderPath = `/api/v1/seller/orders/${order}/transition`;
    expect(
      (
        await seller.request.post(orderPath, {
          headers,
          data: {
            action: "ship",
            carrier: "Fixture Express",
            tracking_number: "MISSION-BROWSER-01",
          },
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await seller.request.post(orderPath, {
          headers,
          data: { action: "deliver" },
        })
      ).ok(),
    ).toBeTruthy();
    await page
      .getByRole("button", { name: "Refresh fulfillment", exact: true })
      .click();
    await expect(
      page.getByRole("status").filter({ hasText: "FULFILLED" }),
    ).toBeVisible();
    await expect(
      page.getByText("Mission Completed", { exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Shopping Digital Twin" }).click();
    await expect(
      page.getByRole("heading", { name: "Shopping Digital Twin" }),
    ).toBeVisible();
    await expect(page.getByText(/FULFILLED · Mission revision/)).toBeVisible({
      timeout: 15000,
    });
    await expect(
      page.getByRole("heading", { name: "Measured room layout" }),
    ).toBeVisible();
    await page.getByRole("button", { name: /Mission Workspace Chair/ }).click();
    await expect(page.getByText("width cm", { exact: true })).toBeVisible();
  } finally {
    await seller.close();
    await admin.close();
  }
});
