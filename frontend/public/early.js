/* global location, window, fetch, URLSearchParams */
/* Asks for a page's first answers while its scripts still load. `api.ts` takes
   them from here once; anything it does not find it asks for itself. */
(() => {
  const { pathname, search } = location;
  const query = new URLSearchParams(search);
  const first = ["/auth/session"];
  if (pathname === "/shop") {
    first.push("/catalog/categories", `/catalog/products?${query}`);
  } else if (/^\/shop\/[a-z0-9-]+$/.test(pathname)) {
    first.push(`/catalog/products/${pathname.slice(6)}`);
  } else if (pathname === "/pcs" || pathname === "/furniture") {
    const domain = pathname === "/pcs" ? "pc" : "home";
    first.push(
      "/catalog/categories",
      `/catalog/products?domain=${domain}&available=true&size=48&sort=rating`,
    );
  }
  window.nexoraEarly = Object.fromEntries(
    first.map((path) => {
      const answer = fetch(`/api/v1${path}`, {
        cache: "no-store",
        headers: { "X-Nexora-Request": "1" },
      });
      answer.catch(() => {});
      return [path, answer];
    }),
  );
})();
