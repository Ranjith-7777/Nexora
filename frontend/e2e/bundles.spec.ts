import { expect, test } from "@playwright/test";
import { signIn } from "./shop";

test("the bundle planner ranks verified stocked furnishings without changing the cart", async ({
  page,
}) => {
  await signIn(page, "buyer");
  await page.goto("/bundles");
  await page.getByLabel("Use things I already own when they fit").uncheck();
  await page.getByLabel("Most you would pay (₹)").fill("12000");
  await page.getByLabel("Needed within (days)").fill("10");
  await page
    .getByRole("combobox", { name: "Buy from at most" })
    .selectOption("2");
  await page
    .getByRole("combobox", { name: "Put first" })
    .selectOption("delivery");
  await page.getByLabel("Width (cm)", { exact: true }).fill("450");
  await page.getByLabel("Depth (cm)", { exact: true }).fill("400");
  await page.getByLabel("Height (cm)", { exact: true }).fill("250");
  await page.getByRole("button", { name: "Chair", exact: true }).click();
  await page
    .getByRole("button", { name: "Desk or table", exact: true })
    .click();
  await page.getByText("Exact place and free space").first().click();
  await page.getByLabel("From the left wall (cm) for Chair").fill("0");
  await page.getByLabel("From the back wall (cm) for Chair").fill("0");
  await page.getByText("Exact place and free space").nth(1).click();
  await page
    .getByLabel("From the left wall (cm) for Desk or table")
    .fill("180");
  await page.getByLabel("From the back wall (cm) for Desk or table").fill("0");
  await page.getByRole("button", { name: "Compare combinations" }).click();
  const results = page.getByRole("region", { name: "Combinations" });
  await expect(
    results.getByRole("heading", { name: "These work" }),
  ).toBeVisible();
  const first = results.getByRole("article").first();
  await expect(first.getByRole("link", { name: / chair$/ })).toHaveAttribute(
    "href",
    /\/shop\/demo-chairs-/,
  );
  await expect(first.getByRole("link", { name: / table$/ })).toHaveAttribute(
    "href",
    /\/shop\/demo-tables-/,
  );
  const cart = await (await page.request.get("/api/v1/cart")).json();
  expect(cart.lines).toHaveLength(0);
  await page.getByLabel("Most you would pay (₹)").fill("1");
  await page.getByRole("button", { name: "Compare combinations" }).click();
  await expect(
    results.getByRole("heading", {
      name: "Nothing met every condition",
    }),
  ).toBeVisible();
});
