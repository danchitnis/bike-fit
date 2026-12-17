import { test, expect } from "@playwright/test";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { enhancedModel } from "../src/enhanced-model";
import { expected } from "./expected";
test("all simulations and adjustment history stay local", async ({ page }) => {
  const bad: string[] = [];
  page.on("request", (req) => {
    if (
      !req.url().startsWith("http://127.0.0.1:4371/") ||
      req.method() !== "GET"
    )
      bad.push(req.url());
  });
  page.on("pageerror", (err) => bad.push(err.message));
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw Error("Unwanted camera");
    };
  });
  await page.goto("/");
  await page.locator("#motion").click();
  await page.locator("#phase").fill("70");
  await page.waitForTimeout(300);
  await page.screenshot({
    path: test.info().outputPath("desktop.png"),
    fullPage: true,
  });
  for (const [i, result] of expected.entries()) {
    await page.locator("#scenario").selectOption(String(i));
    await page.locator("#analyse").click();
    await expect(page.locator("#recommendation")).toHaveText(result);
    await expect(page.locator("#diagram")).toBeVisible();
    await expect(page.locator("#measurements")).not.toBeVisible();
    if ([1, 2, 3, 4, 5, 6, 7, 8, 9, 0].includes(i)) {
      if (i) {
        const amount = [
          "",
          "−5",
          "+5",
          "−5",
          "+5",
          "+5",
          "−5",
          "−5",
          "+5",
          "−2.5",
        ][i];
        await expect(page.locator("#delta")).toHaveText(amount + " mm");
        await expect(page.locator("#delta")).toBeVisible();
        const image = () =>
          page
            .locator("#diagram")
            .evaluate((c: HTMLCanvasElement) => c.toDataURL());
        const proposed = await image();
        await page.locator("#before").click();
        await expect(page.locator("#delta")).toBeHidden();
        expect(await image()).not.toEqual(proposed);
        await page.locator("#after").click();
        expect(await image()).toEqual(proposed);
      }
      if (test.info().project.name === "chromium")
        await page.screenshot({
          path: test.info().outputPath("fit" + i + ".png"),
        });
    }
    await page.locator("#return").click();
  }
  await page.locator("#scenario").selectOption("2");
  await page.locator("#analyse").click();
  await page.getByText("Apply trial & reanalyse").click();
  await expect(page.locator("#nheight")).toHaveValue("695");
  await expect(page.locator("#result")).toContainText("Previous minimum");
  await page.getByText("History", { exact: true }).click();
  await page.locator("#save").click();
  await page.reload();
  await page.getByText("History", { exact: true }).click();
  await expect(page.locator("#records article").first()).toContainText(
    "695 mm",
  );
  await page.getByRole("button", { name: "Research", exact: true }).click();
  await expect(page.locator("#research a")).toHaveCount(10);
  expect(bad).toEqual([]);
});
test("mobile layout, adjustments and camera denial", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      throw new Error("denied");
    };
  });
  await page.goto("/");
  await page.locator("#motion").click();
  await page.locator("#phase").fill("70");
  await page.waitForTimeout(200);
  await page.screenshot({
    path: test.info().outputPath("mobile.png"),
    fullPage: true,
  });
  for (const id of ["height", "offset", "stack", "reach"]) {
    const value = await page.locator("#" + id).getAttribute("min");
    await page.locator("#" + id).fill(value!);
    await expect(page.locator("#n" + id)).toHaveValue(value!);
  }
  await page.getByText("160", { exact: true }).click();
  await expect(page.locator("#crank [aria-pressed=true]")).toHaveText("160");
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  await page.locator("#start").click();
  await expect(page.locator("#status")).toContainText("Camera unavailable");
  await expect(page.locator("#nheight")).toHaveValue("");
});
test("real inference on a fake camera stream and track cleanup", async ({
  page,
  browserName,
}) => {
  const fixture = ".validation/default/frame_000000.PNG";
  const real = existsSync(fixture);
  if (real)
    await page.route("**/frame_*.PNG", (r) =>
      r.fulfill({
        path: ".validation/default/" + r.request().url().split("/").pop(),
      }),
    );
  const bad: string[] = [];
  page.on("request", (req) => {
    if (
      req.url().includes(".onnx") ||
      req.url().includes("/wasm/ort") ||
      !req.url().startsWith("http://127.0.0.1:4371/") ||
      req.method() !== "GET"
    )
      bad.push(req.url());
  });
  page.on("pageerror", (err) => bad.push(err.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 280));
  });
  await page.goto("/");
  await page.evaluate(
    async ([usePhoto, moving]) => {
      const c = document.createElement("canvas");
      c.width = 720;
      c.height = 720;
      const g = c.getContext("2d")!;
      const imgs = await Promise.all(
        Array.from(
          { length: usePhoto ? (moving ? 24 : 1) : 0 },
          async (_, i) => {
            const img = new Image();
            img.src = "/frame_" + String(i).padStart(6, "0") + ".PNG";
            await img.decode();
            return img;
          },
        ),
      );
      if (usePhoto) c.height = (imgs[0].height * 720) / imgs[0].width;
      let index = 0;
      navigator.mediaDevices.getUserMedia = async (options) => {
        const video = options?.video;
        if (
          video &&
          typeof video === "object" &&
          JSON.stringify(video.facingMode ?? "").includes("user")
        )
          document.documentElement.dataset.front = "true";
        const stream = c.captureStream(20);
        const timer = setInterval(() => {
          g.fillStyle = "white";
          g.fillRect(0, 0, c.width, c.height);
          if (
            usePhoto &&
            document.documentElement.hasAttribute("data-riding") &&
            !document.documentElement.hasAttribute("data-dismounted")
          )
            g.drawImage(imgs[index++ % imgs.length], 0, 0, c.width, c.height);
          if (!stream.active) clearInterval(timer);
        }, 85);
        return stream;
      };
    },
    [real, browserName !== "firefox"],
  );
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  await page.locator("#start").click();
  await expect(page.locator("#signal")).toHaveText("Get on & ride", {
    timeout: 25000,
  });
  await expect(page.locator("html")).toHaveAttribute("data-front", "true");
  await expect(page.locator("#progress")).toHaveAttribute("value", "0");
  await expect(page.locator("#processed")).toBeHidden();
  // While the camera is empty, the live canvas must be completely clear.
  expect(
    await page.locator("#tracking").evaluate((c: HTMLCanvasElement) => {
      const video = document.querySelector("video")!;
      return (
        c.width === video.videoWidth &&
        c.height === video.videoHeight &&
        !c
          .getContext("2d")!
          .getImageData(0, 0, c.width, c.height)
          .data.some((x) => x !== 0)
      );
    }),
  ).toBe(true);
  await page.evaluate(() =>
    document.documentElement.setAttribute("data-riding", ""),
  );
  await expect(page.locator("#status")).toContainText(
    real ? "Tracking" : "Show your side",
    { timeout: 25000 },
  );
  const track = await page
    .locator("video")
    .evaluateHandle(
      (v: HTMLVideoElement) => (v.srcObject as MediaStream).getTracks()[0],
    );
  if (real && browserName !== "firefox") {
    await expect(page.locator("#finish")).toBeHidden();
    await expect(page.locator("#duration")).toContainText("Settling in");
    await expect(page.locator("#cycles")).toContainText("Excluded");
    await expect(page.locator("#signal")).toHaveText("Averaging", {
      timeout: 25000,
    });
    await expect(page.locator("#signal")).toHaveText("Ready", {
      timeout: 60000,
    });
    expect(
      await page
        .locator("#progress")
        .evaluate((p: HTMLProgressElement) => p.value),
    ).toBe(30000);
    await expect(page.locator("#finish")).toBeVisible();
    await page.evaluate(() =>
      document.documentElement.setAttribute("data-dismounted", ""),
    );
    await expect(page.locator("#result")).toBeVisible({ timeout: 10000 });
    expect(await track.evaluate((t) => t.readyState)).toBe("ended");
    await expect(page.locator("#ride-duration")).toContainText("s averaged");
    await expect(page.locator("#result")).toContainText("Knee flexion");
    await page.screenshot({ path: test.info().outputPath("done.png") });
    const summary = await page.locator("#ride-duration").innerText();
    await page.getByText("Simulator", { exact: true }).click();
    await page.getByRole("button", { name: "Live fit", exact: true }).click();
    await expect(page.locator("#ride-duration")).toBeVisible();
    await expect(page.locator("#ride-duration")).toHaveText(summary);
    await page.locator("#save-ride").click();
    await page.reload();
    await page.getByText("History", { exact: true }).click();
    await expect(page.locator("#records article")).toHaveCount(1);
    await page.getByText("View analysis", { exact: true }).click();
    await expect(page.locator("#ride-duration")).toHaveText(summary);
    await expect(page.locator("#save-ride")).toBeDisabled();
    await page.locator("#replay-toggle").click();
    await expect(page.locator("#replay-play")).toHaveText("Pause");
    await page.locator("#replay-time").fill("12500");
    await expect(page.locator("#replay-clock")).toContainText("12.50 s");
    await expect(page.locator("#replay-play")).toHaveText("Play");
    await page.locator("#replay-next").click();
    expect(
      Number(await page.locator("#replay-time").inputValue()),
    ).toBeGreaterThan(12500);
    await expect(page.locator("#replay-knee")).toContainText("°");
    await page.screenshot({ path: test.info().outputPath("replay.png") });
    await page.locator("#replay-close").click();
    await expect(page.locator("#replay")).toBeHidden();
    await page.locator("#return").click();
    await expect(page.locator("#records article")).toHaveCount(1);
  }

  if (!real || browserName === "firefox") {
    await page.locator("#stop").click();
    expect(await track.evaluate((t) => t.readyState)).toBe("ended");
  }
  expect(bad).toEqual([]);
});

