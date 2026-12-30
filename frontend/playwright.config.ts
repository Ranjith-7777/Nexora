import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  timeout: 45_000,
  workers: 1,
  reporter: "list",
  use: {
    actionTimeout: 10_000,
    ...devices[process.env.CI ? "Desktop Chrome" : "Desktop Edge"],
    channel: process.env.CI ? undefined : "msedge",
    baseURL: process.env.NEXORA_E2E_ORIGIN,
  },
});
