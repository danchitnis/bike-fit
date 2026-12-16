"""Stage only the images and exports needed by the loopback test server."""

import hashlib
import json
import shutil
from pathlib import Path
from zipfile import ZipFile

out = Path("training/fixtures")
source = Path("training/artifacts")
(out / "models").mkdir(parents=True, exist_ok=True)
(out / "default").mkdir(exist_ok=True)
report = json.loads((source / "training.json").read_text())
assert len(report["folds"]) == 5
for name, meta in [("pretrained", report["pretrained"])] + [
    (f"fold{f['fold']}", f["export"]) for f in report["folds"]
]:
    file = source / (name + ".onnx")
    assert hashlib.sha256(file.read_bytes()).hexdigest() == meta["sha256"]
    shutil.copyfile(file, out / "models" / file.name)
shutil.copyfile(source / "frames.json", out / "frames.json")
with ZipFile("training/data/images.zip") as z:
    for i in range(480):
        z.extract(f"default/frame_{i:06}.PNG", out)
