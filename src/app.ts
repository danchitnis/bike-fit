import { enhancedModel } from "./enhanced-model";
import {
  enhance,
  cancelEnhancement,
  type Update,
  type Analysis,
} from "./enhance";
import type { Crops } from "./crops";
import { reviewParts, readProfile, setProfile } from "./adjustments";
import { baseline, fitPlan, styles, type Profile } from "./profile";
import { player, sampleMetrics, windowMs, type Reading } from "./player";
import { hideReplay, loadReplay } from "./replay";
import type { PoseTrack } from "./pose-track";
import { dropGrip } from "./drop-bar";
import {
  analyse,
  advise,
  saddleHold,
  degrees,
  replayShoulder,
  scenarios,
  sample,
  defaults,
  simulate,
  rider,
  keys,
  lengths,
  names,
  rad,
  type Bike,
  type Key,
  type Bars,
  signedChange,
  type Rider,
  type Stats,
  type Pose,
  type Advice,
} from "./fit";
import { draw } from "./draw";
import { initCamera, stop, showTracking } from "./camera";
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const field = (id: string) => el<HTMLInputElement>(id);
const button = (id: string) => el<HTMLButtonElement>(id);
const all = (selector: string) =>
  document.querySelectorAll<HTMLElement>(selector);
const set = (id: string, s: string) => (el(id).textContent = s);
let tab = 0,
  b: Bike = { ...defaults },
  r: Rider = { ...rider },
  phase = 70,
  playing = true,
  overlay = true;
let bars: Bars = "drop";
for (const btn of all("[data-bars]")) {
  btn.onclick = () => {
    const next = btn.dataset.bars === "flat" ? "flat" : "drop";
    if (next === bars) return;
    bars = next;
    b.bars = bars;
    traces = [];
    for (const choice of all("[data-bars]"))
      choice.setAttribute("aria-pressed", String(choice.dataset.bars === bars));
    set(
      "grip",
      bars === "flat"
        ? "Wrap both hands around the outer grips beside the brake levers."
        : dropGrip,
    );
    invalidate();
  };
}
const scene = () => scenarios[+field("scenario").value];
function current() {
  const values: Partial<Bike> = { bars };
  for (const k of keys) {
    const v =
      k === "crank"
        ? el("crank").querySelector("[aria-pressed=true]")?.textContent
        : field("n" + k).value;
    if (v) values[k] = Number(v);
  }
  return values;
}
function fill(input: HTMLInputElement) {
  input.style.setProperty(
    "--fill",
    (100 * (+input.value - +input.min)) / (+input.max - +input.min) + "%",
  );
}
function invalidate() {
  hideReplay();
  el("result").hidden = true;
  review = undefined;
}
function choices() {
  const nums = [
    ...new Set(
      field("available")
        .value.split(",")
        .map(Number)
        .filter((n) => n >= 80 && n <= 250),
    ),
  ].sort((a, b) => a - b);
  return nums.length ? nums : lengths;
}
function cranks(n?: number) {
  const container = el("crank");
  container.replaceChildren();
  for (const value of choices()) {
    const entry = document.createElement("button");
    entry.textContent = String(value);
    entry.setAttribute("aria-pressed", String(value === n));
    entry.onclick = () => {
      if (!tab) b.crank = value;
      cranks(value);
      invalidate();
    };
    container.append(entry);
  }
}
function apply(values: Partial<Bike>) {
  for (const key of keys) {
    if (key === "crank") {
      cranks(values.crank);
      continue;
    }
    field("n" + key).value = String(values[key] ?? "");
    const input = field(key);
    input.hidden = !!tab;
    input.value = String(values[key] ?? defaults[key]);
    fill(input);
    if (!tab) {
      field("n" + key).min = input.min;
      field("n" + key).max = input.max;
    } else {
      field("n" + key).removeAttribute("min");
      field("n" + key).removeAttribute("max");
      field("n" + key).placeholder = "—";
    }
  }
  invalidate();
}
for (const k of keys) {
  if (k === "crank") continue;
  const num = field("n" + k),
    slider = field(k);
  slider.oninput = () => {
    b[k] = +slider.value;
    num.value = slider.value;
    fill(slider);
    invalidate();
  };
  num.onchange = () => {
    if (!tab) {
      slider.value = num.value || String(b[k]);
      slider.dispatchEvent(new Event("input"));
    }
    invalidate();
  };
}
for (const key of Object.keys(rider) as (keyof Rider)[]) {
  const input = field(key);
  input.onchange = () => {
    r[key] = Math.min(+input.max, Math.max(+input.min, +input.value));
    input.value = String(r[key]);
    invalidate();
  };
}
field("available").onchange = () => {
  const selected = current().crank;
  const values = choices();
  field("available").value = values.join(", ");
  if (!tab) b.crank = values.includes(b.crank) ? b.crank : values[0];
  cranks(tab ? values.find((v) => v === selected) : b.crank);
  invalidate();
};
el("setup").addEventListener("input", invalidate);
function reset() {
  const s = scene();
  setProfile(baseline);
  b = { ...defaults, ...s.b, bars };
  r = { ...rider, noise: s.mode === "noise" ? 5 : 0 };
  for (const k of Object.keys(r) as (keyof Rider)[])
    field(k).value = String(r[k]);
  field("issue").value = String(tab ? 0 : s.issue);
  field("available").value = lengths.join(", ");
  field("markings").value = "";
  keys.forEach((k) => (field("allow" + k).checked = true));
  apply(tab ? {} : b);
  traces = [];
}
field("scenario").onchange = reset;
button("restore").onclick = reset;
const ui = player();
let traces: Reading[] = [];
function update(p?: Pose, rpm?: number, missing = 0) {
  const now = performance.now();
  if (!p) traces = [];
  else {
    traces.push(sampleMetrics(now, p, rpm, missing));
    while (traces.length && traces[0].t < now - windowMs) traces.shift();
  }
  ui.plot(traces);
}
const timeline = ui.time;
function play(value: boolean) {
  playing = value;
  ui.playing(value);
}
function seek(angle: number) {
  play(false);
  phase = angle;
}
ui.bind(
  () => play(!playing),
  (delta) => seek((phase + 360 + 5 * delta) % 360),
  seek,
  () => {},
);
button("toggle").onclick = () => {
  overlay = !overlay;
  button("toggle").setAttribute("aria-pressed", String(overlay));
  showTracking(overlay);
};
let review:
  { focus: Key; advice: Advice; proposed: boolean; bike: Bike } | undefined;