test("social previews and discovery use the public site", async ({ page }) => {
  await page.goto("/");
  const site = "https://bikefit.eelab.dev/";
  await expect(page).toHaveTitle(/Bike Fit.*Open-source/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    site,
  );
  for (const tag of ['meta[property="og:image"]', 'meta[name="twitter:image"]'])
    await expect(page.locator(tag)).toHaveAttribute(
      "content",
      site + "bike-fit.png",
    );
  const schema = await page
    .locator('script[type="application/ld+json"]')
    .innerText();
  expect(JSON.parse(schema).url).toBe(site);
  expect(
    await page.evaluate(async () => {
      const image = new Image();
      image.src = "/bike-fit.png";
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }),
  ).toEqual([1200, 630]);
  expect(await (await page.request.get("/robots.txt")).text()).toContain(
    site + "sitemap.xml",
  );
  expect(await (await page.request.get("/sitemap.xml")).text()).toContain(
    `<loc>${site}</loc>`,
  );
});

test("theme follows the system and remembers overrides", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  const root = page.locator("html"),
    menu = page.getByLabel("Theme");
  await expect(menu).toHaveValue("system");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.locator("#motion").click();
  await page.locator("#phase").fill("70");
  await page.waitForTimeout(150);
  await page.screenshot({
    path: test.info().outputPath("dark.png"),
    fullPage: true,
  });
  await page.emulateMedia({ colorScheme: "light" });
  await expect(root).toHaveAttribute("data-theme", "light");
  await menu.selectOption("dark");
  await page.reload();
  await expect(menu).toHaveValue("dark");
  await expect(root).toHaveAttribute("data-theme", "dark");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.screenshot({
    path: test.info().outputPath("dark-mobile.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(375);
  await menu.selectOption("light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root).toHaveAttribute("data-theme", "light");
  await menu.selectOption("system");
  await expect(root).toHaveAttribute("data-theme", "dark");
});
test("mobile adjustment diagram and evidence", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto("/");
  await page.locator("#scenario").selectOption("1");
  await page.locator("#analyse").click();
  await expect(page.locator("#from")).toHaveText("765 mm");
  await expect(page.locator("#to")).toHaveText("760 mm");
  await expect(page.locator("#sources a").first()).toHaveAttribute(
    "href",
    /34706617/,
  );
  await expect(page.locator("#trial")).toBeInViewport();
  await page.screenshot({
    path: test.info().outputPath("result-mobile.png"),
    fullPage: true,
  });
  await page.locator("#numbers summary").click();
  await expect(page.locator("#measurements")).toBeVisible();
  await page.locator("#return").click();
  await expect(page.locator("#bike")).toBeVisible();
});
test("bar selection sets hand placement and separates repeat measurements", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#motion").click();
  await expect(page.locator("#grip")).toContainText("brake hoods");
  await expect(page.locator("#sim-bars #hood-view")).toBeVisible();
  await page.locator("#analyse").click();
  await page.locator("#return").click();
  await page.getByRole("button", { name: "Flat bars" }).click();
  await expect(page.locator("#grip")).toContainText("outer grips");
  await expect(page.locator("#hood-view")).toBeHidden();
  await page.locator("#scenario").selectOption("2");
  await page.screenshot({
    path: test.info().outputPath("flat.png"),
    fullPage: true,
  });
  await page.locator("#analyse").click();
  await expect(page.locator("#measurements")).toContainText(
    "Flat bars · Grips",
  );
  await expect(page.locator("#measurements")).not.toContainText(
    "Previous minimum",
  );
  await expect(page.locator("#delta")).toHaveText("+5 mm");
  await page.setViewportSize({ width: 360, height: 790 });
  await page.screenshot({
    path: test.info().outputPath("flat-adjust.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  await expect(page.locator("#live-bars #grip")).toContainText("outer grips");
  await page.getByRole("button", { name: "Drop bars" }).click();
  await expect(page.locator("#live-bars #grip")).toContainText("brake hoods");
  await expect(page.locator("#live-bars #hood-view")).toBeInViewport();
  await expect(page.locator("#tight")).toHaveCount(0);
  await expect(page.locator("#lens-help")).toContainText("full frame");
  await expect(page.locator("#start")).toBeInViewport();
  await page.screenshot({ path: test.info().outputPath("live-guide.png") });
});

test("check lens shows the actual processed view before hands-free capture", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 360;
      const ctx = c.getContext("2d")!;
      const stream = c.captureStream(15);
      const timer = setInterval(() => {
        if (!stream.active) return clearInterval(timer);
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, 640, 360);
        ctx.fillStyle = "black";
        ctx.fillRect(0, 0, 50, 360);
      }, 65);
      return stream;
    };
  });
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  await page.locator("#check-lens").click();
  await expect(page.locator("#optics")).toBeVisible();
  await page.locator("#strength").fill("1.2");
  const processed = page.locator("#processed");
  await expect(processed).toBeVisible({ timeout: 25000 });
  await expect
    .poll(() =>
      processed.evaluate(
        (c: HTMLCanvasElement) =>
          c.getContext("2d")!.getImageData(10, 180, 1, 1).data[0],
      ),
    )
    .toBeGreaterThan(200);
  await expect(page.locator("#cue")).toBeHidden();
  await page.locator("#original").click();
  await expect(processed).toBeHidden();
  await page.locator("#original").click();
  await page.locator("#zoom").fill("1.25");
  await expect(page.locator("#auto-frame")).toHaveCount(0);
  await expect(processed).toHaveAttribute("width", "512");
  await expect(page.locator("#tracking")).toHaveAttribute("width", "512");
  await page.screenshot({ path: test.info().outputPath("optics.png") });
  await page.locator("#optical-apply").click();
  await expect(page.locator("#status")).toContainText("Waiting for a rider", {
    timeout: 20000,
  });
  await expect(processed).toBeVisible();
  await page.locator("#stop").click();
  await expect(processed).toBeHidden();
  await expect(processed).toHaveAttribute("width", "0");
});

