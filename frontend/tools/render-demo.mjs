/* Renders one picture for every demo product into public/demo/renders.

   With the Vite dev server running, from the frontend folder:
     python -c "import json; from nexora.catalog.demo import demo_products as p; \
       print(json.dumps(p()))" | node tools/render-demo.mjs
   STUDIO sets the server (default http://127.0.0.1:5173), OUT the folder, and
   any arguments keep only the products whose address contains one of them.
   REFERENCE=1 photographs them from another side for the photo-search tests. */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const products = JSON.parse(readFileSync(0, "utf8")).filter(
  ({ slug }) =>
    process.argv.length < 3 ||
    process.argv.slice(2).some((part) => slug.includes(part)),
);
const out = process.env.OUT ?? "public/demo/renders";
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "msedge",
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
page.on("pageerror", (error) => console.error(error.message));
await page.goto(
  `${process.env.STUDIO ?? "http://127.0.0.1:5173"}/tools/studio.html`,
);
await page.waitForFunction(() => "shoot" in window);
for (const product of products) {
  const picture = await page.evaluate(
    ([item, reference]) => window.shoot(item, reference),
    [product, Boolean(process.env.REFERENCE)],
  );
  const file = `${product.slug.replace(/^demo-/, "")}.jpg`;
  writeFileSync(
    path.join(out, file),
    Buffer.from(picture.split(",")[1], "base64"),
  );
}
await browser.close();
console.log(`${products.length} pictures in ${out}`);
