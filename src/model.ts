import {
  PoseLandmarker,
  FilesetResolver,
  type NormalizedLandmark,
} from "@mediapipe/tasks-vision";
import { type Frame, type Pose, dist, missingJoint } from "./fit";
export async function loadModel() {
  const files = await FilesetResolver.forVisionTasks("/wasm");
  return PoseLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: "/pose.task", delegate: "CPU" },
    runningMode: "VIDEO",
    numPoses: 1,
  });
}
export function extract(
  points: NormalizedLandmark[],
  w: number,
  h: number,
  t: number,
  side?: number,
) {
  if (!points?.length) return;
  const options = [0, 1].map((i) => {
    const get = (idx: number) => ({
      x: points[idx + i].x * w,
      y: points[idx + i].y * h,
    });
    const p: Pose = {
      shoulder: get(11),
      elbow: get(13),
      wrist: get(15),
      hip: get(23),
      knee: get(25),
      ankle: get(27),
      heel: get(29),
      toe: get(31),
    };
    const q = Math.min(...[23, 25, 27].map((j) => points[j + i].visibility));
    const inFrame = [p.hip, p.knee, p.ankle, p.shoulder].every(
      (a) => a.x >= 0 && a.y >= 0 && a.x < w && a.y < h,
    );
    const thigh = dist(p.hip, p.knee);
    const lateral = dist(get(23), get(24 - 2 * i)) < thigh * 0.48;
    const shoulderSpread = dist(get(11), get(12 - 2 * i)) / thigh;
    const hipSpread = dist(get(23), get(24 - 2 * i)) / thigh;
    let missing = 0;
    for (const [key, j] of [
      ["shoulder", 11],
      ["elbow", 13],
      ["wrist", 15],
      ["toe", 31],
    ] as const) {
      const { x, y, visibility } = points[j + i];
      if (!(visibility >= 0.65 && x >= 0 && y >= 0 && x < 1 && y < 1))
        missing |= missingJoint[key];
    }
    const frame: Frame = { p, t, q: inFrame && lateral ? q : 0, missing };
    return {
      frame,
      shoulderSpread,
      hipSpread,
      inFrame,
      side: i,
      score: q + points[27 + i].visibility * 0.2 - points[25 + i].z * 0.35,
    };
  });
  return side === undefined
    ? options.sort((a, b) => b.score - a.score)[0]
    : options[side];
}