test("lists newly connected cameras and switches to the exact selected video input", async ({
  page,
}) => {
  await page.goto("/");
  await page.evaluate(() => {
    const devices = navigator.mediaDevices;
    const root = document.documentElement;
    devices.enumerateDevices = async () =>
      [
        { kind: "videoinput", deviceId: "internal", label: "Built-in camera" },
        { kind: "audioinput", deviceId: "mic", label: "Microphone" },
        ...(root.hasAttribute("data-phone")
          ? [
              {
                kind: "videoinput",
                deviceId: "external",
                label: "iPhone Camera",
              },
            ]
          : []),
      ] as MediaDeviceInfo[];
    devices.getUserMedia = async (options) => {
      const video = options?.video as MediaTrackConstraints;
      const id =
        ((video.deviceId as ConstrainDOMStringParameters)?.exact as string) ||
        "internal";
      root.dataset.source = id;
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d")!;
      const stream = canvas.captureStream(10);
      stream.getVideoTracks()[0].getSettings = () => ({ deviceId: id });
      stream.getVideoTracks()[0].getCapabilities = () => ({});
      const timer = setInterval(() => {
        if (!stream.active) return clearInterval(timer);
        ctx.fillRect(0, 0, 300, 150);
      }, 60);
      return stream;
    };
  });
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  await page.locator("#start").click();
  const picker = page.getByLabel("Camera source");
  await expect(picker).toHaveValue("internal");
  await expect(picker.locator("option[value=mic]")).toHaveCount(0);
  const first = await page
    .locator("#feed")
    .evaluateHandle(
      (v: HTMLVideoElement) => (v.srcObject as MediaStream).getVideoTracks()[0],
    );
  await page.evaluate(() => {
    document.documentElement.dataset.phone = "yes";
    navigator.mediaDevices.dispatchEvent(new Event("devicechange"));
  });
  await page.locator("#camera-edit").click();
  await expect(page.locator("#camera-note")).toContainText(
    "no adjustable settings",
  );
  await expect(page.locator("#camera-zoom")).toHaveCount(0);
  await picker.selectOption({ label: "iPhone Camera" });
  await expect(page.locator("html")).toHaveAttribute("data-source", "external");
  await expect(picker).toHaveValue("external");
  await expect(page.locator("#camera-panel")).toBeVisible();
  await expect(page.locator("#camera-format")).toContainText("300 × 150");
  expect(await first.evaluate((track) => track.readyState)).toBe("ended");
  await page.locator("#stop").click();
  await expect(picker).toBeHidden();
});

