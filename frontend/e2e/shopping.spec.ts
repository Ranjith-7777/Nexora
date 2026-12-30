import { expect, test } from "@playwright/test";
import {
  headers,
  origin,
  putOnSale,
  register,
  signIn,
  testAddress,
} from "./shop";

test("a guest fills a cart, saves a product and keeps both with a new account", async ({
  page,
}) => {
  await page.goto("/shop/demo-chairs-03");
  const name = await page.getByRole("heading", { level: 1 }).innerText();
  await page.getByRole("button", { name: "Add to cart" }).first().click();
  await expect(page.getByRole("link", { name: "View cart" })).toBeVisible();
  await page.goto("/cart");
  await page.getByRole("button", { name: "One more" }).click();
  await expect(
    page.getByRole("spinbutton", { name: `Quantity of ${name}` }),
  ).toHaveValue("2");
  await page.reload();
  await expect(
    page.getByRole("spinbutton", { name: `Quantity of ${name}` }),
  ).toHaveValue("2");

  await register(page, "guest-cart-e2e@example.com", "Guest Shopper");
  await page.goto("/cart");
  await expect(
    page.getByRole("spinbutton", { name: `Quantity of ${name}` }),
  ).toHaveValue("2");
  const cart = await (await page.request.get("/api/v1/cart")).json();
  expect(cart.lines).toHaveLength(1);
  expect(cart.lines[0].quantity).toBe(2);
});

test("a delivered order can be returned, refunded and asked about", async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const [buyer, seller, admin] = await Promise.all(
    [0, 1, 2].map(() => browser.newPage({ baseURL: origin })),
  );
  try {
    await signIn(seller, "seller");
    await signIn(admin, "admin");
    const policy = await seller.request.get("/api/v1/seller/policy");
    expect(policy.ok()).toBeTruthy();
    expect(
      (
        await seller.request.put("/api/v1/seller/policy", {
          headers,
          data: { ...(await policy.json()), return_days: 10 },
        })
      ).ok(),
    ).toBeTruthy();
    const product = await putOnSale(seller, admin, "Returnable browser chair", {
      price: "1200",
      stock: 2,
    });

    await register(buyer, "returns-e2e@example.com", "Returning Shopper");
    expect(
      (
        await buyer.request.post("/api/v1/account/addresses", {
          headers,
          data: testAddress("Returning Shopper", "7 Fixture Lane"),
        })
      ).status(),
    ).toBe(201);
    await buyer.goto(`/shop/${product.slug}`);
    await buyer.getByRole("button", { name: "Add to cart" }).first().click();
    await buyer.getByRole("link", { name: "View cart" }).click();
    await buyer.getByRole("link", { name: "Continue to checkout" }).click();
    await buyer.getByRole("button", { name: "Place simulated order" }).click();
    await expect(
      buyer.getByRole("heading", { name: "Status: Confirmed" }),
    ).toBeVisible();
    const order = new URL(buyer.url()).pathname.split("/").at(-1);

    // Nothing can be returned before it has arrived.
    await expect(
      buyer.getByRole("button", { name: "Return or replace" }),
    ).toBeHidden();
    await seller.goto(`/seller/orders/${order}`);
    await seller.getByLabel("Carrier").fill("Nexora Demo Carrier");
    await seller.getByLabel("Tracking number").fill("E2E-RETURN");
    await seller.getByRole("button", { name: "Mark shipped" }).click();
    await seller.getByRole("button", { name: "Mark delivered" }).click();
    await expect(
      seller.getByRole("heading", { name: "Status: Delivered" }),
    ).toBeVisible();

    await buyer.reload();
    await buyer.getByRole("button", { name: "Return or replace" }).click();
    await buyer.getByLabel("Why?").selectOption({ label: "It does not fit" });
    await buyer.getByRole("button", { name: "Send request" }).click();
    await expect(buyer.getByText("Waiting for the seller")).toBeVisible();

    await seller.reload();
    await seller.getByRole("button", { name: "Approve", exact: true }).click();
    await seller.getByRole("button", { name: "Mark item received" }).click();
    await seller.getByRole("button", { name: /refund/i }).click();
    await expect(
      seller.getByText("Refunded (simulated)").first(),
    ).toBeVisible();
    await buyer.reload();
    await expect(buyer.getByText("Refunded (simulated)").first()).toBeVisible();

    await buyer.getByRole("link", { name: "Get help with this order" }).click();
    await buyer.getByLabel("Subject").fill("Where is my refund");
    await buyer.getByLabel("What happened?").fill("When does it arrive?");
    await buyer.getByRole("button", { name: "Send request" }).click();
    await expect(
      buyer.getByRole("heading", { name: "Where is my refund" }),
    ).toBeVisible();
    await seller.goto("/seller/tickets");
    await seller.getByText("Where is my refund").click();
    await seller.getByLabel(/reply/i).fill("It is simulated and complete.");
    await seller.getByRole("button", { name: "Send reply" }).click();
    await buyer.reload();
    await expect(
      buyer.getByText("It is simulated and complete."),
    ).toBeVisible();
  } finally {
    await Promise.all([buyer.close(), seller.close(), admin.close()]);
  }
});

test("a cancelled order gives the stock back, and strangers cannot read it", async ({
  browser,
}) => {
  const [buyer, seller, admin] = await Promise.all(
    [0, 1, 2].map(() => browser.newPage({ baseURL: origin })),
  );
  try {
    await signIn(seller, "seller");
    await signIn(admin, "admin");
    const { slug } = await putOnSale(seller, admin, "Last browser chair", {
      price: "900",
      stock: 1,
    });
    await register(buyer, "cancel-e2e@example.com", "Cancelling Shopper");
    await buyer.request.post("/api/v1/account/addresses", {
      headers,
      data: testAddress("Cancelling Shopper", "9 Fixture Lane"),
    });
    await buyer.goto(`/shop/${slug}`);
    await buyer.getByRole("button", { name: "Add to cart" }).first().click();
    await buyer.goto("/checkout");
    await buyer.getByRole("button", { name: "Place simulated order" }).click();
    await expect(
      buyer.getByRole("heading", { name: "Status: Confirmed" }),
    ).toBeVisible();
    const order = new URL(buyer.url()).pathname;

    const stranger = await browser.newPage({ baseURL: origin });
    await register(stranger, "stranger-e2e@example.com", "Other Shopper");
    expect(
      (await stranger.request.get(`/api/v1${order}`)).status(),
    ).toBeGreaterThanOrEqual(403);
    await stranger.goto(`/shop/${slug}`);
    await expect(
      stranger.getByRole("button", { name: "Add to cart" }),
    ).toHaveCount(0);

    await buyer.getByRole("button", { name: "Cancel order" }).click();
    await buyer
      .getByRole("dialog")
      .getByRole("button", { name: "Cancel order" })
      .click();
    await expect(
      buyer.getByRole("heading", { name: "Status: Cancelled" }),
    ).toBeVisible();
    await stranger.reload();
    await expect(
      stranger.getByRole("button", { name: "Add to cart" }).first(),
    ).toBeEnabled();
    await stranger.close();
  } finally {
    await Promise.all([buyer.close(), seller.close(), admin.close()]);
  }
});
