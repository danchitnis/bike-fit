import { defineConfig } from "astro/config";
import { cpSync } from "node:fs";
cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/wasm", {
  recursive: true,
});
export default defineConfig({
  output: "static",
  devToolbar: { enabled: false },
  vite: { worker: { format: "iife" } },
});
