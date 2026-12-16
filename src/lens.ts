import { type P } from "./fit";
export type Crop = { x: number; y: number; width: number; height: number };
export const fullFrame = (width: number, height: number): Crop => ({
  x: 0,
  y: 0,
  width,
  height,
});

// Output-to-input mapping for a centred equidistant lens. Positive strength
// expands barrel distortion. Negative values allow mild inverse adjustment.
// The radius is measured in half-diagonals, not separate x and y fractions.
export function radialScale(radius: number, strength: number) {
  if (!strength || !radius) return 1;
  if (strength > 0) return Math.atan(radius * strength) / (radius * strength);
  return Math.tan(radius * -strength) / radius / Math.tan(-strength);
}
export function sourcePoint(
  point: P,
  w: number,
  h: number,
  strength: number,
): P {
  const dx = point.x - w / 2,
    dy = point.y - h / 2;
  const scale = radialScale(
    (2 * Math.hypot(dx, dy)) / Math.hypot(w, h),
    strength,
  );
  return { x: w / 2 + dx * scale, y: h / 2 + dy * scale };
}

// Cache one bilinear sampling map per fixed capture, and only compute the
// output pixels that are in the crop. The raw camera never leaves this page.
export class Remap {
  private index: Int32Array;
  private fx: Uint8Array;
  private fy: Uint8Array;
  constructor(
    private w: number,
    h: number,
    crop: Crop,
    strength: number,
  ) {
    const n = crop.width * crop.height;
    this.index = new Int32Array(n);
    this.fx = new Uint8Array(n);
    this.fy = new Uint8Array(n);
    const half = Math.hypot(w, h) / 2;
    for (let j = 0, i = 0; j < crop.height; j++) {
      const dy = j + crop.y + 0.5 - h / 2;
      for (let k = 0; k < crop.width; k++, i++) {
        const dx = k + crop.x + 0.5 - w / 2;
        const s = radialScale(Math.sqrt(dx * dx + dy * dy) / half, strength);
        const u = Math.max(0, Math.min(w - 1.001, w / 2 + dx * s - 0.5));
        const v = Math.max(0, Math.min(h - 1.001, h / 2 + dy * s - 0.5));
        this.index[i] = 4 * (Math.floor(v) * w + Math.floor(u));
        this.fx[i] = (u - Math.floor(u)) * 256;
        this.fy[i] = (v - Math.floor(v)) * 256;
      }
    }
  }
  apply(input: Uint8ClampedArray, out: Uint8ClampedArray) {
    const stride = this.w * 4;
    for (let i = 0; i < this.index.length; i++) {
      const a = this.index[i],
        b = a + stride,
        x = this.fx[i],
        y = this.fy[i];
      for (let j = 0; j < 3; j++)
        out[i * 4 + j] =
          ((input[a + j] * (256 - x) + input[a + j + 4] * x) * (256 - y) +
            (input[b + j] * (256 - x) + input[b + j + 4] * x) * y +
            32768) >>>
          16;
      out[i * 4 + 3] = 255;
    }
  }
}
