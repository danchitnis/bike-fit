import type { Crop } from "./refinement";
import type { Cycle } from "./fit";
export type Sample = { crop: Crop; t: number; side: number };
export type Batch = { end: number; duration: number; samples: Sample[] };
export const cropBytes = 192 * 256 * 3;
// Leave headroom for the worker's transient crop and normalization tensor.
export const maxCrops = 840;
function wipe(samples: Sample[]) {
  for (const { crop } of samples) if (crop.rgb.byteLength) crop.rgb.fill(0);
  samples.length = 0;
}
export class Crops {
  private pending: Sample[] = [];
  private next = 0;
  turns: Batch[] = [];
  peak = 0;
  get count() {
    return (
      this.pending.length + this.turns.reduce((n, b) => n + b.samples.length, 0)
    );
  }
  due(t: number) {
    while (this.pending.length && this.pending[0].t < t - 2500)
      this.pending.shift()!.crop.rgb.fill(0);
    if (t < this.next) return false;
    this.next = (t - this.next >= 50 ? t : this.next) + 50;
    return true;
  }
  add(sample: Sample) {
    while (this.count >= maxCrops && this.turns.length)
      wipe(this.turns.shift()!.samples);
    if (this.count >= maxCrops) {
      sample.crop.rgb.fill(0);
      return;
    }
    this.pending.push(sample);
    this.peak = Math.max(this.peak, this.count);
  }
  accept({ end, duration }: Cycle) {
    const samples: Sample[] = [];
    while (this.pending.length && this.pending[0].t < end) {
      const s = this.pending.shift()!;
      if (s.t < end - duration - 0.001) s.crop.rgb.fill(0);
      else samples.push(s);
    }
    if (samples.length >= 8) this.turns.push({ end, duration, samples });
    else wipe(samples);
  }
  seal() {
    wipe(this.pending);
    return this;
  }
  clear() {
    this.seal();
    for (const b of this.turns) wipe(b.samples);
    this.turns.length = 0;
    this.next = 0;
  }
}
