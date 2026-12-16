import { expect, it } from "vitest";
import {
  Ride,
  signedChange,
  analyse,
  sample,
  defaults,
  keys,
  rider,
  angle,
  scenarios,
  advise,
  simulate,
  dist,
} from "../src/fit";
import { expected } from "./expected";
const enabled = [...keys];
for (const [index, s] of scenarios.entries())
  it(s.name, () => {
    const b = { ...defaults, ...s.b };
    const m = analyse(
      sample(b, { ...rider, noise: s.mode === "noise" ? 5 : 0 }, s.mode),
    );
    expect(advise(m, s.issue, enabled, b).title).toBe(expected[index]);
  });
it("angles and crank radii", () => {
  expect(angle({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 })).toBeCloseTo(90);
  for (const crank of [160, 175]) {
    const p = simulate({ ...defaults, crank }, 1);
    expect(dist(p.ankle, { x: -70, y: -70 })).toBeCloseTo(crank);
  }
});
it("recovers analytical maximum extension within a degree across a height sweep", () => {
  for (let height = 665; height <= 755; height += 5) {
    const b = { ...defaults, height };
    const d = Math.hypot(135, height - 70) + 170;
    const target =
      (Math.acos((d * d - 450 ** 2 - 440 ** 2) / (2 * 450 * 440)) * 180) /
      Math.PI;
    const m = analyse(sample(b, { ...rider, rpm: 98 }))!;
    expect(Math.abs(m.min - target)).toBeLessThan(1);
    expect(m.rpm).toBeCloseTo(98);
  }
});
it("converges without reversing, respects locks and rejects sparse data", () => {
  const b = { ...defaults, height: 690 };
  for (let i = 0; i < 12; i++) {
    const m = analyse(sample(b));
    const a = advise(m, 0, enabled, b);
    if (i === 0) expect(advise(m, 0, [], b).key).toBeUndefined();
    if (!a.key) break;
    expect(a.delta).toBe(5);
    b.height += a.delta!;
  }
  expect(analyse(sample(b))!.min).toBeLessThanOrEqual(42);
  expect(analyse(sample(b).filter((_, i) => i % 8 === 0))).toBeUndefined();
});
it("requires 30 s of accepted motion and keeps averaging later cycles", () => {
  const first = sample(defaults);
  const second = sample({ ...defaults, height: 740 });
  const ride = new Ride();
  for (const f of first) {
    ride.push(f);
    if (f.t < 35000) expect(ride.progress.stats).toBeUndefined();
  }
  const start = ride.progress.stats!;
  expect(start.ms).toBeGreaterThanOrEqual(30000);
  expect(start.ms).toBeLessThan(first.at(-1)!.t);
  for (const f of second)
    ride.push({ ...f, t: f.t + (first.length * 750) / 48 });
  const end = ride.progress.stats!;
  expect(end.ms).toBeGreaterThan(60000);
  expect(end.ms).toBeLessThan(82000);
  expect(end.min).toBeLessThan(start.min - 0.5);
  expect(end.min).toBeGreaterThan(analyse(second)!.min + 0.5);
});
it("never credits a pause and ignores low confidence frames", () => {
  const frames = sample(defaults);
  const ride = new Ride();
  for (const f of frames)
    ride.push(f.t < 15000 ? f : { ...f, q: 0.2, t: f.t + 90000 });
  expect(ride.progress.stats).toBeUndefined();
  expect(ride.progress.ms).toBeLessThan(15000);
  expect(analyse(frames.filter((f) => f.t < 29999))).toBeUndefined();
});
it("excludes the first 5 seconds of pedalling, even after a long mount", () => {
  const mounting = sample({ ...defaults, height: 710 });
  const steady = sample(defaults);
  const ride = new Ride();
  for (const f of steady.slice(0, 700)) ride.push({ ...f, p: steady[0].p });
  expect(ride.progress.warmupLeft).toBe(5000);
  for (const f of steady) {
    ride.push({
      ...f,
      t: f.t + 15000,
      p: f.t < 5000 ? mounting[Math.round((f.t * 48) / 750)].p : f.p,
    });
    if (f.t < 5000) expect(ride.progress.count).toBe(0);
    if (f.t < 35000) expect(ride.progress.stats).toBeUndefined();
  }
  expect(ride.progress.stats!.min).toBeCloseTo(analyse(steady)!.min, 1);
});
it("retains relative advice without absolute settings and formats fractional crank changes", () => {
  const stats = analyse(sample({ ...defaults, height: 700 }))!;
  const advice = advise(stats, 0, enabled, {});
  expect(signedChange(advice.delta!)).toBe("+5 mm");
  expect(signedChange(-2.5)).toBe("−2.5 mm");
  expect(signedChange(2)).toBe("+2 mm");
});
it("changes the simulated hand location while preserving the pedal stroke", () => {
  const drop = simulate({ ...defaults, bars: "drop" }, 1);
  const flat = simulate({ ...defaults, bars: "flat" }, 1);
  expect(flat.wrist.x).toBeLessThan(drop.wrist.x);
  expect(flat.elbow).not.toEqual(drop.elbow);
  expect(flat.knee).toEqual(drop.knee);
});
import { SideView, FinishTimer } from "../src/capture";
it("checks side alignment over time, tolerates brief noise and rejects sustained skew", () => {
  const view = new SideView();
  expect(view.check(0, 0.15, 0.25)).toBe("checking");
  for (let i = 1; i < 8; i++) view.check(i * 100, 0.15, 0.25);
  expect(view.check(800, 0.6, 0.8)).toBe("side");
  for (let i = 9; i < 24; i++) view.check(i * 100, 0.5, 0.65);
  expect(view.check(2400, 0.5, 0.65)).toBe("skew");
});
it("leaves time to mount, extends a ready average and finishes after four idle seconds", () => {
  const timer = new FinishTimer();
  expect(timer.update(80000, 0)).toBe(false);
  expect(timer.update(120000, 30000)).toBe(false);
  expect(timer.update(123000, 32200)).toBe(false);
  expect(timer.update(126999, 32200)).toBe(false);
  expect(timer.update(127000, 32200)).toBe(true);
});
import { sourcePoint } from "../src/lens";
it("maps corrected pixels to a centred equidistant lens", () => {
  expect(sourcePoint({ x: 400, y: 300 }, 800, 600, 1.2)).toEqual({
    x: 400,
    y: 300,
  });
  const p = { x: 760, y: 570 };
  expect(sourcePoint(p, 800, 600, 0)).toEqual(p);
  const mapped = sourcePoint(p, 800, 600, 1.2);
  const r = Math.hypot(mapped.x - 400, mapped.y - 300) / 500;
  expect(Math.tan(1.2 * r) / 1.2).toBeCloseTo(0.9, 8);
});
import { unpackPose } from "../src/pose-track";
it("keeps only time and eight near-side joints from accepted turns after warm-up", () => {
  const ride = new Ride();
  const samples = sample(defaults);
  for (const f of samples) ride.push(f);
  const { ms } = ride.progress.stats!;
  const track = ride.replay(ms);
  expect(track.length).toBeGreaterThan(300);
  expect(track[0][0]).toBe(0);
  expect(track.at(-1)![0]).toBeLessThan(ms);
  expect(
    track.every(
      (row, i) =>
        row.length === 17 &&
        row.every(Number.isFinite) &&
        (!i || row[0] > track[i - 1][0]),
    ),
  ).toBe(true);
  expect(track.length).toBeLessThan(samples.filter((f) => f.t > 5000).length);
  expect(Object.keys(unpackPose(track[0])).sort()).toEqual(
    Object.keys(samples[0].p).sort(),
  );
  expect(ride.replay(1000).every((row) => row[0] < 1000)).toBe(true);
});