function position(proposed: boolean) {
  if (!review) return;
  review.proposed = proposed;
  button("before").setAttribute("aria-pressed", String(!proposed));
  button("after").setAttribute("aria-pressed", String(proposed));
  const target = el<HTMLCanvasElement>("diagram");
  target.setAttribute(
    "aria-label",
    review.advice.key && !proposed
      ? "Current bike position"
      : review.advice.title,
  );
  const arrow = draw(target, review.bike, 0, rider, "", false, review);
  const label = el("delta");
  const { key, delta } = review.advice;
  label.hidden = !arrow || !delta;
  if (arrow && delta) {
    label.textContent = signedChange(delta);
    const w = label.offsetWidth,
      h = label.offsetHeight;
    const gap = arrow.clearance + 5;
    let x = arrow.x - w / 2,
      y = arrow.y - h / 2;
    if (key === "height" || key === "reach") x = arrow.x - gap - w;
    else if (key === "offset") x = arrow.x + gap;
    else if (key === "crank") y = arrow.y + gap;
    else y = arrow.y - gap - h;
    label.style.left =
      Math.max(5, Math.min(target.clientWidth - w - 5, x)) + "px";
    label.style.top = Math.max(5, y) + "px";
  }
}
button("before").onclick = () => position(false);
button("after").onclick = () => position(true);
new ResizeObserver(() => {
  if (review) position(review.proposed);
}).observe(el("diagram"));
new MutationObserver(() => {
  if (review) position(review.proposed);
}).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-theme"],
});
let prev = 0,
  lastPlot = "";
