// Independent still images: no temporal tracking or previous-frame state.
import { chromium } from "playwright";
import { build } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
const compiled = await build({
  configFile: false,
  logLevel: "error",
  build: {
    write: false,
    minify: false,
    lib: {
      entry: resolve("tests/optics-browser.mjs"),
      name: "Bench",
      formats: ["iife"],
    },
  },
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.route("**/*", async (r) => {
    const path = new URL(r.request().url()).pathname;
    if (path === "/")
      return r.fulfill({ body: "<html></html>", contentType: "text/html" });
    if (path.startsWith("/frame_"))
      return r.fulfill({ path: ".validation/default" + path });
    if (path.startsWith("/wasm/") || path === "/pose.task")
      return r.fulfill({ path: "public" + path });
    return r.abort();
  });
  await page.goto("https://optics.test/");
  await page.addScriptTag({ content: compiled[0].output[0].code });
  page.on("console", (m) => {
    if (m.type() === "log") console.log(m.text());
  });
  const { rows, summary, examples } = await page.evaluate(
    async ({ xml, count }) => window.Bench.run(xml, count),
    {
      xml: readFileSync(".validation/annotations.xml", "utf8"),
      count: Number(process.env.COUNT || 80),
    },
  );
  console.table(summary);
  const paired = [];
  for (const [a, b] of [
    ["original", "combined"],
    ["fisheye", "fisheyeCorrect"],
    ["combined", "combinedCorrect"],
    ["wide", "wideCrop"],
    ["wideFish", "wideFishCrop"],
  ]) {
    const delta = [];
    for (const r of rows.filter((r) => r.name === a && r.error !== null)) {
      const s = rows.find(
        (s) =>
          s.name === b && s.i === r.i && s.side === r.side && s.error !== null,
      );
      if (s) delta.push(s.error - r.error);
    }
    delta.sort((x, y) => x - y);
    paired.push({
      a,
      b,
      n: delta.length,
      improved: delta.filter((e) => e < 0).length,
      medianChange:
        (delta[delta.length >> 1] + delta[(delta.length - 1) >> 1]) / 2,
    });
  }
  console.table(paired);
  const labels = {
    original: "Original",
    roll12: "Roll 12°",
    yaw25: "Yaw 25°",
    pitch20: "Pitch 20°",
    fisheye: "Fisheye",
    combined: "Tilt + fisheye",
    combinedCorrect: "Tilt after lens correction",
    fisheyeCorrect: "Fisheye after correction",
  };
  const cards = examples.map(
    ({ i, name, photo, knee, ref, ok, detected }) =>
      `<article><h3>${labels[name]}</h3><img src="${photo}" alt="Frame ${i}"><p>${!detected ? "No detection" : !ok ? "Rejected" : knee === null ? "No reference" : knee.toFixed(1) + "° measured · " + ref.toFixed(1) + "° labelled<br>Absolute error " + Math.abs(knee - ref).toFixed(1) + "°"}</p></article>`,
  );
  writeFileSync(
    ".validation/optics.html",
    `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width, initial-scale=1"><title>Bike Fit · Camera tests</title>
  <style>body{font:16px/1.5 system-ui;background:#0c1724;color:#effaff;margin:4vw}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(270px,100%),1fr));gap:14px}article{background:#192f43;padding:14px;border-radius:16px}img{width:100%;height:280px;object-fit:contain}h3,p{margin:4px 0}h2,a{color:#7dd3fc}</style>
  <h1>Bike Fit · Camera tests</h1><p>Blue lines show the model’s selected leg. Knee flexion is compared with the original 2D annotation for that side. These examples include missed detections. Tilt and lens effects are simulated.</p>
  <p>Images adapted from <a href="https://zenodo.org/records/20800829">Vella & Guillaumier, Cycling Pose Estimation Dataset</a> · <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a></p>
  ${[...new Set(examples.map((x) => x.i))].map((i) => `<h2>Frame ${i}</h2><main>${cards.filter((_, j) => examples[j].i === i).join("")}</main>`).join("")}`,
  );

  writeFileSync(
    ".validation/optics.json",
    JSON.stringify({ rows, summary, paired }, null, 2),
  );
} finally {
  await browser.close();
}
