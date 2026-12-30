import { expect, test } from "@playwright/test";
import { dayFromNow, headers, noSidewaysScroll, origin, signIn } from "./shop";

test("buyer publishes and accepts an offer submitted through the seller UI", async ({
  browser,
}) => {
  const buyer = await browser.newPage({
    baseURL: origin,
    viewport: { width: 390, height: 844 },
  });
  const seller = await browser.newPage({ baseURL: origin });
  try {
    await signIn(buyer, "buyer");
    await signIn(seller, "seller");
    const product = await (
      await buyer.request.get("/api/v1/catalog/products/demo-chairs-03")
    ).json();
    const tableProduct = await (
      await buyer.request.get("/api/v1/catalog/products/demo-tables-01")
    ).json();
    const listing = await seller.request.post("/api/v1/seller/listings", {
      headers,
      data: {
        variant_id: product.variants[0].id,
        unit_price: "1800",
        delivery_days: 3,
        stock: 5,
      },
    });
    expect(listing.status()).toBe(201);
    const offer = await listing.json();
    const tableListing = await seller.request.post("/api/v1/seller/listings", {
      headers,
      data: {
        variant_id: tableProduct.variants[0].id,
        unit_price: "4200",
        delivery_days: 4,
        stock: 3,
      },
    });
    expect(tableListing.status()).toBe(201);
    const tableOffer = await tableListing.json();
    const missionResponse = await buyer.request.post("/api/v1/missions", {
      headers,
      data: {
        title: "Sourcing browser mission",
        domain: "home",
        intent: "Find a reading chair",
        budget: "20000",
        deadline: dayFromNow(14).slice(0, 10),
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
    expect(missionResponse.status()).toBe(201);
    const mission = await missionResponse.json();
    await buyer.goto(`/missions/${mission.id}/sourcing`);
    await buyer
      .getByLabel("Title sellers will see")
      .fill("Browser chair sourcing");
    await buyer
      .getByLabel("Take quotes until")
      .fill(dayFromNow(7).slice(0, 16));
    await buyer.getByLabel("Browser Vendor", { exact: true }).check();
    await buyer
      .getByRole("button", { name: "Ask sellers", exact: true })
      .click();
    await expect(
      buyer.getByRole("heading", { name: "Browser chair sourcing" }),
    ).toBeVisible();
    await seller.goto("/seller/sourcing");
    const request = seller.locator("section.panel").filter({
      has: seller.getByRole("heading", { name: "Browser chair sourcing" }),
    });
    const combobox = request.getByRole("combobox");
    await expect(
      combobox.locator(`option[value="${offer.id}"]`),
    ).toBeAttached();
    const optionValues = await combobox
      .locator("option")
      .evaluateAll((nodes) =>
        nodes.map((node) => (node as HTMLOptionElement).value),
      );
    expect(optionValues).toContain(offer.id);
    expect(optionValues).not.toContain(tableOffer.id);
    await combobox.selectOption(offer.id);
    await request
      .getByLabel("Quote is valid until")
      .fill(dayFromNow(3).slice(0, 16));
    await request.getByRole("button", { name: "Send quote" }).click();
    await expect(request.getByText("Quote sent.")).toBeVisible();
    await buyer.getByRole("button", { name: "Check for new quotes" }).click();
    await buyer
      .getByRole("checkbox", { name: /Browser Vendor.*chair/ })
      .check();
    await buyer.getByRole("button", { name: "See this quote" }).click();
    await buyer.getByRole("button", { name: "Accept these quotes" }).click();
    await expect(
      buyer.getByText(/^Accepted\. Nothing is ordered until/),
    ).toBeVisible();
    await noSidewaysScroll(buyer);
  } finally {
    await buyer.close();
    await seller.close();
  }
});
