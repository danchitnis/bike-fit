import { chromium } from "playwright";
import { readFileSync } from "node:fs";
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  if (process.env.MODEL)
    await page.route("**/pose.task", (r) =>
      r.fulfill({ path: ".validation/" + process.env.MODEL + ".task" }),
    );
  await page.route("**/bench/*", (r) =>
    r.fulfill({
      path: ".validation/default/" + r.request().url().split("/").pop(),
    }),
  );
  await page.goto("http://localhost:4321/");
  await page.waitForTimeout(1500);
  const results = await page.evaluate(
    async (xml) => {
      const { loadModel, extract } = await import("/src/model.ts");
      const { metrics } = await import("/src/fit.ts");
      const model = await loadModel();
      const doc = new DOMParser().parseFromString(xml, "text/xml");
      const tasks = [...doc.querySelectorAll("task")].map(
        (n) => n.querySelector("id").textContent,
      );
      const low = [],
        errors = [];
      let accepted = 0,
        detected = 0,
        correct = 0;
      for (let i = 0; i < 480; i++) {
        const img = new Image();
        img.src = "/bench/frame_" + String(i).padStart(6, "0") + ".PNG";
        await img.decode();
        const f = doc.querySelector(
          'track[task_id="' +
            tasks[Math.floor(i / 24)] +
            '"] skeleton[frame="' +
            i +
            '"]',
        );
        const result = model.detectForVideo(img, i * 100).landmarks[0];
        if (!result) continue;
        detected++;
        const { frame, side } = extract(result, img.width, img.height, i);
        if (frame.q < 0.65) continue;
        accepted++;
        const label = side ? "right_" : "left_",
          p = {};
        for (const name of Object.keys(frame.p)) {
          const node = f.querySelector(
            '[label="' + label + (name === "toe" ? "foot_index" : name) + '"]',
          );
          if (!node) {
            p[name] = { x: 0, y: 0 };
            continue;
          }
          if (
            ["hip", "knee", "ankle"].includes(name) &&
            node.getAttribute("occluded") === "1"
          )
            break;
          const [x, y] = node.getAttribute("points").split(",").map(Number);
          p[name] = { x, y };
        }
        if (!p.ankle) continue;
        correct++;
        errors.push(Math.abs(metrics(p).knee - metrics(frame.p).knee));
        if (metrics(p).knee < 50) low.push(errors.at(-1));
      }
      errors.sort((a, b) => a - b);
      low.sort((a, b) => a - b);
      return {
        n: low.length,
        lowMedian: low[Math.floor(low.length * 0.5)],
        low90: low[Math.floor(low.length * 0.9)],
        detected,
        accepted,
        correct,
        median: errors[Math.floor(errors.length / 2)],
        p90: errors[Math.floor(errors.length * 0.9)],
        mean: errors.reduce((a, b) => a + b, 0) / errors.length,
      };
    },
    readFileSync(".validation/annotations.xml", "utf8"),
  );
  console.log(results);
} finally {
  await browser.close();
}
