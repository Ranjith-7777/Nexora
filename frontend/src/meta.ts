import { useEffect } from "react";
import { useLocation } from "react-router-dom";

const site = "Nexora";
const summary =
  "PC parts and furniture in one shop. Check what fits, plan a whole setup to a budget, and see every seller's price.";

function head(selector: string, create: () => HTMLElement) {
  let node = document.head.querySelector<HTMLElement>(selector);
  if (!node) document.head.append((node = create()));
  return node;
}
function meta(attribute: "name" | "property", key: string, content: string) {
  head(`meta[${attribute}="${key}"]`, () => {
    const node = document.createElement("meta");
    node.setAttribute(attribute, key);
    return node;
  }).setAttribute("content", content);
}

/** Title, description, canonical address and sharing details for one page. */
export function useMeta({
  title,
  description = summary,
  image,
  index = false,
  canonical,
}: {
  title: string;
  description?: string;
  image?: string;
  /** Only public shop and help pages are offered to search engines. */
  index?: boolean;
  canonical?: string;
}) {
  const { pathname } = useLocation();
  useEffect(() => {
    const address = `${location.origin}${canonical ?? pathname}`;
    const picture = new URL(image ?? "/social.jpg", location.origin).href;
    const full =
      title === site
        ? `${site}. PCs and the rooms around them`
        : `${title} · ${site}`;
    document.title = full;
    meta("name", "description", description);
    meta("name", "robots", index ? "index,follow" : "noindex");
    meta("property", "og:title", full);
    meta("property", "og:description", description);
    meta("property", "og:image", picture);
    meta("property", "og:url", address);
    head('link[rel="canonical"]', () => {
      const node = document.createElement("link");
      node.setAttribute("rel", "canonical");
      return node;
    }).setAttribute("href", address);
  }, [title, description, index, image, canonical, pathname]);
}
