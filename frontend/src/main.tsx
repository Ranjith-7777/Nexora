import "@fontsource-variable/anek-latin/wdth.css";
import "./fonts/fonts.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { App } from "./App";
import { AuthProvider } from "./auth";
import { ShopperProvider } from "./shopper";
import "./styles.css";

// One catch-all route: `App` declares the pages. The data router is what makes
// view transitions and scroll restoration available.
const router = createBrowserRouter([
  {
    path: "*",
    element: (
      <AuthProvider>
        <ShopperProvider>
          <App />
        </ShopperProvider>
      </AuthProvider>
    ),
  },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
