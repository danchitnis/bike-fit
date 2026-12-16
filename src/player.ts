import { metrics, type Pose } from "./fit";

export const windowMs = 4000;
export function sampleMetrics(t: number, p: Pose, rpm?: number, missing = 0) {
  const { knee, hip, torso, elbow, shoulder } = metrics(p, missing);
  return {
    t,
    values: [knee, hip, torso, rpm, elbow, shoulder].map((n) =>
      Number.isFinite(n) ? n : undefined,
    ),
  };
}
export type Reading = ReturnType<typeof sampleMetrics>;

export function player(replay = false) {
  const root = document.getElementById(replay ? "replay-viewer" : "viewer")!;
  const controls = root.querySelector(".transport")!;
  const [prev, play, next] = controls.querySelectorAll("button");
  const time = controls.querySelector("input")!;
  const rate = controls.querySelector("select")!;
  const [avatar, landmarks] =
    root.querySelectorAll<HTMLInputElement>(".layers input");
  const cards = Array.from(
    document.querySelectorAll(
      replay ? "#replay-metrics .readouts div" : "#metrics .readouts div",
    ),
    (card) => ({
      value: card.querySelector("strong")!,
      ctx: card.querySelector("canvas")!.getContext("2d")!,
    }),
  );
  const expand = root.querySelector<HTMLButtonElement>(
    '[aria-label="Expand view"]',
  )!;
  function expanded(on: boolean) {
    root.classList.toggle("expanded", on);
    expand.setAttribute("aria-label", on ? "Collapse view" : "Expand view");
  }
  expand.onclick = () => expanded(!root.classList.contains("expanded"));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") expanded(false);
  });
  let redraw = () => {};
  avatar.onchange = landmarks.onchange = (e) => {
    if (!avatar.checked && !landmarks.checked)
      (e.target === avatar ? landmarks : avatar).checked = true;
    redraw();
  };
  function playing(on: boolean) {
    const label = on ? "Pause" : "Play";
    play.setAttribute("aria-label", label);
    play.querySelector("span")!.textContent = label;
    play.querySelector("use")!.setAttribute("href", on ? "#pause" : "#play");
  }
  function bind(
    toggle: () => void,
    step: (n: number) => void,
    seek: (value: number) => void,
    render: () => void,
  ) {
    play.onclick = toggle;
    prev.onclick = () => step(-1);
    next.onclick = () => step(1);
    time.oninput = () => seek(+time.value);
    redraw = render;
  }
  function clear() {
    play.onclick = prev.onclick = next.onclick = time.oninput = null;
    redraw = () => {};
    plot([]);
  }
  // The cursor always identifies the displayed sample, even on reverse seeks.
  function plot(data: Reading[], index = data.length - 1) {
    const current = data[index];
    const start = Math.max(
      data[0]?.t ?? 0,
      Math.min(
        (current?.t ?? 0) - windowMs / 2,
        (data.at(-1)?.t ?? 0) - windowMs,
      ),
    );
    let first = index,
      last = index;
    while (first > 0 && data[first - 1].t >= start) first--;
    while (last + 1 < data.length && data[last + 1].t <= start + windowMs)
      last++;
    const rows = data.slice(first, last + 1);
    cards.forEach(({ value, ctx }, i) => {
      const v = current?.values[i];
      value.textContent =
        v == null ? "—" : i === 3 ? Math.round(v) + " rpm" : v.toFixed(1) + "°";
      ctx.clearRect(0, 0, 240, 46);
      const ys = rows.flatMap((row) => row.values[i] ?? []);
      if (!ys.length) return;
      const lo = Math.min(...ys),
        hi = Math.max(...ys);
      const x = (t: number) => 5 + (230 * (t - start)) / windowMs;
      const y = (n: number) =>
        23 - (36 * (n - (hi + lo) / 2)) / Math.max(10, hi - lo);
      ctx.strokeStyle = ctx.fillStyle =
        document.documentElement.dataset.theme === "dark"
          ? "#52c7ff"
          : "#098bc5";
      ctx.lineWidth = 3;
      ctx.beginPath();
      let pen = false;
      for (const row of rows) {
        const n = row.values[i];
        if (n == null) {
          pen = false;
          continue;
        }
        if (pen) ctx.lineTo(x(row.t), y(n));
        else ctx.moveTo(x(row.t), y(n));
        pen = true;
      }
      ctx.stroke();
      if (v != null) {
        ctx.beginPath();
        ctx.arc(x(current.t), y(v), 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  }
  return {
    avatar,
    landmarks,
    time,
    rate,
    prev,
    next,
    playing,
    bind,
    clear,
    expanded,
    plot,
  };
}
