"""Offline second pass. The first pass sees only pixels, never annotations."""

import hashlib
import json
from pathlib import Path
from zipfile import ZipFile

import cv2
import numpy as np
import torch
import train
from data import ROOT, H, W, dataset
from network import IDS, Pose

SOURCE = Path("training/offline-input")
MARGIN = 1.32


def crop(points, w, h):
    if points:
        xy = np.array(
            [
                [points[i]["x"] * w, points[i]["y"] * h]
                for i in (11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32)
            ]
        )
        low = xy.min(0)
        high = xy.max(0)
        zoom = max((high - low) / [W, H]) * MARGIN
        if zoom >= 0.2 * min(w / W, h / H):
            return (low + high) / 2, zoom
    return np.array([w / 2, h / 2]), max(w / W, h / H)


def inputs():
    previous = json.loads((SOURCE / "frames.json").read_text())
    poses = {
        row["frame"]: row["landmarks"]
        for row in json.loads((SOURCE / "mediapipe.json").read_text())
    }
    rows = dataset()
    assert previous == [r[2] for r in rows] and len(poses) == len(rows)
    with ZipFile(ROOT / "images.zip") as images:
        for i, (_, _, meta) in enumerate(rows):
            center, zoom = crop(poses[i], meta["width"], meta["height"])
            offset = np.array([W, H]) / 2 - center / zoom
            mat = np.column_stack([np.eye(2) / zoom, offset])
            rgb = cv2.imdecode(
                np.frombuffer(images.read(f"default/frame_{i:06}.PNG"), np.uint8), 1
            )[:, :, ::-1]
            rgb = cv2.warpAffine(rgb, mat, (W, H), flags=cv2.INTER_LINEAR)
            pts = np.array(meta["points"], dtype="f")
            pts[:, :2] = pts[:, :2] / zoom + offset
            rows[i] = (rgb, pts, meta)
    return rows


def angles(p):
    # Left and right triplets for knee, hip, shoulder, elbow and ankle.
    a, b, c = np.array(
        [
            [j * 2 + side for j in triple]
            for triple in [(3, 4, 5), (0, 3, 4), (3, 0, 1), (0, 1, 2), (4, 5, 6)]
            for side in [0, 1]
        ]
    ).T
    u = p[:, a, :2] - p[:, b, :2]
    v = p[:, c, :2] - p[:, b, :2]
    return np.degrees(
        np.arctan2(
            abs(u[:, :, 0] * v[:, :, 1] - u[:, :, 1] * v[:, :, 0]), (u * v).sum(-1)
        )
    ), (a, b, c)


@torch.no_grad()
def validation(model, rows):
    predictions = []
    for i in range(0, len(rows), train.BATCH):
        x, _ = train.batch(rows[i : i + train.BATCH])
        predictions.append(
            torch.stack([a[:, IDS].argmax(-1) for a in model(x)], 2).cpu().numpy() / 2
        )
    y = np.stack([r[1] for r in rows])
    gt, idx = angles(y)
    pred, _ = angles(np.concatenate(predictions))
    errors = np.abs(pred - gt)
    valid = np.minimum.reduce([y[:, i, 2] for i in idx]) > 0
    # Weight joints equally. Cap extreme errors, retain a penalty for side swaps.
    return float(
        np.mean(
            [
                np.mean(np.minimum(errors[:, k : k + 2][valid[:, k : k + 2]], 45))
                for k in range(0, 10, 2)
            ]
        )
    )


if __name__ == "__main__":
    assert torch.backends.mps.is_available()
    if train.OUT == Path("training/artifacts"):
        train.OUT = Path("training/offline-models")
    train.OUT.mkdir(parents=True, exist_ok=True)
    torch.set_num_threads(4)
    torch.manual_seed(train.SEED)
    cv2.setNumThreads(1)
    report = json.loads((SOURCE / "training.json").read_text())
    rows = inputs()
    model = Pose().eval().to(train.DEVICE)
    history = []
    for fold in range(5):
        file = SOURCE / f"fold{fold}.pt"
        assert (
            hashlib.sha256(file.read_bytes()).hexdigest()
            == report["folds"][fold]["checkpoint"]
        )
        state = torch.load(file, map_location="cpu", weights_only=True)
        result = train.train(
            model,
            rows,
            fold,
            initial_state=state,
            phases=((4, 5e-5), (10, 1.5e-5)),
            evaluate_model=validation,
            units="Degrees",
        )
        history.append(result)
        (train.OUT / "offline.json").write_text(json.dumps(history, indent=2))
