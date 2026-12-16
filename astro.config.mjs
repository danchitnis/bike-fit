import { defineConfig } from "astro/config";
import { cpSync, existsSync } from "node:fs";
cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/wasm", {
  recursive: true,
});
export default defineConfig({
  output: "static",
  devToolbar: { enabled: false },
  vite: { worker: { format: "iife" } },
});
for (const file of [
  "ort.wasm.bundle.min.mjs",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
])
  cpSync("node_modules/onnxruntime-web/dist/" + file, "public/wasm/" + file);

const offline = "training/offline-final/offline.onnx";
if (existsSync(offline)) cpSync(offline, "public/models/offline.onnx");
