"""Post-training weight compression. Leave the production graphs untouched."""

import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

root = Path(".validation/quantization")


def convert(source, dest, variant):
    model = onnx.load(source)
    graph = model.graph
    weights = {
        node.input[1]: node.op_type
        for node in graph.node
        if node.op_type in ("Conv", "MatMul")
    }
    unpack, tensors = [], []

    def tensor(name, array):
        tensors.append(numpy_helper.from_array(array, name))
        return name

    if variant == "packed11":
        # A shared lookup reconstructs eight low bits from one byte.
        table = np.unpackbits(np.arange(256, dtype=np.uint8)[:, None], axis=1)
        for bit in range(3):
            tensor(f"bits_{bit}", (table * (1 << bit)).astype(np.float32))
        tensor("eight", np.array(8, dtype=np.float32))
        tensor("block", np.array([-1, 64], dtype=np.int64))

    for t in graph.initializer:
        name = t.name
        op = weights.get(name)
        if op is None:
            tensors.append(t)
            continue
        x = numpy_helper.to_array(t)
        if variant == "packed11" and x.size % 64 == 0 and x.size >= 4096:
            # Signed high byte plus three packed bit planes. Use ordinary
            # constant ONNX operations so the browser needs no custom kernel.
            def op(kind, inputs, suffix, name=name, **attrs):
                out = name + suffix
                unpack.append(helper.make_node(kind, inputs, [out], **attrs))
                return out

            blocks = x.reshape(-1, 64)
            scale = np.maximum(
                np.max(np.abs(blocks), axis=1, keepdims=True) / 1023, 1e-12
            )
            q = np.rint(blocks / scale).clip(-1023, 1023).astype(np.int16)
            high = tensor(name + "_high", (q >> 3).astype(np.int8))
            values = op("Cast", [high], "_float", to=TensorProto.FLOAT)
            values = op("Mul", [values, "eight"], "_base")
            for bit in range(3):
                tag = f"_b{bit}"
                packed = np.packbits((q >> bit) & 1)
                indices = op(
                    "Cast",
                    [tensor(name + tag, packed)],
                    tag + "_index",
                    to=TensorProto.INT32,
                )
                low = op("Gather", [f"bits_{bit}", indices], tag + "_low", axis=0)
                low = op("Reshape", [low, "block"], tag + "_rows")
                values = op("Add", [values, low], tag + "_sum")
            values = op("Mul", [values, tensor(name + "_scale", scale)], "_decoded")
            op(
                "Reshape",
                [values, tensor(name + "_shape", np.array(x.shape, dtype=np.int64))],
                "",
            )
            continue
        if variant in ("fp16", "packed11") or (
            variant == "mixed"
            and (name == "w.head_final_layer_weight" or op == "MatMul")
        ):
            packed = tensor(name + "_half", x.astype(np.float16))
            unpack.append(
                helper.make_node("Cast", [packed], [name], to=TensorProto.FLOAT)
            )
            continue
        # Scale each output separately or use smaller contiguous groups
        # to limit the influence of outliers on small weights.
        axis = 0 if op == "Conv" else 1
        block = variant == "mixed" and x.size % 32 == 0
        a = x.reshape(-1, 32) if block else x
        if block:
            axis = 0
        dims = tuple(i for i in range(a.ndim) if i != axis)
        scales = np.maximum(np.max(np.abs(a), axis=dims, keepdims=True) / 127, 1e-12)
        codes = np.rint(a / scales).clip(-127, 127).astype(np.int8)
        args = [
            tensor(name + "_codes", codes),
            tensor(name + "_scale", scales.flatten()),
            tensor(name + "_zero", np.zeros(scales.size, dtype=np.int8)),
        ]
        target = name + "_flat" if block else name
        unpack.append(helper.make_node("DequantizeLinear", args, [target], axis=axis))
        if block:
            shape = tensor(name + "_shape", np.array(x.shape, dtype=np.int64))
            unpack.append(helper.make_node("Reshape", [target, shape], [name]))
    del graph.initializer[:]
    graph.initializer.extend(tensors)
    nodes = list(graph.node)
    del graph.node[:]
    graph.node.extend(unpack + nodes)
    onnx.checker.check_model(model)
    dest.parent.mkdir(parents=True, exist_ok=True)
    onnx.save(model, dest)
    print(dest, dest.stat().st_size, flush=True)


if __name__ == "__main__":
    for variant in ("packed11", "int8", "mixed", "fp16"):
        convert(
            Path("training/offline-final/offline.onnx"),
            root / variant / "offline.onnx",
            variant,
        )
        if "--final-only" not in sys.argv:
            for i in range(5):
                convert(
                    Path(f"training/offline-models/fold{i}.onnx"),
                    root / variant / f"offline{i}.onnx",
                    variant,
                )
