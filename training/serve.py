"""Local-only Playwright server. Expose only public fixtures and ONNX files."""

import os
import re
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


class Assets(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        if os.getenv("POSE_BENCH") == "1" and re.fullmatch(
            r"/(default/frame_\d{6}\.PNG|models/(pretrained|fold[0-4]|offline[0-4])\.onnx)", path
        ):
            return str(Path("training/fixtures") / path[1:])
        return super().translate_path(path)


def handler(*args, **kw):
    return Assets(*args, directory="dist", **kw)


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[-1])), handler).serve_forever()
