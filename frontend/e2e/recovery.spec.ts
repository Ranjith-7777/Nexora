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

test("stock changes automatically propose a verified alternative and require customer approval", async ({
  page,
  browser,
}) => {
  const seller = await browser.newPage({ baseURL: origin });
  const admin = await browser.newPage({ baseURL: origin });
  try {
    await login(seller, "seller");
    await login(admin, "admin");
    const offers = [];
    for (const [index, price] of [100, 200].entries()) {
      const response = await seller.request.post("/api/v1/seller/products", {
        headers,
        data: {
          name: `Recovery fixture chair ${index + 1}`,
          category: "chairs",
          sku: `RECOVERY-CHAIR-${index + 1}`,
          description: "A documented furnishing recovery browser fixture.",
          attributes: {
            colour: "Olive",
            material: "Recovery fixture wood",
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
      expect(response.status()).toBe(201);
      const product = await response.json();
      expect(
        (
          await admin.request.put(
            `/api/v1/admin/catalog/${product.id}/review`,
            { headers, data: { decision: "approved" } },
          )
        ).ok(),
      ).toBeTruthy();
      const listing = await seller.request.post("/api/v1/seller/listings", {
        headers,
        data: {
          variant_id: product.variants[0].id,
          unit_price: String(price),
          stock: 3,
          delivery_days: 3,
        },
      });
      expect(listing.status()).toBe(201);
      offers.push(await listing.json());
    }
    await login(page, "buyer");
    const address = await page.request.post("/api/v1/account/addresses", {
      headers,
      data: {
        recipient: "Recovery Browser",
        line1: "44 Fixture Road",
        city: "Kochi",
        postal_code: "682001",
        country_code: "IN",
      },
    });
    expect(address.status()).toBe(201);
    const response = await page.request.post("/api/v1/missions", {
      headers,
      data: {
        title: "Recovery browser mission",
        domain: "home",
        intent: "A reading chair for the room",
        budget: "1000",
        deadline: new Date(Date.now() + 14 * 86400000)
          .toISOString()
          .slice(0, 10),
        requirements: {
          room: { width_cm: 400, depth_cm: 400, height_cm: 250 },
          slots: [
            {
              category: "chairs",
              placement: { x_cm: 0, y_cm: 0 },
              must_match: { material: "Recovery fixture wood" },
            },
          ],
        },
      },
    });
    expect(response.status()).toBe(201);
    const mission = await response.json();
    const base = `/api/v1/missions/${mission.id}`;
    const planned = await (
      await page.request.post(`${base}/plan`, { headers, data: {} })
    ).json();
    const version = planned.versions.find(
      (entry: { bundle: { cost: string } }) => entry.bundle?.cost === "100.00",
    );
    expect(version).toBeTruthy();
    expect(
      (
        await page.request.post(`${base}/approve`, {
          headers,
          data: { version: version.number },
        })
      ).ok(),
    ).toBeTruthy();
    expect(
      (
        await seller.request.put(
          `/api/v1/seller/listings/${offers[0].id}/inventory`,
          { headers, data: { stock: 0 } },
        )
      ).ok(),
    ).toBeTruthy();
    await page.goto(`/missions/${mission.id}/recovery`);
    await expect(
      page.getByRole("button", { name: "Approve alternative 1" }),
    ).toBeVisible({ timeout: 20000 });
    await expect(
      page.getByText(/Recovery fixture chair 1 → Recovery fixture chair 2/),
    ).toBeVisible();
    await page.getByRole("button", { name: "Approve alternative 1" }).click();
    await page
      .getByRole("combobox", {
        name: "Delivery address for new simulated orders",
      })
      .selectOption({ label: "Recovery Browser · 44 Fixture Road, Kochi" });
    await page
      .getByRole("checkbox", {
        name: /Confirm applying this approved recovery/,
      })
      .check();
    await page.getByRole("button", { name: "Apply approved recovery" }).click();
    await expect(page.getByText("applied", { exact: true })).toBeVisible();
    const after = await (await page.request.get(base)).json();
    expect(after.budget_tracking.confirmed).toBe("200.00");
    expect(after.orders).toHaveLength(1);
  } finally {
    await seller.close();
    await admin.close();
  }
});
