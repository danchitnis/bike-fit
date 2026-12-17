// Diagnostic only. One independent prediction per image. No playback clock.
import { chromium, webkit, firefox } from "playwright";
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const precision = process.env.POSE_PRECISION;
if (
  precision &&
  !["fp32", "fp16", "mixed", "int8", "packed11"].includes(precision)
)
  throw Error("Invalid precision");
const finalCheck = process.argv.includes("--final");
const offline = !!precision || finalCheck || process.argv.includes("--offline");
const guides = offline
  ? new Map(
      JSON.parse(readFileSync("training/offline-input/mediapipe.json")).map(
        ({ frame, landmarks }) => [frame, landmarks],
      ),
    )
  : null;
const frames = JSON.parse(readFileSync("training/fixtures/frames.json"));
const script =
  "/_astro/" +
  readdirSync("dist/_astro").find((f) => /^pose\.worker-.*\.js$/.test(f));
const portFinder = createServer().listen(0, "127.0.0.1");
await once(portFinder, "listening");
const port = portFinder.address().port;
await new Promise((resolve) => portFinder.close(resolve));
const server = spawn("python3", ["training/serve.py", "--port", String(port)], {
  env: { ...process.env, POSE_BENCH: "1" },
  stdio: "ignore",
});
let browser;
try {
  const url = "http://127.0.0.1:" + port;
  for (let i = 0; i < 50; i++) {
    if (server.exitCode !== null) throw Error("Test server stopped");
    if (
      await fetch(url).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    await delay(100);
  }
  const target = { chromium, webkit, firefox }[
    process.env.POSE_BROWSER || "chromium"
  ];
  if (!target) throw Error("Unknown browser");
  if (target !== chromium && !finalCheck)
    throw Error("Use --final for browser compatibility checks");
  browser = await target.launch();
  const page = await browser.newPage();
  await page.goto(url);
  mkdirSync(".validation/stills", { recursive: true });
  for (const engine of offline
    ? ["cycling"]
    : ["mediapipe", "pretrained", "cycling"]) {
    const rows = [];
    for (let fold = 0; fold < (finalCheck ? 1 : 5); fold++) {
      const results = await page.evaluate(
        async ({
          engine,
          fold,
          script,
          ids,
          offline,
          finalCheck,
          precision,
        }) => {
          let worker;
          const send = (data) =>
            new Promise((resolve, reject) => {
              const timer = setTimeout(
                () => reject(Error("Timed out waiting for pose")),
                15000,
              );
              worker.onerror = (err) => {
                clearTimeout(timer);
                reject(Error(err.message));
              };
              worker.onmessage = ({ data }) => {
                clearTimeout(timer);
                if (data.error || data.engine !== engine)
                  reject(Error(data.error || "Unexpected engine"));
                else resolve(data);
              };
              worker.postMessage(data, data.image ? [data.image] : []);
            });
          const out = [];
          try {
            for (const { frame, guide } of ids) {
              // A fresh MediaPipe instance removes the video tracker's temporal state.
              if (!worker || engine === "mediapipe") {
                worker?.terminate();
                worker = new Worker(script);
                await send({
                  init: true,
                  engine,
                  fold: finalCheck ? undefined : fold,
                  benchmark: true,
                  offline,
                });
              }
              const img = new Image();
              img.src =
                "/default/frame_" + String(frame).padStart(6, "0") + ".PNG";
              await img.decode();
              const image = await createImageBitmap(img);
              const t = performance.now();
              const result = await send({
                image,
                t,
                guide,
                compareViews: offline && !finalCheck && !precision,
              });
              out.push({
                frame,
                ...(offline
                  ? { single: result.single ?? null, ms: performance.now() - t }
                  : {}),
                landmarks: result.landmarks ?? null,
              });
            }
          } finally {
            worker?.terminate();
          }
          return out;
        },
        {
          engine,
          fold,
          script,
          offline,
          finalCheck,
          precision,
          ids: frames
            .filter((f) => (finalCheck ? f.frame % 24 === 0 : f.fold === fold))
            .map((f) => ({ frame: f.frame, guide: guides?.get(f.frame) })),
        },
      );
      rows.push(...results);
      console.log(engine, fold, results.filter((r) => r.landmarks).length);
    }
    if (finalCheck) {
      const valid = rows.filter(
        (r) =>
          r.landmarks &&
          [25, 26].some(
            (i) =>
              r.landmarks[i].visibility >= 0.65 &&
              Number.isFinite(r.landmarks[i].x),
          ),
      );
      if (rows.length !== 20 || !valid.length)
        throw Error("No finite knee predictions");
      console.log(
        "Final model smoke only",
        valid.length,
        "of",
        rows.length,
        "frames with knee detections",
      );
      continue;
    }
    if (rows.length !== 480) throw Error("Missing frames");
    writeFileSync(
      ".validation/stills/" +
        (precision || (offline ? "offline" : engine)) +
        ".json",
      JSON.stringify(rows),
    );
  }
} finally {
  await browser?.close();
  server.kill();
}
