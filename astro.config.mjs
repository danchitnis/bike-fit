import { defineConfig } from "astro/config";
import { cpSync, existsSync } from "node:fs";
cpSync("node_modules/@mediapipe/tasks-vision/wasm", "public/wasm", {
  recursive: true,
});
export default defineConfig({
  output: "static",
  site: "https://bikefit.eelab.dev/",
  devToolbar: { enabled: false },
  vite: { worker: { format: "iife" } },
});
for (const file of [
  "ort.wasm.bundle.min.mjs",
  "ort-wasm-simd-threaded.mjs",
  "ort-wasm-simd-threaded.wasm",
])
  cpSync("node_modules/onnxruntime-web/dist/" + file, "public/wasm/" + file);

// Older builds staged an oversized FP32 copy here. Never ship both exports.
if (existsSync("public/models/offline.onnx")) {
  throw new Error(
    "Move the legacy public/models/offline.onnx outside public/ before building. Enhanced analysis now uses the packed 11-bit model.",
  );
}
