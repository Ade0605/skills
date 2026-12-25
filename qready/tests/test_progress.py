"""Migration progress across signed scans: matching, projection, refusals and the worked example."""

from __future__ import annotations

import importlib.util
import json
from datetime import date
from pathlib import Path

import pytest

from qready import certify, progress
from qready.cli import main

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("make_demo", ROOT / "examples" / "progress" / "make_demo.py")
demo = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(demo)


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("progress")
    assert demo.build(out) == 0
    return out


def _bundles(out):
    return [certify.Bundle(p, None) for p in sorted(out.glob("scan-*"))]


def test_worked_example(built):
    view = json.loads((built / "progress" / "progress.json").read_text())
    assert [s["urgent"] for s in view["scans"]] == [7, 4, 2, 1]
    s1, s2, s3 = view["steps"]
    assert len(s1["fixed"]) == 3 and s1["new"] == [] and s1["changed"] == 1  # the edited RSA-PSS line
    assert {r["algorithm"] for r in s1["fixed"]} == {"MD5", "prime256v1", "cryptography 41.0.0"}
    assert [r["algorithm"] for r in s2["new"]] == ["RSA-2048"] and len(s2["pq_added"]) == 2
    assert s3["items_done"] == ["RSA (application code)"]
    p = view["projection"]
    assert p["on_track"] is True and p["zero_on"] == "2027-01-16" and p["needed_per_90_days"] == 0.23
    assert (built / "progress" / "progress.pdf").read_bytes()[:4] == b"%PDF"


def test_order_of_bundles_does_not_matter(built):
    bundles = _bundles(built)
    a = progress.build(bundles, date(2027, 12, 31))
    b = progress.build(list(reversed(bundles)), date(2027, 12, 31))
    assert a == b


def test_projection_when_nothing_improves_or_the_target_is_too_close(built):
    b = _bundles(built)
    flat = progress.build([b[2], b[3]], date(2026, 12, 15))  # 2 -> 1 in 91 days; 1 left in 14 days
    assert flat["projection"]["on_track"] is False and flat["projection"]["needed_per_90_days"] == 6.43
    worse = progress.build([b[1], b[2]], None)  # 4 -> 2: improving, no target
    assert worse["projection"]["on_track"] is None and worse["projection"]["zero_on"]


def test_regression_only_never_reaches_zero(tmp_path):
    src = tmp_path / "src"
    src.mkdir()
    (src / "a.py").write_text("import hashlib\nhashlib.md5(b'x')\n")
    key = str(tmp_path / "k.key")
    for n, as_of in enumerate(("2026-01-01", "2026-04-01")):
        if n:
            (src / "b.py").write_text("from cryptography.hazmat.primitives.asymmetric import rsa\n"
                                      "rsa.generate_private_key(public_exponent=65537, key_size=2048)\n")
        assert main(["scan", str(src), "--asset", "A", "--impact", "5", "--secrecy-years", "20", "--exposure",
                     "external", "--as-of", as_of, "--key", key, "--out", str(tmp_path / as_of)]) == 0
    view = progress.build([certify.Bundle(tmp_path / d, None) for d in ("2026-01-01", "2026-04-01")],
                          date(2030, 1, 1))
    assert view["projection"]["on_track"] is False and "never reach zero" in view["projection"]["note"]


def test_post_quantum_removal_is_flagged(tmp_path, capsys):
    src = tmp_path / "src"
    src.mkdir()
    (src / "k.py").write_text("from cryptography.hazmat.primitives.asymmetric import mlkem\n"
                              "mlkem.MLKEM768PrivateKey.generate()\n")
    key = str(tmp_path / "k.key")
    assert main(["scan", str(src), "--asset", "A", "--as-of", "2026-01-01", "--key", key,
                 "--out", str(tmp_path / "s1")]) == 0
    (src / "k.py").write_text("x = 1\n")
    assert main(["scan", str(src), "--asset", "A", "--as-of", "2026-02-01", "--key", key,
                 "--out", str(tmp_path / "s2")]) == 0
    assert main(["progress", "--bundle", str(tmp_path / "s1"), "--bundle", str(tmp_path / "s2"),
                 "--out", str(tmp_path / "p")]) == 0
    assert "1 POST-QUANTUM REMOVED" in capsys.readouterr().out


def test_refusals(built, tmp_path, capsys):
    b = _bundles(built)
    with pytest.raises(ValueError, match="at least two"):
        progress.build(b[:1])
    with pytest.raises(ValueError, match="same as-of date"):
        progress.build([b[0], b[0]])
    with pytest.raises(ValueError, match="after the first scan"):
        progress.build(b, date(2026, 1, 1))
    src = tmp_path / "other"
    src.mkdir()
    (src / "x.py").write_text("x = 1\n")
    assert main(["scan", str(src), "--asset", "Other", "--as-of", "2026-05-01", "--key", str(tmp_path / "k.key"),
                 "--out", str(tmp_path / "o")]) == 0
    with pytest.raises(ValueError, match="different assets"):
        progress.build([b[0], certify.Bundle(tmp_path / "o", None)])
    # a tampered bundle is refused before anything is counted
    findings = built / "scan-2026-06-01" / "findings.jsonl"
    saved = findings.read_text()
    findings.write_text(saved.replace("Critical", "Low"))
    try:
        assert main(["progress", "--bundle", str(built / "scan-2026-03-01"), "--bundle", str(built / "scan-2026-06-01"),
                     "--out", str(tmp_path / "p")]) != 0
        assert "does not verify" in capsys.readouterr().err
    finally:
        findings.write_text(saved)
