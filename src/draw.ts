import { dropBar } from "./drop-bar";
import {
  type P,
  type Pose,
  type Bike,
  type Key,
  type Bars,
  type Advice,
  type Rider,
  simulate,
  dir,
  dist,
  plus,
  polar,
  metrics,
} from "./fit";
const ink = "#172233",
  blue = "#34465c",
  sky = "#039fe6",
  white = "#ffffff";
// The frame stays rigid. Only the seatpost, saddle rails and cockpit adjust.
const topTubeY = -425;
const postAt = (y: number) => ({ x: y * 0.31, y });
const collar = postAt(topTubeY);
const head = { x: 345, y: topTubeY };
export function draw(
  canvas: HTMLCanvasElement,
  b: Bike,
  phase: number,
  r: Rider,
  mode: string,
  overlay: boolean,
  review?: { focus: Key; advice: Advice; proposed: boolean },
  avatar = true,
) {
  const dark = document.documentElement.dataset.theme === "dark";
  const c = canvas.getContext("2d")!;
  const width = canvas.clientWidth,
    height = canvas.clientHeight,
    dpr = Math.min(devicePixelRatio, 2);
  if (!width || !height) return;
  if (
    canvas.width !== Math.round(width * dpr) ||
    canvas.height !== Math.round(height * dpr)
  ) {
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
  }
  const s = review
    ? Math.min(width / 2020, height / 1370)
    : Math.min(width / 2070, height / 1870);
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, width, height);
  c.translate(
    width * 0.5,
    review
      ? height / 2 + 338 * s
      : height - (height - 1870 * s) * 0.45 - 335 * s,
  );
  c.scale(s, s);
  const mirrored = mode === "mirror";
  if (mirrored) c.scale(-1, 1);
  c.translate(-80, 0);
  c.lineJoin = c.lineCap = "round";
  const { path, local, leg, body } = cyclistArt(c, b.bars, r.size / 100);
  const { line, dot } = primitives(c);
  const p = simulate(b, phase, r),
    other = simulate(b, phase + Math.PI, r);
  const bb = { x: 0, y: 0 },
    rear = { x: -435, y: -55 },
    front = { x: 615, y: -55 };
  const seat = { x: b.offset - 150, y: 78 - b.height };
  const stem = { x: head.x - 23, y: dropBar.clamp.y - b.stack };
  const handX = b.reach - (b.bars === "flat" ? 60 : 0);
  const pedal = polar(bb, b.crank, phase);

  path("M-1450 284 H1450", "", dark ? "#627185" : "#bfc9d3", 3);
  c.save();
  c.translate(85, 287);
  c.scale(1, 0.023);
  dot(bb, 906, "#17243318");
  c.restore();
  for (const hub of [rear, front]) {
    dot(hub, 323, dark ? "#abbfd71a" : "#ffffff3d", ink, 31);
    if (dark) dot(hub, 338, "", "#8292a8", 3);
    dot(hub, 297, "", blue, 26);
    dot(hub, 325, "", "#626b73", 3);
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      line(
        polar(hub, 28, a + 0.45 * (i % 2 ? 1 : -1)),
        polar(hub, 285, a),
        dark ? "#90a2b6" : "#657281",
        2.5,
      );
    }
    dot(hub, 34, "#a0a9b2", ink, 7);
    dot(hub, 17, ink);
    for (let i = 0; i < 3; i++)
      local(hub, 2.094 * i + 0.25, () =>
        path("M291 0 L309 0 L305 63 L288 63Z", "#8090a1"),
      );
  }
  if (!review && avatar) leg(other, true);
  line(polar(bb, b.crank, phase + Math.PI), bb, blue, 28);
  line(rear, collar, blue, 21);
  line(rear, bb, ink, 26);
  const partKey =
    review?.advice.key ??
    (review?.focus === "height" ? undefined : review?.focus);
  const direction = Math.sign(review?.advice.delta ?? 0);
  const accent = dark ? "#55ceff" : "#008ed3";
  const active = review?.proposed && review.advice.key;
  const saddle = partKey === "height" || partKey === "offset";
  const cockpit = partKey === "stack" || partKey === "reach";
  line(collar, bb, blue, 59);
  line(collar, head, ink, 43);
  line(plus(head, 17, 99), bb, ink, 78);
  line(head, plus(head, 25, 99), ink, 62);
  line(plus(head, 23, 95), front, ink, 40);
  line(plus(head, 28, 99), front, "#48596c", 12);

  // The diagram exaggerates displacement. A true 5 mm step is about one screen pixel.
  function drawSeat(shift: number, color: string) {
    const post = plus(seat, 0, partKey === "height" ? -shift : 0);
    line(postAt(post.y + 18), collar, color, 38);
    local(plus(post, partKey === "offset" ? shift : 0, 0), 0, () =>
      path(
        "M-114 -14 Q-69 -18 -15 -6 L158 -3 Q174 12 154 24 L-38 32 Q-93 30 -114 -14Z",
        color,
        color,
        7,
      ),
    );
  }
  function drawStem(shift: number, color: string) {
    const pivot = plus(stem, 0, partKey === "stack" ? -shift : 0);
    const bars = {
      x:
        handX +
        (b.bars === "flat" ? 32 : dropBar.clamp.x) +
        (partKey === "reach" ? shift : 0),
      y: pivot.y,
    };
    line(head, pivot, color, 29);
    line(pivot, bars, color, 33);
    local(bars, 0, () => {
      if (b.bars === "flat") {
        path("M0 0 L37 12 L70 73", "", color, 16);
        dot({ x: 0, y: 0 }, 30, color);
        dot({ x: 0, y: 0 }, 17, "#8da3b9");
        dot({ x: 0, y: 0 }, 11, color);
        return;
      }
      local({ x: -dropBar.clamp.x, y: -dropBar.clamp.y }, 0, () => {
        // Separate the near-side hook and lever from the wheel and frame in projection.
        const outline = dark ? "#65778b" : "#f6faff";
        path(dropBar.tape, "", outline, 40);
        path(dropBar.lever, outline, outline, 9);
        path(dropBar.tape, "", color, 32);
        path(dropBar.lever, color);
        path(dropBar.hood, color);
        dot({ x: 107, y: 59 }, 6, dark ? "#91a7bd" : "#778da6");
        dot(dropBar.clamp, 19, color);
      });
    });
  }
  function compare(
    drawPart: (shift: number, color: string) => void,
    selected: boolean,
    amount: number,
  ) {
    if (selected && active) {
      c.save();
      c.globalAlpha = 0.32;
      drawPart(0, dark ? white : ink);
      c.restore();
    }
    drawPart(
      selected && active ? amount * direction : 0,
      selected ? accent : ink,
    );
  }
  compare(drawSeat, saddle, partKey === "height" ? 98 : 104);
  compare(drawStem, cockpit, partKey === "stack" ? 84 : 76);
  path(
    "M-443 -105 L0 -96 A96 96 0 0 1 0 96 L-443 -3 A51 51 0 0 1 -443 -105Z",
    "",
    blue,
    7,
  );
  dot(rear, 47, "#536273", ink, 9);
  dot(rear, 16, "#c0c7d0");
  dot(bb, 94, "", ink, 15);
  for (let i = 0; i < 5; i++)
    line(bb, polar(bb, 90, i * Math.PI * 0.4), ink, 20);
  dot(bb, 40, ink);
  compare(
    (shift, color) => {
      const foot = polar(bb, b.crank + shift, phase);
      line(bb, foot, color, 34);
      line(plus(foot, -44, 0), plus(foot, 44, 0), color, 18);
    },
    partKey === "crank",
    68,
  );
  dot(bb, 14, "#c0c9d2");
  if (review) {
    if (active) {
      const vertical = active === "height" || active === "stack";
      const origin =
        active === "crank"
          ? { x: 136, y: 92 }
          : saddle
            ? plus(
                seat,
                vertical ? -209 : 13,
                vertical ? -direction * 50 : -125,
              )
            : plus(
                stem,
                vertical ? handX - stem.x + 205 : handX - stem.x + 15,
                vertical ? -direction * 45 : -178,
              );
      const rotation =
        active === "crank"
          ? phase + Math.PI
          : vertical
            ? (-direction * Math.PI) / 2
            : direction < 0
              ? Math.PI
              : 0;
      local(origin, rotation, () => {
        const arrow = "M-85 -18H10V-58L90 0L10 58V18H-85Z";
        path(arrow, accent, dark ? "#132035" : white, 12);
        path(arrow, accent);
      });
      // Return the arrow centre in CSS pixels for the accessible HTML label.
      const point = c.getTransform().transformPoint(origin);
      return { x: point.x / dpr, y: point.y / dpr, clearance: 104 * s };
    } else if (!partKey && review.advice.title === "Keep your current setup") {
      const check = plus(seat, 0, -126);
      dot(check, 69, accent);
      local(check, 0, () => path("M-30 1L-9 24L33 -24", "", white, 16));
    }
    return;
  }
  if (avatar) body(p);
  if (!overlay) return;
  const u = 1 / s;
  c.save();
  c.setLineDash([6 * u, 6 * u]);
  dot(bb, b.crank, "", "#0ea5e9", 1.6 * u);
  c.restore();
  dot(bb, 4 * u, white, sky, 2 * u);
  dot(pedal, 4 * u, white, sky, 2 * u);
  jointOverlay(c, p, u, mirrored, width, avatar);
}
function primitives(c: CanvasRenderingContext2D) {
  function line(a: P, b: P, color: string, w: number) {
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.strokeStyle = color;
    c.lineWidth = w;
    c.stroke();
  }
  function dot(a: P, r: number, color: string, stroke = "", w = 1) {
    c.beginPath();
    c.arc(a.x, a.y, r, 0, Math.PI * 2);
    if (color) {
      c.fillStyle = color;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = w;
      c.stroke();
    }
  }

  return { line, dot };
}
function jointOverlay(
  c: CanvasRenderingContext2D,
  p: Pose,
  u: number,
  mirrored: boolean,
  width: number,
  avatar: boolean,
  missing = 0,
) {
  const dark = document.documentElement.dataset.theme === "dark";
  const { line, dot } = primitives(c);
  const joints = [
    p.wrist,
    p.elbow,
    p.shoulder,
    p.hip,
    p.knee,
    p.ankle,
    p.heel,
    p.toe,
    p.ankle,
  ];
  for (let i = 1; i < joints.length; i++)
    line(
      joints[i - 1],
      joints[i],
      avatar ? "#ffffffd9" : sky,
      (avatar ? 2 : 3) * u,
    );
  for (const a of joints) dot(a, 4.6 * u, white, sky, 2.3 * u);
  const m = metrics(p, missing);
  function label(center: P, a: P, b: P, value: number, dx: number, dy: number) {
    if (!Number.isFinite(value)) return;
    const aa =
        dir(center, a) +
        (center === p.elbow || center === p.knee ? Math.PI : 0),
      bb = dir(center, b);
    c.beginPath();
    c.arc(
      center.x,
      center.y,
      Math.min(94, 21 * u),
      aa,
      bb,
      Math.sin(bb - aa) < 0,
    );
    c.strokeStyle = "#52d1ff";
    c.lineWidth = 2.6 * u;
    c.stroke();
    const x = dx * Math.min(u * 43, 175),
      y = dy * Math.min(u * 32, 115);
    c.save();
    c.translate(center.x + x, center.y + y);
    c.scale(mirrored ? -u : u, u);
    c.font =
      "bold " + (width < 520 ? 11 : 13) + "px Inter Variable, sans-serif";
    const t = Math.round(value) + "°",
      w = c.measureText(t).width + 16;
    c.beginPath();
    c.roundRect(-w / 2, -12, w, 24, 6);
    c.fillStyle = dark ? white : ink;
    c.fill();
    c.fillStyle = dark ? ink : white;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(t, 0, 1);
    c.restore();
  }
  label(p.hip, p.shoulder, p.knee, m.hip, -1.2, -0.45);
  label(p.shoulder, p.hip, p.elbow, m.shoulder, -1.1, -0.72);
  label(p.elbow, p.shoulder, p.wrist, m.elbow, 1.08, -0.55);
  label(p.knee, p.hip, p.ankle, m.knee, 1.18, 0.32);
}

