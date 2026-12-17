"""Local-only Playwright server. Expose only public fixtures and ONNX files."""

import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Assets(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        variant = os.getenv("POSE_PRECISION")
        if os.getenv("POSE_BENCH") == "1" and path == "/models/cycling-11bit-v1.onnx":
            if variant == "fp32":
                return "training/offline-final/offline.onnx"
            if variant in ("int8", "fp16", "mixed", "packed11"):
                return str(Path(".validation/quantization") / variant / "offline.onnx")
        if (
            os.getenv("POSE_BENCH") == "1"
            and variant in ("int8", "fp16", "mixed", "packed11")
            and re.fullmatch(r"/models/offline[0-4]\.onnx", path)
        ):
            return str(Path(".validation/quantization") / variant / Path(path).name)
        if os.getenv("POSE_BENCH") == "1" and re.fullmatch(
            r"/(default/frame_\d{6}\.PNG|models/(pretrained|fold[0-4]|offline[0-4])\.onnx)",
            path,
        ):
            return str(Path("training/fixtures") / path[1:])
        return super().translate_path(path)


def handler(*args, **kw):
    return Assets(*args, directory="dist", **kw)


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[-1])), handler).serve_forever()
