"""RTMPose-M WholeBody, fixed-shape PyTorch graph for the OpenMMLab checkpoint."""

import hashlib
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

BASE = Path("training/data/base.pth")
SHA = "3da02694cd6479d3b333ff42ebd0723f96bfa06adac1db1e2e815ed2e9e1b02d"
# COCO WholeBody big toe is the nearest available foot-index proxy.
IDS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 20]


class Pose(nn.Module):
    def __init__(self):
        super().__init__()
        assert hashlib.sha256(BASE.read_bytes()).hexdigest() == SHA
        with torch.serialization.safe_globals(
            [
                np.core.multiarray._reconstruct,
                np.ndarray,
                np.dtype,
                np.dtypes.Float32DType,
                np.dtypes.Float64DType,
                np.dtypes.Int64DType,
                np.dtypes.Int32DType,
                np.dtypes.UInt8DType,
                np.dtypes.BoolDType,
            ]
        ):
            state = torch.load(BASE, map_location="cpu", weights_only=True)[
                "state_dict"
            ]
        self.w = nn.ParameterDict(
            {
                k.replace(".", "_"): nn.Parameter(v, False)
                for k, v in state.items()
                if v.is_floating_point()
            }
        )
        self.used = set()

    def weight(self, k):
        name = k.replace(".", "_")
        self.used.add(name)
        return self.w[name]

    def conv(self, x, name, stride=1):
        k = "backbone." + name
        w = self.weight(k + ".conv.weight")
        groups = int(w.shape[0]) if "depthwise" in k else 1
        x = F.conv2d(x, w, stride=stride, padding=int(w.shape[-1]) // 2, groups=groups)
        args = [
            self.weight(k + ".bn." + p)
            for p in ("running_mean", "running_var", "weight", "bias")
        ]
        return F.silu(F.batch_norm(x, *args, training=False, eps=1e-5))

    def forward(self, x):
        for i in range(3):
            x = self.conv(x, "stem." + str(i), 2 if i == 0 else 1)
        for i, count in enumerate((2, 4, 4, 2), 1):
            k = "stage" + str(i) + "."
            x = self.conv(x, k + "0", 2)
            if i == 4:
                x = self.conv(x, k + "1.conv1")
                x = self.conv(
                    torch.cat(
                        [x] + [F.max_pool2d(x, j, 1, j // 2) for j in (5, 9, 13)], 1
                    ),
                    k + "1.conv2",
                )
            k += "2." if i == 4 else "1."
            a = self.conv(x, k + "main_conv")
            b = self.conv(x, k + "short_conv")
            for j in range(count):
                z = k + "blocks." + str(j) + "."
                v = self.conv(a, z + "conv1")
                v = self.conv(v, z + "conv2.depthwise_conv")
                v = self.conv(v, z + "conv2.pointwise_conv")
                a = v if i == 4 else a + v
            x = torch.cat([a, b], 1)
            prefix = "backbone." + k + "attention.fc."
            gate = F.conv2d(
                x.mean((2, 3), keepdim=True),
                self.weight(prefix + "weight"),
                self.weight(prefix + "bias"),
            )
            x = self.conv(x * F.hardsigmoid(gate), k + "final_conv")

        def h(key):
            return self.weight("head." + key)

        def norm(x, key, d):
            return (
                x
                / (x.square().sum(-1, keepdim=True) / d).sqrt().clamp_min(1e-5)
                * h(key)
            )

        x = F.conv2d(
            x, h("final_layer.weight"), h("final_layer.bias"), padding=3
        ).flatten(2)
        x = F.linear(norm(x, "mlp.0.g", 48), h("mlp.1.weight"))
        uv = F.silu(F.linear(norm(x, "gau.ln.g", 256), h("gau.uv.weight")))
        u, v, base = uv.split([512, 512, 128], -1)
        q, k = (base.unsqueeze(2) * h("gau.gamma") + h("gau.beta")).unbind(2)
        att = F.relu((q @ k.transpose(1, 2)) / (128**0.5)).square()
        x = x * h("gau.res_scale.scale") + F.linear(u * (att @ v), h("gau.o.weight"))
        return F.linear(x, h("cls_x.weight")), F.linear(x, h("cls_y.weight"))
