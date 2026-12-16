import { median } from "./fit";

// The projected width of the shoulders and hips is a coarse alignment check.
// Do not turn it into a camera angle or a perspective correction.
export class SideView {
  private samples: { t: number; hip: number; shoulder: number }[] = [];
  check(t: number, hip: number, shoulder: number) {
    this.samples.push({ t, hip, shoulder });
    this.samples = this.samples.filter((v) => t - v.t <= 1200);
    if (this.samples.length < 4 || t - this.samples[0].t < 500)
      return "checking";
    const hips = median(this.samples.map((v) => v.hip));
    const shoulders = median(this.samples.map((v) => v.shoulder));
    if (hips > 0.38 || shoulders > 0.58) return "skew";
    return "side";
  }
}

// Use time since the last *complete pedal turn*, not just pose presence.
// A stationary person can stay in the frame after getting off the bike.
export class FinishTimer {
  private lastTurn = 0;
  private previous = 0;
  update(t: number, ms: number) {
    if (ms > this.previous) {
      this.previous = ms;
      this.lastTurn = t;
    }
    return this.previous > 0 && t - this.lastTurn >= 4000;
  }
}
