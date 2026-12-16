"""Summarize real camera-pipeline JSON logs. Python 3.11+, standard library."""

import csv
import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from statistics import mean, median

from geometry import angles, parts

frames = json.loads(Path("training/fixtures/frames.json").read_text())

engines = ["mediapipe", "pretrained", "cycling"]
names = ["MediaPipe Full", "RTMPose-M", "RTMPose-M Cycling"]
colors = ["#0284c7", "#7c3aed", "#059669"]
out = Path("training/results")
out.mkdir(exist_ok=True, parents=True)
joints = ["shoulder", "elbow", "wrist", "hip", "knee", "ankle", "toe"]


def med(xs):
    vals = [x for x in xs if x is not None and math.isfinite(x)]
    return median(vals) if vals else None


def pct(x, p=0.95):
    return sorted(x)[math.ceil(p * len(x)) - 1] if x else None


def target(r, index, side):
    meta = frames[r["clip"] * 24 + index]
    w, h = r["w"], r["h"]
    scale = min(w / meta["width"], h / meta["height"])
    points = []
    for x, y, visible in meta["points"][side::2]:
        u = (x - meta["width"] / 2) * scale
        v = (y - meta["height"] / 2) * scale
        points.append((u + w / 2, v + h / 2) if visible else None)
    return points


def predict(s):
    return [
        (s["p"][j]["x"], s["p"][j]["y"]) if not (s["missing"] & bit) else None
        for j, bit in zip(joints, [1, 2, 4, 0, 0, 0, 8])
    ]


def span(values):
    return max(values) - min(values)


def travel(poses):
    return (
        100
        * span([p[3][1] for p in poses])
        / median(math.dist(p[3], p[4]) for p in poses)
    )


