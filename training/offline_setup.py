"""Stage public first-pass predictions and matching checkpoints, or verified exports."""

import argparse
import hashlib
import json
import shutil
from pathlib import Path

root = Path("training")
artifacts = root / "artifacts"
inputs = root / "offline-input"
models = root / "offline-models"


def stage(src, dest, sha):
    assert hashlib.sha256(src.read_bytes()).hexdigest() == sha
    shutil.copyfile(src, dest)


parser = argparse.ArgumentParser()
parser.add_argument("step", choices=["inputs", "exports"])
if parser.parse_args().step == "inputs":
    inputs.mkdir(exist_ok=True)
    for name in ["training.json", "frames.json"]:
        shutil.copyfile(artifacts / name, inputs / name)
    shutil.copyfile(".validation/stills/mediapipe.json", inputs / "mediapipe.json")
    for row in json.loads((inputs / "training.json").read_text())["folds"]:
        name = f"fold{row['fold']}.pt"
        stage(artifacts / name, inputs / name, row["checkpoint"])
else:
    exports = json.loads((models / "offline.json").read_text())
    assert [x["fold"] for x in exports] == list(range(5))
    for i, row in enumerate(exports):
        stage(
            models / f"fold{i}.onnx",
            root / "fixtures" / "models" / f"offline{i}.onnx",
            row["export"]["sha256"],
        )