import { Ride, sample, defaults, advise, keys } from "../src/fit";
test("reopen an older summary and inspect a newer joint replay on a phone", async ({
  page,
}) => {
  const ride = new Ride();
  for (const frame of sample(defaults)) ride.push(frame);
  const stats = ride.progress.stats!;
  const session = {
    live: true,
    source: "Camera",
    bike: { bars: "flat" },
    feedback: "Comfortable",
    markings: "",
    at: "Earlier",
    stats,
    advice: advise(stats, 0, keys.slice(), {}, undefined, true),
  };
  await page.setViewportSize({ width: 360, height: 780 });
  await page.goto("/");
  await page.evaluate(
    (sessions) => localStorage.setItem("bike-fit-v1", JSON.stringify(sessions)),
    [
      {
        ...session,
        at: "Today",
        track: ride.replay(stats.ms),
        stats: { ...stats, shoulder: undefined },
      },
      session,
    ],
  );
  await page.reload();
  const metricsLabels = await page
    .locator("#metrics .readouts span")
    .allTextContents();
  expect(metricsLabels).toHaveLength(6);
  const chart = (selector: string) =>
    page
      .locator(selector)
      .evaluate((canvas: HTMLCanvasElement) => canvas.toDataURL());
  await page.locator("#phase").fill("70");
  await expect(page.locator("#deg")).toHaveText("70°");
  await expect(page.locator("#motion")).toHaveAccessibleName("Play");
  await expect(page.locator("#v0")).toContainText("°");
  const sim = await chart("#plot0");
  await page.locator("#prev").click();
  await expect.poll(() => chart("#plot0")).not.toEqual(sim);
  await page.locator("#next").click();
  await expect.poll(() => chart("#plot0")).toEqual(sim);
  await page.getByText("History", { exact: true }).click();
  await page.locator(".open-analysis").last().click();
  await expect(page.locator("#replay-toggle")).toBeHidden();
  await expect(page.locator("#replay-note")).toContainText("measurements only");
  await page.locator("#return").click();
  await page.locator(".open-analysis").first().click();
  await page.locator("#replay-toggle").click();
  await expect(page.locator("#shoulder-value")).toContainText("°");
  await expect(page.locator("#replay-shoulder")).toContainText("°");
  await page.locator("#replay-rate").selectOption("0.25");
  await page.locator("#replay-time").fill("6000");
  await expect(page.locator("#replay-clock")).toContainText("6.00 s");
  await expect(page.locator("#replay-metrics .readouts span")).toHaveText(
    metricsLabels,
  );
  await expect(page.locator("#replay-rpm")).toHaveText("80 rpm");
  const graphs = page.locator("#replay-metrics canvas");
  expect(
    await graphs.evaluateAll(
      (plots: HTMLCanvasElement[]) =>
        plots.filter((c) =>
          c
            .getContext("2d")!
            .getImageData(0, 0, c.width, c.height)
            .data.some((n) => n > 0),
        ).length,
    ),
  ).toBe(6);
  const graph = await chart("#replay-plot0");
  await page.locator("#replay-time").fill("6220");
  expect(await chart("#replay-plot0")).not.toEqual(graph);
  await page.locator("#replay-time").fill("6000");
  expect(await chart("#replay-plot0")).toEqual(graph);
  await page.locator("#replay-prev").click();
  expect(Number(await page.locator("#replay-time").inputValue())).toBeLessThan(
    6000,
  );
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  const poseImage = () =>
    page
      .locator("#replay-pose")
      .evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const combined = await poseImage();
  const angle = await page.locator("#replay-knee").textContent();
  await page.locator("#avatar").uncheck();
  expect(await poseImage()).not.toEqual(combined);
  await page.locator("#landmarks").uncheck();
  await expect(page.locator("#avatar")).toBeChecked();
  expect(await poseImage()).not.toEqual(combined);
  await expect(page.locator("#replay-knee")).toHaveText(angle!);
  await page.locator("#landmarks").check();
  expect(await poseImage()).toEqual(combined);
  await page.screenshot({ path: test.info().outputPath("mobile-replay.png") });
  await page.getByText("History", { exact: true }).click();
  await expect(page.locator("#records article")).toHaveCount(2);
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  await expect(page.locator("#replay")).toBeHidden();
  await page.locator("#return").click();
  await page.locator("#latest").click();
  await expect(page.locator("#replay-toggle")).toBeVisible();
});

