import { expect, test } from "@playwright/test";

test("the bundle planner ranks verified stocked furnishings without changing the cart", async ({
  page,
}) => {
  await page.goto("/login");
  await page.getByLabel("Email", { exact: true }).fill("buyer-e2e@example.com");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.NEXORA_E2E_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Your dashboard" }),
  ).toBeVisible();
  await page.goto("/bundles");
  await page.getByLabel("Consider other products I already own").uncheck();
  await page.getByLabel("Maximum spend (INR)").fill("12000");
  await page.getByLabel("Latest delivery (days)").fill("10");
  await page.getByLabel("Maximum sellers").fill("2");
  await page
    .getByRole("combobox", { name: "Rank trade-offs by" })
    .selectOption("delivery");
  await page.getByLabel("width cm", { exact: true }).fill("450");
  await page.getByLabel("depth cm", { exact: true }).fill("400");
  await page.getByLabel("height cm", { exact: true }).fill("250");
  await page
    .getByRole("combobox", { name: "Category for item 1" })
    .selectOption("chairs");
  await page.getByText("Specifications and placement", { exact: true }).click();
  await page.getByLabel("x cm for item 1", { exact: true }).fill("0");
  await page.getByLabel("y cm for item 1", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Add bundle item" }).click();
  await page
    .getByRole("combobox", { name: "Category for item 2" })
    .selectOption("tables");
  await page
    .getByText("Specifications and placement", { exact: true })
    .nth(1)
    .click();
  await page.getByLabel("x cm for item 2", { exact: true }).fill("180");
  await page.getByLabel("y cm for item 2", { exact: true }).fill("0");
  await page.getByRole("button", { name: "Find compatible bundles" }).click();
  const results = page.getByRole("region", { name: "Bundle results" });
  await expect(
    results.getByRole("heading", { name: "Verified bundles" }),
  ).toBeVisible();
  const first = results.getByRole("article").first();
  await expect(first.getByRole("link", { name: /Chairs/ })).toHaveAttribute(
    "href",
    /\/shop\/demo-chairs-/,
  );
  await expect(first.getByRole("link", { name: /Tables/ })).toHaveAttribute(
    "href",
    /\/shop\/demo-tables-/,
  );
  const cart = await (await page.request.get("/api/v1/cart")).json();
  expect(cart.lines).toHaveLength(0);
  await page.getByLabel("Maximum spend (INR)").fill("1");
  await page.getByRole("button", { name: "Find compatible bundles" }).click();
  await expect(
    results.getByRole("heading", {
      name: "No bundle met all selected constraints",
    }),
  ).toBeVisible();
});
