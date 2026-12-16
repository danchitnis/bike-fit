import { player, sampleMetrics } from "./player";
import { drawTrackedCyclist } from "./draw";
import { revolutions, dist, median, type Bars } from "./fit";
import { unpackPose, unpackFrame, type PoseTrack } from "./pose-track";
const get = (id: string) => document.getElementById(id)!;
const ui = player(true);
const { avatar, landmarks, time, rate } = ui;
const panel = get("replay");
const toggle = get("replay-toggle") as HTMLButtonElement;
const canvas = get("replay-pose") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const clock = (ms: number) => (ms / 1000).toFixed(2) + " s";
let stopPlayback = () => {};
export function hideReplay() {
  stopPlayback();
  ui.expanded(false);
  panel.hidden = true;
  toggle.setAttribute("aria-expanded", "false");
  toggle.textContent = "Replay pose";
}
get("replay-close").onclick = () => {
  hideReplay();
  toggle.focus();
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopPlayback();
});
const resize = new ResizeObserver(() => refresh());
let refresh = () => {};
export function loadReplay(
  track?: PoseTrack,
  duration = 0,
  bars: Bars = "drop",
) {
  hideReplay();
  toggle.hidden = !track?.length;
  toggle.onclick = null;
  ui.clear();
  resize.disconnect();
  refresh = () => {};
  stopPlayback = () => {};
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (!track?.length) return;
  const rows = track;
  const end = Math.round(duration);
  time.max = String(end);
  rate.value = "1";
  let index = 0,
    t = 0,
    raf = 0,
    last = 0;
  // One scale and translation for the whole ride preserves hip movement.
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const frame of rows)
    for (let n = 1; n < 17; n += 2) {
      left = Math.min(left, frame[n] / 10);
      right = Math.max(right, frame[n] / 10);
      top = Math.min(top, frame[n + 1] / 10);
      bottom = Math.max(bottom, frame[n + 1] / 10);
    }
  // Estimate body scale and facing once, independent of tracking jitter.
  const samples = rows
    .filter((_, i) => i % Math.max(1, Math.floor(rows.length / 100)) === 0)
    .map(unpackPose);
  const unit = Math.max(
    0.001,
    median(
      samples.map(
        (p) => (dist(p.hip, p.knee) + dist(p.hip, p.shoulder)) / 1015,
      ),
    ),
  );
  const facing = median(samples.map((p) => p.wrist.x - p.hip.x)) < 0 ? -1 : 1;
  top -= unit * 268;
  bottom += unit * 24;
  left -= unit * (facing === 1 ? 105 : 140);
  right += unit * (facing === 1 ? 140 : 105);
  const frames = rows.map(unpackFrame);
  const turns = revolutions(frames);
  let turn = 0;
  const readings = frames.map(({ t, p, missing }) => {
    while (turn + 1 < turns.length && t >= turns[turn].end) turn++;
    const cycle = turns[turn];
    // The first and last partial turns use the nearest complete turn.
    const rpm =
      cycle && (turn === 0 || t >= cycle.end - cycle.duration)
        ? cycle.rpm
        : undefined;
    return sampleMetrics(t, p, rpm, missing);
  });
  function render() {
    const dpr = Math.min(devicePixelRatio, 2);
    const w = Math.round(canvas.clientWidth * dpr),
      h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const scale = Math.min(
      (w - 64 * dpr) / Math.max(1, right - left),
      (h - 40 * dpr) / Math.max(1, bottom - top),
    );
    ctx.clearRect(0, 0, w, h);
    ctx.save();
    ctx.lineCap = ctx.lineJoin = "round";
    ctx.translate(
      w / 2 - ((left + right) / 2) * scale,
      h / 2 - ((top + bottom) / 2) * scale,
    );
    ctx.scale(scale, scale);
    drawTrackedCyclist(
      ctx,
      frames[index].p,
      unit,
      facing,
      bars,
      avatar.checked,
      landmarks.checked,
      frames[index].missing,
    );
    ctx.restore();
    ui.plot(readings, index);
    time.value = String(Math.round(t));
    time.style.setProperty("--fill", (100 * t) / end + "%");
    get("replay-clock").textContent = clock(t) + " / " + clock(end);
    time.setAttribute("aria-valuetext", clock(t));
    ui.prev.disabled = index === 0;
    ui.next.disabled = index === rows.length - 1;
  }
  refresh = render;
  resize.observe(canvas);
  function seek(ms: number) {
    t = Math.min(end, ms);
    while (index < rows.length - 1 && rows[index + 1][0] <= t) index++;
    while (index > 0 && rows[index][0] > t) index--;
    render();
  }
  stopPlayback = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    ui.playing(false);
  };
  function tick(now: number) {
    seek(t + Math.max(0, now - last) * Number(rate.value));
    last = now;
    if (t >= end) stopPlayback();
    else raf = requestAnimationFrame(tick);
  }
  function start() {
    if (t >= end) seek(0);
    ui.playing(true);
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }
  function step(delta: number) {
    stopPlayback();
    seek(rows[Math.min(rows.length - 1, Math.max(0, index + delta))][0]);
  }
  ui.bind(
    () => (raf ? stopPlayback() : start()),
    step,
    (ms) => {
      stopPlayback();
      seek(ms);
    },
    render,
  );
  toggle.onclick = () => {
    if (!panel.hidden) return hideReplay();
    panel.hidden = false;
    toggle.textContent = "Close replay";
    toggle.setAttribute("aria-expanded", "true");
    render();
    start();
    panel.scrollIntoView({ block: "start" });
  };
}
