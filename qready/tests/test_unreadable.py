"""A file or folder the scanning user may not read is left out of the scan and listed with a reason, rather
than failing the scan (seen 2026-12-30: one file with mode 0600, owned by another user, ended the web
server's scan with a PermissionError)."""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest

from qready import scanners
from qready.cli import main

FIX = Path(__file__).parent / "fixtures"


def _estate(tmp_path: Path) -> Path:
    root = tmp_path / "estate"
    (root / "keys").mkdir(parents=True)
    (root / "locked").mkdir()
    (root / "app.py").write_text("from cryptography.hazmat.primitives.asymmetric import rsa\n"
                                 "key = rsa.generate_private_key(public_exponent=65537, key_size=2048)\n")
    shutil.copy(FIX / "sigstore" / "cosign.pub", root / "keys" / "cosign.pub")
    (root / "keys" / "secret.pem").write_text("not for this user\n")
    (root / "locked" / "inside.py").write_text("import hashlib\nhashlib.md5(b'x')\n")
    return root


def test_left_out_and_listed(tmp_path, monkeypatch):
    root = _estate(tmp_path)
    denied = {root / "keys" / "secret.pem"}
    real_iterdir = Path.iterdir

    def iterdir(self):
        if self == root / "locked":
            raise PermissionError(13, "Permission denied", str(self))
        return real_iterdir(self)

    monkeypatch.setattr(scanners, "_readable", lambda p: p not in denied)
    monkeypatch.setattr(Path, "iterdir", iterdir)
    assert [p.name for p in scanners.iter_files(root)] == ["app.py", "cosign.pub"]
    assert scanners.skipped_folders(root) == [
        {"path": "keys/secret.pem", "reason": scanners.UNREADABLE_FILE},
        {"path": "locked", "reason": scanners.UNREADABLE_FOLDER}]
    assert list(scanners.iter_files(root / "keys" / "secret.pem")) == []
    assert scanners.skipped_folders(root / "keys" / "secret.pem") == [
        {"path": "secret.pem", "reason": scanners.UNREADABLE_FILE}]


@pytest.mark.skipif(os.name != "posix" or os.geteuid() == 0, reason="root may read any file")
def test_real_permissions(tmp_path):
    root = _estate(tmp_path)
    (root / "keys" / "secret.pem").chmod(0)
    (root / "locked").chmod(0)
    try:
        out = tmp_path / "out"
        assert main(["scan", str(root), "--asset", "Albion estate", "--out", str(out)]) == 0
        import json
        rows = [json.loads(line) for line in (out / "findings.jsonl").read_text().splitlines()]
        assert {r["path"] for r in rows} >= {"app.py", "keys/cosign.pub"}
        assert not any(r["path"].startswith(("locked/", "keys/secret")) for r in rows)
    finally:
        (root / "locked").chmod(0o755)
        (root / "keys" / "secret.pem").chmod(0o644)


def test_scan_completes_and_reports_them(tmp_path, monkeypatch):
    root = _estate(tmp_path)
    denied = {root / "keys" / "secret.pem"}
    monkeypatch.setattr(scanners, "_readable", lambda p: p not in denied)
    out = tmp_path / "out"
    assert main(["scan", str(root), "--asset", "Albion estate", "--out", str(out)]) == 0
    import json
    rows = [json.loads(line) for line in (out / "findings.jsonl").read_text().splitlines()]
    assert {"app.py", "keys/cosign.pub"} <= {r["path"] for r in rows}
    assert not any(r["path"] == "keys/secret.pem" for r in rows)
    text = " ".join(p.read_text(errors="replace") for p in out.iterdir() if p.suffix in (".json", ".jsonl"))
    assert "keys/secret.pem" in text and scanners.UNREADABLE_FILE in text  # listed in the scan's record
