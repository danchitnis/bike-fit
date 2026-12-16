import { CameraSettings, reportedZoom } from "./camera-settings";
import { BoardScan } from "./checkerboard";
import { Crops } from "./crops";
import type { Crop } from "./refinement";
import { cancelEnhancement } from "./enhance";
import type { PoseTrack } from "./pose-track";
import { OpticalView } from "./optical-view";
import { SideView, FinishTimer } from "./capture";
import {
  Ride,
  requiredMs,
  warmupMs,
  type Pose,
  type P,
  type Stats,
} from "./fit";
import PoseWorker from "./pose.worker?worker";
import { extract } from "./model";
import { detector, type Detector, type Engine } from "./inference";
export interface Probe {
  enhanced?: boolean;
  refined?: (frame: import("./fit").Frame) => void;
  memory?: (count: number, peak: number) => void;
  engine: Engine;
  fold: number;
  loading(): void;
  ready(engine: Engine): void;
  tag(feed: HTMLVideoElement): void;
  sample(
    t: number,
    end: number,
    found: ReturnType<typeof extract>,
    valid: boolean,
    ms: number,
  ): void;
  complete(stats: Stats): void;
  error(reason: string): void;
}
declare global {
  interface Window {
    poseProbe?: Probe;
  }
}
const probe = location.hostname === "127.0.0.1" ? window.poseProbe : undefined;
const byId = (id: string) => document.getElementById(id)!;
const feed = byId("feed") as HTMLVideoElement;
const canvas = byId("tracking") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const message = (s: string) => (byId("status").textContent = s);
let stream: MediaStream | undefined,
  worker: Worker | undefined,
  model: Detector | undefined;
let epoch = 0,
  front = true,
  raf = 0,
  side: number | undefined;
let ride = new Ride(),
  view = new SideView(),
  timer = new FinishTimer();
let saved: Stats | undefined,
  last = 0,
  lastMotion = 0;
let wake: WakeLockSentinel | undefined;
const viewer = byId("viewer");
const settings = new CameraSettings();
const optics = new OpticalView(byId("processed") as HTMLCanvasElement);
const inputField = (id: string) => byId(id) as HTMLInputElement;
const option = inputField("enhance");
const unavailable = option.disabled;
let crops: Crops | undefined;
const strength = inputField("strength"),
  zoom = inputField("zoom");
let editing = false,
  before = false;
function configure() {
  optics.configure(
    feed.videoWidth,
    feed.videoHeight,
    before ? 0 : +strength.value,
    before ? 1 : +zoom.value,
  );
  strength.nextElementSibling!.textContent = (+strength.value).toFixed(2);
  zoom.nextElementSibling!.textContent = (+zoom.value).toFixed(2) + "×";
  byId("original").textContent = before ? "Show adjusted" : "Show original";
}
let scan: BoardScan | undefined;
const scanStatus = byId("scan-status");
const scanHelp = scanStatus.textContent;
function endScan(message = scanHelp) {
  scan = undefined;
  if (editing && byId("camera-panel").hidden)
    control("camera-edit").hidden = false;
  scanStatus.textContent = message;
  byId("scan-board").textContent = "Scan checkerboard";
  byId("manual-lens").hidden = byId("view-actions").hidden = false;
}
function drawGrid() {
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.beginPath();
  for (let n = 1; n < 8; n++) {
    ctx.moveTo((w * n) / 8, 0);
    ctx.lineTo((w * n) / 8, h);
    ctx.moveTo(0, (h * n) / 8);
    ctx.lineTo(w, (h * n) / 8);
  }
  ctx.strokeStyle = "#0006";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = "#ffffffcf";
  ctx.lineWidth = 1;
  ctx.stroke();
}
const control = (id: string) => byId(id) as HTMLButtonElement;
function cue(state: string, title: string, clock: string, help: string) {
  viewer.dataset.state = state;
  byId("cue").hidden = false;
  if (byId("signal").textContent !== title) byId("signal").textContent = title;
  byId("clock").textContent = clock;
  byId("cue-help").textContent = help;
}
const sources = byId("camera-source") as HTMLSelectElement;
let selectedCamera = "",
  listVersion = 0;
