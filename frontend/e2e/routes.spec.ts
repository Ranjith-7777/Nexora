import { expect, test, type Page } from "@playwright/test";
import { noSidewaysScroll, signIn } from "./shop";

const open = [
  "/",
  "/shop",
  "/shop?q=chair",
  "/shop?q=nothingmatchesthis",
  "/shop/demo-chairs-01",
  "/pcs",
  "/furniture",
  "/build",
  "/fit",
  "/compare",
  "/saved",
  "/discover",
  "/cart",
  "/help",
  "/register",
  "/login",
  "/forgot",
  "/recover",
  "/unauthorized",
];
const shopper = [
  "/dashboard",
  "/account",
  "/notifications",
  "/checkout",
  "/orders",
  "/support",
  "/seller/onboarding",
  "/bundles",
  "/missions",
  "/missions/new",
  "/owned",
  "/builder/pc",
  "/builder/room",
  "/harmony",
];
const seller = [
  "marketplace",
  "sourcing",
  "inventory",
  "orders",
  "tickets",
  "reports",
  "policy",
].map((name) => `/seller/${name}`);
const admin = [
  "seller-applications",
  "catalog",
  "categories",
  "orders",
  "tickets",
  "recovery",
  "reviews",
  "promotions",
  "audit",
  "health",
].map((name) => `/admin/${name}`);

/** Each page opens from its address, says what it is and fits the screen. */
async function visit(page: Page, paths: string[]) {
  const problems: string[] = [];
  let path = "";
  page.on("pageerror", (error) => problems.push(`${path}: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") problems.push(`${path}: ${message.text()}`);
  });
  for (path of paths) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { level: 1 }).first(),
      path,
    ).toBeVisible();
    await expect(page.locator("main [aria-busy=true]"), path).toHaveCount(0);
    await expect(page.getByRole("alert"), path).toHaveCount(0);
    expect(await page.title(), path).toMatch(/Nexora/);
    await noSidewaysScroll(page);
  }
  expect(problems).toEqual([]);
}

for (const width of [360, 1440])
  test.describe(`at ${width} pixels`, () => {
    test.use({ viewport: { width, height: 800 } });
    test.describe.configure({ timeout: 120_000 });

    test("public pages open from their address", async ({ page }) => {
      await visit(page, open);
      await page.goto("/no-such-page");
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(
        /not here|not found/i,
      );
    });
    test("shopper pages open from their address", async ({ page }) => {
      await signIn(page, "buyer");
      await visit(page, shopper);
    });
    test("seller and administrator pages open from their address", async ({
      page,
      browser,
      baseURL,
    }) => {
      await signIn(page, "seller");
      await visit(page, seller);
      const staff = await browser.newPage({
        baseURL,
        viewport: { width, height: 800 },
      });
      await signIn(staff, "admin");
      await visit(staff, admin);
      await staff.close();
    });
  });

test("pages ask for a sign-in or refuse the wrong role", async ({ page }) => {
  test.setTimeout(90_000);
  for (const path of ["/dashboard", "/missions", seller[0], admin[0]]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "Sign in" }),
      path,
    ).toBeVisible();
  }
  await signIn(page, "buyer");
  for (const path of [...seller, ...admin]) {
    await page.goto(path);
    await expect(
      page.getByRole("heading", { name: "Access denied" }),
      path,
    ).toBeVisible();
  }
  for (const call of ["/seller/catalog", "/admin/catalog", "/admin/audit"])
    expect((await page.request.get(`/api/v1${call}`)).status(), call).toBe(403);
});

test.describe("without motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });
  test("the home page tells the same story and sells the same products", async ({
    page,
  }) => {
    const scripts: string[] = [];
    page.on("request", (request) => scripts.push(request.url()));
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: /^Build your PC/ }),
    ).toBeVisible();
    await expect(page.locator(".tale")).not.toHaveClass(/ready/);
    expect(scripts.filter((url) => /three|scene/i.test(url))).toEqual([]);
    for (const name of ["Start with one thing", "See what fits"])
      await expect(page.getByRole("heading", { name })).toBeVisible();
    const add = page.getByRole("button", { name: /^Add .+ to cart$/ }).first();
    await add.focus();
    await page.keyboard.press("Enter");
    await page.goto("/cart");
    await expect(page.getByRole("spinbutton").first()).toHaveValue("1");
  });
});
