import hashlib
import json
import random
from pathlib import Path
from xml.etree import ElementTree
from zipfile import ZipFile

import cv2
import numpy as np

ROOT = Path("training/data")
W, H = 192, 256
names = ["shoulder", "elbow", "wrist", "hip", "knee", "ankle", "foot_index"]
labels = [side + "_" + name for name in names for side in ("left", "right")]


def dataset():
    for name, sha in [
        (
            "annotations.xml",
            "0f270195b65c55c817c8f3f9b3c11834e5c10687971f0f5479f3fee8608d2a40",
        ),
        (
            "images.zip",
            "32ff8739a2cc48de9286f929337c6ebed14252eb24b831167b284908ed396f4d",
        ),
    ]:
        with (ROOT / name).open("rb") as f:
            assert hashlib.file_digest(f, "sha256").hexdigest() == sha
    xml = ElementTree.parse(ROOT / "annotations.xml")
    groups = (
        json.loads((ROOT / "riders.json").read_text())
        if (ROOT / "riders.json").exists()
        else {}
    )
    people = {
        int(t.get("task_id")): t for t in xml.findall('.//track[@label="person"]')
    }
    assert len(people) == 20
    clips = list(sorted(people))
    subjects = list(dict.fromkeys(groups.get(str(i), str(i)) for i in clips))
    assert len(subjects) >= 5
    random.Random(42).shuffle(subjects)
    samples = []
    with ZipFile(ROOT / "images.zip") as archive:
        for i, id in enumerate(clips):
            frames = people[id].findall("skeleton")
            assert len(frames) == 24
            for f in frames:
                n = int(f.get("frame"))
                assert n == len(samples) and n // 24 == i
                points = {
                    p.get("label"): [
                        *map(float, p.get("points").split(",")),
                        int(p.get("outside") == p.get("occluded") == "0"),
                    ]
                    for p in f
                }
                original = np.array([points[k] for k in labels], np.float32)
                image = cv2.imdecode(
                    np.frombuffer(archive.read(f"default/frame_{n:06}.PNG"), np.uint8),
                    1,
                )
                h, w = image.shape[:2]
                scale = min(W / w, H / h)
                mat = np.array(
                    [[scale, 0, (W - scale * w) / 2], [0, scale, (H - scale * h) / 2]]
                )
                rgb = cv2.warpAffine(image[:, :, ::-1], mat, (W, H))
                xy = original.copy()
                xy[:, :2] = xy[:, :2] * scale + mat[:, 2]
                fold = subjects.index(groups.get(str(id), str(id))) % 5
                samples.append(
                    (
                        rgb,
                        xy,
                        dict(
                            frame=n,
                            clip=i,
                            fold=fold,
                            width=w,
                            height=h,
                            points=original.tolist(),
                        ),
                    )
                )
    return samples


def augment(img, pts, r):
    pts = pts.copy()
    if r.random() < 0.5:
        img = img[:, ::-1].copy()
        pts = pts[np.arange(14) ^ 1]
        pts[:, 0] = W - 1 - pts[:, 0]
    mat = np.vstack(
        [
            cv2.getRotationMatrix2D(
                (W / 2, H / 2), r.uniform(-10, 10), r.uniform(0.9, 1.05)
            ),
            [0, 0, 1],
        ]
    )
    mat[2, :2] = r.uniform(-0.00045, 0.00045, 2)
    img = cv2.warpPerspective(img, mat, (W, H))
    pts[:, :2] = cv2.perspectiveTransform(pts[None, :, :2].copy(), mat)[0]
    if r.random() < 0.25:
        strength = r.uniform(0.25, 1.15)

        def radial(x, inverse):
            d = x - [W / 2, H / 2]
            radius = np.linalg.norm(d, axis=-1, keepdims=True) * strength / 160
            return (
                d
                * (np.tan(radius) if inverse else np.arctan(radius))
                / np.maximum(radius, 1e-8)
                + [W / 2, H / 2]
            ).astype("f")

        grid = radial(np.indices((H, W))[::-1].transpose(1, 2, 0), True)
        img = cv2.remap(img, grid, None, cv2.INTER_LINEAR)
        pts[:, :2] = radial(pts[:, :2], False)
    if r.random() < 0.25:
        x, y = r.integers([0, 0], [W - 24, H - 24])
        img[y : y + 24, x : x + 24] = r.integers(0, 256, 3)
        pts[(abs(pts[:, 0] - x - 12) <= 12) & (abs(pts[:, 1] - y - 12) <= 12), 2] = 0
    if r.random() < 0.2:
        img = cv2.blur(img, (5, 1))
    img = np.clip(img * r.uniform(0.75, 1.25) + r.uniform(-18, 18), 0, 255).astype(
        "uint8"
    )
    pts[(pts[:, 0] < 0) | (pts[:, 0] >= W) | (pts[:, 1] < 0) | (pts[:, 1] >= H), 2] = 0
    return img, pts
