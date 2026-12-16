import { defineConfig } from "@playwright/test";
// Workers reload the config without the original CLI arguments.
if (process.argv.some((arg) => arg.includes("realtime.bench")))
  process.env.POSE_BENCH = "1";
if (process.argv.some((arg) => arg.startsWith("--grep=enhanced")))
  process.env.ENHANCED = "1";
const bench = process.env.POSE_BENCH === "1";
export default defineConfig({
  testDir: "tests",
  testMatch: bench ? "**/realtime.bench.ts" : "**/*.spec.ts",
  workers: bench ? 1 : 3,
  timeout: 90000,
  use: {
    baseURL: "http://127.0.0.1:4371",
    viewport: { width: 1440, height: 1000 },
  },
  projects: [
    ...(bench
      ? [
          {
            name: "chrome",
            use: {
              browserName: "chromium" as const,
              channel: "chrome",
              headless: false,
            },
          },
        ]
      : []),
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
    { name: "firefox", use: { browserName: "firefox" } },
  ],
  webServer: {
    command: "python3 training/serve.py --port 4371",
    url: "http://127.0.0.1:4371",
    stdout: "ignore",
    stderr: "ignore",
  },
});