def score(r):
    start = r["started"]
    fps = r["fps"]
    n = r["seconds"]
    unique = {}
    for s in r["samples"]:
        if s["t"] >= start:
            unique.setdefault(s["id"], s)
    stream = [s for i, s in unique.items() if 2 * fps <= i < (n + 2) * fps]
    if not stream:
        raise ValueError("No timestamped camera frames")
    latency = [s["end"] - start - s["id"] * 1000 / fps for s in stream]
    valid = [s for s in stream if s["valid"]]
    duration = (r["samples"][-1]["end"] - start) / 1000
    blank = [s for i, s in unique.items() if 0 < i < fps * 2]
    stats = r.get("stats", {})
    info = dict(
        browser=r["browser"],
        scene=r["scene"],
        clip=r["clip"],
        engine=r["engine"],
        rpm=r["rpm"],
        fps=fps,
        resolution=min(r["w"], r["h"]),
        load=r["load"],
        incoming=r["delivered"] / duration,
        effective=len(stream) / n,
        median=med(latency),
        p95=pct(latency),
        drop=100 * (1 - len(stream) / fps / n),
        stale=sum(x > 100 for x in latency),
        pipeline=med(s["end"] - s["t"] for s in stream),
        coverage=100 * len(valid) / len(stream),
        interruptions=sum(
            a["valid"] and not b["valid"] for a, b in zip(stream, stream[1:])
        ),
        falsePositive=sum(s.get("q", 0) >= 0.65 for s in blank),
        frames=len(stream),
        complete=bool(stats),
        replay=r["replay"],
        recommendation=r["recommendation"],
        accepted=max(s["ms"] for s in stream) / 1000,
        heapStart=r["memory"][0][1] if r["memory"] else None,
        heapEnd=r["memory"][-1][1] if r["memory"] else None,
    )
    for key in [
        "min",
        "max",
        "hip",
        "shoulder",
        "torso",
        "elbow",
        "ankle",
        "rock",
        "rpm",
        "ms",
        "count",
    ]:
        info["final_" + key] = stats.get(key)
    if r["scene"] != "variable":
        info["rpmError"] = abs(stats["rpm"] - r["rpm"]) if stats else None
        info["turnsPct"] = (
            100 * stats.get("count", 0) / max(1, math.floor((n - 5) * r["rpm"] / 60))
        )
    paired = defaultdict(list)
    turns = defaultdict(list)
    jitter = []
    prev = None
    if r["scene"] in ("clean", "smoke", "long"):
        for s in valid:
            phase = (s["id"] / fps - 2) * r["rpm"] / 5
            idx = int(phase) % 24
            gt = target(r, idx, s["side"])
            est = predict(s)
            ref = angles(gt)
            a = angles(est)
            if "knee" not in ref:
                continue
            if prev and prev[0] == int(phase) and prev[1] == s["side"]:
                jitter.append(math.dist(prev[2], est[4]))
            prev = (int(phase), s["side"], est[4])
            paired[idx].append((gt, est, ref, a))
            turns[int(phase) // 12].append((idx, gt, est, ref, a))
    # One vote per independently annotated frame within this clip.
    if paired:
        info["side"] = next(s["side"] for s in valid)
    for k in parts:
        info[k] = med(
            med(abs(ref[k] - a[k]) for _, _, ref, a in samples if k in ref and k in a)
            for samples in paired.values()
        )
    info["matched"] = len(paired)
    info["jitterPx"] = med(jitter)
    records = []
    for turn, samples in turns.items():
        if len(set(s[0] for s in samples)) < 8:
            continue
        truth = [x[3]["knee"] for x in samples]
        measured = [x[4]["knee"] for x in samples]
        records.append(
            dict(
                turn=turn,
                minErr=abs(min(truth) - min(measured)),
                maxErr=abs(max(truth) - max(measured)),
                rockErr=abs(
                    travel([x[1] for x in samples]) - travel([x[2] for x in samples])
                ),
            )
        )
    for key in ["minErr", "maxErr", "rockErr"]:
        info[key] = med(s[key] for s in records)
    # Reference uses all visible source poses, including phases the model skipped.
    if paired and stats:
        side = next(s["side"] for s in valid)
        original = [target(r, i, side) for i in range(24)]
        refs = defaultdict(list)
        for block in [original[:12], original[12:]]:
            gt = [angles(p) for p in block]
            for k in parts:
                values = [a[k] for a in gt if k in a]
                if len(values) < 10:
                    continue
                if k == "knee":
                    refs["min"].append(min(values))
                    refs["max"].append(max(values))
                    poses = [p for p in block if all(p[i] for i in (3, 4, 5))]
                    refs["rock"].append(travel(poses))
                else:
                    refs[k].append(min(values) if k == "hip" else median(values))
        for key, values in refs.items():
            if len(values) == 2 and stats.get(key) is not None:
                info["reference_" + key] = mean(values)
                info["rideError_" + key] = abs(stats[key] - mean(values))
    return info, paired, records


def chart(rows):
    body = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 570" font-family="system-ui" fill="#16273e"><rect width="960" height="570" fill="#f4f9fd"/>'
    ]
    for k, (field, label, unit) in enumerate(
        [
            ("effective", "Unique camera frames processed", "fps"),
            ("p95", "95th percentile frame age", "ms"),
            ("drop", "Missed source slots", "%"),
            ("knee", "Median absolute knee error", "°"),
        ]
    ):
        x = 30 + 470 * (k % 2)
        y = 50 + 270 * (k // 2)
        body.append(
            f'<text x="{x}" y="{y}" font-size="19" font-weight="bold">{label}</text>'
        )
        values = [med(r[field] for r in rows if r["engine"] == e) for e in engines]
        for j, value in enumerate(values):
            if value is None:
                continue
            pos = y + 45 + j * 60
            width = value / max(0.01, max(v or 0 for v in values)) * 298
            body.append(
                f'<text x="{x}" y="{pos}" font-size="15">{names[j]}</text><rect x="{x}" y="{pos + 7}" width="{width}" height="12" rx="5" fill="{colors[j]}"/><text x="{x + 320}" y="{pos + 18}" font-size="17">{value:.1f} {unit}</text>'
            )
    (out / "comparison.svg").write_text("".join(body) + "</svg>")


def skeleton(samples):
    common = set.intersection(*(set(s) for s in samples))
    if not common:
        return
    idx = min(common)
    body = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 990 460" font-family="system-ui"><rect width="990" height="460" fill="#f1f7fc"/>'
    ]
    for j, group in enumerate(samples):
        gt, pred, _, _ = group[idx][0]
        x = j * 330
        body.append(
            f'<text x="{x + 165}" y="42" font-size="19" text-anchor="middle" fill="#182a44">{names[j]}</text>'
        )
        for pts, color, radius in [(pred, colors[j], 6), (gt, "#152335", 3)]:

            def xy(i):
                u, v = pts[i]
                return f"{x + 50 + u * 0.32:.1f}", f"{34 + v * 0.32:.1f}"

            for a, b in [(0, 3), (0, 1), (1, 2), (3, 4), (4, 5), (5, 6)]:
                if pts[a] and pts[b]:
                    u, v = xy(a)
                    m, n = xy(b)
                    body.append(
                        f'<line x1="{u}" y1="{v}" x2="{m}" y2="{n}" stroke="{color}" stroke-width="{radius * 0.84}"/>'
                    )
            for i, pt in enumerate(pts):
                if pt:
                    u, v = xy(i)
                    body.append(
                        f'<circle cx="{u}" cy="{v}" r="{radius}" fill="{color}"/>'
                    )
    body.append(
        f'<text x="495" y="439" text-anchor="middle" font-size="16" fill="#182a44">Clip 0 · Frame {idx} · Dark joints are annotations · Colour shows the first valid estimate</text></svg>'
    )
    (out / "joints.svg").write_text("".join(body))


