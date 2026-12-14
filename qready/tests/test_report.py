from collections import Counter
from datetime import date

from qready.models import AssetProfile, Finding
from qready.report import _evidence_line, _qday_reading, _score_text, _verdict, build


def _finding(**kw) -> Finding:
    base = dict(rule_id="qr.py.rsa", module="code", algorithm="RSA", primitive="pke", quantum_status="broken",
                params="2048", path="a.py", line=2, confidence="high", fix_hint="Move to ML-KEM.",
                file_sha384="0" * 96, scores={"early": 4.5, "central": 4.0, "late": 3.0})
    base.update(kw)
    return Finding(**base)


def test_verdict_by_band():
    f = [_finding()]
    assert "Not quantum-ready" in _verdict(f, Counter(Critical=2, High=1), 1)
    assert "1 algorithm to replace" in _verdict(f, Counter(Critical=2), 1)
    assert "Not yet quantum-ready" in _verdict(f, Counter(High=3), 1)
    assert "Low quantum risk" in _verdict(f, Counter(Low=1), 0)
    assert "No cryptography found" in _verdict([], Counter(), 0)


def test_qday_reading_scenarios():
    as_of = date(2026, 1, 1)
    long_lived = AssetProfile(name="x", secrecy_years=25)
    assert "past even the late" in _qday_reading(long_lived, as_of)
    short = AssetProfile(name="x", secrecy_years=0, component_kind="application")
    assert "there is time" in _qday_reading(short, as_of) or "past the early" in _qday_reading(short, as_of)


def test_evidence_line_picks_the_matching_line_and_truncates():
    f = _finding(snippet="import x\nkey = rsa.generate_private_key(65537, 2048)\nprint(key)")
    assert _evidence_line(f) == "key = rsa.generate_private_key(65537, 2048)"
    long = _finding(module="endpoint", snippet="A" * 200)
    out = _evidence_line(long)
    assert len(out) == 90 and out.endswith("...")
    assert _evidence_line(_finding(snippet=None)) == ""


def test_score_text_shows_range_only_when_it_differs():
    assert _score_text({"early": 2.0, "central": 2.0, "late": 2.0}) == "2.00"
    assert _score_text({"early": 4.5, "central": 4.0, "late": 3.0}) == "4.00\n(4.50–3.00)"


def test_build_renders_empty_and_full(tmp_path):
    asset = AssetProfile(name="demo")
    meta = {"target": "t", "commit": None, "key_id": "k1"}
    for name, findings in (("empty.pdf", []), ("full.pdf", [_finding(), _finding(path="b.py")])):
        build(tmp_path / name, findings, asset, date(2026, 12, 1), meta)
        assert (tmp_path / name).read_bytes().startswith(b"%PDF")
