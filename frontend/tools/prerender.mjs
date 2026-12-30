/* Runs after `vite build`. Writes the opening screen into the documents, so the
   first paint does not wait for scripts:
     index.html  the home page
     app.html    every other address: the header over an empty page */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "vite";

const out = "node_modules/.prerender";
await build({
  logLevel: "error",
  build: { ssr: "src/prerender.tsx", outDir: out, copyPublicDir: false },
});
const { render } = await import(pathToFileURL(resolve(out, "prerender.js")));
const page = readFileSync("dist/index.html", "utf8");
const empty = '<div id="root"></div>';
if (!page.includes(empty)) throw new Error("dist/index.html has no empty root");
const write = (name, body, head = "") =>
  writeFileSync(
    `dist/${name}`,
    page
      .replace(
        "</title>",
        () => `</title>${head}<script async src="/early.js"></script>`,
      )
      .replace(empty, () => `<div id="root">${body}</div>`),
  );
write("app.html", await render());
write(
  "index.html",
  await render("/"),
  '<link rel="preload" as="image" href="/story/light.webp" imagesrcset="/story/light-800.webp 800w, /story/light.webp 1100w" imagesizes="(max-width: 64rem) 100vw, 44rem" fetchpriority="high" />',
);
rmSync(out, { recursive: true, force: true });
process.exit(0);