function tick(now: number) {
  if (!tab && !review) {
    if (playing)
      phase =
        (phase + Math.min(80, now - prev) * r.rpm * 0.006 * +ui.rate.value) %
        360;
    timeline.value = String(Math.round(phase));
    fill(timeline);
    set("deg", timeline.value + "°");
    draw(
      el("bike"),
      b,
      phase * rad,
      r,
      scene().mode || "",
      ui.landmarks.checked,
      undefined,
      ui.avatar.checked,
    );
    const key = JSON.stringify([
      phase,
      b,
      r,
      document.documentElement.dataset.theme,
    ]);
    if (key !== lastPlot) {
      const data = Array.from({ length: 101 }, (_, i) => {
        const t = (i * windowMs) / 100;
        const angle =
          (phase + (((t - windowMs / 2) * r.rpm * 0.006) % 360) + 360) % 360;
        return sampleMetrics(t, simulate(b, angle * rad, r), r.rpm);
      });
      ui.plot(data, 50);
      lastPlot = key;
    }
  }
  prev = now;
  requestAnimationFrame(tick);
}
type Entry = {
  model?: string;
  enhanced?: Analysis & { model: string; advice: Advice };
  at: string;
  source: string;
  live: boolean;
  bike: Partial<Bike>;
  markings: string;
  feedback: string;
  profile?: Profile;
  stats?: Stats;
  enabled?: Key[];
  available?: number[];
  track?: PoseTrack;
  advice: Advice;
};
let history: Entry[] = [];
try {
  history = JSON.parse(localStorage.getItem("bike-fit-v1") || "[]");
} catch {
  history = [];
}
for (const entry of history) {
  if (entry.stats && entry.stats.shoulder === undefined && entry.track?.length)
    entry.stats.shoulder = replayShoulder(entry.track);
}
const persisted = new Set(history);
let resumeRide: Entry | undefined;
function lastRide() {
  return history.find((entry) => entry.live && entry.stats);
}
function paragraph(root: HTMLElement, text: string, tag = "p") {
  const node = document.createElement(tag);
  node.textContent = text;
  root.append(node);
  return node;
}
// Older saved rides contain the original generic "Recheck" copy.
// Preserve their measurements and recommendation without rewriting storage.
function adviceFor(entry: Entry) {
  return entry.live &&
    entry.stats &&
    entry.advice.ref === 1 &&
    !entry.advice.key
    ? saddleHold(entry.stats.min)
    : entry.advice;
}
function display(entry: Entry, root: HTMLElement, previous?: Entry) {
  const s = entry.stats,
    a = adviceFor(entry);
  if (root.id !== "measurements") paragraph(root, a.title, "h2");
  const grip =
    entry.bike.bars === "flat" ? "Flat bars · Grips" : "Drop bars · Hoods";
  paragraph(
    root,
    entry.source + " · " + entry.at + " · " + grip + " · " + entry.feedback,
  );
  if (root.id !== "measurements") paragraph(root, a.why);
  if (s) {
    paragraph(
      root,
      "Knee flexion " +
        s.min.toFixed(1) +
        "° – " +
        s.max.toFixed(1) +
        "° · Minimum hip angle " +
        degrees(s.hip) +
        " · Torso " +
        degrees(s.torso) +
        " · Shoulder " +
        degrees(s.shoulder) +
        " · Elbow flexion " +
        degrees(s.elbow) +
        " · Ankle " +
        degrees(s.ankle),
    );
    paragraph(
      root,
      Math.floor(s.ms / 1000) +
        " s averaged · " +
        s.count +
        " cycles · " +
        Math.round(s.rpm) +
        " rpm · Hip travel " +
        s.rock.toFixed(1) +
        "% of thigh length · Cycle variation (MAD) " +
        s.mad.toFixed(1) +
        "°",
    );
    if (previous?.stats)
      paragraph(
        root,
        "Previous minimum knee flexion " +
          previous.stats.min.toFixed(1) +
          "° → " +
          s.min.toFixed(1) +
          "° · Previous feedback: " +
          previous.feedback,
      );
  }
  const settings = keys
    .filter((k) => entry.bike[k] != null)
    .map((k) => names[k] + " " + entry.bike[k] + " mm");
  if (entry.markings) settings.push(entry.markings);
  if (settings.length) paragraph(root, settings.join(" · "));
  paragraph(
    root,
    entry.live
      ? "Camera estimates are approximate. A local benchmark found about 19° error at the 90th percentile. Confirm the measurement before changing your bike."
      : "Simulated measurements · " +
          (a.ref === 0
            ? "Research supports the dynamic method."
            : "See research for limitations."),
  );
}
function showHistory() {
  const records = el("records");
  records.replaceChildren();
  if (!history.length)
    paragraph(
      records,
      "No analyses yet. Run a fit analysis to start comparing sessions.",
    );
  history.forEach((entry, i) => {
    const card = paragraph(records, "", "article");
    display(version(entry), card, previousEntry(entry, i));
    const open = document.createElement("button");
    open.className = "open-analysis primary";
    open.textContent = "View analysis";
    open.onclick = () => {
      navigate(entry.live ? 1 : 0, false);
      showAnalysis(entry, true);
    };
    card.append(open);
  });
  button("save").disabled = button("export").disabled = !history.length;
  set("save", "Save on device");
}
button("save").onclick = () => {
  try {
    localStorage.setItem("bike-fit-v1", JSON.stringify(history));
    history.forEach((entry) => persisted.add(entry));
    set("save", "Saved");
  } catch {
    set("save", "Storage unavailable");
  }
};
button("clear").onclick = () => {
  if (confirm("Clear saved and in-memory fit history?")) {
    cancelEnhancement();
    history = [];
    resumeRide = undefined;
    persisted.clear();
    loadReplay();
    invalidate();
    button("latest").hidden = true;
    localStorage.removeItem("bike-fit-v1");
    showHistory();
  }
};
button("export").onclick = () => {
  const a = document.createElement("a");
  a.download = "bike-fit.json";
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(history, null, 2)], { type: "application/json" }),
  );
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
let liveBike: Partial<Bike> = {},
  lastMode = 0;
