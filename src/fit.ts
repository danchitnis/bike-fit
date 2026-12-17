import { appendTurn, unpackFrame, type PoseTrack } from "./pose-track";
export type P = { x: number; y: number };
export type Pose = Record<
  "hip" | "knee" | "ankle" | "heel" | "toe" | "shoulder" | "elbow" | "wrist",
  P
>;
export type Frame = { p: Pose; t: number; q: number; missing?: number };
export const keys = ["height", "offset", "stack", "reach", "crank"] as const;
export type Key = (typeof keys)[number];
export type Bars = "drop" | "flat";
export type Bike = Record<Key, number> & { bars?: Bars };
export function signedChange(delta: number) {
  return (delta > 0 ? "+" : "−") + Number(Math.abs(delta).toFixed(2)) + " mm";
}
export const names = {
  height: "Saddle height",
  offset: "Saddle fore-aft",
  stack: "Stem height",
  reach: "Stem reach",
  crank: "Crank length",
};
export const defaults: Bike = {
  height: 735,
  offset: -55,
  stack: 580,
  reach: 480,
  crank: 170,
};
export const lengths = [160, 165, 170, 172.5, 175];
export const ranges = {
  height: [665, 785],
  offset: [-105, -5],
  stack: [490, 670],
  reach: [395, 565],
  crank: [160, 175],
};
export const concerns = [
  "Comfortable",
  "Too stretched",
  "Too cramped",
  "Want to sit taller",
  "Want a lower torso",
  "Sitting too far forward",
  "Sitting too far back",
  "Pinched at top of stroke",
];
export type Scenario = {
  name: string;
  b: Partial<Bike>;
  issue: number;
  mode?: string;
};
export const scenarios: Scenario[] = [
  { name: "Balanced fit", b: {}, issue: 0 },
  { name: "Saddle too high", b: { height: 765 }, issue: 0 },
  { name: "Saddle too low", b: { height: 690 }, issue: 0 },
  { name: "Saddle forward", b: { offset: -15 }, issue: 5 },
  { name: "Saddle back", b: { offset: -95 }, issue: 6 },
  { name: "Low stem", b: { stack: 510 }, issue: 3 },
  { name: "High stem", b: { stack: 655 }, issue: 4 },
  { name: "Long reach", b: { reach: 550 }, issue: 1 },
  { name: "Short reach", b: { reach: 420 }, issue: 2 },
  { name: "Long cranks", b: { crank: 175 }, issue: 7 },
  { name: "Shorter cranks", b: { crank: 160, height: 720 }, issue: 0 },
  { name: "Multiple issues", b: { height: 690, reach: 555 }, issue: 1 },
  { name: "At adjustment limit", b: { reach: 395 }, issue: 1 },
  { name: "Hidden ankle", b: {}, issue: 0, mode: "hidden" },
  { name: "Camera moved", b: {}, issue: 0, mode: "moved" },
  { name: "Left-facing rider", b: {}, issue: 0, mode: "mirror" },
  { name: "Tracking noise", b: {}, issue: 0, mode: "noise" },
];
export const rad = Math.PI / 180;
export const plus = (p: P, x: number, y: number) => ({
  x: p.x + x,
  y: p.y + y,
});
export const dist = (a: P, b: P) => Math.hypot(a.x - b.x, a.y - b.y);
export const dir = (a: P, b: P) => Math.atan2(b.y - a.y, b.x - a.x);
export const polar = (p: P, r: number, a: number) =>
  plus(p, r * Math.cos(a), r * Math.sin(a));
