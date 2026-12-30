import { expect, test } from "@playwright/test";
import { dayFromNow, headers, noSidewaysScroll, signIn } from "./shop";

test("a typed notify contract evaluates the approved mission without purchasing", async ({
  page,
}) => {
  await signIn(page, "buyer");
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
      deadline: dayFromNow(28).slice(0, 10),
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
  await page.getByLabel("Name", { exact: true }).fill("Notify under budget");
  await page.getByLabel("Never spend more than (₹)").fill("20000");
  await page.getByLabel("Stop watching on").fill(dayFromNow(7).slice(0, 16));
  await page.getByLabel("Amount in rupees for condition 1").fill("20000");
  await page.getByRole("button", { name: "Save rule" }).click();
  await expect(
    page.getByRole("heading", { name: "Notify under budget" }),
  ).toBeVisible();
  await expect(
    page.getByText(/Approve a plan before you switch this on/),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Switch on" })).toBeHidden();
  await noSidewaysScroll(page);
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
  await page.getByRole("button", { name: "Check it now" }).click();
  await expect(
    page.getByText("Every condition is met today", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Yes, watch the approved plan and tell me").check();
  await page.getByRole("button", { name: "Switch on" }).click();
  await expect
    .poll(
      async () => {
        const rows = await (await page.request.get(`${path}/contracts`)).json();
        return rows[0]?.evaluations[0]?.status;
      },
      { timeout: 15000 },
    )
    .toBe("notification");
  await page.getByRole("button", { name: "Refresh" }).click();
  await expect(page.getByText("Checked 1 time")).toBeVisible();
  await page.getByRole("button", { name: "Switch off" }).click();
  expect((await (await page.request.get(path)).json()).orders).toHaveLength(0);
});
