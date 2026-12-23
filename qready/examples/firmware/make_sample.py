"""Rebuild examples/firmware/sample: a signed scan of the fictional RC-7 update package.

The image itself is built in a temporary folder and deleted afterwards, because it holds a freshly
generated device private key; the bundle keeps only that key's header. Run from qready/:

    python3 examples/firmware/make_sample.py
"""

from __future__ import annotations

import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent))
sys.path.insert(0, str(HERE))

from build_image import build  # noqa: E402

from qready.cli import main  # noqa: E402

if __name__ == "__main__":
    out = HERE / "sample"
    shutil.rmtree(out, ignore_errors=True)
    with tempfile.TemporaryDirectory() as tmp:
        build(Path(tmp) / "rc7")
        rc = main(["scan", str(Path(tmp) / "rc7"), "--asset", "RC-7 radio controller (fictional)",
                   "--component-kind", "firmware", "--impact", "4", "--secrecy-years", "20",
                   "--exposure", "external", "--as-of", "2026-12-23",
                   "--key", str(Path(tmp) / "collector.key"), "--out", str(out)])
    sys.exit(rc)
