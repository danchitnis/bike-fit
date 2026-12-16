// Offline sensitivity analysis only. Each source video contains 24 frames.
import { readFileSync } from "node:fs";
const { rows } = JSON.parse(readFileSync(".validation/optics.json", "utf8"));
const baseline = rows.filter((r) => r.name === "original" && r.error !== null);
const clip = (r) => Math.floor(r.i / 24);
const signed = (r) => r.knee - r.ref;
function median(values) {
  const a = values.toSorted((a, b) => a - b);
  return (a[Math.floor(a.length / 2)] + a[Math.floor((a.length - 1) / 2)]) / 2;
}
const clips = [...new Set(baseline.map(clip))];
if (clips.length < 2) throw Error("Run the full optics benchmark first.");
const adjustments = new Map(
  clips.map((id) => [
    id,
    -median(baseline.filter((r) => clip(r) !== id).map(signed)),
  ]),
);
const biases = clips.map((id) =>
  median(baseline.filter((r) => clip(r) === id).map(signed)),
);
console.log(
  "Original per-clip median bias range",
  Math.min(...biases),
  Math.max(...biases),
);
function compare(name, items) {
  const before = items.map((r) => r.error);
  const after = items.map((r) =>
    Math.abs(signed(r) + adjustments.get(clip(r))),
  );
  const round = (x) => Number(x.toFixed(2));
  return {
    name,
    n: items.length,
    under: items.filter((r) => signed(r) < 0).length,
    bias: round(median(items.map(signed))),
    raw: round(median(before)),
    adjusted: round(median(after)),
    worse: after.filter((e, i) => e > before[i]).length,
    adjustedP90: round(
      after.toSorted((a, b) => a - b)[Math.ceil(0.9 * after.length) - 1],
    ),
  };
}
console.table([
  compare("original", baseline),
  compare(
    "original below 50°",
    baseline.filter((r) => r.ref < 50),
  ),
  ...[
    "roll12",
    "yaw25",
    "pitch20",
    "fisheye",
    "combined",
    "combinedCorrect",
  ].map((name) =>
    compare(
      name,
      rows.filter(
        (r) => r.name === name && r.error !== null && adjustments.has(clip(r)),
      ),
    ),
  ),
]);
