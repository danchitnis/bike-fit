import { expect, it } from "vitest";
import { consensus, region, restore } from "../src/refinement";

const point = (x: number, y: number, visibility = 1) => ({
  x,
  y,
  z: 0,
  visibility,
});
it("preserves original coordinates when no rider is found", () => {
  const box = region(192, 256);
  expect(box).toEqual({ x: 96, y: 128, scale: 1 });
  const points = Array.from({ length: 33 }, () => point(0.5, 0.25));
  expect(restore(points, 192, 256, box, false)).toEqual(points);
});
it("reverses mirroring and swaps left and right before combining joints", () => {
  const points = Array.from({ length: 33 }, () => point(0.25, 0.75));
  points[12] = point(143 / 192, 0.25);
  points[32] = point(47 / 192, 0.75);
  const normal = restore(points, 384, 512, { x: 192, y: 256, scale: 2 }, true);
  expect(normal[11]).toEqual(point(0.25, 0.25));
  expect(normal[31]).toEqual(point(0.75, 0.75));
});
it("rejects isolated confident predictions and ignores single-view outliers", () => {
  const votes = [0.2, 0.21, 0.22, 0.9].map((x, i) => [
    point(x, 0.5),
    point(x, 0.5, i === 0 ? 1 : 0),
  ]);
  const result = consensus(votes)!;
  expect(result[0].x).toBeCloseTo(0.215);
  expect(result[1].visibility).toBe(0);
  expect(consensus([votes[0]])).toBeUndefined();
});
