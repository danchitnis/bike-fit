"""Compare all models on identical visible joint sets and preserve missing counts."""

import csv
import json
from pathlib import Path
from statistics import mean, median

from geometry import angles, parts

source = Path(".validation/stills")
frames = json.loads(Path("training/fixtures/frames.json").read_text())


def read(name):
    rows = json.loads((source / (name + ".json")).read_text())
    data = {r["frame"]: r for r in rows}
    assert len(data) == len(rows) == 480 and set(data) == set(range(480))
    return data


offline = read("offline")
models = {
    "MediaPipe": read("mediapipe"),
    "Cycling": read("cycling"),
    "Refined": offline,
    "Four views": offline,
}


def estimate(frame, side, points):
    if not points:
        return {}
    pose = [
        (
            points[j + side]["x"] * frame["width"],
            points[j + side]["y"] * frame["height"],
        )
        if points[j + side]["visibility"] >= 0.65
        else None
        for j in (11, 13, 15, 23, 25, 27, 31)
    ]
    return angles(pose)


errors = {name: {key: {} for key in parts} for name in models}
truth = {key: {} for key in parts}
for i, f in enumerate(frames):
    assert f["frame"] == i
    for side in (0, 1):
        ref = angles([(x, y) if seen else None for x, y, seen in f["points"][side::2]])
        for key, value in ref.items():
            truth[key][i, side] = value
        for name, rows in models.items():
            predicted = estimate(
                f, side, rows[i]["single" if name == "Refined" else "landmarks"]
            )
            for key in ref.keys() & predicted.keys():
                errors[name][key][i, side] = predicted[key] - ref[key]

rows = []


def score(key, gt, results):
    required = 2 if key in ("extension", "flexion") else 8
    common = set.intersection(*(set(v) for v in results.values()))
    for model, values in results.items():
        assert common
        paired = [abs(values[i]) for i in common]
        baseline = results["Cycling"]
        clips = [[i for i in common if i[0] // 24 == clip] for clip in range(20)]

        def better(ids):
            return median(abs(values[i]) for i in ids) < median(
                abs(baseline[i]) for i in ids
            )

        row = dict(
            metric=key,
            model=model,
            visible=len(gt),
            detected=len(values),
            median=round(median(map(abs, values.values())), 3),
            shared=len(common),
            pairedMedian=round(median(paired), 3),
            pairedMean=round(mean(paired), 3),
            p95=round(sorted(paired)[int(0.95 * len(paired))], 3),
            clips=sum(len(c) >= required for c in clips),
            improved=sum(better(c) for c in clips if len(c) >= required),
        )
        print(
            key,
            model,
            row["detected"],
            row["median"],
            row["shared"],
            row["pairedMedian"],
            row["p95"],
            row["improved"],
            row["clips"],
        )
        rows.append(row)


for key in parts:
    score(key, truth[key], {name: e[key] for name, e in errors.items()})

# Only complete revolutions with every labelled phase, on the same side.
for metric, extreme in [("extension", min), ("flexion", max)]:
    gt = {}
    results = {name: {} for name in models}
    knee = truth["knee"]
    for start in range(0, len(frames), 12):
        for side in [0, 1]:
            ids = [(i, side) for i in range(start, start + 12)]
            if not all(i in knee for i in ids):
                continue
            actual = extreme(knee[i] for i in ids)
            gt[start, side] = actual
            for name, e in errors.items():
                if all(i in e["knee"] for i in ids):
                    results[name][start, side] = (
                        extreme(knee[i] + e["knee"][i] for i in ids) - actual
                    )
    score(metric, gt, results)
print("Median worker ms", median(r["ms"] for r in offline.values()))
with Path("training/results/offline.csv").open("w", newline="") as file:
    writer = csv.DictWriter(file, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
