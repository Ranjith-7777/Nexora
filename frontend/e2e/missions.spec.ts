import { expect, test } from "@playwright/test";
import { dayFromNow, headers, origin, signIn, testAddress } from "./shop";

test("a customer versions, approves, purchases and fulfills a shopping mission", async ({
  page,
  browser,
}) => {
  const seller = await browser.newPage({ baseURL: origin });
  const admin = await browser.newPage({ baseURL: origin });
  try {
    await signIn(seller, "seller");
    await signIn(admin, "admin");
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

    await signIn(page, "buyer");
    expect(
      (
        await page.request.post("/api/v1/account/addresses", {
          headers,
          data: testAddress("Mission Recipient", "123 Test Street"),
        })
      ).status(),
    ).toBe(201);
    await page.goto("/missions");
    await page.getByRole("link", { name: "Start a setup" }).first().click();
    await page
      .getByLabel("Name", { exact: true })
      .fill("Workspace reading corner");
    await page
      .getByLabel("What do you want to end up with?")
      .fill("Find a comfortable reading chair for my room.");
    await page.getByLabel("Budget (₹)").fill("3,000");
    await page
      .getByLabel("Everything delivered by")
      .fill(dayFromNow(14).slice(0, 10));
    await page
      .getByLabel("A photo of the look you want (optional)")
      .setInputFiles("public/demo/references/chairs-02.jpg");
    await page.getByRole("button", { name: "Next: the items" }).click();
    await page.getByRole("button", { name: "Chair", exact: true }).click();
    await page.getByLabel("Width (cm)", { exact: true }).fill("440");
    await page.getByLabel("Depth (cm)", { exact: true }).fill("370");
    await page.getByLabel("Height (cm)", { exact: true }).fill("270");
    await page
      .getByRole("button", { name: /Say what it should be like/ })
      .click();
    await page
      .getByLabel("Detail 1 of the chair", { exact: true })
      .selectOption("material");
    await page
      .getByLabel("Value 1 of the chair", { exact: true })
      .selectOption("Mission fixture cedar");
    // The floor plan can be worked with the keyboard alone.
    const piece = page.getByRole("button", { name: /^Chair, \d+ by \d+ cm/ });
    await piece.focus();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("ArrowDown");
    await expect(piece).toHaveAccessibleName(
      /5 cm from the left, 5 cm from the back/,
    );
    await page.getByRole("button", { name: "Save setup" }).click();
    await expect(
      page.getByRole("heading", { name: "Workspace reading corner" }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Your photo" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Make a plan" }).click();
    await expect(
      page.getByRole("button", { name: "Approve this plan" }),
    ).toBeVisible();
    await page
      .getByLabel("Note for this version (optional)")
      .fill("Confirm the workspace offer");
    await page.getByRole("button", { name: "Make the plan again" }).click();

    const versions = page.getByRole("link", { name: "Versions", exact: true });
    await expect(page.getByText("Confirm the workspace offer")).toBeVisible();
    await versions.click();
    await expect(page.getByText(/^Version 2, current/)).toBeVisible();
    await page.getByRole("button", { name: /^Compare version 1/ }).click();
    await expect(
      page.getByRole("heading", { name: "Version 1 against version 2" }),
    ).toBeVisible();
    const story = page.getByRole("slider");
    await story.press("Home");
    await expect(story).toHaveAttribute("aria-valuetext", /^Setup started/);
    await expect(page.getByText("Draft", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /^Go back to this/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /^Go back/ })
      .click();
    await page.goto(page.url().replace(/\/history$/, ""));
    await expect(
      page.getByText("Draft", { exact: true }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: "Make the plan again" }).click();
    await page.getByRole("button", { name: "Approve this plan" }).click();
    await page
      .getByRole("combobox", { name: "Deliver to" })
      .selectOption({ index: 0 });
    await page.getByRole("button", { name: "Place simulated order" }).click();
    await expect(
      page.getByRole("heading", { name: "On its way" }),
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
    await page.getByRole("button", { name: "Check for news" }).click();
    await expect(
      page.getByRole("heading", { name: "Everything is in place" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Right now", exact: true }).click();
    await expect(page.getByText("Delivered", { exact: true })).not.toHaveCount(
      0,
      { timeout: 15000 },
    );
    await expect(page.getByRole("heading", { name: "The room" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: /^Mission Workspace Chair, 54 by 50/ }),
    ).toBeVisible();
  } finally {
    await seller.close();
    await admin.close();
  }
});