import { extract } from "../src/model";
it("uses the outermost camera pixels while rejecting missing joints", () => {
  const points = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 1,
  }));
  points[11].y = 0;
  points[15].x = 0;
  points[23].x = points[24].x = 0;
  points[27].y = 719 / 720;
  points[27].x = 1279 / 1280;
  const result = extract(points, 1280, 720, 0, 0)!;
  expect(result.frame.q).toBe(1);
  expect(result.frame.p.ankle).toEqual({ x: 1279, y: 719 });
  points[27].y = 1.01;
  expect(extract(points, 1280, 720, 0, 0)?.frame.q).toBe(0);
});
it("gives the same knee analysis at the edge as in the centre", () => {
  const frames = sample({ ...defaults, height: 670 });
  const mid = analyse(frames)!;
  const minX = Math.min(...frames.map((f) => f.p.hip.x));
  const maxY = Math.max(...frames.map((f) => f.p.ankle.y));
  for (const f of frames)
    for (const joint of Object.values(f.p)) {
      joint.x -= minX;
      joint.y += 1079 - maxY;
    }
  const edge = analyse(frames)!;
  expect(edge.min).toBeCloseTo(mid.min);
  expect(advise(edge, 0, enabled, {}, undefined, true)).toEqual(
    advise(mid, 0, enabled, {}, undefined, true),
  );
});

it("explains small live deviations on both sides without an unsupported movement", () => {
  const stats = analyse(sample(defaults))!;
  for (const [min, word] of [
    [41.2, "above"],
    [28.8, "below"],
  ] as const) {
    const a = advise({ ...stats, min }, 0, enabled, {}, undefined, true);
    expect(a.why).toContain("1.2° " + word);
    expect(a.key).toBeUndefined();
  }
});

