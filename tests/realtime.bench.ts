import { test, expect } from "@playwright/test";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { enhancedModel } from "../src/enhanced-model";
import type { Engine } from "../src/inference";
import type { Stats } from "../src/fit";

const frames = JSON.parse(
  readFileSync("training/fixtures/frames.json", "utf8"),
);
const enhanced =
  process.env.ENHANCED === "1" || process.argv.includes("--grep=enhanced");
const engines: Engine[] = enhanced
  ? ["mediapipe"]
  : ["mediapipe", "pretrained", "cycling"];
const clean = Array.from({ length: 20 }, (_, clip) => ({
  clip,
  rpm: 40 + 20 * (clip % 5),
  seconds: 45,
  scene: "clean",
}));
const extra = [
  "mirror",
  "tilt",
  "perspective",
  ...(enhanced
    ? ["installed", "shearX", "shearY", "decentered", "corrected"]
    : []),
  "wide",
  "fisheye",
  "occlusion",
  "shift",
  "variable",
  "long",
].map((scene) => ({
  scene,
  clip: 0,
  rpm: 80,
  seconds: scene === "long" ? 300 : 45,
}));
const lifecycle = enhanced
  ? ["cancel", "restart", "missing"].map((scene) => ({
      clip: 0,
      rpm: 60,
      seconds: 45,
      scene,
    }))
  : [];
const smoke = [{ scene: "smoke", clip: 0, rpm: 60, seconds: 5 }];
declare global {
  interface Window {
    runResult: {
      samples: unknown[];
      refined: unknown[];
      peak: number;
      retained: number;
      enhancedStats?: Stats;
      processed?: number;
      outcome?: string;
      error?: string;
      ready?: number;
      stats?: Stats;
      done?: number;
      captureEndedAt?: number;
      load?: number;
      delivered: number;
      drawn: number;
      memory: number[][];
      started?: number;
    };
  }
}