def write(filename, rows):
    if rows:
        with (out / filename).open("w", newline="") as f:
            writer = csv.DictWriter(
                f,
                lineterminator="\n",
                fieldnames=list(dict.fromkeys(k for row in rows for k in row)),
            )
            writer.writeheader()
            writer.writerows(
                {k: round(v, 5) if isinstance(v, float) else v for k, v in row.items()}
                for row in rows
            )


rows = []
cycles = []
diagnostics = []
selected = {}
for folder in sys.argv[1:]:
    for path in sorted(Path(folder).rglob("*.json")):
        if not path.name.startswith(("chromium-", "chrome-", "webkit-", "firefox-")):
            continue
        r = json.loads(path.read_text())
        if "engine" not in r:
            continue
        if r.get("error"):
            raise RuntimeError(r["error"])
        r["browser"] = path.name.split("-")[0]
        info, pairs, records = score(r)
        rows.append(info)
        keys = {k: info[k] for k in ["browser", "engine", "scene", "clip"]}
        if r["clip"] == 0:
            selected[r["browser"], r["scene"], r["engine"]] = pairs
        cycles.extend(dict(keys, **x) for x in records)
        for idx, points in pairs.items():
            diagnostics.append(
                dict(
                    keys,
                    side=info["side"],
                    frame=idx,
                    samples=len(points),
                    **{
                        k: med(
                            abs(a[k] - ref[k])
                            for _, _, ref, a in points
                            if k in ref and k in a
                        )
                        for k in parts
                    },
                )
            )
write("rides.csv", rows)
write("turns.csv", cycles)
write("frames.csv", diagnostics)
for browser in ["chrome", "chromium", "webkit", "firefox"]:
    for scene in ["clean", "long", "smoke"]:
        data = [r for r in rows if r["scene"] == scene and r["browser"] == browser]
        if not data:
            continue
        for e in engines:
            group = [r for r in data if r["engine"] == e]
            print(
                browser,
                scene,
                e,
                len(group),
                sum(r["complete"] for r in group),
                *[
                    round(v, 2) if v != None else "-"
                    for v in [
                        med(r[k] for r in group)
                        for k in [
                            "incoming",
                            "effective",
                            "median",
                            "p95",
                            "drop",
                            "coverage",
                            "knee",
                            "minErr",
                            "maxErr",
                            "hip",
                            "shoulder",
                            "elbow",
                            "torso",
                            "ankle",
                            "rockErr",
                            "turnsPct",
                            "rpmError",
                            "load",
                            "jitterPx",
                        ]
                    ]
                ],
            )