// Shared vector artwork. For replay only the observed side is drawn.
function cyclistArt(
  c: CanvasRenderingContext2D,
  bars: Bars | undefined,
  k: number,
  tracked = false,
) {
  const ink = tracked ? "#435876" : "#172233";
  function path(d: string, fill: string, stroke = "", w = 1) {
    const p = new Path2D(d);
    if (fill) {
      c.fillStyle = fill;
      c.fill(p);
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = w;
      c.stroke(p);
    }
  }
  function local(p: P, a: number, fn: () => void) {
    c.save();
    c.translate(p.x, p.y);
    c.rotate(a);
    fn();
    c.restore();
  }
  function part(a: P, b: P, len: number, fn: () => void) {
    local(a, dir(a, b), () => {
      c.scale(dist(a, b) / len, 1);
      fn();
    });
  }
  const skin = "#ebb18d",
    shade = "#c68366";
  function leg(m: Pose, far: boolean) {
    const flesh = far ? "#ad705a" : skin,
      short = far ? "#101a29" : ink;
    part(m.hip, m.knee, 450, () => {
      path(
        "M16 -77 Q160 -79 327 -57 Q413 -45 459 -41 Q500 -30 492 14 Q488 58 420 49 L280 58 L74 98Z",
        flesh,
      );
      path(
        "M126 54 Q262 31 411 39 L455 39 Q443 54 403 49 L191 78Z",
        far ? "#905543" : shade,
      );
      path(
        "M-92 21 C-103 -46 -44 -100 40 -99 Q152 -95 304 -68 L309 65 Q193 85 76 100 C-29 115 -81 86 -92 21Z",
        short,
      );
      path("M263 -72 L304 -68 L309 65 L268 71Z", far ? "#202b3b" : "#2c3b4e");
      if (!far) path("M-54 36 Q120 60 281 2 Q170 68 -46 69Z", "#273649");
    });
    part(m.knee, m.ankle, 440, () => {
      path(
        "M0 -42 Q102 -47 211 -32 L432 -24 Q470 -21 464 15 L408 32 Q319 30 223 57 Q115 88 57 50 L-14 38Z",
        flesh,
      );
      path(
        "M62 40 Q103 65 205 39 L360 20 L360 34 L215 59 Q101 87 62 40",
        far ? "#905543" : shade,
      );
      path(
        "M273 -31 L464 -27 L472 34 L273 52Z",
        far ? "#a8b2be" : "#f9fbfd",
        "#b8c4ca",
        3,
      );
      path("M291 -30 L291 49 M307 -30 L307 48", "", blue, 7);
    });
    if (tracked) {
      // Anchor the shoe to both foot landmarks, including ankle rotation.
      part(m.heel, m.toe, 210, () => {
        const a = dir(m.heel, m.toe);
        const rise = Math.max(
          24,
          Math.min(
            110,
            Math.sin(a) * (m.ankle.x - m.heel.x) -
              Math.cos(a) * (m.ankle.y - m.heel.y),
          ),
        );
        path(
          `M-14 5 Q-22 -38 15 -${rise} L75 -${rise} Q126 -28 193 -25 Q232 -21 224 12 L-12 15Z`,
          white,
          blue,
          5,
        );
        path("M-12 6 L224 3 Q225 21 192 21 H-11Z", ink);
        path("M94 -36L85 -10 M119 -32L112 -9 M144 -26L139 -9", "", blue, 7);
      });
      return;
    }
    local(m.ankle, 0.13, () => {
      c.scale(k, k);
      path(
        "M-45 -5 Q-14 14 27 0 L87 27 L145 34 Q181 40 164 61 L-51 59 Q-69 40 -45 -5",
        far ? "#8794a3" : "#fff",
        blue,
        6,
      );
      path("M-57 48L168 48 Q168 68 134 68 H-47Z", ink);
      path("M28 12 L14 38 M52 23 L42 40 M75 29 L69 43", "", blue, 8);
    });
  }
  function arm(m: Pose, far = false) {
    part(m.shoulder, m.elbow, 306, () => {
      path(
        "M25 -46 L299 -34 Q354 -25 329 24 Q307 53 244 40 L21 65Z",
        far ? shade : skin,
      );
      path(
        "M-45 59 Q-75 -57 0 -71 Q75 -80 174 -55 L179 56 L58 75Z",
        far ? "#036baf" : "#0ba4ed",
      );
      path("M146 -60L181 -55L181 56L147 62Z", ink);
    });
    part(m.elbow, m.wrist, 280, () => {
      path(
        "M-12 -33 Q50 -57 131 -37 L278 -22 L285 25 L135 34 Q-6 57 -27 17Z",
        far ? shade : skin,
      );
      path("M14 25 Q105 31 236 13 L235 26 Q23 58 1 32Z", shade);
    });
    local(m.wrist, 0, () => {
      if (bars === "flat") {
        path("M-24 -20 Q21 -40 66 -8 L73 19 Q62 52 41 36 L25 23 L-12 26Z", ink);
        return;
      }
      // In the side view the near hood hides the other hand.
      if (far) return;
      path(dropBar.glove, "#047cb9");
      path(dropBar.cuff, ink);
      path(dropBar.panel, "#34bafb");
      for (const finger of dropBar.fingers) path(finger, skin, shade, 2);
    });
  }
  function body(p: Pose) {
    if (!tracked)
      arm(
        {
          ...p,
          elbow: plus(p.elbow, 44, -30),
          wrist: bars === "flat" ? plus(p.wrist, 36, 6) : p.wrist,
        },
        true,
      );
    part(p.hip, p.shoulder, 565, () => {
      path(
        "M-75 -67 Q132 -163 326 -132 C482 -118 616 -73 604 28 Q588 118 459 133 L256 90 Q194 82 80 111Z",
        "#058bd4",
      );
      path(
        "M-75 -67 Q148 -180 391 -119 Q495 -98 559 -62 Q416 -7 240 25 L40 43Z",
        "#2dbbfb",
      );
      path("M19 55 Q152 5 393 46 L469 125 L251 90 L79 108Z", "#006fb7");
      path("M-93 10 Q-93 -64 -19 -94 L43 -117 L92 100 L-2 98Z", ink);
      path("M114 -138 L138 -141 L167 -12 L145 -7Z", "#83ddff");
    });
    leg(p, false);
    local(p.shoulder, 0, () => {
      path("M-63 -53 L25 -163 L127 -99 L60 23Z", shade);
      path(
        "M28 -127 Q24 -249 167 -204 Q237 -174 209 -97 L221 -57 L202 -51 L185 -10 Q169 0 122 -23 L69 -63Z",
        skin,
      );
      path(
        "M-9 -212 Q98 -336 218 -213 L254 -146 L233 -123 L109 -125 L54 -79 L-19 -107 L-55 -174Z",
        ink,
      );
      path(
        "M-34 -184 Q117 -314 212 -196 Q122 -246 36 -175Z M52 -150 Q174 -216 231 -149 L106 -157Z",
        "#47576b",
      );
      path("M80 -133 L143 -19 L172 -128", "", ink, 10);
      path("M124 -115L229 -125 L211 -82 L180 -76 L164 -98Z", ink);
      path("M174 -112L221 -118L202 -93Z", "#7294a9");
    });
    arm(p);
  }
  return { path, local, leg, body };
}

export function drawTrackedCyclist(
  c: CanvasRenderingContext2D,
  pose: Pose,
  unit: number,
  facing: number,
  bars: Bars,
  avatar: boolean,
  overlay: boolean,
  missing = 0,
) {
  const p = {} as Pose;
  for (const key of Object.keys(pose) as (keyof Pose)[]) {
    p[key] = {
      x: ((pose[key].x - pose.hip.x) * facing) / unit,
      y: (pose[key].y - pose.hip.y) / unit,
    };
  }
  c.save();
  c.translate(pose.hip.x, pose.hip.y);
  c.scale(facing * unit, unit);
  if (avatar) cyclistArt(c, bars, 1, true).body(p);
  if (overlay)
    jointOverlay(
      c,
      p,
      Math.min(devicePixelRatio, 2) / Math.abs(c.getTransform().a),
      facing < 0,
      c.canvas.clientWidth,
      avatar,
      missing,
    );
  c.restore();
}