const settings = [0, 1].map(() => ({
  issue: "0",
  profile: baseline,
  available: lengths.join(", "),
  markings: "",
  enabled: keys.map(() => true),
}));
function navigate(index: number, restore = true) {
  hideReplay();
  if (tab === 1 && index !== 1) stop();
  if (tab < 2) {
    settings[tab] = {
      issue: field("issue").value,
      profile: readProfile(),
      available: field("available").value,
      markings: field("markings").value,
      enabled: keys.map((k) => field("allow" + k).checked),
    };
    if (tab === 1) liveBike = current();
  }
  tab = index;
  el("past").hidden = index !== 2;
  el("research").hidden = index !== 3;
  el("studio").hidden = index > 1;
  all("[data-tab]").forEach((btn, i) =>
    btn.setAttribute("aria-pressed", String(index === i)),
  );
  if (index === 2) showHistory();
  if (index < 2 && index !== lastMode) {
    lastMode = index;
    el(tab ? "live-bars" : "sim-bars").append(el("bars"));
    button("latest").hidden = !tab || !lastRide();
    all(".sim").forEach((item) => (item.hidden = !!tab));
    all(".live").forEach((item) => (item.hidden = !tab));
    set("title", tab ? "Live fit" : "Fit simulator");
    set("mode", tab ? "Camera" : "Simulation");
    set(
      "intro",
      tab
        ? "Choose your grip and available adjustments before starting. No bike photo required."
        : "Explore how bike adjustments affect your riding position.",
    );
    const data = settings[index];
    setProfile(data.profile);
    field("issue").value = data.issue;
    field("available").value = data.available;
    field("markings").value = data.markings;
    keys.forEach((k, i) => (field("allow" + k).checked = data.enabled[i]));
    apply(tab ? liveBike : b);
    update();
    lastPlot = "";
  }
  if (index === 1 && restore && resumeRide) showAnalysis(resumeRide);
  window.scrollTo(0, 0);
}
button("latest").onclick = () => {
  const entry = lastRide();
  if (entry) showAnalysis(entry);
};
all("[data-tab]").forEach((btn, i) => (btn.onclick = () => navigate(i)));
button("analyse").onclick = () =>
  recordAnalysis(analyse(sample(b, r, scene().mode)));
