import type { Frame, Pose } from "./fit";

// One row per tracked sample. Only elapsed time and the eight projected
// joints used in the live overlay are kept. Coordinates are tenths of a pixel. An optional final bitmask marks unreliable landmarks.
export type PoseTrack = number[][];
const joints = [
  "wrist",
  "elbow",
  "shoulder",
  "hip",
  "knee",
  "ankle",
  "heel",
  "toe",
] as const;
export function packPose(p: Pose, ms: number) {
  return [
    Math.round(ms),
    ...joints.flatMap((k) => [
      Math.round(p[k].x * 10),
      Math.round(p[k].y * 10),
    ]),
  ];
}
export function unpackPose(row: number[]): Pose {
  return Object.fromEntries(
    joints.map((k, i) => [
      k,
      { x: row[i * 2 + 1] / 10, y: row[i * 2 + 2] / 10 },
    ]),
  ) as Pose;
}
export function unpackFrame(row: number[]): Frame {
  return { t: row[0], p: unpackPose(row), q: 1, missing: row[17] ?? 0 };
}
export function appendTurn(
  track: PoseTrack,
  frames: Frame[],
  start: number,
  end: number,
  elapsed: number,
) {
  for (const frame of frames) {
    if (frame.t < start - 0.001 || frame.t >= end || frame.q < 0.65) continue;
    const t = elapsed + frame.t - start;
    if (track.length && Math.round(t) <= track[track.length - 1][0]) continue;
    const row = packPose(frame.p, t);
    if (frame.missing) row.push(frame.missing);
    track.push(row);
  }
}