for (const { clip, rpm, seconds, scene } of [
  ...smoke,
  ...lifecycle,
  ...clean,
  ...extra,
]) {
  const { width, height, fold } = frames[clip * 24];
  const fps = clip % 2 ? 60 : 30,
    short = clip % 4 < 2 ? 720 : 1080;
  const w = width < height ? short : (short * 16) / 9,
    h = width < height ? (short * 16) / 9 : short;
  for (const engine of engines)
    test(`${enhanced ? "enhanced-" : ""}${scene}-${clip}-${engine}`, async ({
      page,
    }, info) => {
      test.setTimeout((seconds + 300) * 1000);
      const modelRequests: import("@playwright/test").Request[] = [];
      page.context().on("request", (request) => {
        if (new URL(request.url()).pathname === enhancedModel.path)
          modelRequests.push(request);
      });
      const spec = {
        enhanced,
        clip,
        engine,
        scene,
        rpm,
        seconds,
        fold: scene === "missing" ? -1 : fold,
        fps,
        w,
        h,
      };
      await page.addInitScript(({ engine, fold, enhanced, scene }) => {
        const out = (window.runResult = {
          samples: [],
          refined: [],
          peak: 0,
          retained: 0,
          delivered: 0,
          drawn: 0,
          memory: [],
        } as Window["runResult"]);
        let start = 0,
          id = 0;
        const row = document.createElement("canvas");
        row.width = 128;
        row.height = 1;
        const ctx = row.getContext("2d", { willReadFrequently: true })!;
        window.poseProbe = {
          enhanced: enhanced && scene !== "installed",
          memory(count, peak) {
            out.peak = Math.max(peak, out.peak);
            out.retained = count;
          },
          refined(frame) {
            out.refined.push({
              id: (out.samples as { t: number; id: number }[]).find(
                (x) => x.t === frame.t,
              )?.id,
              ...frame,
            });
          },
          engine,
          fold,
          loading() {
            start = performance.now();
          },
          ready(actual) {
            if (actual !== engine) out.error = "Unexpected fallback " + actual;
            out.ready = performance.now();
            out.load = out.ready - start;
          },
          error(reason) {
            out.error = reason;
          },
          complete(stats) {
            out.done = performance.now();
            out.captureEndedAt = Date.now();
            out.stats = stats;
          },
          tag(feed) {
            ctx.drawImage(feed, 0, 4, 128, 1, 0, 0, 128, 1);
            const data = ctx.getImageData(0, 0, 128, 1).data;
            id = 0;
            for (let i = 0; i < 16; i++)
              if (data[i * 32 + 16] > 127) id += 1 << i;
          },
          sample(t, end, found, valid, ms) {
            out.samples.push({
              id,
              t,
              end,
              valid,
              ms,
              side: found?.side,
              q: found?.frame.q,
              missing: found?.frame.missing,
              p: found?.frame.p,
            });
          },
        };
      }, spec);
      await page.goto("/");
      await page.evaluate(async ({ clip, w, h, fps, scene, rpm, seconds }) => {
        const c = document.createElement("canvas");
        c.width = w;
        c.height = h;
        const g = c.getContext("2d")!;
        const out = window.runResult;
        const imgs = await Promise.all(
          Array.from({ length: 24 }, async (_, i) => {
            const img = new Image();
            img.src =
              "/default/frame_" +
              String(clip * 24 + i).padStart(6, "0") +
              ".PNG";
            await img.decode();
            const frame = document.createElement("canvas");
            frame.width = w;
            frame.height = h;
            const ctx = frame.getContext("2d")!;
            const s = Math.min(w / img.width, h / img.height);
            ctx.translate(w / 2, h / 2);
            if (scene === "tilt") ctx.rotate(0.14);
            if (scene === "mirror") ctx.scale(-1, 1);
            if (scene === "perspective") ctx.transform(0.86, 0.075, 0, 1, 0, 0);
            if (scene === "shearX") ctx.transform(1, 0, 0.05, 1, 0, 0);
            if (scene === "shearY") ctx.transform(1, 0.05, 0, 1, 0, 0);
            ctx.drawImage(
              img,
              (-img.width * s) / 2,
              (-img.height * s) / 2,
              img.width * s,
              img.height * s,
            );
            if (
              scene === "wide" ||
              scene === "fisheye" ||
              scene === "decentered" ||
              scene === "corrected"
            ) {
              const cx = w * (scene === "decentered" ? 0.6 : 0.5),
                cy = h * (scene === "decentered" ? 0.45 : 0.5);
              const original = ctx.getImageData(0, 0, w, h).data;
              const result = ctx.createImageData(w, h);
              for (let y = 0; y < h; y++)
                for (let x = 0; x < w; x++) {
                  const a = x - cx,
                    b = y - cy;
                  const k =
                    1 +
                    ((a * a + b * b) / (w * w + h * h)) *
                      (scene === "wide" ? 1 : 3);
                  const u = Math.round(cx + a * k),
                    v = Math.round(cy + b * k);
                  if (u >= 0 && v >= 0 && u < w && v < h) {
                    const j = 4 * (v * w + u);
                    result.data.set(
                      original.subarray(j, j + 4),
                      4 * (y * w + x),
                    );
                  }
                }
              ctx.putImageData(result, 0, 0);
            }
            return frame;
          }),
        );
        navigator.mediaDevices.getUserMedia = async () => {
          const stream = c.captureStream(fps);
          const video = document.querySelector<HTMLVideoElement>("#feed")!;
          const count = () => {
            if (out.started) out.delivered++;
            if (stream.active) video.requestVideoFrameCallback(count);
          };
          video.requestVideoFrameCallback?.(count);
          let last = -1;
          const clock = setInterval(
            () => {
              if (!stream.active) {
                clearInterval(clock);
                return;
              }
              const now = performance.now();
              if (out.ready && !out.started) out.started = now;
              const id = out.started
                ? Math.floor(((now - out.started) * fps) / 1000)
                : 0;
              if (out.started && id === last) return;
              if (out.started) {
                last = id;
                out.drawn++;
              }
              const t = id / fps - 2;
              g.fillStyle = "#ddd";
              g.fillRect(0, 0, w, h);
              if (t >= 0 && t < seconds) {
                const phase =
                  scene === "variable"
                    ? Math.min(t, 20) * 12 + Math.max(0, t - 20) * 20
                    : (t * rpm) / 5;
                const shift = scene === "shift" ? Math.sin(t) * w * 0.05 : 0;
                g.drawImage(imgs[Math.floor(phase) % 24], shift, 0);
                if (scene === "occlusion" && t >= 18 && t < 19) {
                  g.fillStyle = "#222";
                  g.fillRect(0, h * 0.55, w, h * 0.45);
                }
              }
              for (let i = 0; i < 16; i++) {
                g.fillStyle = id & (1 << i) ? "white" : "black";
                g.fillRect(i * 8, 0, 8, 8);
              }
              const heap = (
                performance as Performance & {
                  memory?: { usedJSHeapSize: number };
                }
              ).memory;
              if (
                heap &&
                out.started &&
                now - (out.memory.at(-1)?.[0] ?? 0) > 2000
              )
                out.memory.push([now, heap.usedJSHeapSize]);
            },
            Math.max(4, Math.floor(500 / fps)),
          );
          return stream;
        };
      }, spec);
      await page.getByRole("button", { name: "Live fit", exact: true }).click();
      if (enhanced) await page.locator("#enhance").check();
      if (scene === "corrected") {
        await page.locator("#check-lens").click();
        await page.locator("#strength").fill("1.25");
        await page.locator("#optical-apply").click();
      } else await page.locator("#start").click();
      await page.waitForFunction(
        () => window.runResult.error || window.runResult.started,
        null,
        { timeout: 35000 },
      );
      await page.waitForFunction(
        (seconds) => {
          const o = window.runResult;
          return (
            o.error ||
            o.done ||
            performance.now() - o.started! > (seconds + 7) * 1000
          );
        },
        seconds,
        { timeout: (seconds + 12) * 1000 },
      );
      if (lifecycle.some((x) => x.scene === scene)) {
        await expect(page.locator("#result")).toBeVisible();
        if (scene === "missing")
          await expect(page.locator("#enhance-status")).toContainText(
            "unavailable",
            { timeout: 15000 },
          );
        else {
          await expect(page.locator("#cancel-enhance")).toBeVisible();
          await page.waitForFunction(() => window.runResult.refined.length > 0);
          if (scene === "restart") {
            await page.locator("#return").click();
            await page.locator("#start").click();
            await expect(page.locator("#stop")).toBeVisible();
            await page.locator("#stop").click();
            await page.locator("#latest").click();
          } else await page.locator("#cancel-enhance").click();
          await expect(page.locator("#enhance-status")).toContainText(
            "cancelled",
          );
        }
        expect(await page.evaluate(() => window.runResult.retained)).toBe(0);
        await expect(page.locator("#replay-toggle")).toBeVisible();
      }
      if (scene === "installed") {
        await expect(page.locator("#cancel-enhance")).toBeVisible();
        await page.locator("#save-ride").click();
      }
      if (enhanced && (await page.evaluate(() => !!window.runResult.stats))) {
        if (scene === "clean" && clip === 0) {
          await expect(page.locator("#cancel-enhance")).toBeVisible();
          await page
            .getByRole("button", { name: "Simulator", exact: true })
            .click();
          await page
            .getByRole("button", { name: "Live fit", exact: true })
            .click();
          await expect(page.locator("#result")).toBeVisible();
        }
        await page
          .locator("#cancel-enhance")
          .waitFor({ state: "hidden", timeout: 200000 });
        await page.evaluate(() => {
          const r = window.runResult;
          r.processed = performance.now() - r.done!;
          r.outcome = document.getElementById("enhance-status")!.textContent!;
        });
        if (scene !== "installed") await page.locator("#save-ride").click();
        const saved = await page.evaluate(
          () => JSON.parse(localStorage.getItem("bike-fit-v1")!)[0],
        );
        expect(JSON.stringify(saved)).not.toMatch(
          /"rgb"|"crop"|"image"|"pixels"/,
        );
        expect(
          await page.evaluate(() => window.runResult.peak * 192 * 256 * 3),
        ).toBeLessThan(128000000);
        if ((scene === "clean" && clip === 0) || scene === "installed")
          expect(saved.enhanced).toBeTruthy();
        if (scene === "installed" && !process.env.POSE_PRECISION) {
          expect(saved.enhanced.model).toBe("RTMPose Cycling · 11-bit v1");
          await expect(page.locator("#enhance-status")).toContainText("11-bit");
        }
        if (saved.enhanced) {
          await page.evaluate(
            (stats) => (window.runResult.enhancedStats = stats),
            saved.enhanced.stats,
          );
          await expect(page.locator("#enhanced-version")).toHaveAttribute(
            "aria-pressed",
            "true",
          );
          await page.locator("#live-version").click();
          await page.locator("#replay-toggle").click();
          await expect(page.locator("#replay")).toBeVisible();
          await page.locator("#replay-close").click();
          await page.locator("#enhanced-version").click();
        }
        expect(await page.evaluate(() => window.runResult.retained)).toBe(0);
      }
      if (enhanced && !(await page.evaluate(() => !!window.runResult.stats))) {
        await page.locator("#stop").click();
        expect(await page.evaluate(() => window.runResult.retained)).toBe(0);
      }
      const result = await page.evaluate(() => window.runResult);
      const recommendation = await page
        .locator("#recommendation")
        .textContent();
      let replay = false;
      if (result.stats && (await page.locator("#replay-toggle").isVisible())) {
        await page.locator("#replay-toggle").click();
        replay = await page.locator("#replay").isVisible();
      }
      const dir =
        process.env.POSE_BENCH_OUTPUT ||
        (enhanced ? ".validation/enhanced" : ".validation/live");
      mkdirSync(dir, { recursive: true });
      writeFileSync(
        dir + "/" + info.project.name + "-" + info.title + ".json",
        JSON.stringify({ ...spec, ...result, recommendation, replay }),
      );
      if (scene === "installed") {
        expect(replay).toBe(true);
        await page.reload();
        await page
          .getByRole("button", { name: "History", exact: true })
          .click();
        await expect(page.locator(".open-analysis")).toHaveCount(1);
        await page.locator(".open-analysis").click();
        await expect(page.locator("#enhanced-version")).toBeVisible();
        await expect(page.locator("#live-version")).toBeVisible();
        if (info.project.name === "chromium") {
          expect(modelRequests).toHaveLength(1);
          expect(modelRequests[0].timing().startTime).toBeGreaterThanOrEqual(
            result.captureEndedAt!,
          );
        }
      }
      expect(result.error).toBeUndefined();
      expect(result.samples.length).toBeGreaterThan(0);
    });
}
