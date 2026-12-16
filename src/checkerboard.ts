// The supplied A4 sheet has 8 x 6 squares, hence 7 x 5 internal corners.
// Work on the raw camera frame. Only coordinates survive a detection pass.
type Point = { x: number; y: number };
type Corner = Point & { sign: number; score: number };
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

export function detectBoard(
  gray: Uint8Array,
  w: number,
  h: number,
): Point[] | undefined {
  const candidates: Corner[] = [];
  // Opposite quadrants match, adjacent ones have opposite contrast.
  for (let y = 6; y < h - 6; y += 2)
    for (let x = 6; x < w - 6; x += 2) {
      const i = y * w + x,
        d = 4 * w;
      const a = gray[i - d - 4],
        b = gray[i - d + 4],
        c = gray[i + d - 4],
        e = gray[i + d + 4];
      const sign = a > b ? 1 : -1;
      const score =
        sign > 0
          ? Math.min(a, e) - Math.max(b, c)
          : Math.min(b, c) - Math.max(a, e);
      if (score < 55) continue;
      candidates.push({ x, y, sign, score });
    }
  if (candidates.length < 35 || candidates.length > 15000) return;
  const corners: Corner[] = [];
  // Intersect edge normals in a small window to locate the corner at subpixel precision.
  for (const p of candidates.sort((a, b) => b.score - a.score)) {
    if (corners.some((q) => Math.abs(q.x - p.x) < 5 && Math.abs(q.y - p.y) < 5))
      continue;
    let { x, y } = p;
    for (let pass = 0; pass < 2; pass++) {
      let xx = 0,
        xy = 0,
        yy = 0,
        u = 0,
        v = 0;
      for (let j = Math.round(y) - 5; j <= Math.round(y) + 5; j++)
        for (let k = Math.round(x) - 5; k <= Math.round(x) + 5; k++) {
          const i = j * w + k,
            gx = gray[i + 1] - gray[i - 1],
            gy = gray[i + w] - gray[i - w];
          const dot = gx * k + gy * j;
          xx += gx * gx;
          xy += gx * gy;
          yy += gy * gy;
          u += dot * gx;
          v += dot * gy;
        }
      const det = xx * yy - xy * xy;
      if (det <= 0.04 * (xx + yy) ** 2) {
        x = NaN;
        break;
      }
      x = (yy * u - xy * v) / det;
      y = (xx * v - xy * u) / det;
      if (!(x >= 6 && x < w - 6 && y >= 6 && y < h - 6)) {
        x = NaN;
        break;
      }
    }
    if (
      Number.isFinite(x) &&
      distance(p, { x, y }) < 6 &&
      !corners.some((q) => distance(q, { x, y }) < 6)
    )
      corners.push({ ...p, x, y });
    if (corners.length > 400) return;
  }
  if (corners.length < 35) return;
  // Walk adjacent alternating corners to the right and down. Require all
  // neighbouring rows to agree, including both paths to every inner point.
  function next(p: Corner, vertical: boolean) {
    let best: Corner | undefined,
      limit = Math.max(w, h) / 5;
    for (const q of corners) {
      if (q.sign === p.sign) continue;
      const along = vertical ? q.y - p.y : q.x - p.x,
        across = vertical ? q.x - p.x : q.y - p.y;
      if (along >= 10 && along < limit && Math.abs(across) < 0.48 * along) {
        best = q;
        limit = along;
      }
    }
    return best;
  }
  for (const start of corners) {
    const grid = [start];
    for (let i = 1; i < 35; i++) {
      const col = i % 7;
      const q = col ? next(grid[i - 1], false) : next(grid[i - 7], true);
      if (
        !q ||
        grid.includes(q) ||
        (col && i >= 7 && next(grid[i - 7], true) !== q)
      )
        break;
      if (
        col >= 2 &&
        distance(q, grid[i - 1]) / distance(grid[i - 1], grid[i - 2]) > 1.6
      )
        break;
      grid.push(q);
    }
    if (grid.length === 35) return grid;
  }
}