if all(("chrome", "clean", e) in selected for e in engines):
    main = [r for r in rows if r["browser"] == "chrome" and r["scene"] == "clean"]
    chart(main)
    skeleton([selected["chrome", "clean", e] for e in engines])
    for e in engines:
        cohort = {
            r["clip"]: r["knee"]
            for r in main
            if r["engine"] == e and r["knee"] is not None
        }
        if e == engines[0]:
            baseline = cohort
        common = cohort.keys() & baseline.keys()
        print(
            e,
            "available clips",
            len(common),
            "improved",
            sum(cohort[i] < baseline[i] for i in common),
        )
    # Pair errors on common source frame IDs, so missing phases cannot improve the comparison.
    table = {
        (r["engine"], r["clip"], r["frame"]): r
        for r in diagnostics
        if r["browser"] == "chrome" and r["scene"] == "clean"
    }
    gates = []
    for e in engines:
        gate = {"engine": e}
        for key in parts:
            values = []
            improved = 0
            for clip in range(20):
                pairs = []
                for i in range(24):
                    x = table.get(("mediapipe", clip, i), {}).get(key)
                    y = table.get((e, clip, i), {}).get(key)
                    if (
                        x is not None
                        and y is not None
                        and table["mediapipe", clip, i]["side"]
                        == table[e, clip, i]["side"]
                    ):
                        pairs.append((x, y))
                if len(pairs) >= 12:
                    left, right = map(median, zip(*pairs))
                    improved += right < left
                    values.append((left, right))
            if values:
                base, candidate = map(median, zip(*values))
                gate[key] = candidate
                gate[key + "Baseline"] = base
                gate[key + "Clips"] = len(values)
                if key == "knee":
                    gate["improved"] = improved
        base = {r["clip"]: r for r in main if r["engine"] == "mediapipe"}
        runs = [r for r in main if r["engine"] == e]
        ext = [
            (base[r["clip"]]["minErr"], r["minErr"])
            for r in runs
            if r["minErr"] is not None
            and base[r["clip"]]["minErr"] is not None
            and r["side"] == base[r["clip"]]["side"]
        ]
        if ext:
            gate["extensionBaseline"], gate["extension"] = map(median, zip(*ext))
        gate["extensionClips"] = len(ext)
        gate["coverage"] = mean(r["coverage"] for r in runs)
        gate["speedPass"] = sum(
            r["effective"] >= 15
            and r["effective"] * 60 / r["rpm"] >= 8
            and r["p95"] < 100
            for r in runs
        )
        gate["turnPass"] = sum(95 <= r["turnsPct"] <= 105 for r in runs)
        gate["cadencePass"] = sum(
            r["rpmError"] is not None and r["rpmError"] <= 3 for r in runs
        )
        gate["completionPass"] = sum(r["complete"] and r["replay"] for r in runs)
        gates.append(gate)
    write("qualification.csv", gates)

# Independent stills score each labelled side directly. They do not affect release.
stills = Path(".validation/stills")
images = []
for engine in engines:
    source = stills / (engine + ".json")
    if not source.exists():
        continue
    for sample in json.loads(source.read_text()):
        f = frames[sample["frame"]]
        for side in range(2):
            ref = angles(
                [(x, y) if flag else None for x, y, flag in f["points"][side::2]]
            )
            if "knee" not in ref:
                continue
            item = dict(engine=engine, frame=f["frame"], clip=f["clip"], side=side)
            points = sample["landmarks"]
            if points:
                pred = angles(
                    [
                        (
                            points[i + side]["x"] * f["width"],
                            points[i + side]["y"] * f["height"],
                        )
                        if points[i + side]["visibility"] >= 0.65
                        else None
                        for i in [11, 13, 15, 23, 25, 27, 31]
                    ]
                )
                item.update({k: abs(v - pred[k]) for k, v in ref.items() if k in pred})
            images.append(item)
    subset = [s for s in images if s["engine"] == engine]
    print(
        "stills",
        engine,
        len(subset),
        sum("knee" in s for s in subset),
        med(s.get("knee") for s in subset),
    )
