import { expect, it } from "vitest";
import { detectBoard, estimateStrength } from "../src/checkerboard";
function render(w: number, h: number, strength: number, offset: number) {
  const pixels = new Uint8Array(w * h);
  const radius = Math.hypot(w, h) / 2;
  const center = (offset - 0.5) * Math.max(w, h);
  const angle = (center * strength) / radius;
  const location = angle ? (center * Math.tan(angle)) / angle : center;
  const cell = Math.min(w, h) * 0.087;
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const x = i + 0.5 - w / 2,
        y = j + 0.5 - h / 2;
      const r = (Math.hypot(x, y) * strength) / radius;
      const k = r ? Math.tan(r) / r : 1;
      const a = x * k - (w >= h ? location : 0),
        b = y * k - (w < h ? location : 0);
      const col = Math.floor((a + 0.05 * b) / cell) + 4,
        row = Math.floor((b - 0.05 * a) / cell) + 3;
      pixels[j * w + i] =
        col >= 0 && col < 8 && row >= 0 && row < 6
          ? (col + row) % 2
            ? 238
            : 20
          : 170;
    }
  return pixels;
}
for (const [w, h, s] of [
  [640, 360, 0],
  [1280, 720, 0.8],
  [1280, 720, 1.2],
  [720, 1280, 0.9],
]) {
  it(`recovers ${s} barrel distortion at ${w} x ${h}`, () => {
    const boards = [0.5, 0.24, 0.76].map((o) =>
      detectBoard(render(w, h, s, o), w, h),
    );
    for (const grid of boards) expect(grid).toHaveLength(35);
    const value = estimateStrength(
      boards.map((b) => b!),
      w,
      h,
    );
    expect(value).toBeDefined();
    expect(Math.abs(value! - s)).toBeLessThan(0.12);
  });
}
it("rejects a blank view and incomplete captures", () => {
  expect(detectBoard(new Uint8Array(640 * 360), 640, 360)).toBeUndefined();
  expect(estimateStrength([], 640, 360)).toBeUndefined();
});
