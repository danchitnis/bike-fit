"""Use matched visible annotations and resample entire clips for uncertainty."""

import csv
import json
from pathlib import Path

import numpy as np
from geometry import angles, parts

frames = json.loads(Path("training/fixtures/frames.json").read_text())
assert [f["frame"] for f in frames] == list(range(480))
root = Path(".validation/quantization")
models = ["fp32", "int8", "mixed", "fp16", "packed11"]


def predictions(path):
    records = json.loads(path.read_text())
    assert len(records) == 480 and {r["frame"] for r in records} == set(range(480))
    result = {}
    for row in records:
        i = row["frame"]
        frame = frames[i]
        points = row["landmarks"]
        for side in (0, 1):
            result[i, side] = angles(
                [
                    (
                        points[j + side]["x"] * frame["width"],
                        points[j + side]["y"] * frame["height"],
                    )
                    if points and points[j + side]["visibility"] >= 0.65
                    else None
                    for j in (11, 13, 15, 23, 25, 27, 31)
                ]
            )
    return result, np.median([r["ms"] for r in records])


def turns(data):
    for start in range(0, 480, 12):
        for side in (0, 1):
            values = [data[i, side].get("knee") for i in range(start, start + 12)]
            if None not in values:
                data[start, side].update(extension=min(values), flexion=max(values))


truth = {
    (i, side): angles(
        [(x, y) if visible else None for x, y, visible in f["points"][side::2]]
    )
    for i, f in enumerate(frames)
    for side in (0, 1)
}
turns(truth)
outputs = {}
for name in models:
    data, ms = predictions(Path(f".validation/stills/{name}.json"))
    turns(data)
    path = (
        Path("training/offline-final") if name == "fp32" else root / name
    ) / "offline.onnx"
    print(name, path.stat().st_size, "bytes", round(ms, 2), "ms")
    outputs[name] = data

rows = []
for key in [*parts, "extension", "flexion"]:
    visible = {i for i in truth if key in truth[i]}
    detected = {m: {i for i in visible if key in out[i]} for m, out in outputs.items()}
    common = sorted(set.intersection(*detected.values()))
    clips = np.array([frames[i[0]]["clip"] for i in common])
    labels = np.array([truth[i][key] for i in common])
    base = np.array([outputs["fp32"][i][key] for i in common])
    ref = np.abs(base - labels)
    # Paired cluster bootstrap. Adjacent frames are not independent observations.
    indices = [np.where(clips == c)[0] for c in np.unique(clips)]
    samples = np.random.default_rng(42).integers(
        len(indices), size=(2000, len(indices))
    )
    for m in models:
        actual = np.array([outputs[m][i][key] for i in common])
        err = np.abs(actual - labels)
        delta = np.abs(actual - base)
        diffs = []
        for draw in samples:
            ids = np.concatenate([indices[c] for c in draw])
            diffs.append(np.median(err[ids]) - np.median(ref[ids]))
        lo, hi = np.percentile(diffs, [2.5, 97.5])
        row = {
            "metric": key,
            "model": m,
            "visible": len(visible),
            "detected": len(detected[m]),
            "lost": len(detected["fp32"] - detected[m]),
            "gained": len(detected[m] - detected["fp32"]),
            "paired": len(common),
            "clips": len(indices),
            "median": np.median(err),
            "mean": np.mean(err),
            "p95": np.percentile(err, 95),
            "medianChange": np.median(err) - np.median(ref),
            "changeLow": lo,
            "changeHigh": hi,
            "p95Drift": np.percentile(delta, 95),
            "maxDrift": np.max(delta),
            "changedOverOne": int(np.sum(delta > 1)),
        }
        rows.append(
            {k: round(v, 4) if isinstance(v, float) else v for k, v in row.items()}
        )

with Path("training/results/precision.csv").open("w", newline="") as out:
    writer = csv.DictWriter(out, fieldnames=list(rows[0]), lineterminator="\n")
    writer.writeheader()
    writer.writerows(rows)
