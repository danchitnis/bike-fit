// Benchmark-only reproduction of the discarded automatic crop.
import { dist, median, type Pose } from "../src/fit";
import { fullFrame, type Crop } from "../src/lens";
// Cover the near leg through a full stroke, the upper body, hands and
// estimated bike footprint. Keep the native pixel aspect and never stretch.
export function riderCrop(
  poses: Pose[],
  width: number,
  height: number,
  maxArea = 0.55,
): Crop {
  const full = fullFrame(width, height);
  if (!poses.length) return full;
  const thigh = median(poses.map((p) => dist(p.hip, p.knee)));
  if (!Number.isFinite(thigh) || thigh < 16) return full;
  let left = width,
    right = 0,
    top = height,
    bottom = 0;
  for (const p of poses) {
    const direction = Math.sign(p.wrist.x - p.hip.x);
    const rear = p.hip.x - direction * 1.35 * thigh;
    const front = p.wrist.x + direction * 1.12 * thigh;
    left = Math.min(left, front, rear);
    right = Math.max(right, front, rear);
    top = Math.min(top, p.shoulder.y - thigh * 0.95);
    bottom = Math.max(bottom, p.hip.y + thigh * 2.45);
    for (const point of Object.values(p)) {
      left = Math.min(left, point.x - thigh * 0.28);
      right = Math.max(right, point.x + thigh * 0.28);
      top = Math.min(top, point.y - thigh * 0.28);
      bottom = Math.max(bottom, point.y + thigh * 0.4);
    }
  }
  const x = Math.max(0, Math.floor(left)),
    y = Math.max(0, Math.floor(top));
  const w = Math.min(width, Math.ceil(right)) - x,
    h = Math.min(height, Math.ceil(bottom)) - y;
  return w * h >= width * height * maxArea || w <= 0 || h <= 0
    ? full
    : { x, y, width: w, height: h };
}
