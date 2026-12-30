import { expect, test } from "@playwright/test";
import { noSidewaysScroll, origin, register, signIn } from "./shop";

test("mobile catalogue uses persisted seeded products and category filters", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", {
      name: "Build your PC. Bring the room together.",
    }),
  ).toBeVisible();
  await noSidewaysScroll(page);
  await page.goto("/furniture");
  await expect(
    page.getByRole("heading", { level: 1, name: "Furniture" }),
  ).toBeVisible();
  await page.goto("/shop?category=tables");
  await expect(
    page.getByRole("status").getByText("12 products", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Aster rectangular table/ }).click();
  await expect(
    page.getByRole("heading", { name: "Compare sellers" }),
  ).toBeVisible();
  await expect(
    page.getByText("Synthetic demo product", { exact: true }),
  ).toBeVisible();
  const offers = page.locator("article.offer-row");
  await expect(offers).toHaveCount(2);
  await page.goto("/shop/demo-chairs-01");
  const photo = page.getByAltText(
    "Illustrative demo photo of an olive upholstered ash dining chair",
  );
  await expect(photo).toBeVisible();
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
});

test("seller submits a product and fulfils a buyer's simulated order", async ({
  browser,
}) => {
  const seller = await browser.newPage({
    baseURL: origin,
  });
  const admin = await browser.newPage({
    baseURL: origin,
  });
  const buyer = await browser.newPage({
    baseURL: origin,
  });
  const productName = "Browser Workstation CPU";
  try {
    await signIn(seller, "seller-e2e@example.com");
    await seller.getByRole("link", { name: "Seller marketplace" }).click();
    await seller.getByLabel("Product name").fill(productName);
    await seller.getByLabel("SKU", { exact: true }).fill("E2E-CPU-100");
    await seller
      .getByLabel("Description", { exact: true })
      .fill("Browser test workstation processor.");
    await seller
      .getByRole("combobox", { name: "Category", exact: true })
      .selectOption("processors");
    await seller.getByLabel("Socket", { exact: true }).fill("AM5");
    await seller.getByLabel("Cores", { exact: true }).fill("8");
    await seller.getByLabel(/^Boost/).fill("5.2");
    await seller.getByLabel(/^Power/).fill("65");
    await seller.getByRole("button", { name: "Submit product" }).click();
    await expect(
      seller.getByText("Product submitted for review."),
    ).toBeVisible();
    await seller
      .getByRole("combobox", { name: "Product variant" })
      .selectOption({ label: `${productName} · E2E-CPU-100` });
    await seller.getByLabel("Price ₹").fill("4500.50");
    await seller.getByLabel("Delivery days").fill("4");
    await seller.getByLabel("Initial stock").fill("2");
    await seller.getByRole("button", { name: "Create listing" }).click();
    await expect(seller.getByText("Listing created.")).toBeVisible();
    await seller.getByRole("link", { name: "Inventory", exact: true }).click();
    // The page being left has a stock field too, so wait for the new one.
    await expect(
      seller.getByRole("heading", { name: "Inventory", exact: true }),
    ).toBeVisible();
    await seller.getByLabel("On-hand stock").fill("3");
    await seller.getByRole("button", { name: "Adjust stock" }).click();
    await expect(seller.getByText("3 available · 0 reserved")).toBeVisible();

    await signIn(admin, "admin-e2e@example.com");
    await admin
      .getByRole("link", { name: "Marketplace administration" })
      .click();
    await admin
      .getByRole("article")
      .filter({ hasText: productName })
      .getByRole("button", { name: "Approve product" })
      .click();
    await expect(
      admin.getByText("No products in this review state."),
    ).toBeVisible();

    await signIn(buyer, "buyer-e2e@example.com");
    await buyer.getByRole("link", { name: "Account profile" }).click();
    await buyer.getByRole("button", { name: "Add address" }).click();
    await buyer.getByLabel("Recipient").fill("Browser Buyer");
    await buyer.getByLabel("Street address").fill("100 Test Road");
    await buyer.getByLabel("City").fill("Kochi");
    await buyer.getByLabel("Postal code").fill("682001");
    await buyer.getByLabel("Two-letter country code").fill("IN");
    await buyer.getByRole("button", { name: "Save address" }).click();
    await expect(buyer.getByText("Address saved.")).toBeVisible();
    await buyer.goto("/shop?q=Browser+Workstation+CPU");
    await buyer.getByRole("link", { name: new RegExp(productName) }).click();
    await buyer.getByRole("button", { name: "Add to cart" }).click();
    await buyer.getByRole("link", { name: "View cart" }).click();
    await buyer.getByRole("link", { name: "Continue to checkout" }).click();
    // A saved address is chosen already, and both choices stay changeable.
    await buyer.getByRole("button", { name: "Change delivery" }).click();
    await buyer.getByRole("button", { name: "Review the order" }).click();
    await buyer
      .getByRole("combobox", { name: "Payment simulation" })
      .selectOption("failure");
    await buyer.getByRole("button", { name: "Place simulated order" }).click();
    await expect(buyer.getByRole("alert")).toContainText(
      "simulated payment was declined",
    );
    await buyer
      .getByRole("combobox", { name: "Payment simulation" })
      .selectOption("success");
    await buyer.getByRole("button", { name: "Place simulated order" }).click();
    await expect(buyer.getByText("Simulated payment: succeeded")).toBeVisible();
    await expect(buyer.getByText("Total ₹4,500.50")).toBeVisible();

    await seller.getByRole("link", { name: "Orders", exact: true }).click();
    await seller.getByRole("link", { name: new RegExp(productName) }).click();
    await seller.getByLabel("Carrier").fill("Nexora Demo Carrier");
    await seller.getByLabel("Tracking number").fill("E2E123");
    await seller.getByRole("button", { name: "Mark shipped" }).click();
    await expect(seller.getByText("Status: Shipped")).toBeVisible();
    await seller.getByRole("button", { name: "Mark delivered" }).click();
    await expect(seller.getByText("Status: Delivered")).toBeVisible();
    await buyer.reload();
    await expect(buyer.getByText("Nexora Demo Carrier · E2E123")).toBeVisible();
    await expect(buyer.getByText("Status: Delivered")).toBeVisible();
  } finally {
    await Promise.all([seller.close(), admin.close(), buyer.close()]);
  }
});

