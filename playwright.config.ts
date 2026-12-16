import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  testMatch: "**/*.spec.ts",
  workers: 3,
  timeout: 90000,
  use: {
    baseURL: "http://127.0.0.1:4371",
    viewport: { width: 1440, height: 1000 },
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
    { name: "firefox", use: { browserName: "firefox" } },
  ],
  webServer: {
    command: "python3 -m http.server 4371 --bind 127.0.0.1 --directory dist",
    url: "http://127.0.0.1:4371",
    stdout: "ignore",
    stderr: "ignore",
  },
});