test("a near-boundary saved ride shows the full analysis and comparison without requiring a retake", async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: "dark" });
  const stats = {
    min: 41.16,
    max: 106.7,
    hip: 62.4,
    torso: 39.8,
    elbow: 18.4,
    ankle: 95,
    rock: 6.4,
    mad: 0.9,
    count: 48,
    ms: 36000,
    rpm: 80,
  };
  const entry = {
    at: "Test",
    source: "Camera",
    live: true,
    bike: { bars: "drop" },
    feedback: "Comfortable",
    markings: "",
    stats,
    advice: { title: "Recheck before adjusting", why: "Legacy advice", ref: 1 },
  };
  await page.goto("/");
  await page.evaluate(
    (data) => localStorage.setItem("bike-fit-v1", JSON.stringify(data)),
    [entry, { ...entry, stats: { ...stats, min: 46.24 } }],
  );
  await page.reload();
  await page.getByText("History", { exact: true }).click();
  await page.locator(".open-analysis").first().click();
  await expect(page.locator("#recommendation")).toHaveText(
    "Keep your saddle height for now",
  );
  await expect(page.locator("#hint")).toContainText("1.2° above");
  await expect(page.locator("#knee-value")).toHaveText("41.2°");
  await expect(page.locator("#knee-previous")).toContainText("5.0° less bend");
  await expect(page.locator("#flexion-range")).toBeVisible();
  await expect(page.locator("#hip-value")).toHaveText("62.4°");
  await expect(page.locator("#shoulder-value")).toHaveText("—");
  await expect(page.locator("#ride-knee")).toContainText("0.9°");
  await expect(page.locator("#diagram")).toBeHidden();
  await page.screenshot({
    path: test.info().outputPath("report.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await expect(page.locator("#recommendation")).toBeInViewport();
  expect(
    await page.evaluate(() => document.body.scrollWidth),
  ).toBeLessThanOrEqual(360);
  await page.screenshot({
    path: test.info().outputPath("report-phone.png"),
    fullPage: true,
  });
  await page.locator("#plan-style").selectOption("upright");
  await expect(page.locator("#recommendation")).toHaveText("Raise stem 5 mm");
  await page.locator("#plan-style").selectOption("race");
  await expect(page.locator("#action-stack")).toHaveText("Keep");
  await page.locator("#plan-mobility").selectOption("flexible");
  await expect(page.locator("#recommendation")).toHaveText("Lower stem 5 mm");
  await expect(page.locator("#delta")).toHaveText("−5 mm");
  await expect(page.locator("#hint")).toContainText("39.8°");
  await expect(page.locator("#action-reach")).toHaveText("Keep");
  await page.screenshot({
    path: test.info().outputPath("race-plan.png"),
    fullPage: true,
  });
  await page.locator("#plan-mobility").selectOption("limited");
  await expect(page.locator("#action-stack")).toHaveText("+5 mm");
  await page.locator("#plan-style").selectOption("current");
  await page.locator("#plan-mobility").selectOption("unknown");
  await expect(page.locator("#parts button")).toHaveCount(5);
  for (const [part, goal, title, delta] of [
    ["reach", "Too stretched", "Move stem back 5 mm", "−5 mm"],
    ["reach", "Too cramped", "Move stem forward 5 mm", "+5 mm"],
    ["stack", "Want to sit taller", "Raise stem 5 mm", "+5 mm"],
    ["stack", "Want a lower torso", "Lower stem 5 mm", "−5 mm"],
    ["offset", "Sitting too far forward", "Move saddle back 5 mm", "−5 mm"],
    ["offset", "Sitting too far back", "Move saddle forward 5 mm", "+5 mm"],
  ]) {
    await page.locator('[data-part="' + part + '"]').click();
    await page.locator("#goals").getByText(goal, { exact: true }).click();
    await expect(page.locator("#recommendation")).toHaveText(title);
    await expect(page.locator("#delta")).toHaveText(delta);
    await expect(page.locator("#diagram")).toBeVisible();
    await expect(page.locator("#reason")).toContainText(goal);
    await expect(page.locator("#adjustment")).toBeHidden();
    if (goal === "Too stretched")
      await page.screenshot({
        path: test.info().outputPath("reach-trial.png"),
        fullPage: true,
      });
  }
  await page.locator('[data-part="crank"]').click();
  await page.locator("#goals button").click();
  await expect(page.locator("#recommendation")).toHaveText(
    "Enter crank length",
  );
  await page.locator("#trial-current").fill("172.5");
  await page.locator("#trial-options").fill("165, 170, 172.5");
  await page.locator("#crank-trial button").click();
  await expect(page.locator("#delta")).toHaveText("−2.5 mm");
  await expect(page.locator("#to")).toHaveText("170 mm");
  await page.locator('[data-part="height"]').click();
  await expect(page.locator("#knee-value")).toHaveText("41.2°");
  await expect(page.locator("#diagram")).toBeHidden();
  expect(
    await page.evaluate(
      () => JSON.parse(localStorage.getItem("bike-fit-v1")!)[0],
    ),
  ).toEqual(entry);
});

test("saved simulation restores its riding goal and flexibility", async ({
  page,
}) => {
  await page.goto("/");
  await page.locator("#options summary").click();
  await page.locator("#style").selectOption("race");
  await page.locator("#mobility").selectOption("flexible");
  await page.locator("#analyse").click();
  await expect(page.locator("#action-stack")).toHaveText("−5 mm");
  await page.getByText("History", { exact: true }).click();
  await page.locator("#save").click();
  await page.reload();
  await page.getByText("History", { exact: true }).click();
  await page.locator(".open-analysis").first().click();
  await expect(page.locator("#plan-style")).toHaveValue("race");
  await expect(page.locator("#plan-mobility")).toHaveValue("flexible");
  await expect(page.locator("#recommendation")).toHaveText("Lower stem 5 mm");
});

test("saved enhanced and live versions share one private history entry", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.evaluate(() => {
    const stats = {
      min: 32,
      max: 110,
      hip: 44,
      torso: 40,
      shoulder: 80,
      elbow: 22,
      ankle: 100,
      rock: 2,
      rpm: 75,
      count: 120,
      mad: 1,
      ms: 96000,
    };
    const entry = {
      at: "Yesterday",
      source: "Camera",
      live: true,
      model: "MediaPipe Full",
      bike: { bars: "drop" },
      markings: "",
      feedback: "Comfortable",
      stats,
      advice: { title: "Keep your saddle height", why: "Within range", ref: 0 },
      enhanced: {
        model: "RTMPose Cycling offline v1",
        stats: { ...stats, min: 65, ms: 40000, count: 50 },
        advice: {
          title: "Raise saddle 5 mm",
          ref: 0,
          key: "height",
          delta: 5,
          why: "High flexion",
        },
      },
    };
    localStorage.setItem("bike-fit-v1", JSON.stringify([entry]));
  });
  await page.reload();
  await page.getByRole("button", { name: "History", exact: true }).click();
  await expect(page.locator(".open-analysis")).toHaveCount(1);
  await page.locator(".open-analysis").click();
  await expect(page.locator("#ride-duration")).toContainText("40 s");
  await expect(page.locator("#enhance-note")).toContainText("96 s");
  await expect(page.locator("#recommendation")).toHaveText("Raise saddle 5 mm");
  await page.locator("#live-version").click();
  await expect(page.locator("#ride-duration")).toContainText("96 s");
  await expect(page.locator("#recommendation")).toContainText("Keep");
  await page.locator("#enhanced-version").click();
  await expect(page.locator("#ride-duration")).toContainText("40 s");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("A4 checkerboard calibrates the camera preview locally", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  const pdf = await page.request.get("/checkerboard-a4.pdf");
  expect(pdf.headers()["content-type"]).toBe("application/pdf");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas");
      c.width = 960;
      c.height = 540;
      const ctx = c.getContext("2d")!;
      const stream = c.captureStream(15);
      const frames = [0.5, 0.24, 0.76].map((offset) => {
        const image = ctx.createImageData(c.width, c.height);
        const radius = Math.hypot(480, 270);
        const centre = radius * Math.tan(((offset - 0.5) * 960) / radius);
        for (let y = 0; y < 540; y++)
          for (let x = 0; x < 960; x++) {
            const r = Math.hypot(x - 480, y - 270) / radius;
            const k = r ? Math.tan(r) / r : 1;
            const col = Math.floor(((x - 480) * k - centre) / 47) + 4;
            const row = Math.floor(((y - 270) * k) / 47) + 3;
            const v =
              col < 0 || col >= 8 || row < 0 || row >= 6
                ? 200
                : (col + row) % 2
                  ? 255
                  : 0;
            image.data.set([v, v, v, 255], 4 * (960 * y + x));
          }
        return image;
      });
      const timer = setInterval(() => {
        if (!stream.active) return clearInterval(timer);
        ctx.putImageData(frames[Number(c.dataset.position ?? 0)], 0, 0);
      }, 60);
      c.id = "fixture";
      c.hidden = true;
      document.body.append(c);
      return stream;
    };
  });
  await page.locator("#check-lens").click();
  const scan = page.locator("#scan-board");
  await scan.click();
  await expect(page.locator("#manual-lens")).toBeHidden();
  await scan.click();
  await expect(page.locator("#strength")).toHaveValue("0");
  await scan.click();
  for (const n of [2, 3]) {
    await expect(page.locator("#scan-status")).toContainText(n + " of 3", {
      timeout: 18000,
    });
    await page.locator("#fixture").evaluate((el, index) => {
      el.dataset.position = String(index);
    }, n - 1);
  }
  await expect(page.locator("#scan-status")).toContainText("applied", {
    timeout: 10000,
  });
  expect(Number(await page.locator("#strength").inputValue())).toBeCloseTo(
    1,
    0,
  );
  await expect(page.locator("#processed")).toBeVisible();
  await page.locator("#optical-apply").click();
  await expect(page.locator("#optics")).toBeHidden();
  await expect(page.locator("#processed")).toBeVisible();
  await page.locator("#stop").click();
});

