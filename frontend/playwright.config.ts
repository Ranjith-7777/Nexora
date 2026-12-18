import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  workers: 1,
  reporter: "list",
  use: {
    ...devices["Desktop Edge"],
    channel: "msedge",
    baseURL: process.env.NEXORA_E2E_ORIGIN,
  },
});
