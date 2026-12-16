import { loadModel, extract } from "../src/model";
import { angle } from "../src/fit";
import { riderCrop } from "./crop-experiment";
import { fullFrame, Remap } from "../src/lens";
function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c.getContext("2d", { willReadFrequently: true });
}
// Synthetic forward equidistant projection, sampled back into the photograph.
// Pitch and yaw are plane homographies, not new 3-D views of the rider.
function transform(source, roll = 0, yaw = 0, pitch = 0, lens = 0) {
  const { width: w, height: h } = source.canvas;
  const src = source.getImageData(0, 0, w, h).data;
  const out = canvas(w, h),
    img = out.createImageData(w, h),
    dst = img.data;
  const unit = Math.hypot(w, h) * 0.5,
    rad = Math.PI / 180;
  const co = Math.cos(roll * rad),
    si = Math.sin(roll * rad),
    cy = Math.cos(yaw * rad),
    cp = Math.cos(pitch * rad),
    sy = Math.sin(yaw * rad),
    sp = Math.sin(pitch * rad);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const dx = (x + 0.5 - w / 2) / unit,
        dy = (y + 0.5 - h / 2) / unit;
      const r = Math.sqrt(dx * dx + dy * dy) * lens;
      const k = r ? Math.tan(r) / r : 1;
      const a = ((dx * co + dy * si) * k) / cy,
        b = ((-dx * si + dy * co) * k) / cp;
      const f = unit / (1 - (sy * a + sp * b) * 0.43);
      const u = a * f + w / 2 - 0.5,
        v = b * f + h / 2 - 0.5;
      dst[i + 3] = 255;
      if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) {
        dst[i] = dst[i + 1] = dst[i + 2] = 127;
        continue;
      }
      const l = Math.floor(u),
        t = Math.floor(v),
        au = u - l,
        av = v - t;
      for (let c = 0; c < 3; c++) {
        const p = 4 * (l + t * w) + c,
          q = p + 4 * w;
        dst[i + c] =
          ((1 - au) * src[p] + au * src[p + 4]) * (1 - av) +
          ((1 - au) * src[q] + au * src[q + 4]) * av;
      }
    }
  out.putImageData(img, 0, 0);
  return out;
}
function correct(source, strength) {
  const { width: w, height: h } = source.canvas;
  const out = canvas(w, h),
    img = out.createImageData(w, h);
  new Remap(w, h, fullFrame(w, h), strength).apply(
    source.getImageData(0, 0, w, h).data,
    img.data,
  );
  out.putImageData(img, 0, 0);
  return out;
}
export async function run(xml, count) {
  const model = await loadModel();
  await model.setOptions({ runningMode: "IMAGE" });
  const doc = new DOMParser().parseFromString(xml, "text/xml");
  const rows = [],
    examples = [];
  for (let n = 0; n < count; n++) {
    const i = n * 6;
    const photo = new Image();
    photo.src = "/frame_" + String(i).padStart(6, "0") + ".PNG";
    await photo.decode();
    const scale = Math.min(1, 800 / Math.max(photo.width, photo.height));
    const w = Math.round(photo.width * scale),
      h = Math.round(photo.height * scale);
    const src = canvas(w, h);
    src.drawImage(photo, 0, 0, w, h);
    const f = doc.querySelector('skeleton[frame="' + i + '"]');
    const truth = ["left", "right"].map((side) => {
      const pts = ["hip", "knee", "ankle"].map((name) =>
        f.querySelector('[label="' + side + "_" + name + '"]'),
      );
      if (
        pts.some(
          (p) =>
            !p ||
            p.getAttribute("occluded") === "1" ||
            p.getAttribute("outside") === "1",
        )
      )
        return null;
      return (
        180 -
        angle(
          ...pts.map((p) => {
            const [x, y] = p.getAttribute("points").split(",").map(Number);
            return { x, y };
          }),
        )
      );
    });
    function detect(name, input, crop = false) {
      let { width, height } = input.canvas;
      let found = extract(
        model.detect(input.canvas).landmarks[0],
        width,
        height,
        0,
      );
      let area = 1;
      if (crop && found?.frame.q >= 0.65) {
        const rect = riderCrop(
          [found.frame.p],
          width,
          height,
          crop === "loose" ? 0.9 : 0.55,
        );
        area = (rect.width * rect.height) / (width * height);
        if (area < 1) {
          const sub = canvas(rect.width, rect.height);
          sub.drawImage(input.canvas, -rect.x, -rect.y);
          found = extract(
            model.detect(sub.canvas).landmarks[0],
            rect.width,
            rect.height,
            0,
          );
        }
      }
      const ok = !!found && found.frame.q >= 0.65;
      const p = found?.frame.p;
      const ref = found ? truth[found.side] : null;
      const knee =
        ok && ref !== null ? 180 - angle(p.hip, p.knee, p.ankle) : null;
      if (
        [0, 36, 120, 240, 264, 360].includes(i) &&
        [
          "original",
          "roll12",
          "yaw25",
          "pitch20",
          "fisheye",
          "combined",
          "combinedCorrect",
          "fisheyeCorrect",
        ].includes(name)
      ) {
        const g = canvas(width, height);
        g.drawImage(input.canvas, 0, 0);
        if (p) {
          const leg = [p.hip, p.knee, p.ankle];
          g.beginPath();
          for (const joint of leg) g.lineTo(joint.x, joint.y);
          g.lineWidth = 7;
          g.strokeStyle = "#062540";
          g.stroke();
          g.lineWidth = 4;
          g.strokeStyle = "#38bdf8";
          g.stroke();
          for (const joint of leg) {
            g.beginPath();
            g.arc(joint.x, joint.y, 6, 0, Math.PI * 2);
            g.fillStyle = "#fff";
            g.fill();
            g.stroke();
          }
        }
        examples.push({
          i,
          name,
          photo: g.canvas.toDataURL("image/jpeg", 0.85),
          ref,
          knee,
          ok,
          detected: !!p,
        });
      }
      rows.push({
        i,
        name,
        area,
        detected: !!found,
        ok,
        side: found?.side,
        ref,
        knee,
        error: knee === null ? null : Math.abs(knee - ref),
      });
    }
    detect("original", src);
    detect("roll12", transform(src, 12));
    detect("yaw25", transform(src, 0, 25));
    detect("pitch20", transform(src, 0, 0, 20));
    const fish = transform(src, 0, 0, 0, 1.2);
    detect("fisheye", fish);
    detect("fisheyeCrop", fish, true);
    detect("fisheyeCorrect", correct(fish, 1.2));
    detect("fisheyeWrong", correct(fish, 0.65));
    detect("combined", transform(src, -10, -22, 0, 1.2));
    detect("originalCrop", src, true);
    detect("looseCrop", src, "loose");
    const wide = canvas(960, 540);
    wide.fillStyle = "#999";
    wide.fillRect(0, 0, 960, 540);
    const ratio = Math.min(500 / w, 425 / h);
    wide.drawImage(
      photo,
      540 - (w * ratio) / 2,
      270 - (h * ratio) / 2,
      w * ratio,
      h * ratio,
    );
    detect("wide", wide);
    detect("wideCrop", wide, true);
    detect("wideFish", transform(wide, 0, 0, 0, 1.2));
    detect("wideFishCrop", transform(wide, 0, 0, 0, 1.2), true);
    detect("combinedCorrect", correct(transform(src, -10, -22, 0, 1.2), 1.2));
    if (n % 10 === 9) console.log(n + 1 + " photos tested");
  }
  model.close();
  const summary = {};
  for (const name of new Set(rows.map((r) => r.name))) {
    const group = rows.filter((r) => r.name === name);
    const errors = group
      .filter((r) => r.error !== null)
      .map((r) => r.error)
      .sort((a, b) => a - b);
    summary[name] = {
      n: group.length,
      detected: group.filter((r) => r.detected).length,
      accepted: group.filter((r) => r.ok).length,
      compared: errors.length,
      within5: errors.filter((e) => e <= 5).length,
      median:
        (errors[Math.floor(errors.length / 2)] +
          errors[Math.ceil(errors.length / 2) - 1]) /
        2,
      p90: errors[Math.ceil(errors.length * 0.9) - 1],
      cropped: group.filter((r) => r.area < 1).length,
    };
  }
  return { rows, summary, examples };
}