async function refreshCameras() {
  const active = stream?.getVideoTracks()[0];
  if (!active || saved || !navigator.mediaDevices?.enumerateDevices) return;
  const version = ++listVersion;
  try {
    const cameras = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === "videoinput" && d.deviceId,
    );
    if (
      version !== listVersion ||
      saved ||
      active !== stream?.getVideoTracks()[0]
    )
      return;
    const current = active.getSettings().deviceId || selectedCamera;
    const options = cameras.map(
      (d, i) => new Option(d.label || "Camera " + (i + 1), d.deviceId),
    );
    if (!cameras.some((d) => d.deviceId === current))
      options.unshift(new Option(active.label || "Current camera", ""));
    if (cameras.length < 2) options.push(new Option("Flip camera", "@flip"));
    options.push(new Option("Refresh camera list", "@refresh"));
    sources.replaceChildren(...options);
    sources.value = cameras.some((d) => d.deviceId === current) ? current : "";
    sources.hidden = false;
    control("switch").hidden = true;
  } catch {
    // Keep front/rear switching available if camera enumeration is blocked.
  }
}
function renderProgress() {
  const { ms, count, warmupLeft } = ride.progress;
  const accepted = saved?.ms ?? ms;
  byId("duration").textContent = warmupLeft
    ? "Settling in · " + Math.ceil(warmupLeft / 1000) + " s left"
    : Math.floor(accepted / 1000) +
      (accepted < requiredMs ? " / 30 s" : " s averaged");
  byId("cycles").textContent = warmupLeft
    ? "Excluded from average"
    : (saved?.count ?? count) + " accepted turns";
  (byId("progress") as HTMLProgressElement).value = accepted;
  control("stop").hidden = !!saved;
  control("finish").hidden = !saved;
  control("camera-edit").hidden =
    !!saved || !!lastMotion || !byId("camera-panel").hidden || !!scan;
  if (saved) sources.hidden = true;
  control("switch").hidden = !!saved || !sources.hidden;
}
function resetRide() {
  crops?.clear();
  side = undefined;
  last = 0;
  lastMotion = 0;
  saved = undefined;
  ride = new Ride();
  view = new SideView();
  timer = new FinishTimer();
  renderProgress();
}
export let onPose: (
  p?: Pose,
  rpm?: number,
  missing?: number,
) => void = () => {};
export const showTracking = (v: boolean) => {
  canvas.style.opacity = v ? "1" : "0";
};
function release() {
  epoch++;
  option.disabled = unavailable;
  if (crops) {
    crops.clear();
    probe?.memory?.(0, crops.peak);
    crops = undefined;
  }
  settings.close();
  control("open-settings").disabled = false;
  sources.hidden = true;
  sources.replaceChildren();
  editing = false;
  before = false;
  endScan();
  optics.clear();
  feed.style.opacity = "";
  byId("optics").hidden = true;
  control("check-lens").disabled = false;
  cancelAnimationFrame(raf);
  stream?.getTracks().forEach((t) => t.stop());
  stream = undefined;
  feed.srcObject = null;
  worker?.terminate();
  worker = undefined;
  model?.close();
  model = undefined;
  void wake?.release().catch(() => {});
  wake = undefined;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  viewer.classList.remove("recording");
  control("start").disabled = false;
}
export function stop() {
  release();
  viewer.removeAttribute("data-state");
  byId("cue").hidden = true;
  byId("guide").hidden = false;

  control("stop").hidden = false;
  resetRide();
  onPose();
  message("Camera off. No bike photo or calibration needed.");
}
let onComplete: (stats: Stats, track: PoseTrack, crops?: Crops) => void;
function finish() {
  const stats = saved,
    completed = ride;
  const images = stats ? crops?.seal() : undefined;
  if (images) crops = undefined;
  stop();
  if (stats) probe?.complete(stats);
  if (stats) onComplete(stats, completed.replay(stats.ms), images);
}
function fail(text: string) {
  if (saved) {
    finish();
    return;
  }
  stop();
  message(text);
}
function overlay(p: Pose) {
  const w = canvas.width / 250;
  function mark(a: P, color: string) {
    ctx.beginPath();
    ctx.arc(a.x, a.y, w * 1.6, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = w * 0.55;
    ctx.stroke();
  }
  const pts = [
    p.wrist,
    p.elbow,
    p.shoulder,
    p.hip,
    p.knee,
    p.ankle,
    p.heel,
    p.toe,
  ];
  ctx.beginPath();
  pts.forEach((a) => ctx.lineTo(a.x, a.y));
  ctx.strokeStyle = "#039fe6";
  ctx.lineWidth = w;
  ctx.stroke();
  pts.forEach((a) => mark(a, "#039fe6"));
}
function processFrame(
  landmarks: Parameters<typeof extract>[0],
  t: number,
  crop?: Crop,
) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (editing) {
    crop?.rgb.fill(0);
    return;
  }
  if (saved && timer.update(t, saved.ms)) {
    crop?.rgb.fill(0);
    finish();
    return;
  }
  const found = extract(landmarks, canvas.width, canvas.height, t, side);
  const alignment = found?.inFrame
    ? view.check(t, found.hipSpread, found.shoulderSpread)
    : "checking";
  const valid = found && found.frame.q >= 0.65 && alignment === "side";
  if (!valid) {
    crop?.rgb.fill(0);
    probe?.sample(t, performance.now(), found, false, ride.progress.ms);
    if (saved) {
      cue("ready", "Ready", "✓", "Dismount or resume pedalling");
      return;
    }
    if (last && t - last > 2500) {
      resetRide();
      onPose();
    }
    if (!found && !last) {
      cue("waiting", "Get on & ride", "", "Start pedalling when ready");
      message("Waiting for a rider. Show your side from shoulder to ankle.");
    } else {
      const help =
        alignment === "skew"
          ? "Face the camera squarely towards the side of the bike."
          : found && !found.inFrame
            ? "Keep your near shoulder, wrist, hip, knee and ankle visible."
            : "Keep the near leg and both shoulders visible.";
      cue(
        "check",
        alignment === "skew"
          ? "Check angle"
          : last
            ? "Paused"
            : "Finding rider",
        "",
        help,
      );
      message("Tracking check · " + help);
    }
    return;
  }
  const { frame } = found;

  side = found.side;
  last = t;
  overlay(frame.p);
  const prior = ride.progress.ms - ride.progress.warmupLeft;
  if (crop) {
    if (crops) crops.add({ t, side: found.side, crop });
    else crop.rgb.fill(0);
  }
  ride.push(frame, (c) => crops?.accept(c));
  if (crops) probe?.memory?.(crops.count, crops.peak);
  const { ms, stats, rpm, unstable, warmupLeft } = ride.progress;
  if (ms - warmupLeft > prior) lastMotion = t;
  if (stats) {
    saved = stats;
    timer.update(t, stats.ms);
  }
  renderProgress();
  onPose(frame.p, rpm, frame.missing);
  probe?.sample(t, performance.now(), found, true, ms);
  if (saved) {
    cue(
      "ready",
      "Ready",
      Math.floor(saved.ms / 1000) + " s",
      "Keep riding to average more, or dismount",
    );
    message(
      "Dismount to see your analysis. It opens automatically after four seconds without another accepted turn.",
    );
  } else if (unstable) {
    cue(
      "check",
      "Ride steadily",
      "",
      "Check the side view and keep a steady rhythm",
    );
    message(
      "Your knee angle varies too much. Keep pedalling or restart with a clearer view.",
    );
  } else if (lastMotion && t - lastMotion > 3500) {
    cue("check", "Paused", "", "Pedal steadily with your near leg in view");
    message(
      "No complete turns detected. Keep the near leg visible throughout the stroke.",
    );
  } else if (warmupLeft === warmupMs) {
    cue("waiting", "Start pedalling", "", "Waiting for steady turns");
    message("Tracking · Automatic start. No need to touch the screen.");
  } else if (warmupLeft) {
    cue(
      "settle",
      "Settle in",
      String(Math.ceil(warmupLeft / 1000)),
      "These first turns are excluded",
    );
    message("Tracking · Maintain your usual hand position and cadence.");
  } else {
    cue(
      "average",
      "Averaging",
      Math.floor(ms / 1000) + " / 30 s",
      "Keep pedalling until the screen turns green",
    );
    message("Only complete, clearly tracked pedal turns count.");
  }
}
let nativeZoom: number | undefined;
function clearCorrection() {
  if (stream) nativeZoom = reportedZoom(stream.getVideoTracks()[0]);
  strength.value = "0";
  zoom.value = "1";
  before = false;
  endScan("View changed. Check lens again before riding.");
  configure();
}
function openSettings() {
  const track = stream?.getVideoTracks()[0];
  if (!track || saved || lastMotion || scan) return;
  editing = true;
  resetRide();
  viewer.dataset.state = "preview";
  byId("cue").hidden =
    byId("optics").hidden =
    control("camera-edit").hidden =
      true;
  before = false;
  configure();
  settings.show(track, feed, clearCorrection);
}
async function start(preview = false, panel = false) {
  cancelEnhancement();
  stop();
  control("open-settings").disabled = true;
  option.disabled = true;
  if (option.checked && !unavailable) crops = new Crops();
  editing = preview;
  strength.value = "0";
  zoom.value = "1";
  control("check-lens").disabled = true;
  byId("result").hidden = true;
  const id = epoch;
  if (!navigator.mediaDevices?.getUserMedia)
    return fail("Camera requires HTTPS or localhost and a supported browser.");
  (byId("start") as HTMLButtonElement).disabled = true;
  message("Requesting camera access…");
  try {
    const video: MediaTrackConstraints & { resizeMode: ConstrainDOMString } = {
      ...(selectedCamera
        ? { deviceId: { exact: selectedCamera } }
        : { facingMode: { ideal: front ? "user" : "environment" } }),
      // Let the camera supply its native aspect ratio. Prefer a mode
      // without browser-side cropping, with no mandatory constraints.
      width: { ideal: 1280 },
      resizeMode: { ideal: "none" },
    };
    const device = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video,
    });
    if (id !== epoch) {
      device.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = device;
    feed.srcObject = device;
    void refreshCameras();
    device.getVideoTracks()[0].onended = () => {
      if (id === epoch) {
        selectedCamera = "";
        fail("Camera disconnected. Start again.");
      }
    };
    await feed.play();
    if (id !== epoch) return;
    byId("guide").hidden = true;
    configure();
    viewer.classList.remove("expanded");
    viewer.classList.add("recording");
    cue("waiting", "Starting camera", "", "Get ready to ride");
    if (editing) {
      viewer.dataset.state = "preview";
      byId("cue").hidden = true;
      byId("optics").hidden = false;
    }
    if (panel) openSettings();
    if (navigator.wakeLock)
      void navigator.wakeLock
        .request("screen")
        .then((lock) => {
          if (epoch !== id) void lock.release();
          else wake = lock;
        })
        .catch(() => {});

    message("Loading local pose model…");
    probe?.loading();
    const cameraTrack = device.getVideoTracks()[0];
    nativeZoom = reportedZoom(cameraTrack);
    let lastCheck = 0;
    let previous = -1;
    const schedule = () => {
      if (id === epoch) raf = requestAnimationFrame(run);
    };
    async function run() {
      if (id !== epoch) return;
      if (feed.readyState < 2 || previous === feed.currentTime)
        return schedule();
      const t = performance.now();
      let zoomChanged = false;
      if (t - lastCheck > 500) {
        lastCheck = t;
        const value = reportedZoom(cameraTrack);
        zoomChanged = value !== nativeZoom;
        nativeZoom = value;
      }
      if (
        zoomChanged ||
        feed.videoWidth !== optics.width ||
        feed.videoHeight !== optics.height
      ) {
        if (saved) {
          finish();
          return;
        }
        clearCorrection();
        settings.refresh();
        resetRide();
      }
      previous = feed.currentTime;
      try {
        probe?.tag(feed);
        const input = optics.render(feed);
        feed.style.opacity = input === feed ? "1" : "0";
        if (
          canvas.width !== optics.crop.width ||
          canvas.height !== optics.crop.height
        ) {
          canvas.width = optics.crop.width;
          canvas.height = optics.crop.height;
        }
        if (editing) {
          if (scan) scan.draw(feed, ctx, t);
          else drawGrid();
          return schedule();
        }
        if (worker) {
          const image = await createImageBitmap(input);
          if (id !== epoch || !worker) {
            image.close();
            return;
          }
          worker.postMessage(
            {
              image,
              t,
              sample: !!crops && !ride.progress.warmupLeft && crops.due(t),
            },
            [image],
          );
        } else if (model) {
          const points = await model.infer(input, t);
          if (id !== epoch) return;
          processFrame(points ?? [], t);
          schedule();
        }
      } catch {
        if (id === epoch) fail("Could not process frames. Restart the camera.");
      }
    }
    const fallback = async () => {
      if (id !== epoch) return;
      worker?.terminate();
      worker = undefined;
      try {
        const local = await detector(probe?.engine ?? "mediapipe", probe?.fold);
        if (id !== epoch) {
          local.close();
          return;
        }
        model = local;
        probe?.ready(local.engine);
        schedule();
      } catch {
        if (id === epoch)
          fail(
            "Local pose model unavailable. Check static files and WebGL support.",
          );
      }
    };
    if (
      typeof OffscreenCanvas === "undefined" ||
      typeof createImageBitmap === "undefined"
    )
      return fallback();
    worker = new PoseWorker();
    let ready = false;
    const broken = (reason: string) => {
      if (id !== epoch) return;
      probe?.error(reason);
      if (ready || probe)
        return fail("Pose worker stopped. Restart the camera.");
      void fallback();
    };
    worker.onerror = (e) => broken(e.message);
    worker.onmessage = ({ data }) => {
      if (id !== epoch) {
        data.crop?.rgb.fill(0);
        return;
      }
      if (data.cropError) crops?.clear();
      if (data.error) return broken(data.error);
      if (data.ready) {
        ready = true;
        probe?.ready(data.engine);
      }
      if (!data.ready) processFrame(data.landmarks, data.t, data.crop);
      schedule();
    };
    worker.postMessage({
      init: true,
      engine: probe?.engine,
      fold: probe?.fold,
      benchmark: !!probe,
    });
  } catch {
    if (id === epoch && selectedCamera) {
      selectedCamera = "";
      return fail(
        "Selected camera unavailable. Reconnect it and start again to choose a camera.",
      );
    }
    if (id === epoch)
      fail(
        "Camera unavailable. Allow camera access and check that another app is not using it.",
      );
  }
}
export function initCamera(fn: typeof onPose, complete: typeof onComplete) {
  onComplete = complete;
  onPose = fn;
  byId("start").onclick = () => void start();
  byId("check-lens").onclick = () => void start(true);
  byId("open-settings").onclick = () => void start(true, true);
  byId("camera-edit").onclick = openSettings;
  byId("camera-lens").onclick = () => {
    settings.close();
    byId("optics").hidden = false;
    renderProgress();
  };
  byId("camera-ride").onclick = () => {
    settings.close();
    renderProgress();
    control("optical-apply").click();
  };
  byId("scan-board").onclick = () => {
    if (scan) {
      endScan();
      before = false;
      configure();
      return;
    }
    before = true;
    configure();
    byId("manual-lens").hidden = byId("view-actions").hidden = true;
    byId("scan-board").textContent = "Cancel scan";
    scanStatus.textContent =
      "Hold the sheet flat in landscape. Centre it on the box.";
    control("camera-edit").hidden = true;
    scan = new BoardScan(scanStatus, (value) => {
      if (value !== undefined) {
        strength.value = String(value);
        zoom.value = "1";
      }
      endScan(
        value === undefined
          ? "Inconsistent pattern. Keep the sheet flat and retry. Your previous settings are unchanged."
          : value === 0
            ? "No clear barrel distortion detected. Check the preview."
            : "Correction " +
              value.toFixed(2) +
              " applied to the preview. Check that straight edges look straight.",
      );
      before = false;
      configure();
    });
  };
  strength.oninput = zoom.oninput = () => {
    before = false;
    configure();
  };
  byId("original").onclick = () => {
    before = !before;
    configure();
  };
  byId("optical-apply").onclick = () => {
    if (before) {
      strength.value = "0";
      zoom.value = "1";
    }
    before = false;
    editing = false;
    configure();
    byId("optics").hidden = true;
    cue("waiting", "Get on & ride", "", "Start pedalling when ready");
  };
  byId("stop").onclick = finish;
  byId("finish").onclick = finish;
  byId("switch").onclick = () => {
    selectedCamera = "";
    front = !front;
    void start(editing, !byId("camera-panel").hidden);
  };
  sources.onchange = () => {
    if (!stream || saved) return;
    if (sources.value === "@refresh") {
      sources.selectedIndex = 0;
      void refreshCameras();
      return;
    }
    if (sources.value === "@flip") {
      control("switch").click();
      return;
    }
    selectedCamera = sources.value;
    void start(editing, !byId("camera-panel").hidden);
  };
  navigator.mediaDevices?.addEventListener?.("devicechange", refreshCameras);
  window.addEventListener("pagehide", () => {
    if (stream) finish();
    cancelEnhancement();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden && stream) finish();
  });
}
