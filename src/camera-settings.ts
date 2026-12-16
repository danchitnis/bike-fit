// Image Capture properties are optional, including on external cameras.
type Range = { min: number; max: number; step?: number };
type Numeric =
  "zoom" | "focusDistance" | "exposureTime" | "exposureCompensation";
type Mode = "focusMode" | "exposureMode";
type Caps = MediaTrackCapabilities &
  Partial<Record<Numeric, Range> & Record<Mode, string[]>>;
type Values = MediaTrackSettings &
  Partial<Record<Numeric, number> & Record<Mode, string>>;
const el = (id: string) => document.getElementById(id)!;
const button = (id: string) => el(id) as HTMLButtonElement;
const fits = (range: Partial<Range> | undefined, n: number) =>
  range?.max != null && n >= (range.min ?? 0) && n <= range.max;
const presets = [
  [640, 480],
  [960, 540],
  [1280, 720],
  [1280, 960],
  [1920, 1080],
  [1920, 1440],
  [2560, 1440],
  [3840, 2160],
];
const rounded = (n: number) => String(+n.toFixed(4));

export function reportedZoom(track: MediaStreamTrack) {
  return (track.getSettings() as Values).zoom;
}

export class CameraSettings {
  private panel = el("camera-panel");
  private fields = el("camera-fields") as HTMLFieldSetElement;
  private apply = button("camera-apply");
  private track?: MediaStreamTrack;
  private changes = new Map<string, string | number>();
  private read(track: MediaStreamTrack): Values {
    return track.getSettings?.() ?? {};
  }
  refresh() {
    if (this.track && !this.changes.size && !this.fields.disabled)
      this.refreshPanel?.();
  }
  private refreshPanel?: () => void;
  close() {
    this.refreshPanel = undefined;
    this.track = undefined;
    this.apply.onclick = button("camera-reset").onclick = null;
    this.panel.hidden = true;
    this.fields.replaceChildren();
    this.changes.clear();
  }
  show(
    track: MediaStreamTrack,
    feed: HTMLVideoElement,
    invalidate: () => void,
  ) {
    this.close();
    this.track = track;
    this.panel.hidden = false;
    this.fields.disabled = false;
    this.apply.disabled = true;
    button("camera-reset").hidden = true;
    button("camera-reset").onclick = this.refreshPanel = () =>
      this.show(track, feed, invalidate);
    button("camera-lens").disabled = button("camera-ride").disabled = false;
    const current = this.read(track);
    const w = current.width || feed.videoWidth,
      h = current.height || feed.videoHeight;
    const rate = current.frameRate;
    el("camera-format").textContent =
      w +
      " × " +
      h +
      " · " +
      (rate ? rounded(rate) + " fps" : "FPS unavailable");
    let caps: Caps = {};
    try {
      if (typeof track.applyConstraints === "function")
        caps = track.getCapabilities?.() ?? {};
    } catch {
      /* read-only preview */
    }
    const change = (
      key: string,
      value: string | number,
      initial?: string | number,
    ) => {
      if (value === initial) this.changes.delete(key);
      else this.changes.set(key, value);
      this.apply.disabled = button("camera-reset").hidden = !this.changes.size;
      button("camera-lens").disabled = button("camera-ride").disabled =
        !!this.changes.size;
      el("camera-note").textContent = this.changes.size
        ? "Apply changes to check the actual camera output."
        : "";
    };
    const field = (name: string, key: string, control: HTMLElement) => {
      const label = document.createElement("label");
      label.textContent = name;
      control.id = "camera-" + key;
      label.append(control);
      this.fields.append(label);
      return label;
    };
    const choice = (
      key: string,
      name: string,
      initial: string,
      options: string[],
    ) => {
      const select = document.createElement("select");
      for (const value of new Set([initial, ...options])) {
        select.add(new Option(value || "Current", value));
      }
      select.onchange = () => change(key, select.value, initial);
      field(name, key, select);
      return select;
    };
    const portrait = h > w;
    const sizes = presets.map(([a, b]) => (portrait ? [b, a] : [a, b]));
    if (caps.width?.max && caps.height?.max)
      sizes.push([caps.width.max, caps.height.max]);
    const formats = sizes
      .filter(([a, b]) => fits(caps.width, a) && fits(caps.height, b))
      .map(([a, b]) => a + " × " + b);
    const size = w + " × " + h;
    if (formats.some((f) => f !== size))
      choice("resolution", "Resolution", size, formats);
    if (caps.frameRate?.max && caps.frameRate.max > (caps.frameRate.min ?? 0)) {
      const rates = [
        15,
        24,
        25,
        30,
        50,
        60,
        90,
        120,
        caps.frameRate.max,
      ].filter((n) => fits(caps.frameRate, n));
      choice(
        "frameRate",
        "Frame rate",
        rate ? rounded(rate) : "",
        rates.map(rounded),
      );
    }
    const slider = (key: Numeric, name: string) => {
      const range = caps[key],
        value = current[key];
      if (
        !range ||
        range.max <= range.min ||
        value == null ||
        !fits(range, value)
      )
        return;
      const input = document.createElement("input");
      input.type = "range";
      input.min = String(range.min);
      input.max = String(range.max);
      input.step = String(range.step || "any");
      input.value = String(value);
      input.setAttribute("aria-label", name);
      const label = field(name, key, input);
      const output = document.createElement("output");
      output.textContent = rounded(value);
      label.append(output);
      input.oninput = () => {
        output.textContent = rounded(input.valueAsNumber);
        change(key, input.valueAsNumber, value);
      };
      return label;
    };
    slider("zoom", "Camera zoom");
    for (const mode of ["focusMode", "exposureMode"] as const) {
      const values = caps[mode] ?? [];
      const select =
        values.length > 1
          ? choice(
              mode,
              mode === "focusMode" ? "Focus" : "Exposure",
              current[mode] ?? "",
              values,
            )
          : undefined;
      const manual = mode === "focusMode" ? "focusDistance" : "exposureTime";
      const setting = slider(
        manual,
        mode === "focusMode" ? "Focus distance" : "Exposure time",
      );
      const compensation =
        mode === "exposureMode"
          ? slider("exposureCompensation", "Exposure compensation")
          : undefined;
      const sync = () => {
        const active = select?.value || current[mode];
        if (setting) setting.hidden = !!active && active !== "manual";
        if (compensation) compensation.hidden = active === "manual";
      };
      sync();
      select?.addEventListener("change", () => {
        for (const label of [setting, compensation]) {
          const input = label?.querySelector("input");
          if (!input) continue;
          const key = input.id.slice(7) as Numeric;
          input.value = String(current[key]);
          input.dispatchEvent(new Event("input"));
        }
        sync();
      });
    }
    this.apply.hidden = !this.fields.childElementCount;
    el("camera-note").textContent = this.apply.hidden
      ? "This browser reports no adjustable settings for this camera."
      : "Available combinations depend on the camera. Check the active format after applying.";
    this.apply.onclick = async () => {
      const changes = new Map(this.changes);
      const resolution = changes.get("resolution");
      const fps = changes.get("frameRate");
      const image = Object.fromEntries(
        [...changes].filter(
          ([key]) => key !== "resolution" && key !== "frameRate",
        ),
      );
      this.fields.disabled = this.apply.disabled = true;
      button("camera-reset").hidden = true;
      el("camera-note").textContent = "Applying settings…";
      let failed = false;
      try {
        if (resolution || fps) {
          const [width, height] = String(resolution || size)
            .split(" × ")
            .map(Number);
          const constraints: MediaTrackConstraints & {
            resizeMode: ConstrainDOMString;
          } = {
            width: { exact: width },
            height: { exact: height },
            resizeMode: { ideal: "none" },
            ...(fps
              ? { frameRate: { exact: Number(fps) } }
              : rate
                ? { frameRate: { ideal: rate } }
                : {}),
          };
          await track.applyConstraints(constraints);
        }
        if (track !== this.track) return;
        // Chromium handles Image Capture and ordinary stream constraints separately.
        if (Object.keys(image).length)
          await track.applyConstraints({
            advanced: [image as MediaTrackConstraintSet],
          });
      } catch {
        failed = true;
      }
      if (track !== this.track) return;
      const actual = this.read(track);
      const geometry = [
        "width",
        "height",
        "zoom",
        "facingMode",
        "aspectRatio",
        "resizeMode",
        ...(changes.has("focusDistance") ? ["focusDistance"] : []),
      ].some((k) => actual[k as keyof Values] !== current[k as keyof Values]);
      if (geometry) {
        // A track may report its new size before the first resized video frame.
        const deadline = performance.now() + 2000;
        while (
          actual.width &&
          actual.height &&
          (feed.videoWidth !== actual.width ||
            feed.videoHeight !== actual.height) &&
          performance.now() < deadline
        ) {
          await new Promise((resolve) => setTimeout(resolve, 32));
          if (track !== this.track) return;
        }
        invalidate();
      }
      const missed = [...changes].some(([key, value]) => {
        if (key === "resolution")
          return actual.width + " × " + actual.height !== value;
        const got = actual[key as keyof Values];
        if (key === "frameRate" || typeof value === "number")
          return (
            typeof got !== "number" ||
            Math.abs(got - Number(value)) > (key === "frameRate" ? 0.1 : 0.0001)
          );
        return got !== value;
      });
      this.show(track, feed, invalidate);
      el("camera-note").textContent =
        (failed || missed
          ? "Some settings were unavailable. Check the active values and try another combination."
          : "Settings applied.") +
        (geometry ? " View changed. Check lens again." : "");
    };
  }
}