it("assesses comfort independently of a borderline live knee angle", () => {
  const s = { ...analyse(sample(defaults))!, min: 41.2 };
  for (const [issue, key, delta] of [
    [1, "reach", -5],
    [2, "reach", 5],
    [3, "stack", 5],
    [4, "stack", -5],
    [5, "offset", -5],
    [6, "offset", 5],
    [7, "crank", -2.5],
  ] as const) {
    expect(
      advise(s, issue, enabled, defaults, [165, 167.5, 170], true),
    ).toMatchObject({ key, delta });
    expect(
      advise(
        s,
        issue,
        enabled.filter((k) => k !== key),
        defaults,
        [165, 167.5, 170],
        true,
      ).key,
    ).toBeUndefined();
  }
  expect(advise(s, 7, enabled, {}, [165, 170], true).title).toBe(
    "Enter crank length",
  );
  expect(advise(s, 7, enabled, defaults, [170, 175], true).key).toBeUndefined();
});

import { fitPlan, type Profile } from "../src/profile";
it("adapts bar height to sustainable posture and keeps independent adjustments fixed", () => {
  const s = { ...analyse(sample(defaults))!, min: 41.2, torso: 45.9 };
  const plan = (
    style: Profile["style"],
    mobility: Profile["mobility"],
    issue = 0,
  ) =>
    fitPlan(s, { style, mobility }, issue, enabled, defaults, [165, 170], true);
  expect(plan("upright", "unknown").decisions.stack.delta).toBe(5);
  expect(plan("race", "limited").decisions.stack.delta).toBe(5);
  expect(plan("race", "unknown").decisions.stack.key).toBeUndefined();
  expect(plan("race", "steady").decisions.stack.key).toBeUndefined();
  expect(plan("endurance", "steady").decisions.stack.key).toBeUndefined();
  const race = plan("race", "flexible");
  expect(race.decisions.stack.delta).toBe(-5);
  expect(race.decisions.stack.why).toContain("45.9°");
  expect(Object.values(race.decisions).filter((a) => a.key)).toHaveLength(1);
  expect(plan("race", "flexible", 1).first).toBe("reach");
  expect(plan("race", "flexible", 1).decisions.stack.delta).toBeUndefined();
  expect(plan("race", "limited", 4).decisions.stack.delta).not.toBe(-5);
});

import { metrics, missingJoint, replayShoulder } from "../src/fit";
import { unpackFrame } from "../src/pose-track";
it("distinguishes torso-to-arm angle from elbow bend and preserves both when mirrored", () => {
  const pose = {
    ...simulate(defaults, 0),
    hip: { x: 0, y: 10 },
    shoulder: { x: 0, y: 0 },
    elbow: { x: 10, y: 0 },
    wrist: { x: 20, y: 10 },
  };
  for (const sign of [1, -1]) {
    for (const point of Object.values(pose)) point.x *= sign;
    expect(metrics(pose).shoulder).toBeCloseTo(90);
    expect(metrics(pose).elbow).toBeCloseTo(45);
  }
});
it("recovers shoulder angle from accepted turns, without another settling period", () => {
  const ride = new Ride();
  for (const f of sample(defaults)) ride.push(f);
  const stats = ride.progress.stats!;
  expect(replayShoulder(ride.replay(stats.ms))).toBeCloseTo(stats.shoulder!, 1);
  expect(replayShoulder([])).toBeNull();
});
it("keeps leg analysis with unreliable wrists and toes and masks the affected replay angles", () => {
  const ride = new Ride();
  const frames = sample(defaults);
  for (const f of frames)
    ride.push({ ...f, missing: missingJoint.wrist | missingJoint.toe });
  const stats = ride.progress.stats!;
  expect(stats.elbow).toBeNull();
  expect(stats.ankle).toBeNull();
  expect(stats.shoulder).toBeCloseTo(analyse(frames)!.shoulder!);
  expect(stats.min).toBeCloseTo(analyse(frames)!.min);
  const first = unpackFrame(ride.replay(stats.ms)[0]);
  expect(metrics(first.p, first.missing).elbow).toBeNaN();
  expect(
    fitPlan(
      stats,
      { style: "race", mobility: "flexible" },
      0,
      enabled,
      defaults,
      [],
      true,
    ).decisions.stack.key,
  ).toBeUndefined();
});
it("flags near-straight arms before suggesting extra reach or drop", () => {
  const stats = { ...analyse(sample(defaults))!, elbow: 5 };
  const plan = (issue: number) =>
    fitPlan(
      stats,
      { style: "race", mobility: "flexible" },
      issue,
      enabled,
      defaults,
      [],
      true,
    );
  expect(plan(0).decisions.stack.key).toBeUndefined();
  expect(plan(2).decisions.reach.key).toBeUndefined();
  expect(plan(1).decisions.reach.delta).toBe(-5);
});
