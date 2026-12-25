"""CI gate demo on the Harbour Gateway (fictional) scans from examples/progress.

Runs `qr gate` three ways:
  1. the September change against the June baseline: fails, a new RSA-2048 key generation;
  2. the same with examples/ci/policy.json: passes, the RSA use has an approved exception;
  3. the March scan with no baseline: fails, every open Critical and High finding counts.
Run from qready/:

    python3 examples/ci/make_demo.py OUT_DIR
"""

from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent.parent))
sys.path.insert(0, str(HERE.parent / "progress"))

import make_demo as progress_demo  # noqa: E402

from qready.cli import main  # noqa: E402


def build(out: Path) -> list[int]:
    out = Path(out)
    progress_demo.build(out)
    june, sept, march = out / "scan-2026-06-01", out / "scan-2026-09-01", out / "scan-2026-03-01"
    when = ["--as-of", "2026-09-02"]
    return [
        main(["gate", str(sept), "--baseline", str(june), *when, "--out", str(out / "gate-no-policy")]),
        main(["gate", str(sept), "--baseline", str(june), "--policy", str(HERE / "policy.json"), *when,
              "--out", str(out / "gate-with-policy")]),
        main(["gate", str(march), "--as-of", "2026-03-02", "--out", str(out / "gate-no-baseline")]),
    ]


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    print("exit codes:", build(Path(sys.argv[1])))
