import {
  advise,
  degrees,
  rad,
  comfortTrial,
  type Advice,
  type Bike,
  type Key,
  type Stats,
} from "./fit";

export const styles = {
  current: "Current position",
  upright: "More upright",
  endurance: "Endurance",
  race: "Race · lower torso",
};
export const mobility = {
  unknown: "Not sure",
  limited: "Tight at this lean",
  steady: "Comfortable now",
  flexible: "Can sustain lower",
};
export type Profile = {
  style: keyof typeof styles;
  mobility: keyof typeof mobility;
};
export const baseline: Profile = { style: "current", mobility: "unknown" };

export function postureTrial(profile: Profile, issue: number) {
  const { style, mobility } = profile;
  // A lower position is an optional trial only when the rider can sustain it.
  if (issue > 0 && issue !== 3 && issue !== 4) return 0;
  if (issue === 3 || mobility === "limited") return 3;
  if (issue === 4)
    return mobility === "steady" ||
      style === "upright" ||
      ((style === "race" || style === "endurance") && mobility !== "flexible")
      ? 0
      : 4;

  if (style === "upright") return 3;
  if (style === "race" && mobility === "flexible") return 4;
  return 0;
}

export function fitPlan(
  s: Stats,
  profile: Profile,
  issue: number,
  enabled: Key[],
  bike: Partial<Bike>,
  available: number[],
  live: boolean,
) {
  const height = advise(s, 0, enabled, bike, available, live);
  const stack = height.key && !issue ? 0 : postureTrial(profile, issue);
  const angle =
    "Your torso averaged " + degrees(s.torso) + " above horizontal. ";
  // For a given elbow bend, equal projected segments give the lowest
  // wrist-to-shoulder distance as a fraction of their combined length.
  const extended =
    live && s.elbow != null && Math.cos((s.elbow * rad) / 2) >= 0.99;
  const armMissing = s.elbow == null || s.shoulder === null;
  const goal = profile.style;
  const stemReason =
    angle +
    (stack === 3
      ? profile.mobility === "limited"
        ? "Your current lean feels tight. Try a higher hand position before adding more drop."
        : "Higher bars can help you sit taller. Keep reach fixed for this trial."
      : stack === 4
        ? "Try a little more bar drop. Check that you can sustain the lower position at your usual effort without crowding your hips."
        : goal === "race" || issue === 4
          ? "Keep the current drop until you can comfortably hold a lower position. A lower torso alone doesn’t guarantee better performance."
          : goal === "endurance"
            ? "For longer rides, use this position as your baseline. Check hand pressure and shoulder comfort towards the end of a ride."
            : "Keep this height if you can sustain the position with relaxed shoulders.");
  function assess(
    key: Exclude<Key, "height">,
    which: number,
    reason: string,
    ref: number,
  ): Advice {
    if (!enabled.includes(key))
      return {
        title: "Adjustment unavailable",
        why: "This setting was locked for this ride.",
        ref,
      };
    if (
      live &&
      ((key === "stack" && (s.torso == null || armMissing)) ||
        (key === "reach" && armMissing) ||
        (key === "offset" && s.hip == null))
    ) {
      return {
        title: "Check tracking",
        why:
          key === "offset"
            ? "Keep the shoulder, hip and knee visible for a reliable hip angle."
            : "Keep the near shoulder, elbow and wrist visible. This ride lacks reliable arm measurements for a cockpit trial.",
        ref,
      };
    }
    if (
      extended &&
      ((key === "stack" && which === 4) || (key === "reach" && which !== 1))
    ) {
      return {
        title: key === "stack" ? "Keep stem height" : "Check arm extension",
        why:
          "Your elbow averaged " +
          degrees(s.elbow) +
          " of bend. Your arm appears nearly straight in the side view. Check the overlay and your grip before adding reach or lowering the bars.",
        ref,
      };
    }
    if (!which)
      return {
        title: {
          offset: "Keep saddle position",
          stack: "Keep stem height",
          reach: "Keep stem reach",
          crank: "Keep crank length",
        }[key],
        why: reason,
        ref,
      };
    const a = comfortTrial(s, which, enabled, bike, available, live);
    return key === "stack" && a.key ? { ...a, why: reason } : a;
  }
  const decisions: Record<Key, Advice> = {
    height,
    stack: assess("stack", stack, stemReason, 2),
    reach: assess(
      "reach",
      issue === 1 || issue === 2 ? issue : 0,
      "Elbow bend " +
        degrees(s.elbow) +
        (s.shoulder != null
          ? " · Shoulder " + degrees(s.shoulder) + ". "
          : " · Shoulder unavailable. ") +
        (stack
          ? "Keep reach fixed while testing bar height. Recheck your shoulders and elbows afterwards."
          : goal === "race"
            ? "Keep your elbows relaxed in the lower position. Lengthening the stem just to get lower can increase the stretch."
            : "Keep the grips within easy reach with relaxed shoulders. If you feel stretched, try bringing them closer."),
      3,
    ),
    offset: assess(
      "offset",
      issue === 5 || issue === 6 ? issue : 0,
      "Your minimum hip angle was " +
        degrees(s.hip) +
        ". Keep the saddle where you feel centred. Adjust the stem separately to change how far you reach.",
      2,
    ),
    crank: assess(
      "crank",
      issue === 7 ? 7 : 0,
      "Peak knee bend was " +
        s.max.toFixed(1) +
        "°. " +
        (goal === "race"
          ? "Check hip clearance in the lower position before changing cranks."
          : "If your hips feel free at the top of the stroke, keep this length."),
      5,
    ),
  };
  const concern: Key =
    issue === 1 || issue === 2
      ? "reach"
      : issue === 5 || issue === 6
        ? "offset"
        : issue === 7
          ? "crank"
          : "stack";
  const first: Key = height.key
    ? "height"
    : extended && !issue && !stack
      ? "reach"
      : issue > 0
        ? concern
        : stack || goal !== "current" || profile.mobility !== "unknown"
          ? "stack"
          : "height";
  return { first, decisions };
}
