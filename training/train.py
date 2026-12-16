"""Run from the repository root. No personal camera data is used."""

import copy
import hashlib
import json
import os
from pathlib import Path

import cv2
import numpy as np
import onnxruntime as ort
import torch
import torch.nn.functional as F
from data import augment, dataset
from network import IDS, SHA, Pose

OUT = Path(os.getenv("TEST_ARTIFACT_DIR", "training/artifacts"))
BATCH = 16
SEED = 20261216
OTHER = [i for i in range(133) if i not in IDS]
DEVICE = "mps"


def batch(rows, rng=None):
    data = [
        augment(img, xy, rng) if rng is not None else (img, xy) for img, xy, _ in rows
    ]
    x = np.stack([i for i, _ in data]).astype("f")
    x -= [123.675, 116.28, 103.53]
    x /= [58.395, 57.12, 57.375]
    return torch.from_numpy(x.transpose(0, 3, 1, 2).copy()).to(
        DEVICE
    ), torch.from_numpy(np.stack([y for _, y in data])).to(DEVICE)


def loss(outputs, labels, teacher):
    result = 0
    for axis, (logits, base, sigma) in enumerate(zip(outputs, teacher, [4.9, 5.66])):
        bins = torch.arange(logits.shape[-1], device=DEVICE)
        target = torch.exp(-0.5 * ((bins - 2 * labels[:, :, axis, None]) / sigma) ** 2)
        target = F.softmax(target * 10, -1)
        visible = labels[:, :, 2]
        kl = F.kl_div(
            F.log_softmax(logits[:, IDS] * 10, -1), target, reduction="none"
        ).sum(-1)
        result = result + (kl * visible).sum() / visible.sum().clamp_min(1)
        # Distillation keeps the pretrained whole-body predictions on unlabelled joints.
        result = (
            result
            + 0.3
            * F.kl_div(
                F.log_softmax(logits[:, OTHER] * 10, -1),
                F.softmax(base[:, OTHER] * 10, -1),
                reduction="none",
            )
            .sum(-1)
            .mean()
        )
    return result


@torch.no_grad()
def evaluate(m, rows):
    errors = []
    for j in range(0, len(rows), BATCH):
        x, y = batch(rows[j : j + BATCH])
        pred = torch.stack([a[:, IDS].argmax(-1) for a in m(x)], 2).float() / 2
        errors.extend(
            (pred - y[:, :, :2]).square().sum(-1).sqrt()[y[:, :, 2] > 0].cpu().tolist()
        )
    return float(np.mean(errors))


def export(model, example, name):
    path = OUT / (name + ".onnx")
    m = copy.deepcopy(model).to("cpu").eval()
    m.requires_grad_(False)
    x = example.cpu()
    with torch.no_grad():
        torch.onnx.export(
            m,
            x[:1],
            path,
            input_names=["image"],
            output_names=["x", "y"],
            opset_version=17,
            dynamo=False,
        )
        sess = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        worst = 0
        for frame in x[:4]:
            actual = sess.run(None, {"image": frame[None].numpy()})
            for a, b in zip(actual, m(frame[None])):
                np.testing.assert_allclose(a, b.numpy(), atol=2e-4, rtol=1e-3)
                worst = max(worst, float(np.abs(a - b.numpy()).max()))
    print(name, "export", path.stat().st_size, "max abs delta", worst)
    return dict(
        sha256=hashlib.sha256(path.read_bytes()).hexdigest(), maxLogitError=worst
    )


def optimizer(model, phase, rate):
    for k, v in model.w.items():
        v.requires_grad_(
            k.startswith("head_")
            or (
                phase == 1
                and k.startswith("backbone_stage4_")
                and k.endswith("conv_weight")
            )
        )
    return torch.optim.AdamW(
        [v for v in model.parameters() if v.requires_grad],
        lr=rate,
        weight_decay=0.001,
        foreach=False,
    )


def optimize_epoch(model, base, opt, train, rng):
    order = rng.permutation(len(train))
    losses = []
    for j in range(0, len(train), BATCH):
        x, y = batch([train[i] for i in order[j : j + BATCH]], rng)
        with torch.no_grad():
            ref = base(x)
        opt.zero_grad(set_to_none=True)
        error = loss(model(x), y, ref)
        error.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0, foreach=False)
        opt.step()
        losses.append(error.detach())
    return float(torch.stack(losses).mean())


def train(
    base,
    rows,
    fold,
    *,
    initial_state=None,
    phases=((4, 0.00008), (8, 0.000015)),
    evaluate_model=evaluate,
    units="Px",
):
    rng = np.random.default_rng(SEED + fold)
    # The outer test fold never participates in training or early stopping.
    val = (fold + 1) % 5
    train = [row for row in rows if row[2]["fold"] not in (val, fold)]
    valid = [row for row in rows if row[2]["fold"] == val]
    test = [row for row in rows if row[2]["fold"] == fold]
    model = copy.deepcopy(base)
    if initial_state is not None:
        model.load_state_dict(initial_state)
    initial = evaluate_model(model, valid)
    best = initial if initial_state is not None else float("inf")
    best_state = copy.deepcopy(model.state_dict())
    history = []
    print(
        "fold",
        fold,
        "train/validation/test",
        len(train),
        len(valid),
        len(test),
        "initial",
        initial,
    )
    for phase, (epochs, rate) in enumerate(phases):
        opt = optimizer(model, phase, rate)
        stale = 0
        for epoch in range(epochs):
            epoch_loss = optimize_epoch(model, base, opt, train, rng)
            score = evaluate_model(model, valid)
            curve = dict(
                phase=phase,
                epoch=epoch,
                lr=rate,
                loss=epoch_loss,
                **{"validation" + units: score},
            )
            print(fold, curve)
            history.append(curve)
            if score < best:
                best = score
                best_state = copy.deepcopy(model.state_dict())
                stale = 0
            else:
                stale += 1
                if stale >= 3:
                    break
        model.load_state_dict(best_state)
    path = OUT / f"fold{fold}.pt"
    torch.save({k: v.cpu() for k, v in best_state.items()}, path)
    return dict(
        fold=fold,
        curve=history,
        **{"initial" + units: initial, "best" + units: best},
        testBasePx=evaluate(base, test),
        testTunedPx=evaluate(model, test),
        checkpoint=hashlib.sha256(path.read_bytes()).hexdigest(),
        export=export(model, batch(test[:4])[0], f"fold{fold}"),
    )


if __name__ == "__main__":
    assert torch.backends.mps.is_available()
    torch.manual_seed(SEED)
    torch.set_num_threads(4)
    cv2.setNumThreads(1)
    OUT.mkdir(exist_ok=True, parents=True)
    m = Pose().eval().to(DEVICE)
    rows = dataset()
    (OUT / "frames.json").write_text(json.dumps([r[2] for r in rows]))
    example = batch(rows[:4])[0]
    m(example)
    assert set(m.w) == m.used
    report = dict(
        base=SHA,
        seed=SEED,
        batch=BATCH,
        torch=torch.__version__,
        device=DEVICE,
        pretrained=export(m, example, "pretrained"),
        folds=[],
    )
    for fold in range(5):
        report["folds"].append(train(m, rows, fold))
        (OUT / "training.json").write_text(json.dumps(report, indent=2))
