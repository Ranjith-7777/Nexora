/* Renders the still pictures of the home story into public/story and the
   sharing picture into public/social.jpg.

   With the Vite dev server running, from the frontend folder:
     python -c "import json; from nexora.catalog.demo import demo_products as p; \
       print(json.dumps(p()))" | node tools/render-posters.mjs
   STUDIO sets the server (default http://127.0.0.1:5173). */
import { chromium } from "@playwright/test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

const all = JSON.parse(readFileSync(0, "utf8"));
const pick = (...names) =>
  names.map((name) => all.find(({ slug }) => slug === `demo-${name}`));
const desk = pick(
  "tables-01",
  "chairs-01",
  "lighting-02",
  "rugs-03",
  "monitors-01",
  "peripherals-04",
);
const fits = [...desk, ...pick("cabinets-02")];
const tight = [...desk, ...pick("cabinets-06", "graphics-cards-02")];
const chapters = ["light", "cord", "fit", "room", "budget", "parcel"];

const browser = await chromium.launch({
  channel: "msedge",
  args: ["--use-angle=d3d11", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage();
page.on("pageerror", (error) => console.error(error.message));
await page.goto(
  `${process.env.STUDIO ?? "http://127.0.0.1:5173"}/tools/posters.html`,
);
await page.waitForFunction(() => "story" in window);
const shoot = async (t, width, options) => {
  const picture = await page.evaluate(
    ([at, wide, parts, rest]) => window.story(at, wide, parts, rest),
    [t, width, t === 2 ? tight : fits, options],
  );
  return Buffer.from(picture.split(",")[1], "base64");
};
mkdirSync("public/story", { recursive: true });
for (const [t, name] of chapters.entries())
  writeFileSync(`public/story/${name}.webp`, await shoot(t, 1100));
writeFileSync(
  "public/social.jpg",
  await shoot(3, 1200, {
    type: "image/jpeg",
    ratio: 1200 / 630,
    sky: "#f8d6ba",
  }),
);
writeFileSync("public/story/light-800.webp", await shoot(0, 800));
await browser.close();