function previousEntry(entry: Entry, index: number) {
  return history
    .slice(index + 1)
    .find(
      (e) =>
        e.live === entry.live &&
        e.stats &&
        (e.bike.bars ?? "drop") === (entry.bike.bars ?? "drop"),
    );
}
const liveSelected = new WeakSet<Entry>();
const state = new WeakMap<Entry, Update>();
let currentReport: Entry | undefined;
function version(entry: Entry) {
  return entry.enhanced && !liveSelected.has(entry)
    ? { ...entry, ...entry.enhanced, source: entry.source + " · Enhanced" }
    : entry;
}
function status(entry: Entry, fromHistory: boolean) {
  const u = state.get(entry),
    ready = !!entry.enhanced;
  const busy = !!u && !u.message && !ready;
  el("enhancement").hidden = !ready && !u;
  el("version").hidden = !ready;
  el("enhance-note").hidden = !ready;
  if (entry.enhanced && entry.stats) {
    const seconds = Math.floor(entry.enhanced.stats.ms / 1000);
    const liveSeconds = Math.floor(entry.stats.ms / 1000);
    const windowNote =
      liveSeconds - seconds > 2
        ? "Enhanced uses " +
          seconds +
          " s of recent turns. Live covers " +
          liveSeconds +
          " s. "
        : "";
    set(
      "enhance-note",
      windowNote +
        "Wide-angle lenses can still bias angles. If straight lines curve, use Check lens before your next ride.",
    );
  }
  for (const [id, live] of [
    ["live-version", true],
    ["enhanced-version", false],
  ] as const) {
    const b = button(id);
    b.setAttribute("aria-pressed", String(live === liveSelected.has(entry)));
    b.onclick = () => {
      if (live) liveSelected.add(entry);
      else liveSelected.delete(entry);
      showAnalysis(entry, fromHistory);
    };
  }
  const progress = el<HTMLProgressElement>("enhance-progress");
  progress.hidden = button("cancel-enhance").hidden = !busy;
  button("cancel-enhance").onclick = cancelEnhancement;
  if (busy) {
    progress.max = u.total;
    progress.value = u.done;
    set(
      "enhance-status",
      u.done
        ? "Enhancing · " +
            Math.floor((100 * u.done) / u.total) +
            "% · about " +
            u.seconds +
            " s left"
        : "Loading enhanced analysis…",
    );
  } else
    set(
      "enhance-status",
      u?.message ??
        (liveSelected.has(entry)
          ? "Live measurements · MediaPipe"
          : "Enhanced measurements · " + (entry.enhanced?.model ?? "RTMPose")),
    );
}
function recordAnalysis(stats?: Stats, track?: PoseTrack, crops?: Crops) {
  const issue = el<HTMLSelectElement>("issue");
  const bike = current();
  const enabled = keys.filter((k) => field("allow" + k).checked);
  const available = choices();
  const profile = readProfile();
  const plan =
    stats &&
    fitPlan(stats, profile, +issue.value, enabled, bike, available, !!tab);
  const advice = plan
    ? plan.decisions[plan.first]
    : advise(stats, +issue.value, enabled, bike, available, !!tab);
  const entry: Entry = {
    model: tab ? "MediaPipe Full" : undefined,
    at: new Date().toLocaleString(),
    source: tab
      ? "Camera · " + styles[profile.style]
      : "Simulation · " + scene().name,
    enabled,
    available,
    profile,
    feedback: issue.selectedOptions[0].text,
    markings: field("markings").value,
    bike,
    live: !!tab,
    stats,
    track,
    advice,
  };
  if (stats) history.unshift(entry);
  showAnalysis(entry);
  if (!crops || !stats) return;
  const issueId = +issue.value;
  const probe =
    location.hostname === "127.0.0.1" ? window.poseProbe : undefined;
  enhance(
    crops,
    (u) => {
      state.set(entry, u);
      probe?.memory?.(crops.count, crops.peak);
      if (u.result) {
        const result = u.result;
        const refinedPlan = fitPlan(
          result.stats,
          profile,
          issueId,
          enabled,
          bike,
          available,
          true,
        );
        entry.enhanced = {
          ...result,
          model: enhancedModel.label,
          advice: refinedPlan.decisions[refinedPlan.first],
        };
        if (persisted.has(entry)) {
          try {
            localStorage.setItem(
              "bike-fit-v1",
              JSON.stringify(history.filter((e) => persisted.has(e))),
            );
          } catch {
            persisted.delete(entry);
            u.message =
              "Enhanced result in memory only. Device storage is full.";
          }
        }
        if (tab === 2) showHistory();
      }
      if (tab === 1 && currentReport === entry && !el("result").hidden) {
        if (u.result) showAnalysis(entry);
        else status(entry, false);
      }
    },
    probe?.enhanced ? probe.fold : undefined,
    probe?.refined,
  );
}
function renderRideReport(s: Stats, previous: Stats | undefined) {
  const deg = degrees;
  set("knee-value", deg(s.min));
  const scale = el("knee-scale");
  const low = Math.min(15, Math.floor(s.min) - 2),
    high = Math.max(55, Math.ceil(s.min) + 2);
  for (const [name, n] of [
    ["start", 30],
    ["end", 40],
    ["current", s.min],
  ] as const)
    scale.style.setProperty(
      "--" + name,
      ((n - low) * 100) / (high - low) + "%",
    );
  el("knee-previous").hidden = !previous;
  if (previous) {
    // Compare the displayed tenths so the difference matches both labels.
    const change = Number(s.min.toFixed(1)) - Number(previous.min.toFixed(1));
    set(
      "knee-previous",
      "Previous ride " +
        deg(previous.min) +
        " · " +
        (Math.abs(change) < 0.05
          ? "No change to 0.1°"
          : deg(Math.abs(change)) +
            (change > 0 ? " more bend" : " less bend") +
            " this ride"),
    );
  }
  set("flexion-range", deg(s.min) + " – " + deg(s.max));
  set("hip-value", deg(s.hip));
  set("torso-value", deg(s.torso));
  set("shoulder-value", degrees(s.shoulder));
  set("elbow-value", deg(s.elbow));
  set("ankle-value", deg(s.ankle));
  set("travel-value", s.rock.toFixed(1) + "%");
  const note = [];
  if ([s.hip, s.torso, s.shoulder, s.elbow, s.ankle].some((v) => v == null))
    note.push("A dash means the angle is unavailable for this ride.");
  if (previous) {
    const diff = (now: number, before: number) => {
      const d = Number(now.toFixed(1)) - Number(before.toFixed(1));
      return (d > 0 ? "+" : "") + d.toFixed(1);
    };
    const changes = [
      "vertical hip travel " +
        diff(s.rock, previous.rock) +
        " percentage points",
      "cadence " + diff(s.rpm, previous.rpm) + " rpm",
    ];
    if (s.ankle != null && previous.ankle != null)
      changes.unshift("ankle angle " + diff(s.ankle, previous.ankle) + "°");
    note.push(
      "Since the previous ride with this bar type, " + changes.join(", ") + ".",
    );
  }
  note.push(
    "Compare at a similar cadence, effort, grip and camera angle. Vertical hip travel measures up-and-down movement, not side-to-side rocking.",
  );
  set("posture-note", note.join(" "));
}
function showAnalysis(original: Entry, fromHistory = false) {
  currentReport = original;
  status(original, fromHistory);
  const entry = version(original);
  const { stats, bike, live } = entry;
  const advice = adviceFor(entry);
  const tight = entry.source.includes("Tight space");
  if (live) {
    resumeRide = original;
    button("latest").hidden = false;
  }
  const result = el("result");
  result.hidden = false;
  const prior = previousEntry(original, history.indexOf(original));
  const previous =
    entry !== original && prior?.enhanced
      ? { ...prior, ...prior.enhanced }
      : prior;
  el("ride-insights").hidden = !live || !stats;
  el("ride-summary").hidden = !live || !stats;
  loadReplay(entry.track, stats?.ms, bike.bars);
  if (live && stats) {
    renderRideReport(stats, previous?.stats);
    set(
      "replay-note",
      entry.track?.length
        ? "The avatar follows your tracked joints. Head and clothing are illustrative. No video or audio is saved."
        : "This ride contains measurements only. Pose replay is available for new rides.",
    );
    set(
      "ride-duration",
      Math.floor(stats.ms / 1000) +
        " s averaged · " +
        stats.count +
        " turns · " +
        Math.round(stats.rpm) +
        " rpm",
    );
    set(
      "ride-knee",
      "Turn-to-turn variation at knee extension " +
        stats.mad.toFixed(1) +
        "° (MAD)",
    );
    const save = button("save-ride");
    save.disabled = persisted.has(original);
    save.textContent = save.disabled
      ? "Saved on device"
      : "Save ride on device";
    save.onclick = () => {
      try {
        localStorage.setItem(
          "bike-fit-v1",
          JSON.stringify(
            history.filter((e) => e === original || persisted.has(e)),
          ),
        );
        persisted.add(original);
        save.textContent = "Saved on device";
        save.disabled = true;
      } catch {
        save.textContent = "Storage unavailable";
      }
    };
  }
  const detail = el("measurements");
  detail.replaceChildren();
  display(entry, detail, previous);
  el<HTMLDetailsElement>("numbers").open = false;

  el("fit-parts").hidden = !stats;
  el<HTMLDetailsElement>("fit-parts").open =
    live || !matchMedia("(max-width:580px)").matches;
  if (stats)
    reviewParts(
      entry,
      stats,
      advice,
      renderAdvice,
      live ? previous?.stats : undefined,
    );
  else renderAdvice(advice, bike, entry.feedback, "height");
  result.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  function renderAdvice(
    advice: Advice,
    bike: Partial<Bike>,
    feedback: string,
    focus: Key,
  ) {
    const { key, delta } = advice;
    const hold = live && !!stats && advice.ref === 1 && !key;
    const gauge =
      live &&
      !!stats &&
      !key &&
      (advice.title === "Keep your current setup" || hold);
    el("knee-report").hidden = !gauge;
    el("bike-report").hidden = gauge;
    const currentValue = key ? bike[key] : undefined;
    const known = currentValue != null && delta != null;
    el("adjustment").hidden = !known;
    if (known) {
      set("from", currentValue + " mm");
      set("to", Number((currentValue + delta).toFixed(2)) + " mm");
    }
    const balanced =
      !key && advice.ref === 0 && advice.title === "Keep your current setup";
    set(
      "recommendation",
      live && balanced ? "Keep your saddle height" : advice.title,
    );
    set(
      "kind",
      focus !== "height"
        ? names[focus] + (key ? " · Comfort trial" : "")
        : hold
          ? "Saddle height"
          : key
            ? names[key]
            : balanced
              ? live
                ? "Saddle height"
                : "No change needed"
              : "Check setup",
    );
    set(
      "hint",
      key
        ? key === "height"
          ? "Change only the saddle height, then measure again."
          : key === "stack"
            ? advice.why
            : key === "crank"
              ? "Test clearance at the top, then recheck saddle height."
              : "Try one change and undo it if comfort gets worse."
        : balanced
          ? "Your measured knee angle is in range."
          : advice.why,
    );
    if (tight && advice.ref !== 4)
      el("hint").append(
        " Wide lenses can bias angles even near the centre. Recheck before adjusting.",
      );
    el("positions").hidden = !key;
    set(
      "diagram-note",
      key
        ? "Movement enlarged for clarity"
        : tab
          ? "Illustration"
          : "Simulated bike",
    );
    review = {
      advice,
      proposed: !!key,
      focus,
      bike: live
        ? { ...defaults, bars: bike.bars ?? "drop" }
        : { ...defaults, ...bike },
    };
    position(!!key);
    const back = button("return");
    back.textContent = fromHistory
      ? "Back to history"
      : tab
        ? "Back to live fit"
        : "Back to simulator";
    back.onclick = () => {
      if (live) resumeRide = undefined;
      invalidate();
      if (fromHistory) navigate(2);
      window.scrollTo(0, 0);
    };
    const trial = button("trial");
    trial.hidden = (fromHistory && !live) || (focus !== "height" && !key);
    trial.classList.toggle("secondary", gauge);
    trial.textContent = tab
      ? "Start another ride"
      : key
        ? "Apply trial & reanalyse"
        : "Return to setup";
    trial.onclick = () => {
      if (live) {
        resumeRide = undefined;
        // Reassess after the trial instead of prescribing the same step again.
        if (key === "stack") setProfile(baseline);
        if (key && key !== "height") field("issue").value = "0";
        invalidate();
        button("start").click();
        return;
      }
      if (!key || !delta) {
        back.click();
        return;
      }
      b[key] += delta;
      apply(b);
      if (key !== "height") field("issue").value = "0";
      if (key === "stack") setProfile(baseline);
      button("analyse").click();
    };
    const reason = el("reason");
    set(
      "reason-heading",
      !key && focus !== "height"
        ? "How to compare positions"
        : hold
          ? "Why keep the saddle here?"
          : key
            ? "Why this adjustment?"
            : balanced
              ? live
                ? "Why keep this saddle height?"
                : "Why keep this position?"
              : "What to check",
    );
    const flexion = stats?.min.toFixed(1) + "°";
    let why = advice.why;
    if (stats && (key === "height" || balanced || advice.ref === 1)) {
      why =
        "At maximum leg extension, your knee averaged " +
        flexion +
        " of flexion. The published reference is 30–40°. ";
      if (key === "height")
        why +=
          (delta! < 0
            ? "Lowering the saddle allows a little more knee bend."
            : "Raising the saddle allows your leg to extend further.") +
          " The 5 mm step is a trial size.";
      else if (hold) {
        why =
          "Across " +
          stats.count +
          " turns, typical variation in knee bend at maximum extension was " +
          stats.mad.toFixed(1) +
          "° (median absolute deviation). Even consistent measurements can be shifted by the camera angle or joint tracking. ";
        why +=
          stats.min > 40
            ? "A higher saddle generally reduces knee bend, but this result doesn’t establish that yours is too low."
            : "A lower saddle generally increases knee bend, but this result doesn’t establish that yours is too high.";
      } else if (!balanced) why += "Tracking error could change the decision.";
      if (stats.ankle != null)
        why +=
          " Compare ankle posture (" +
          degrees(stats.ankle) +
          ") and vertical hip travel (" +
          stats.rock.toFixed(1) +
          "% of thigh length) on your next ride. Both can change how far the leg extends.";
    } else if (!stats)
      why =
        "A reliable average needs 5 seconds to settle in and at least 30 more seconds of clear, steady pedalling.";
    else if (focus === "stack" || focus === "reach") {
      const before = previous?.stats;
      const arm =
        stats.elbow != null
          ? "Elbow bend " +
            degrees(stats.elbow) +
            " from straight (" +
            degrees(180 - stats.elbow) +
            " inside the joint). "
          : "Elbow bend unavailable. ";
      const shoulder =
        stats.shoulder != null
          ? "The angle between your torso and upper arm was " +
            degrees(stats.shoulder) +
            ". "
          : "Shoulder angle unavailable for this ride. ";
      why =
        (feedback !== "Comfortable"
          ? "You selected “" + feedback + "”. "
          : "") +
        arm +
        shoulder;
      if (
        before &&
        stats.elbow != null &&
        stats.shoulder != null &&
        before.elbow != null &&
        before.shoulder != null
      ) {
        const de =
          Number(stats.elbow.toFixed(1)) - Number(before.elbow.toFixed(1));
        const ds =
          Number(stats.shoulder.toFixed(1)) -
          Number(before.shoulder.toFixed(1));
        if (de * ds < 0)
          why +=
            de < 0
              ? "Your arm looks more extended than on the previous ride. Check hand pressure before adding reach. "
              : "Your elbow is more bent and the shoulder angle is smaller than on the previous ride. Check for crowding before shortening reach. ";
      }
      why +=
        focus === "stack"
          ? "Compare both arm angles and your minimum hip angle (" +
            degrees(stats.hip) +
            ") after a height change. A lower torso can close the hip angle."
          : "A shorter reach can increase elbow bend and reduce the shoulder angle. Check both at the same torso inclination (" +
            degrees(stats.torso) +
            ").";
      if (key)
        why += " The 5 mm step is a trial. Undo it if comfort gets worse.";
    } else if (focus === "offset") {
      why =
        (key ? "You selected “" + feedback + "”. " : "") +
        "Moving the saddle changes how far you reach the bars and pedals. Compare minimum hip angle (" +
        degrees(stats.hip) +
        "), torso angle (" +
        degrees(stats.torso) +
        ") and knee bend at extension (" +
        degrees(stats.min) +
        ") after a trial.";
    } else if (focus === "crank" && (!key || key === "crank")) {
      why =
        "At the top of the stroke, compare peak knee bend (" +
        degrees(stats.max) +
        ") and minimum hip angle (" +
        degrees(stats.hip) +
        "). Shorter cranks can give you more room. Recheck knee extension (" +
        degrees(stats.min) +
        ") before changing saddle height.";
    }
    reason.textContent = why;
    const sources = el("sources");
    sources.replaceChildren();
    const indices =
      key === "height" || balanced || hold ? [0, 1] : [advice.ref];
    if (focus === "stack") indices.push(3, 7, 8);
    if (tab && !indices.includes(4)) indices.push(4);
    for (const index of indices) {
      const reference = el("ref" + index);
      const link = reference
        .querySelector("a")!
        .cloneNode(true) as HTMLAnchorElement;
      link.textContent = reference.querySelector("h2")!.textContent + " ↗";
      sources.append(link);
    }
  }
}
initCamera(update, recordAnalysis);
reset();
requestAnimationFrame(tick);
