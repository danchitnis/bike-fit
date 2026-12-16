"""Summarize integrated held-out webcam runs. Pass one or more directories of logs."""

import csv
import json
import sys
from collections import defaultdict
from pathlib import Path
from statistics import median

from geometry import angles, parts

frames = json.loads(Path("training/fixtures/frames.json").read_text())
keys = ["shoulder", "elbow", "wrist", "hip", "knee", "ankle", "toe"]


def pose(sample):
    return angles(
        [
            (sample["p"][k]["x"], sample["p"][k]["y"])
            if not sample["missing"] & b
            else None
            for k, b in zip(keys, [1, 2, 4, 0, 0, 0, 8])
        ]
    )


def ref(clip, idx, side):
    return angles(
        [
            (x, y) if flag else None
            for x, y, flag in frames[24 * clip + idx]["points"][side::2]
        ]
    )


def projected(r, idx, side):
    # Invert the benchmark's destination-to-source radial lookup numerically.
    meta = frames[r["clip"] * 24 + idx]
    w, h = r["w"], r["h"]
    scale = min(w / meta["width"], h / meta["height"])
    strength = 1 if r["scene"] == "wide" else 3

    def radial(x, y):
        a = (x - meta["width"] / 2) * scale
        b = (y - meta["height"] / 2) * scale
        if r["scene"] == "shearX":
            return a + 0.05 * b, b
        if r["scene"] == "shearY":
            return a, b + 0.05 * a
        if r["scene"] == "decentered":
            a -= 0.1 * w
            b += 0.05 * h
        k = strength * (a * a + b * b) / (w * w + h * h)
        lo, hi = 0, 1
        for _ in range(32):
            m = (lo + hi) / 2
            if m + k * m**3 < 1:
                lo = m
            else:
                hi = m
        return a * m, b * m

    return angles(
        [radial(x, y) if flag else None for x, y, flag in meta["points"][side::2]]
    )


def evaluate(browser, r):
    clip = r["clip"]
    samples = {x["t"]: x for x in r["samples"]}
    unique = {
        s["id"]
        for s in r["samples"]
        if 2 * r["fps"] <= s["id"] < (2 + r["seconds"]) * r["fps"]
    }
    info = dict(
        browser=browser,
        scene=r["scene"],
        clip=clip,
        rpm=r["rpm"],
        fps=len(unique) / r["seconds"],
        liveSeconds=r.get("stats", {}).get("ms", 0) / 1000,
        enhancedSeconds=r.get("enhancedStats", {}).get("ms", 0) / 1000,
        retainedBytes=r["retained"] * 147456,
        peakBytes=r["peak"] * 147456,
        processingSeconds=r.get("processed", 0) / 1000,
        usable=len(r["refined"]),
        outcome=r.get("outcome", "No live result"),
    )
    if (
        r["scene"]
        not in (
            "clean",
            "long",
            "corrected",
            "wide",
            "fisheye",
            "shearX",
            "shearY",
            "decentered",
        )
        or not r["refined"]
    ):
        return info
    # Equal weight per annotated source frame, accounting for missed slots.
    pairs = defaultdict(lambda: defaultdict(list))
    for frame in r["refined"]:
        s = samples[frame["t"]]
        assert s["valid"] and s["id"] == frame["id"]
        idx = int((s["id"] / r["fps"] - 2) * r["rpm"] / 5) % 24
        a, b, gt = pose(s), pose(frame), ref(clip, idx, s["side"])
        if r["scene"] in ("wide", "fisheye", "shearX", "shearY", "decentered"):
            view = projected(r, idx, s["side"])
            for key in a.keys() & b.keys() & view.keys():
                pairs["projected" + key][idx, s["side"]].append(
                    (abs(a[key] - view[key]), abs(b[key] - view[key]))
                )
        for k in a.keys() & b.keys() & gt.keys():
            pairs[k][idx, s["side"]].append((abs(a[k] - gt[k]), abs(b[k] - gt[k])))
    for key, observations in pairs.items():
        info[key + "Shared"] = len(observations)
        if len(observations) < 12:
            continue
        for i, label in enumerate(["Live", "Enhanced"]):
            info[key + label] = median(
                median(x[i] for x in values) for values in observations.values()
            )
    if not info["enhancedSeconds"]:
        return info
    side = samples[r["refined"][0]["t"]]["side"]
    refs = [ref(clip, i, side).get("knee") for i in range(24)]
    if None not in refs:
        expected = (min(refs[:12]) + min(refs[12:])) / 2
        info["extensionLive"] = abs(r["stats"]["min"] - expected)
        info["extensionEnhanced"] = abs(r["enhancedStats"]["min"] - expected)
    return info


summaries = []
for directory in sys.argv[1:]:
    for file in sorted(Path(directory).rglob("*-enhanced-*.json")):
        r = json.loads(file.read_text())
        if r.get("enhanced") and r["scene"] != "installed":
            summaries.append(evaluate(file.name.split("-")[0], r))
assert summaries
with open("training/results/integrated.csv", "w", newline="") as f:
    writer = csv.DictWriter(
        f,
        fieldnames=list(dict.fromkeys(k for row in summaries for k in row)),
        lineterminator="\n",
    )
    writer.writeheader()
    writer.writerows(
        {k: round(v, 4) if isinstance(v, float) else v for k, v in row.items()}
        for row in summaries
    )
for browser in sorted({r["browser"] for r in summaries}):
    runs = [r for r in summaries if r["browser"] == browser]
    assert not any(r["retainedBytes"] for r in runs)
    clean = [r for r in runs if r["scene"] == "clean"]
    completed = [r for r in clean if r["enhancedSeconds"]]
    if not clean:
        continue
    print(
        browser,
        len(runs),
        "clean",
        len(clean),
        "live",
        sum(r["liveSeconds"] > 0 for r in clean),
        "enhanced",
        sum(r["enhancedSeconds"] > 0 for r in clean),
        "fps",
        median(r["fps"] for r in clean),
        "peak",
        max(r["peakBytes"] for r in runs),
    )
    for row in runs:
        if row["scene"] in ("wide", "fisheye", "shearX", "shearY", "decentered"):
            print(
                row["scene"],
                [
                    (k, row.get(k))
                    for k in [
                        "kneeLive",
                        "kneeEnhanced",
                        "projectedkneeLive",
                        "projectedkneeEnhanced",
                        "extensionLive",
                        "extensionEnhanced",
                    ]
                ],
            )
    for key in [*parts, "extension"]:
        shared = [r for r in completed if key + "Live" in r]
        if shared:
            print(
                key,
                len(shared),
                *[
                    round(median(r[key + v] for r in shared), 2)
                    for v in ["Live", "Enhanced"]
                ],
            )
    print(
        "processing s",
        median([r["processingSeconds"] for r in clean if r["enhancedSeconds"]] or [0]),
    )
    print(
        "stress",
        [
            (r["scene"], round(r["enhancedSeconds"], 1))
            for r in runs
            if r["scene"] != "clean"
        ],
    )
