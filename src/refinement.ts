import type { NormalizedLandmark as Landmark } from "@mediapipe/tasks-vision";
import type { Detector } from "./inference";

const joints = [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32];
const w = 192,
  h = 256;

export function region(width: number, height: number, guide?: Landmark[]) {
  if (guide) {
    const xs = joints.map((i) => guide[i].x * width);
    const ys = joints.map((i) => guide[i].y * height);
    const left = Math.min(...xs),
      top = Math.min(...ys),
      right = Math.max(...xs),
      bottom = Math.max(...ys);
    const scale = 1.32 * Math.max((right - left) / w, (bottom - top) / h);
    if (
      Number.isFinite(scale) &&
      scale >= 0.2 * Math.min(width / w, height / h)
    )
      return { x: (left + right) / 2, y: (top + bottom) / 2, scale };
  }
  return {
    x: width / 2,
    y: height / 2,
    scale: Math.max(width / w, height / h),
  };
}

// SimCC coordinates are expressed in pixel units. A flip maps pixel 0 to 191.
export function restore(
  points: Landmark[],
  width: number,
  height: number,
  box: ReturnType<typeof region>,
  flip: boolean,
) {
  return points.map((original, i) => {
    if (i < 11 || (i > 16 && i < 23)) return original;
    const p = points[flip ? (i % 2 ? i + 1 : i - 1) : i];
    return {
      ...p,
      x:
        (box.x + ((flip ? w - 1 - p.x * w : p.x * w) - w / 2) * box.scale) /
        width,
      y: (box.y + (p.y * h - h / 2) * box.scale) / height,
    };
  });
}

function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b),
    i = Math.floor(sorted.length / 2);
  return (sorted[i] + sorted[sorted.length - 1 - i]) / 2;
}

export function consensus(views: Landmark[][]) {
  if (views.length < 2) return undefined;
  return views[0].map((_, i) => {
    const all = views.map((v) => v[i]);
    const visible = all.filter((p) => p.visibility >= 0.65);
    const votes = visible.length >= 2 ? visible : all;
    return {
      x: median(votes.map((p) => p.x)),
      y: median(votes.map((p) => p.y)),
      z: 0,
      visibility:
        visible.length >= 2 ? median(visible.map((p) => p.visibility)) : 0,
    };
  });
}

// Offline only. Process a single source frame at a time, retaining no pixels.
export async function refine(
  model: Detector,
  image: ImageBitmap,
  guide?: Landmark[],
  compareViews = false,
) {
  const { width, height } = image,
    base = region(width, height, guide);
  const crop = new OffscreenCanvas(w, h);
  const ctx = crop.getContext("2d")!;
  const views: Landmark[][] = [];
  let single;
  for (const size of [1, 1.12]) {
    const box = { ...base, scale: base.scale * size };
    for (const flip of [false, true]) {
      ctx.resetTransform();
      ctx.fillStyle = "black";
      ctx.fillRect(0, 0, w, h);
      ctx.translate(w / 2, h / 2);
      ctx.scale((flip ? -1 : 1) / box.scale, 1 / box.scale);
      ctx.drawImage(image, -box.x, -box.y);
      const bitmap = crop.transferToImageBitmap();
      try {
        const result = await model.infer(bitmap, performance.now());
        if (!compareViews)
          return {
            landmarks: result && restore(result, width, height, box, flip),
          };
        if (result) {
          const points = restore(result, width, height, box, flip);
          if (size === 1 && !flip) single = points;
          views.push(points);
        }
      } finally {
        bitmap.close();
      }
    }
  }
  return { single, landmarks: consensus(views) };
}

// Sample the exact bitmap just measured. Never read a later video frame.
export function prepareCrop(image: ImageBitmap, guide: Landmark[]) {
  const { width, height } = image;
  const box = region(width, height, guide);
  const canvas = new OffscreenCanvas(w, h);
  const ctx = canvas.getContext("2d")!;
  let pixels: Uint8ClampedArray | undefined;
  try {
    ctx.fillStyle = "black";
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    ctx.scale(1 / box.scale, 1 / box.scale);
    ctx.drawImage(image, -box.x, -box.y);
    pixels = ctx.getImageData(0, 0, w, h).data;
    const rgb = new Uint8Array(w * h * 3);
    for (let i = 0; i < w * h; i++) {
      rgb[3 * i] = pixels[4 * i];
      rgb[3 * i + 1] = pixels[4 * i + 1];
      rgb[3 * i + 2] = pixels[4 * i + 2];
    }
    return { rgb, width, height, box };
  } finally {
    pixels?.fill(0);
    canvas.width = canvas.height = 0;
  }
}
export type Crop = ReturnType<typeof prepareCrop>;