test("camera settings use track capabilities, verify applied values and invalidate calibration", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas");
      c.width = 640;
      c.height = 480;
      const ctx = c.getContext("2d")!;
      const stream = c.captureStream(15);
      const track = stream.getVideoTracks()[0];
      const state = {
        width: 640,
        height: 480,
        frameRate: 30,
        zoom: 1,
        focusMode: "continuous",
        focusDistance: 1,
        exposureMode: "continuous",
        exposureCompensation: 0,
        exposureTime: 50,
      };
      track.getSettings = () => ({ ...state });
      track.getCapabilities = () => ({
        width: { min: 640, max: 1280 },
        height: { min: 480, max: 720 },
        frameRate: { min: 15, max: 60 },
        zoom: { min: 1, max: 3, step: 0.1 },
        focusMode: ["manual", "continuous"],
        focusDistance: { min: 0, max: 10, step: 0.1 },
        exposureMode: ["continuous", "manual"],
        exposureTime: { min: 10, max: 100, step: 1 },
        exposureCompensation: { min: -2, max: 2, step: 0.1 },
      });
      track.applyConstraints = async (constraints) => {
        const req = constraints as {
          width?: { exact: number };
          height?: { exact: number };
          frameRate?: { exact: number };
          advanced?: object[];
        };
        if (req.frameRate?.exact === 60)
          throw new DOMException("Unsupported", "OverconstrainedError");
        if (req.width && req.height) {
          state.width = c.width = req.width.exact;
          state.height = c.height = req.height.exact;
        }
        if (req.frameRate?.exact) state.frameRate = req.frameRate.exact;
        if (req.advanced) Object.assign(state, req.advanced[0]);
      };
      const timer = setInterval(() => {
        if (!stream.active) return clearInterval(timer);
        ctx.fillStyle = "#334155";
        ctx.fillRect(0, 0, c.width, c.height);
      }, 60);
      return stream;
    };
  });
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  await page.locator("#open-settings").click();
  const active = page.locator("#camera-format");
  await expect(active).toHaveText("640 × 480 · 30 fps");
  await expect(page.locator("#camera-resolution option")).toHaveCount(3);
  await expect(page.locator("#camera-focusDistance")).toBeHidden();
  await page.locator("#camera-focusMode").selectOption("manual");
  await page.locator("#camera-focusDistance").fill("4");
  await page.locator("#camera-exposureMode").selectOption("manual");
  await page.locator("#camera-exposureTime").fill("80");
  await expect(page.locator("#camera-exposureCompensation")).toBeHidden();
  await page.locator("#camera-resolution").selectOption("1280 × 720");
  await page.locator("#camera-frameRate").selectOption("25");
  await page.locator("#camera-apply").click();
  await expect(active).toHaveText("1280 × 720 · 25 fps");
  await expect(page.locator("#camera-focusDistance")).toHaveValue("4");
  await expect(page.locator("#camera-exposureTime")).toHaveValue("80");
  await page.screenshot({ path: info.outputPath("camera-settings.png") });
  await page.locator("#camera-lens").click();
  await page.locator("#strength").fill("1.2");
  await page.locator("#camera-edit").click();
  await page.locator("#camera-frameRate").selectOption("60");
  await page.locator("#camera-apply").click();
  await expect(page.locator("#camera-note")).toContainText("unavailable");
  await expect(active).toHaveText("1280 × 720 · 25 fps");
  await expect(page.locator("#strength")).toHaveValue("1.2");
  await page.locator("#camera-zoom").fill("2");
  await page.locator("#camera-apply").click();
  await expect(page.locator("#strength")).toHaveValue("0");
  await expect(page.locator("#camera-zoom")).toHaveValue("2");
  await page.locator("#camera-ride").click();
  await expect(page.locator("#camera-panel")).toBeHidden();
  await expect(page.locator("#cue")).toBeVisible();
  await page.locator("#stop").click();
});

