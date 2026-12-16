import PoseWorker from "./pose.worker?worker";
import {
  aggregate,
  measureTurn,
  dist,
  median,
  requiredMs,
  type Stats,
  type Cycle,
  type Frame,
} from "./fit";
import { appendTurn, type PoseTrack } from "./pose-track";
import { extract } from "./model";
import type { Crops, Sample } from "./crops";
export type Analysis = { track: PoseTrack; stats: Stats };
export type Update = {
  done: number;
  total: number;
  seconds?: number;
  result?: Analysis;
  message?: string;
};
let cancel: (() => void) | undefined;
export function cancelEnhancement() {
  cancel?.();
}
window.addEventListener("pagehide", cancelEnhancement);

export function enhance(
  store: Crops,
  update: (u: Update) => void,
  fold?: number,
  observe?: (f: Frame) => void,
) {
  cancelEnhancement();
  const total = store.count;
  let worker: Worker | undefined,
    timeout = 0,
    done = 0,
    start = 0,
    elapsed = 0,
    closed = false;
  const turns: Cycle[] = [],
    track: PoseTrack = [];
  let current: Sample | undefined,
    frames: Frame[] = [];
  const insufficient =
    "Not enough complete, steady turns for enhanced analysis. Showing live measurements.";
  const unavailable =
    "Enhanced analysis unavailable. Showing live measurements.";
  function finish(message?: string, result?: Analysis) {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    worker?.terminate();
    store.clear();
    current = undefined;
    cancel = undefined;
    update({ done, total, message, result });
  }
  cancel = () => finish("Enhancement cancelled. Temporary images cleared.");
  if (store.turns.reduce((n, t) => n + t.duration, 0) < requiredMs)
    return finish(insufficient);
  function send() {
    const batch = store.turns[0];
    if (!batch) {
      const stats = aggregate(turns).stats;
      if (!stats) return finish(insufficient);
      return finish(undefined, { stats, track });
    }
    current = batch.samples[0];
    const { crop, t } = current;
    worker!.postMessage({ crop, t }, [crop.rgb.buffer]);
    timeout = window.setTimeout(() => finish(unavailable), 20000);
  }
  try {
    update({ done, total });
    worker = new PoseWorker();
    worker.onerror = worker.onmessageerror = () => finish(unavailable);
    worker.onmessage = ({ data }) => {
      if (closed) return;
      clearTimeout(timeout);
      try {
        if (data.error) return finish(unavailable);
        if (data.ready) {
          start = performance.now();
          return send();
        }
        if (!current || data.t !== current.t) return finish(unavailable);
        const { crop, t, side } = current;
        const found = extract(
          data.landmarks ?? [],
          crop.width,
          crop.height,
          t,
          side,
        );
        if (found?.inFrame && found.frame.q >= 0.65) {
          frames.push(found.frame);
          observe?.(found.frame);
        }
        const { samples, end, duration } = store.turns[0];
        samples.shift();
        current = undefined;
        done++;
        if (!samples.length) {
          const begin = end - duration;
          const gap = duration * 0.2;
          if (
            frames.length >= 8 &&
            frames[0].t - begin <= gap &&
            frames.every((f, i) => (frames[i + 1]?.t ?? end) - f.t <= gap)
          ) {
            const leg = median(frames.map((f) => dist(f.p.hip, f.p.knee)));
            const turn = measureTurn(frames, end, duration, leg * 0.45, leg);
            if (turn) {
              turns.push(turn);
              appendTurn(track, frames, begin, end, elapsed);
              elapsed += duration;
            }
          }
          frames = [];
          store.turns.shift();
        }
        update({
          done,
          total,
          seconds: Math.ceil(
            ((performance.now() - start) * (total - done)) / done / 1000,
          ),
        });
        send();
      } catch {
        finish(unavailable);
      }
    };
    timeout = window.setTimeout(() => finish(unavailable), 45000);
    worker.postMessage({ init: true, offline: true, fold });
  } catch {
    finish(unavailable);
  }
}