// Inverse of lens.ts radialScale. Fit lines independently so ordinary
// perspective from tilting a flat sheet does not count as lens curvature.
function residual(board: Point[], w: number, h: number, s: number) {
  const pts = board.map((p) => {
    const x = p.x - w / 2,
      y = p.y - h / 2,
      r = (2 * Math.hypot(x, y) * s) / Math.hypot(w, h);
    const scale = r === 0 ? 1 : r >= 1.49 ? Infinity : Math.tan(r) / r;
    return { x: x * scale, y: y * scale };
  });
  let total = 0;
  function line(i: number, n: number, step: number) {
    const a = pts[i],
      b = pts[i + (n - 1) * step],
      length = distance(a, b);
    for (let j = 1; j < n - 1; j++) {
      const p = pts[i + j * step];
      const cross = (b.y - a.y) * (p.x - a.x) - (b.x - a.x) * (p.y - a.y);
      total += (cross / length ** 2) ** 2;
    }
  }
  for (let i = 0; i < 5; i++) line(i * 7, 7, 1);
  for (let i = 0; i < 7; i++) line(i, 5, 7);
  return Math.sqrt(total / 46);
}
export function estimateStrength(boards: Point[][], w: number, h: number) {
  if (boards.length < 3 || boards.some((b) => b.length !== 35)) return;
  const loss = (s: number) =>
    boards.reduce((sum, b) => sum + residual(b, w, h, s) ** 2, 0) /
    boards.length;
  const initial = loss(0);
  let score = initial,
    best = 0;
  for (let n = 1; n <= 32; n++) {
    const value = loss(n / 20);
    if (value < score) {
      best = n / 20;
      score = value;
    }
  }
  if (!Number.isFinite(score) || Math.sqrt(score) > 0.006 || best === 1.6)
    return;
  if (Math.sqrt(initial) - Math.sqrt(score) < 0.0008 || score > 0.7 * initial)
    return Math.sqrt(initial) < 0.004 ? 0 : undefined;
  return best;
}

export class BoardScan {
  private buffer = document.createElement("canvas");
  private ctx = this.buffer.getContext("2d", { willReadFrequently: true })!;
  private boards: Point[][] = [];
  private previous?: Point[];
  private last = -Infinity;
  private dots: Point[] = [];
  constructor(
    private status: HTMLElement,
    private complete: (s?: number) => void,
  ) {}
  draw(video: HTMLVideoElement, overlay: CanvasRenderingContext2D, t: number) {
    const { width, height } = overlay.canvas;
    const factor = Math.min(1, 1280 / Math.max(width, height));
    const w = Math.round(width * factor),
      h = Math.round(height * factor);
    const horizontal = w >= h;
    const index = this.boards.length;
    const at = [0.5, 0.24, 0.76][index];
    const x = w * (horizontal ? at : 0.5),
      y = h * (horizontal ? 0.5 : at);
    const name =
      index === 0
        ? "centre"
        : horizontal
          ? index === 1
            ? "left"
            : "right"
          : index === 1
            ? "top"
            : "bottom";
    if (t - this.last > 250) {
      this.last = t;
      this.buffer.width = w;
      this.buffer.height = h;
      this.ctx.drawImage(video, 0, 0, w, h);
      const pixels = this.ctx.getImageData(0, 0, w, h).data;
      const gray = new Uint8Array(w * h);
      for (let i = 0; i < gray.length; i++)
        gray[i] =
          (pixels[4 * i] + 2 * pixels[4 * i + 1] + pixels[4 * i + 2]) >> 2;
      pixels.fill(0);
      this.ctx.clearRect(0, 0, w, h);
      const grid = detectBoard(gray, w, h);
      gray.fill(0);
      this.dots = grid ?? [];
      let hint = "Keep all squares visible, level and facing the camera.";
      if (
        grid &&
        (Math.abs(grid[17].x - x) > w * 0.09 ||
          Math.abs(grid[17].y - y) > h * 0.09)
      )
        hint = "Move the middle of the pattern into the blue box.";
      else if (grid && distance(grid[0], grid[6]) < Math.min(w, h) * 0.32)
        hint = "Bring the pattern closer.";
      else if (grid) {
        hint = "Hold still…";
        const previous = this.previous;
        this.previous = grid;
        if (
          previous &&
          grid.every(
            (p, i) => distance(p, previous[i]) < Math.max(w, h) * 0.009,
          )
        ) {
          this.boards.push(grid);
          this.previous = undefined;
          if (this.boards.length === 3) {
            this.complete(estimateStrength(this.boards, w, h));
            return;
          }
          this.status.textContent = "Captured. Move to the next box.";
          return;
        }
      } else this.previous = undefined;
      this.status.textContent = index + 1 + " of 3 · " + name + " — " + hint;
    }
    overlay.clearRect(0, 0, width, height);
    overlay.save();
    overlay.scale(width / w, height / h);
    overlay.strokeStyle = "#38bdf8";
    overlay.lineWidth = Math.max(3, w / 300);
    overlay.strokeRect(x - w * 0.09, y - h * 0.09, w * 0.18, h * 0.18);
    overlay.fillStyle = "#38bdf8";
    for (const p of this.dots) {
      overlay.beginPath();
      overlay.arc(p.x, p.y, Math.max(3, w / 300), 0, 2 * Math.PI);
      overlay.fill();
    }
    overlay.restore();
  }
}
