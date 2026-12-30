import { prerender } from "react-dom/static";
import {
  createStaticHandler,
  createStaticRouter,
  StaticRouterProvider,
} from "react-router-dom";
import { App } from "./App";
import { AuthProvider } from "./auth";
import { ShopperProvider } from "./shopper";

/** What a page looks like before any script or data has arrived.
    Without a path it is the frame that every page shares. */
export async function render(path?: string) {
  const routes = [
    {
      path: "*",
      element: (
        <AuthProvider>
          <ShopperProvider>
            <App opening={!path} />
          </ShopperProvider>
        </AuthProvider>
      ),
    },
  ];
  const handler = createStaticHandler(routes);
  const context = await handler.query(
    new Request(`http://localhost${path ?? "/opening"}`),
  );
  if (context instanceof Response) throw new Error(`${path} redirects`);
  const { prelude } = await prerender(
    <StaticRouterProvider
      router={createStaticRouter(handler.dataRoutes, context)}
      context={context}
      hydrate={false}
    />,
    {
      // In one piece: the security policy allows no inline scripts to join parts.
      progressiveChunkSize: Infinity,
      onError(error) {
        throw error;
      },
    },
  );
  const html = await new Response(prelude).text();
  // Nor does it allow style attributes. React sets them when it starts.
  return html.replace(/ style="[^"]*"/g, "");
}
