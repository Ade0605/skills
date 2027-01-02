"""A file or folder the scanning user may not read is left out of the scan and listed with a reason, rather
than failing the scan (seen 2026-12-30: one file with mode 0600, owned by another user, ended the web
server's scan with a PermissionError)."""

from __future__ import annotations

import json
import os
import shutil
from pathlib import Path

import pytest

from qready import scanners, server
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
def test_real_permissions(tmp_path, capsys):
    root = _estate(tmp_path)
    (root / "app.pem").write_text("-----BEGIN CERTIFICATE-----\nnot a certificate\n")  # read by the pki scanner
    for name in ("app.pem", "app.py"):
        shutil.copy(root / name, root / "keys" / f"locked-{name}")
        (root / "keys" / f"locked-{name}").chmod(0)
    (root / "keys" / "secret.pem").chmod(0)
    (root / "locked").chmod(0)
    try:
        out = tmp_path / "out"
        assert main(["scan", str(root), "--asset", "Albion estate", "--out", str(out)]) == 0
        rows = [json.loads(line) for line in (out / "findings.jsonl").read_text().splitlines()]
        assert {r["path"] for r in rows} >= {"app.py", "keys/cosign.pub"}
        assert not any(r["path"].startswith(("locked/", "keys/secret", "keys/locked-")) for r in rows)
        assert "1 folder(s) left out, 3 file(s) could not be read" in capsys.readouterr().out
        skipped = json.loads((out / "manifest.json").read_text())["options"]["skipped"]
        assert scanners.unread_files(skipped) == 3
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


def test_read_that_fails_after_the_walk(tmp_path, monkeypatch, capsys):
    """The walker's access check passes, then the read fails (the file changed, an I/O error, or the check was
    wrong, as it is for root and some ACLs and network file systems): every scanner leaves the file out and the
    scan lists it, rather than the PermissionError ending the scan."""
    root = _estate(tmp_path)
    for name in ("code.py", "cert.pem", "nginx.conf", "requirements.txt", "firmware.bin"):
        (root / name).write_bytes(b"\x7fELF\x00\x00" * 50 if name.endswith(".bin") else b"x = 1\n")
    denied = {root / n for n in ("code.py", "cert.pem", "nginx.conf", "requirements.txt", "firmware.bin")}
    failing = {root / "keys" / "secret.pem"}
    real_read_bytes, real_read_text, real_open = Path.read_bytes, Path.read_text, Path.open

    def refuse(self):
        if self in denied:
            raise PermissionError(13, "Permission denied", str(self))
        if self in failing:
            raise OSError(5, "Input/output error", str(self))

    monkeypatch.setattr(Path, "read_bytes", lambda self: refuse(self) or real_read_bytes(self))
    monkeypatch.setattr(Path, "read_text", lambda self, *a, **k: refuse(self) or real_read_text(self, *a, **k))
    monkeypatch.setattr(Path, "open", lambda self, *a, **k: refuse(self) or real_open(self, *a, **k))
    out = tmp_path / "out"
    assert main(["scan", str(root), "--asset", "Albion estate", "--out", str(out)]) == 0
    rows = [json.loads(line) for line in (out / "findings.jsonl").read_text().splitlines()]
    assert {"app.py", "keys/cosign.pub"} <= {r["path"] for r in rows}
    assert "6 file(s) could not be read" in capsys.readouterr().out
    skipped = json.loads((out / "manifest.json").read_text())["options"]["skipped"]
    assert {"path": "code.py", "reason": scanners.UNREADABLE_FILE} in skipped
    assert {"path": "keys/secret.pem", "reason": "could not be read: Input/output error"} in skipped
    assert sorted(s["path"] for s in skipped) == sorted(
        ["code.py", "cert.pem", "nginx.conf", "requirements.txt", "firmware.bin", "keys/secret.pem"])
    assert scanners.unread_files(skipped) == 6


def test_web_scan_answers_and_counts_them(tmp_path, monkeypatch):
    """POST /api/scans answers with the scan, and its summary counts the files it could not read."""
    import http.client
    import threading

    root = tmp_path / "estate"
    _estate(root.parent / "build")
    shutil.copytree(root.parent / "build" / "estate", root / "app")
    denied = root / "app" / "keys" / "secret.pem"
    real_read_bytes = Path.read_bytes

    def read_bytes(self):
        if self == denied:
            raise PermissionError(13, "Permission denied", str(self))
        return real_read_bytes(self)

    monkeypatch.setattr(Path, "read_bytes", read_bytes)
    s = server.make_server(tmp_path / "ws", root, 0)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    try:
        port = s.server_address[1]
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
        c.request("POST", "/api/scans", body=json.dumps({"path": "app", "asset": "Albion estate"}),
                  headers={"Host": f"127.0.0.1:{port}", "Content-Type": "application/json"})
        r = c.getresponse()
        made = json.loads(r.read())
        assert r.status == 201, made
        assert made["findings"] > 0 and made["unread_files"] == 1
        assert {"path": "keys/secret.pem", "reason": scanners.UNREADABLE_FILE} in made["skipped"]
    finally:
        s.shutdown()
        s.server_close()