export function angle(a: P, b: P, c: P) {
  return Math.acos(Math.cos(dir(b, a) - dir(b, c))) / rad;
}
function joint(a: P, b: P, u: number, v: number, sign: number) {
  const d = dist(a, b),
    cos = (u * u + d * d - v * v) / (2 * u * d);
  return polar(
    a,
    u,
    dir(a, b) + sign * Math.acos(Math.min(1, Math.max(-1, cos))),
  );
}
export type Rider = { size: number; rpm: number; lean: number; noise: number };
export const rider: Rider = { size: 100, rpm: 80, lean: 0, noise: 0 };
export function simulate(b: Bike, phase: number, r = rider, mode = ""): Pose {
  const k = r.size / 100;
  const hip = { x: b.offset - 150, y: -b.height };
  const pedal = polar({ x: 0, y: 0 }, b.crank, phase);
  const ankle = plus(pedal, -70 * k, -70 * k);
  const heel = plus(ankle, -48 * k, 39 * k),
    toe = plus(pedal, 80 * k, -16 * k);
  const knee = joint(hip, ankle, 450 * k, 440 * k, -1);
  // Approximate the difference between the grip at the clamp and the
  // forward hood in the illustrative bike. Live measurements use real wrists.
  const wrist =
    b.bars === "flat"
      ? { x: b.reach - 60, y: -b.stack + 42 }
      : { x: b.reach, y: -b.stack };
  const tilt = 39 + (580 + wrist.y) * 0.085 + (wrist.x - 480) * 0.045 + r.lean;
  const shoulder = polar(hip, 565 * k, -tilt * rad);
  const elbow = joint(shoulder, wrist, 306 * k, 280 * k, 1);
  const p = { hip, knee, ankle, heel, toe, shoulder, elbow, wrist };
  Object.values(p).forEach((v, i) => {
    if (mode === "mirror") v.x = -v.x;
    v.x += r.noise * Math.sin(phase * 13.54 + i * 41);
    v.y += r.noise * Math.cos(phase * 7.85 + i * 19);
  });
  return p;
}
export const missingJoint = { shoulder: 1, elbow: 2, wrist: 4, toe: 8 };
export function metrics(p: Pose, missing = 0) {
  const { hip, knee, ankle, shoulder, elbow, wrist, toe } = p;
  const upper =
    !!(missing & missingJoint.shoulder) || dist(hip, shoulder) < 1e-6;
  const arm =
    upper || !!(missing & missingJoint.elbow) || dist(shoulder, elbow) < 1e-6;
  const forearm =
    arm || !!(missing & missingJoint.wrist) || dist(elbow, wrist) < 1e-6;
  return {
    knee: 180 - angle(hip, knee, ankle),
    hip: upper ? NaN : angle(shoulder, hip, knee),
    torso: upper
      ? NaN
      : Math.abs(
          Math.atan2(hip.y - shoulder.y, Math.abs(shoulder.x - hip.x)) / rad,
        ),
    shoulder: arm ? NaN : angle(hip, shoulder, elbow),
    elbow: forearm ? NaN : 180 - angle(shoulder, elbow, wrist),
    ankle:
      missing & missingJoint.toe || dist(ankle, toe) < 1e-6
        ? NaN
        : angle(knee, ankle, toe),
  };
}
export const median = (a: number[]) => {
  const b = a.toSorted((x, y) => x - y);
  return (b[Math.floor(b.length / 2)] + b[Math.ceil(b.length / 2) - 1]) / 2;
};
const span = (a: number[]) => Math.max(...a) - Math.min(...a);
export const requiredMs = 30000,
  requiredTurns = 10,
  warmupMs = 5000;
export type Cycle = Record<
  | "min"
  | "max"
  | "hip"
  | "torso"
  | "shoulder"
  | "elbow"
  | "ankle"
  | "rock"
  | "rpm"
  | "end"
  | "duration",
  number
>;
export function revolutions(frames: Frame[]): Cycle[] {
  const clean = frames.filter((f) => f.q >= 0.65);
  if (clean.length < 10) return [];
  const ys = clean.map((f) => f.p.ankle.y),
    mid = median(ys),
    amp = span(ys);
  const leg = median(clean.map((f) => dist(f.p.hip, f.p.knee)));
  if (
    amp < leg * 0.3 ||
    amp > leg * 1.4 ||
    span(clean.map((f) => f.p.hip.x)) > leg * 0.45
  )
    return [];
  let ready = false,
    start = -1;
  const cycles: Cycle[] = [];
  for (let i = 0; i < clean.length; i++) {
    if (ys[i] < mid - amp * 0.19) ready = true;
    if (!ready || ys[i] < mid - 1e-7) continue;
    ready = false;
    const prev = start;
    start = i;
    if (prev < 0) continue;
    const dur = clean[i].t - clean[prev].t;
    const fs = clean.slice(prev, i);
    if (
      dur < 375 ||
      dur > 2000 ||
      fs.length < 8 ||
      fs.some((f, j) => clean[prev + j + 1].t - f.t > dur * 0.2)
    )
      continue;
    const turn = measureTurn(fs, clean[i].t, dur, amp, leg);
    if (turn) cycles.push(turn);
  }
  return cycles;
}
export function measureTurn(
  fs: Frame[],
  end: number,
  dur: number,
  amp: number,
  leg: number,
) {
  const ms = fs.map((f) => metrics(f.p, f.missing));
  function representative(
    key: "hip" | "torso" | "shoulder" | "elbow" | "ankle",
  ) {
    const values = ms.map((m) => m[key]).filter(Number.isFinite);
    if (values.length < ms.length * 0.8) return NaN;
    return key === "hip" ? Math.min(...values) : median(values);
  }
  const knees = ms.map((m) => m.knee);
  if (span(knees) < 28 || span(fs.map((f) => f.p.ankle.y)) < amp * 0.67) return;
  return {
    end,
    duration: dur,
    min: Math.min(...knees),
    max: Math.max(...knees),
    hip: representative("hip"),
    torso: representative("torso"),
    shoulder: representative("shoulder"),
    elbow: representative("elbow"),
    ankle: representative("ankle"),
    rock: (100 * span(fs.map((f) => f.p.hip.y))) / leg,
    rpm: 60000 / dur,
  };
}
function trimmed(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const trim = Math.floor(sorted.length * 0.1);
  return (
    sorted.slice(trim, sorted.length - trim).reduce((a, b) => a + b, 0) /
    (sorted.length - 2 * trim)
  );
}
function covered(values: number[]) {
  const valid = values.filter(Number.isFinite);
  return valid.length && valid.length >= values.length * 0.8
    ? trimmed(valid)
    : null;
}
// Older replays already exclude settling. Reconstruct complete turns only.
export function replayShoulder(track: PoseTrack) {
  const turns = revolutions(track.map(unpackFrame));
  return turns.length >= 10 ? covered(turns.map((c) => c.shoulder)) : null;
}
export const degrees = (value: number | null | undefined) =>
  value != null && Number.isFinite(value) ? value.toFixed(1) + "°" : "—";