test("the static build offers the verified packed model on demand", async ({
  page,
  request,
}) => {
  const downloads: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes(".onnx") || req.url().includes("/wasm/ort"))
      downloads.push(req.url());
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Live fit", exact: true }).click();
  const option = page.locator("#enhance");
  await expect(option).toBeEnabled();
  await expect(option).not.toBeChecked();
  await option.check();
  await page.evaluate(() => {
    navigator.mediaDevices.getUserMedia = async () => {
      const c = document.createElement("canvas");
      const ctx = c.getContext("2d")!;
      const stream = c.captureStream(10);
      const timer = setInterval(() => {
        if (!stream.active) return clearInterval(timer);
        ctx.fillRect(0, 0, c.width, c.height);
      }, 80);
      return stream;
    };
  });
  await page.locator("#start").click();
  await expect(page.locator("#signal")).toHaveText("Get on & ride", {
    timeout: 25000,
  });
  await page.locator("#stop").click();
  await expect(page.locator("#start")).toBeVisible();
  expect(downloads).toEqual([]);
  const legacy = await request.head("/models/offline.onnx");
  expect(legacy.status()).toBe(404);
  const response = await request.get(enhancedModel.path);
  expect(response.status()).toBe(200);
  const body = await response.body();
  expect(body.byteLength).toBeLessThan(25 * 1024 * 1024);
  expect(createHash("sha256").update(body).digest("hex")).toBe(
    "ea37b9e09488018fdb1e6188d52655866871ad0fe1396e443b7ba0f70a60af7f",
  );
});

test("GitHub link stays at the top right on mobile and desktop", async ({
  page,
}) => {
  await page.goto("/");
  const link = page.getByRole("link", { name: "Bike Fit on GitHub" });
  await expect(link).toHaveAttribute(
    "href",
    "https://github.com/danchitnis/bike-fit",
  );
  await expect(link).toHaveAttribute("target", "_blank");
  for (const width of [320, 375, 481, 821, 1021, 1440]) {
    await page.setViewportSize({ width, height: 830 });
    await expect(link.locator("svg")).toBeInViewport({ ratio: 1 });
    const box = (await link.boundingBox())!;
    const header = (await page.locator("header .wrap").boundingBox())!;
    expect(Math.abs(box.x + box.width - header.x - header.width)).toBeLessThan(
      1,
    );
    expect(box.y).toBeLessThan(32);
    if (width === 375 || width === 1440)
      await page
        .locator("header")
        .screenshot({
          path: test.info().outputPath("header-" + width + ".png"),
        });
  }
});
