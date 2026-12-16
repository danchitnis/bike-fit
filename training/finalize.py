"""Refit after evaluation using median validation epoch counts. No test scores."""

import copy
import hashlib
import json
from pathlib import Path

import cv2
import numpy as np
import torch
import train
from data import dataset
from network import Pose
from refine import inputs

if __name__ == "__main__":
    assert torch.backends.mps.is_available()
    if train.OUT == Path("training/artifacts"):
        train.OUT = Path("training/offline-final")
    train.OUT.mkdir(exist_ok=True, parents=True)
    cv2.setNumThreads(1)
    torch.set_num_threads(4)
    torch.manual_seed(train.SEED)
    teacher = Pose().eval().to(train.DEVICE)
    model = copy.deepcopy(teacher)
    history = []
    for mode, loader, rate in [("full", dataset, 8e-5), ("refine", inputs, 5e-5)]:
        rows = loader()
        rng = np.random.default_rng(train.SEED)
        for phase, (epochs, lr) in enumerate([(4, rate), (8, 1.5e-5)]):
            opt = train.optimizer(model, phase, lr)
            for i in range(epochs):
                loss = train.optimize_epoch(model, teacher, opt, rows, rng)
                assert np.isfinite(loss)
                history.append(dict(mode=mode, phase=phase, epoch=i, loss=loss, lr=lr))
                print(history[-1])
    path = train.OUT / "offline.pt"
    torch.save({k: v.cpu() for k, v in model.state_dict().items()}, path)
    export = train.export(model, train.batch(rows[::120])[0], "offline")
    (train.OUT / "final.json").write_text(
        json.dumps(
            dict(
                samples=len(rows),
                history=history,
                export=export,
                checkpoint=hashlib.sha256(path.read_bytes()).hexdigest(),
            ),
            indent=2,
        )
    )
