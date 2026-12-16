import {
  concerns,
  degrees,
  keys,
  lengths,
  signedChange,
  type Advice,
  type Bike,
  type Key,
  type Stats,
} from "./fit";
import { baseline, fitPlan, type Profile } from "./profile";

type Setup = {
  bike: Partial<Bike>;
  live: boolean;
  feedback: string;
  enabled?: Key[];
  available?: number[];
  profile?: Profile;
  source: string;
};
const parts = {
  offset: {
    issues: [5, 6],
    check:
      "Check that you stay centred without sliding. Measure knee extension again.",
  },
  stack: {
    issues: [3, 4],
    check:
      "Compare torso angle and hand pressure with the same grip. Keep reach fixed.",
  },
  reach: {
    issues: [1, 2],
    check:
      "Check for relaxed shoulders and a comfortable bend in your elbows. Keep the saddle fixed.",
  },
  crank: {
    issues: [7],
    check:
      "Compare clearance at the top of the stroke and recheck knee extension at the bottom.",
  },
};
const get = (id: string) => document.getElementById(id)!;
const input = (id: string) => get(id) as HTMLInputElement;
export function readProfile(prefix = ""): Profile {
  return {
    style: input(prefix + "style").value as Profile["style"],
    mobility: input(prefix + "mobility").value as Profile["mobility"],
  };
}
export function setProfile(profile: Profile, prefix = "") {
  input(prefix + "style").value = profile.style;
  input(prefix + "mobility").value = profile.mobility;
}
export function reviewParts(
  entry: Setup,
  s: Stats,
  initial: Advice,
  show: (a: Advice, b: Partial<Bike>, feedback: string, focus: Key) => void,
  previous?: Stats,
) {
  const enabled = entry.enabled ?? [...keys],
    bike = { ...entry.bike };
  const deg = degrees;
  const measures = {
    height: "Knee bend " + deg(s.min),
    offset: "Min hip angle " + deg(s.hip),
    stack: "Torso " + deg(s.torso),
    reach:
      "Elbow " +
      deg(s.elbow) +
      (s.shoulder != null ? " · Shoulder " + deg(s.shoulder) : ""),
    crank: "Peak knee bend " + deg(s.max),
  };
  const buttons = get("parts").querySelectorAll<HTMLButtonElement>("button");
  const goals = get("goals"),
    form = get("crank-trial") as HTMLFormElement;
  const current = input("trial-current"),
    options = input("trial-options");
  let sizes = entry.available ?? lengths;
  current.value = String(bike.crank ?? "");
  options.value = sizes.join(", ");
  options.setCustomValidity("");
  let issue = Math.max(0, concerns.indexOf(entry.feedback));
  setProfile(
    entry.profile ??
      (entry.source.includes("Endurance")
        ? { ...baseline, style: "endurance" }
        : baseline),
    "plan-",
  );
  let firstRender = true;
  function render(selected?: Key) {
    const profile = readProfile("plan-");
    const { first, decisions } = fitPlan(
      s,
      profile,
      issue,
      enabled,
      bike,
      sizes,
      entry.live,
    );
    // Keep the saved knee assessment for older rides.
    if (firstRender && initial.ref === 1 && !initial.key)
      decisions.height = initial;
    firstRender = false;
    const k = selected ?? first;
    const lead = decisions[first];
    const advice = decisions[k];
    get("first-step").textContent = lead.key
      ? "Try one change first · " + lead.title
      : lead.title === "Keep your current setup"
        ? "Keep your current settings"
        : lead.title;
    buttons.forEach((btn) => {
      const part = btn.dataset.part as Key;
      const a = decisions[part];
      get("measure-" + part).textContent = measures[part];
      get("action-" + part).textContent = !enabled.includes(part)
        ? "Locked"
        : a.delta
          ? signedChange(a.delta)
          : a.title === "Adjustment unavailable"
            ? "At limit"
            : a.title.startsWith("Keep")
              ? "Keep"
              : a.title;
      btn.setAttribute("aria-pressed", String(k === part));
      btn.onclick = () => render(part);
    });
    goals.replaceChildren();
    get("part-options").hidden = k === "height";
    form.hidden =
      k !== "crank" || issue !== 7 || !entry.live || !enabled.includes(k);
    if (k !== "height") {
      const comparison = get("part-comparison");
      comparison.hidden = !previous;
      if (previous) {
        const metrics = {
          offset: ["hip", "torso", "min"],
          stack: ["torso", "shoulder", "elbow", "hip"],
          reach: ["shoulder", "elbow", "torso"],
          crank: ["max", "hip", "min"],
        } as const;
        const labels = {
          hip: "Minimum hip",
          torso: "Torso",
          min: "Minimum knee",
          max: "Peak knee",
          shoulder: "Shoulder",
          elbow: "Elbow bend",
        };
        const changes = metrics[k].flatMap((metric) => {
          const now = s[metric],
            before = previous[metric];
          if (now == null || before == null) return [];
          const change = Number(now.toFixed(1)) - Number(before.toFixed(1));
          return [labels[metric] + " " + (change > 0 ? "+" : "") + deg(change)];
        });
        comparison.hidden = !changes.length;
        comparison.textContent =
          "Change since previous ride · " + changes.join(" · ");
      }
      get("part-guide").textContent = advice.key ? parts[k].check : "";
      if (enabled.includes(k))
        for (const i of parts[k].issues) {
          const button = document.createElement("button");
          button.textContent = concerns[i];
          button.setAttribute("aria-pressed", String(issue === i));
          button.onclick = () => {
            issue = issue === i ? 0 : i;
            render(k);
          };
          goals.append(button);
        }
    }
    show(advice, bike, concerns[issue], k);
  }
  for (const id of ["plan-style", "plan-mobility"])
    input(id).onchange = () => {
      if (issue === 3 || issue === 4) issue = 0;
      render();
    };
  current.oninput = options.oninput = () => {
    options.setCustomValidity("");
    get("action-crank").textContent = "Check sizes";
    get("first-step").textContent = "Confirm crank sizes before a trial";
    show(
      {
        title: "Preview crank length",
        why: "Check your current length and available options, then preview the change.",
        ref: 5,
      },
      bike,
      concerns[7],
      "crank",
    );
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const list = options.value.split(",").map(Number);
    if (list.some((n) => !Number.isFinite(n) || n < 80 || n > 250)) {
      options.setCustomValidity(
        "Enter comma-separated lengths between 80 and 250 mm.",
      );
      options.reportValidity();
      return;
    }
    sizes = list;
    bike.crank = +current.value;
    render("crank");
  };
  render();
}
