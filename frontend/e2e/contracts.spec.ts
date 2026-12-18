import { expect, test } from "@playwright/test";

test("a typed notify contract evaluates the approved mission without purchasing", async ({
  page,
}) => {
  const origin = process.env.NEXORA_E2E_ORIGIN!;
  const headers = { Origin: origin, "X-Nexora-Request": "1" };
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("buyer-e2e@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.NEXORA_E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
  const product = await (
    await page.request.get("/api/v1/catalog/products/demo-chairs-03")
  ).json();
  const created = await page.request.post("/api/v1/missions", {
    headers,
    data: {
      title: "Contract browser mission",
      domain: "home",
      intent: "A documented reading chair",
      budget: "20000",
      deadline: new Date(Date.now() + 28 * 86400000).toISOString().slice(0, 10),
      requirements: {
        room: { width_cm: 400, depth_cm: 400, height_cm: 250 },
        slots: [
          {
            category: "chairs",
            product_id: product.id,
            placement: { x_cm: 0, y_cm: 0 },
          },
        ],
      },
    },
  });
  expect(created.status()).toBe(201);
  const mission = await created.json();
  const path = `/api/v1/missions/${mission.id}`;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/missions/${mission.id}/contracts`);
  await page.getByLabel("Contract name").fill("Notify under budget");
  await page.getByLabel("Maximum contract spend (INR)").fill("20000");
  const expiry = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 16);
  await page.getByLabel("Authorization expiry").fill(expiry);
  await page.getByLabel("Maximum amount (INR)").fill("20000");
  await page.getByRole("button", { name: "Save draft contract" }).click();
  await expect(
    page.getByRole("heading", { name: "Notify under budget · Version 1" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Authorization requires an APPROVED mission/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Authorize contract" }),
  ).toBeDisabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  const plan = await (
    await page.request.post(`${path}/plan`, { headers, data: {} })
  ).json();
  const version = plan.versions.find(
    (item: { bundle: unknown }) => item.bundle,
  );
  expect(version).toBeTruthy();
  expect(
    (
      await page.request.post(`${path}/approve`, {
        headers,
        data: { version: version.number },
      })
    ).ok(),
  ).toBeTruthy();
  await page.reload();
  await page.getByRole("button", { name: "Dry-run simulation" }).click();
  await expect(
    page.getByText("All conditions satisfied", { exact: true }),
  ).toBeVisible();
  await page.getByRole("checkbox", { name: /Explicitly authorize/ }).check();
  await page.getByRole("button", { name: "Authorize contract" }).click();
  await expect
    .poll(
      async () => {
        const rows = await (await page.request.get(`${path}/contracts`)).json();
        return rows[0]?.evaluations[0]?.status;
      },
      { timeout: 15000 },
    )
    .toBe("notification");
  await page.getByRole("button", { name: "Refresh execution history" }).click();
  await expect(page.getByText("Execution history (1)")).toBeVisible();
  await page.getByRole("button", { name: "Revoke contract" }).click();
  expect((await (await page.request.get(path)).json()).orders).toHaveLength(0);
});