test("account roles, session rotation and onboarding remain intact", async ({
  browser,
}) => {
  const customer = await browser.newPage({
    baseURL: origin,
  });
  const admin = await browser.newPage({
    baseURL: origin,
  });
  try {
    await customer.goto("/dashboard");
    await expect(
      customer.getByRole("heading", { name: "Sign in" }),
    ).toBeVisible();
    await register(customer, "regression-e2e@example.com", "Regression Buyer");
    await customer.goto("/account");
    await customer
      .getByRole("button", { name: "Sign out here", exact: true })
      .click();
    await customer.goto("/login");
    await customer
      .getByLabel("Email", { exact: true })
      .fill("regression-e2e@example.com");
    await customer
      .getByLabel("Password", { exact: true })
      .fill("wrong-password");
    await customer
      .getByRole("button", { name: "Sign in", exact: true })
      .click();
    await expect(customer.getByRole("alert")).toContainText(
      "Email or password is incorrect",
    );
    await signIn(customer, "regression-e2e@example.com");

    const context = customer.context();
    const oldRefresh = (await context.cookies()).find(
      (cookie) => cookie.name === "nexora_refresh",
    );
    expect(oldRefresh?.httpOnly).toBe(true);
    await context.clearCookies({ name: "nexora_access" });
    await customer.reload();
    await expect(
      customer.getByRole("heading", { name: "Your dashboard" }),
    ).toBeVisible();
    const refreshed = (await context.cookies()).find(
      (cookie) => cookie.name === "nexora_refresh",
    );
    expect(refreshed?.httpOnly).toBe(true);
    expect(refreshed?.value).not.toBe(oldRefresh?.value);
    expect(await customer.evaluate(() => localStorage.length)).toBe(0);

    await customer.goto("/admin/catalog");
    await expect(
      customer.getByRole("heading", { name: "Access denied" }),
    ).toBeVisible();
    await customer.goto("/seller/onboarding");
    await customer
      .getByLabel("Business name")
      .fill("Regression Browser Vendor");
    await customer
      .getByLabel("Business description")
      .fill("Disposable seller application");
    await customer.getByRole("button", { name: "Submit application" }).click();
    await expect(
      customer.getByText(
        "Your application is awaiting administrator approval.",
      ),
    ).toBeVisible();
    await signIn(admin, "admin-e2e@example.com");
    await admin
      .getByRole("link", { name: "Review seller applications" })
      .click();
    await admin
      .getByRole("article")
      .filter({ hasText: "Regression Browser Vendor" })
      .getByRole("button", { name: "Approve seller" })
      .click();
    await expect(
      admin.getByText("Regression Browser Vendor approved."),
    ).toBeVisible();
    await customer
      .getByRole("button", { name: "Check application status" })
      .click();
    await expect(
      customer.getByRole("heading", { name: "Seller profile" }),
    ).toBeVisible();
    await customer.getByRole("button", { name: "Account" }).click();
    await customer.getByRole("button", { name: "Sign out" }).click();
    await expect(
      customer.getByRole("heading", { name: "Sign in" }),
    ).toBeVisible();
    await customer.goto("/dashboard");
    await expect(
      customer.getByRole("heading", { name: "Sign in" }),
    ).toBeVisible();
  } finally {
    await Promise.all([customer.close(), admin.close()]);
  }
});
