// End-to-end tests run in a real browser against the static site: npx playwright test
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : "list",
  use: { baseURL: "http://localhost:8766/", trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: process.platform === "win32" ? "python -m http.server 8766 --directory docs" : "python3 -m http.server 8766 --directory docs",
    url: "http://localhost:8766/", reuseExistingServer: !process.env.CI, timeout: 30_000,
  },
});