// Give every revolution equal weight even when cadence or camera FPS changes.
// Trim each tail to damp occasional joint swaps and extrema from tracking jitter.
function summarise(turns: Cycle[]) {
  // Exclude whole revolutions through the end of the settling period.
  let remaining = warmupMs,
    skip = 0;
  while (remaining > 0 && skip < turns.length)
    remaining -= turns[skip++].duration;
  return aggregate(turns.slice(skip), remaining);
}
export function aggregate(cycles: Cycle[], remaining = 0) {
  const ms = cycles.reduce((sum, c) => sum + c.duration, 0);
  const count = cycles.length;
  const agg = (key: keyof Cycle) => trimmed(cycles.map((c) => c[key]));
  const optional = (key: keyof Cycle) => covered(cycles.map((c) => c[key]));
  const rpm = count ? (60000 * count) / ms : undefined;
  const progress = { ms, count, rpm, warmupLeft: Math.max(0, remaining) };
  if (ms < requiredMs || count < requiredTurns || !rpm)
    return { ...progress, stats: undefined, unstable: false };
  const minima = cycles.map((c) => c.min);
  const centre = median(minima);
  const mad = median(minima.map((x) => Math.abs(x - centre)));
  if (mad > 4 || !Number.isFinite(centre))
    return { ...progress, stats: undefined, unstable: true };
  const stats = {
    min: agg("min"),
    max: agg("max"),
    hip: optional("hip"),
    torso: optional("torso"),
    shoulder: optional("shoulder"),
    elbow: optional("elbow"),
    ankle: optional("ankle"),
    rock: agg("rock"),
    rpm,
    count,
    mad,
    ms,
  };
  return { ...progress, stats, unstable: false };
}
export function analyse(frames: Frame[]) {
  return summarise(revolutions(frames)).stats;
}
export class Ride {
  private cycles: Cycle[] = [];
  private recent: Frame[] = [];
  private lastScan = -Infinity;
  private track: PoseTrack = [];
  replay(ms: number) {
    return this.track.filter((row) => row[0] < ms);
  }
  progress = summarise([]);
  push(frame: Frame, accepted?: (c: Cycle) => void) {
    this.recent.push(frame);
    if (frame.t - this.lastScan < 350) return;
    this.lastScan = frame.t;
    this.recent = this.recent.filter((f) => frame.t - f.t <= 7000);
    // Re-detect the last few turns. Allow a small crossing-time shift as
    // the window moves, but never count overlapping time twice.
    let changed = false;
    for (const c of revolutions(this.recent)) {
      const prev = this.cycles.at(-1);
      const gap = prev ? c.end - c.duration - prev.end : 0;
      if (gap < -c.duration * 0.2) continue;
      c.duration += Math.min(gap, 0);
      this.cycles.push(c);
      changed = true;
    }
    if (!changed) return;
    const previous = this.progress;
    this.progress = summarise(this.cycles);
    // Reuse the averaging window, skipping warm-up, pauses and rejected turns.
    const added = this.progress.count - previous.count;
    let elapsed = previous.ms;
    for (let i = this.cycles.length - added; i < this.cycles.length; i++) {
      const { end, duration } = this.cycles[i];
      accepted?.(this.cycles[i]);
      appendTurn(this.track, this.recent, end - duration, end, elapsed);
      elapsed += duration;
    }
  }
}
export type Stats = NonNullable<ReturnType<typeof analyse>>;
export function sample(b: Bike, r = rider, mode = "") {
  return Array.from({ length: (Math.ceil(r.rpm * 0.65) + 2) * 48 }, (_, i) => {
    const p = simulate(b, (i * Math.PI) / 24, r, mode);
    if (mode === "moved" && i > 270) p.hip.x += 320;
    return { p, t: (i * 60000) / (48 * r.rpm), q: mode === "hidden" ? 0 : 1 };
  });
}
export type Advice = {
  title: string;
  why: string;
  key?: Key;
  delta?: number;
  ref: number;
};
// A valid recording can still be too close to the reference boundary
// to infer a useful adjustment from a single camera.
export function saddleHold(minimum: number): Advice {
  const above = minimum > 40;
  const difference = Math.abs(minimum - (above ? 40 : 30));
  const amount = difference < 0.05 ? "less than 0.1" : difference.toFixed(1);
  return {
    title: "Keep your saddle height for now",
    why:
      "Your knee bend is " +
      amount +
      "° " +
      (above ? "above" : "below") +
      " the 30–40° reference. Camera error could explain that difference.",
    ref: 1,
  };
}
export function advise(
  s: Stats | undefined,
  issue: number,
  enabled: Key[],
  b: Partial<Bike>,
  available = lengths,
  live = false,
): Advice {
  if (!s)
    return {
      title: "Repeat capture",
      why: "Keep the camera still and your entire near leg visible for at least 30 seconds of steady pedalling.",
      ref: 4,
    };
  const margin = Math.max(live ? 20 : 2, 2 * s.mad);
  const change = adjustment(enabled, b, live);
  const why =
    "Average knee flexion at maximum extension is " +
    s.min.toFixed(1) +
    "°. The dynamic reference is 30–40°. Try one small change and recheck.";
  if (s.min > 40 + margin)
    return change("height", 5, "Raise saddle 5 mm", why, 0);
  if (s.min < 30 - margin)
    return change("height", -5, "Lower saddle 5 mm", why, 0);
  if (live && issue) return comfortTrial(s, issue, enabled, b, available, live);
  if (live && (s.min < 30 || s.min > 40)) return saddleHold(s.min);
  if (s.min < 30 || s.min > 40)
    return {
      title: "Recheck before adjusting",
      why: "The result is close enough to the reference boundary that measurement error could change the decision.",
      ref: 1,
    };
  return comfortTrial(s, issue, enabled, b, available, live);
}
function adjustment(enabled: Key[], b: Partial<Bike>, live: boolean) {
  return (
    key: Key,
    delta: number,
    title: string,
    why: string,
    ref: number,
  ): Advice => {
    const value = b[key];
    if (
      !enabled.includes(key) ||
      !delta ||
      (key !== "crank" &&
        !live &&
        value != null &&
        (value + delta < ranges[key][0] || value + delta > ranges[key][1]))
    )
      return {
        title: "Adjustment unavailable",
        why:
          names[key] +
          " is locked or at its limit. Keep the current setting and review your setup.",
        ref,
      };
    return { key, delta, title, why, ref };
  };
}
// Assess one rider-reported concern independently of the knee reference.
export function comfortTrial(
  s: Stats,
  issue: number,
  enabled: Key[],
  b: Partial<Bike>,
  available: number[],
  live: boolean,
): Advice {
  const change = adjustment(enabled, b, live);
  const trial =
    "A comfort experiment based on your feedback. Compare comfort after one small change and undo it if worse.";
  switch (issue) {
    case 1:
      return change("reach", -5, "Move stem back 5 mm", trial, 3);
    case 2:
      return change("reach", 5, "Move stem forward 5 mm", trial, 3);
    case 3:
      return change("stack", 5, "Raise stem 5 mm", trial, 2);
    case 4:
      return change("stack", -5, "Lower stem 5 mm", trial, 2);
    case 5:
      return change(
        "offset",
        -5,
        "Move saddle back 5 mm",
        trial + " Check knee flexion again.",
        2,
      );
    case 6:
      return change(
        "offset",
        5,
        "Move saddle forward 5 mm",
        trial + " Check knee flexion again.",
        2,
      );
    case 7: {
      if (!enabled.includes("crank")) return change("crank", 0, "", "", 5);
      if (!b.crank)
        return {
          title: "Enter crank length",
          why: "Select your current crank length before a shorter crank trial.",
          ref: 5,
        };
      const next = available
        .filter((x) => x < b.crank!)
        .sort((a, b) => b - a)[0];
      if (!next)
        return {
          title: "No shorter crank available",
          why: "Your current crank is already the shortest option listed.",
          ref: 5,
        };
      return change(
        "crank",
        next - b.crank,
        "Shorten cranks by " + Number((b.crank - next).toFixed(2)) + " mm",
        "Peak knee flexion is " +
          s.max.toFixed(0) +
          "°. Shorter cranks can reduce top-of-stroke compression. Recheck saddle height next. In simple vertical geometry, raising the saddle by the length difference preserves bottom reach. Measure first.",
        5,
      );
    }
    default:
      return {
        title: "Keep your current setup",
        why: "Knee flexion falls within the dynamic reference and you reported no discomfort. There is no single ideal posture.",
        ref: 0,
      };
  }
}