write("stills.csv", images)


# Show sustained changes without smoothing across long gaps.
def timeline(folder):
    paths = list(folder.rglob("chrome-long-0-*.json"))
    if len(paths) != 3:
        return
    series = {}
    trends = []
    for path in paths:
        r = json.loads(path.read_text())
        fps = r["fps"]
        buckets = [{} for _ in range(30)]
        for s in r["samples"]:
            slot = s["id"] - 2 * fps
            if 0 <= slot < 300 * fps:
                buckets[slot // (10 * fps)].setdefault(slot, s)
        seq = []
        for idx, items in enumerate(buckets):
            latency = [
                s["end"] - r["started"] - s["id"] * 1000 / fps for s in items.values()
            ]
            errors = []
            for slot, s in items.items():
                if s["valid"]:
                    frame = int((s["id"] / fps - 2) * r["rpm"] / 5) % 24
                    gt = angles(target(r, frame, s["side"]))
                    if "knee" in gt:
                        errors.append(abs(gt["knee"] - angles(predict(s))["knee"]))
            seq.append(
                [
                    len(items) / 10,
                    pct(latency),
                    100 * (1 - len(items) / 10 / fps),
                    med(errors),
                ]
            )
            trends.append(
                dict(
                    engine=r["engine"],
                    second=idx * 10,
                    fps=seq[-1][0],
                    p95=seq[-1][1],
                    drop=seq[-1][2],
                    knee=seq[-1][3],
                )
            )
        series[r["engine"]] = seq
    write("sustained.csv", trends)
    body = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 940 570" font-family="system-ui" fill="#182a44"><rect width="940" height="570" fill="#f4f9fd"/>'
    ]
    for j, name in enumerate(names):
        body.append(
            f'<text x="{110 + 275 * j}" y="36" font-size="18" fill="{colors[j]}" font-weight="bold">{name}</text>'
        )
    for m, title in enumerate(
        ["Unique FPS", "Frame age p95 (ms)", "Missed slots (%)", "Knee error (°)"]
    ):
        x, y = 65 + (m % 2) * 460, 110 + (m // 2) * 245
        top = max([1] + [v[m] or 0 for seq in series.values() for v in seq])
        step = max(1, math.ceil(top / 4))
        body.append(
            f'<text x="{x}" y="{y - 30}" font-size="18" font-weight="bold">{title}</text>'
        )
        for k in range(5):
            pos = y + 36 * k
            body.append(
                f'<path stroke="#d2dfec" d="M{x} {pos}h365"/><text x="{x - 12}" y="{pos + 4}" text-anchor="end" font-size="13">{(4 - k) * step}</text>'
            )
        for j, e in enumerate(engines):
            pen = "M"
            line = ""
            for k, values in enumerate(series[e]):
                if values[m] is None:
                    pen = "M"
                    continue
                line += f"{pen}{x + 365 * (k + 0.5) / 30:.2f} {y + 144 - 36 * values[m] / step:.2f}"
                pen = "L"
            if line:
                body.append(
                    f'<path fill="none" stroke-width="3" stroke="{colors[j]}" d="{line}"/>'
                )
        for k in range(6):
            body.append(
                f'<text x="{x + k * 73}" y="{y + 166}" font-size="13" text-anchor="middle">{k} min</text>'
            )
    (out / "sustained.svg").write_text("".join(body) + "</svg>")


for directory in sys.argv[1:]:
    timeline(Path(directory))
