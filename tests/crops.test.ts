import { expect, it } from "vitest";
import { Crops, cropBytes, maxCrops } from "../src/crops";
import type { Cycle } from "../src/fit";
function sample(t: number) {
  return {
    t,
    side: 1,
    crop: {
      width: 720,
      height: 1280,
      box: { x: 360, y: 640, scale: 2 },
      rgb: new Uint8Array([1, 2, 3]),
    },
  };
}
function turn(end: number) {
  return { end, duration: 500 } as Cycle;
}
it("excludes gaps, partial turns and pending samples and wipes their bytes", () => {
  const c = new Crops(),
    gap = sample(0),
    partial = sample(550),
    tail = sample(1000);
  for (const s of [gap, partial, tail]) c.add(s);
  c.accept(turn(1000));
  expect(c.count).toBe(1);
  expect(gap.crop.rgb.some(Boolean) || partial.crop.rgb.some(Boolean)).toBe(
    false,
  );
  c.seal();
  expect(tail.crop.rgb.some(Boolean)).toBe(false);
  expect(c.count).toBe(0);
});
it("evicts whole turns and clears all retained samples below 128 MB", () => {
  const c = new Crops(),
    images = [];
  for (let i = 0; i < 120; i++) {
    for (let j = 0; j < 10; j++) {
      const s = sample(i * 500 + j * 50);
      c.add(s);
      images.push(s.crop.rgb);
    }
    c.accept(turn(500 * (i + 1)));
  }
  expect(c.peak).toBe(maxCrops);
  expect(c.peak * cropBytes).toBeLessThan(128000000);
  expect(c.turns.every((t) => t.samples.length === 10)).toBe(true);
  expect(images[0].some(Boolean)).toBe(false);
  expect(images.at(-1)!.some(Boolean)).toBe(true);
  c.clear();
  expect(images.some((x) => x.some(Boolean))).toBe(false);
});
it("limits capture to 20 samples per second and expires abandoned samples", () => {
  const c = new Crops();
  const times = Array.from({ length: 600 }, (_, i) => 100 + (i * 1000) / 60);
  expect(times.filter((t) => c.due(t)).length).toBe(200);
  const s = sample(12000);
  c.add(s);
  c.due(14501);
  expect(s.crop.rgb.some(Boolean)).toBe(false);
});
it("rejects gapped turns before starting the model and waits for 30 usable seconds", () => {
  const c = new Crops();
  for (let i = 0; i < 60; i++) {
    for (let j = 0; j < 10; j++) {
      if (i === 0 && (j === 4 || j === 5)) continue;
      c.add(sample(i * 500 + j * 50));
    }
    c.accept(turn((i + 1) * 500));
  }
  expect(c.turns).toHaveLength(59);
  expect(c.eligible).toBe(false);
  for (let i = 0; i < 10; i++) c.add(sample(30000 + i * 50));
  c.accept(turn(30500));
  expect(c.eligible).toBe(true);
  c.clear();
  expect(c.eligible).toBe(false);
});
