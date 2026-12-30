import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      // Every address but the home page starts from app.html, as when deployed.
      name: "app-document",
      configurePreviewServer(server) {
        server.middlewares.use((request, _, next) => {
          const path = request.url?.split("?")[0] ?? "/";
          if (path !== "/" && !path.startsWith("/api/") && !path.includes("."))
            request.url = "/app.html";
          next();
        });
      },
    },
  ],
  // The security policy allows no data addresses, so every file stays a file.
  build: { assetsInlineLimit: 0 },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": process.env.NEXORA_API ?? "http://127.0.0.1:8000",
    },
  },
  preview: {
    host: "127.0.0.1",
    port: 4173,
    strictPort: true,
    proxy: {
      "/api": process.env.NEXORA_API ?? "http://127.0.0.1:8000",
    },
  },
});
