import { expect, test, type Page } from "@playwright/test";

const password = process.env.NEXORA_E2E_PASSWORD;
if (!process.env.NEXORA_E2E_ORIGIN || !password) {
  throw new Error(
    "Run infra/test-marketplace.ps1 to start the disposable browser stack",
  );
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
}

test("mobile catalogue uses persisted seeded products and category filters", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Start with what you want to build." }),
  ).toBeVisible();
  await expect(
    page.getByAltText(
      "Sunlit oak workspace with a custom PC and a leather chair",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("status").getByText("API online", { exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.getByRole("link", { name: "Furniture & Interiors" }).click();
  await expect(
    page.getByRole("heading", { name: "Furniture & Interiors" }),
  ).toBeVisible();
  await page
    .getByRole("combobox", { name: "Category", exact: true })
    .selectOption("tables");
  await expect(
    page.getByRole("status").getByText("12 products", { exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Aster Tables 01/ }).click();
  await expect(
    page.getByRole("heading", { name: "Compare sellers" }),
  ).toBeVisible();
  await expect(page.getByText("Synthetic demo product")).toBeVisible();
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
    baseURL: process.env.NEXORA_E2E_ORIGIN,
  });
  const admin = await browser.newPage({
    baseURL: process.env.NEXORA_E2E_ORIGIN,
  });
  const buyer = await browser.newPage({
    baseURL: process.env.NEXORA_E2E_ORIGIN,
  });
  const productName = "Browser Workstation CPU";
  try {
    await signIn(seller, "seller-e2e@example.com");
    await seller.getByRole("link", { name: "Seller marketplace" }).click();
    await seller.getByLabel("Product name").fill(productName);
    await seller.getByLabel("Canonical SKU").fill("E2E-CPU-100");
    await seller
      .getByLabel("Description", { exact: true })
      .fill("Browser test workstation processor.");
    await seller
      .getByRole("combobox", { name: "Category", exact: true })
      .selectOption("processors");
    await seller.getByLabel("socket", { exact: true }).fill("AM5");
    await seller.getByLabel("cores", { exact: true }).fill("8");
    await seller.getByLabel("boost ghz", { exact: true }).fill("5.2");
    await seller.getByLabel("power w", { exact: true }).fill("65");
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

    await seller.getByRole("link", { name: "Seller orders" }).click();
    await seller.getByRole("link", { name: /^Order / }).click();
    await seller.getByLabel("Carrier").fill("Nexora Demo Carrier");
    await seller.getByLabel("Tracking number").fill("E2E123");
    await seller.getByRole("button", { name: "Mark shipped" }).click();
    await expect(seller.getByText("Status: shipped")).toBeVisible();
    await seller.getByRole("button", { name: "Mark delivered" }).click();
    await expect(seller.getByText("Status: fulfilled")).toBeVisible();
    await buyer.reload();
    await expect(buyer.getByText("Nexora Demo Carrier · E2E123")).toBeVisible();
    await expect(buyer.getByText("Status: fulfilled")).toBeVisible();
  } finally {
    await Promise.all([seller.close(), admin.close(), buyer.close()]);
  }
});

test("account roles, session rotation and onboarding remain intact", async ({
  browser,
}) => {
  const customer = await browser.newPage({
    baseURL: process.env.NEXORA_E2E_ORIGIN,
  });
  const admin = await browser.newPage({
    baseURL: process.env.NEXORA_E2E_ORIGIN,
  });
  try {
    await customer.goto("/dashboard");
    await expect(
      customer.getByRole("heading", { name: "Sign in" }),
    ).toBeVisible();
    await customer.goto("/register");
    await customer.getByLabel("Display name").fill("Regression Buyer");
    await customer
      .getByLabel("Email", { exact: true })
      .fill("regression-e2e@example.com");
    await customer.getByLabel("Password", { exact: true }).fill(password!);
    await customer
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(
      customer.getByText("Account created. Sign in to continue."),
    ).toBeVisible();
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
