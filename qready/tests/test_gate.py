"""CI gate: regressions, exceptions, ceilings, SARIF, refusals."""

from __future__ import annotations

import importlib.util
import json
from datetime import date
from pathlib import Path

import pytest

from qready import certify, gate
from qready.cli import main

ROOT = Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location("ci_demo", ROOT / "examples" / "ci" / "make_demo.py")
demo = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(demo)
POLICY = ROOT / "examples" / "ci" / "policy.json"


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("ci")
    assert demo.build(out) == [1, 0, 1]
    return out


def B(out, d):
    return certify.Bundle(out / f"scan-{d}", None)


def test_new_critical_fails_and_an_approved_exception_lets_it_pass(built):
    fail = json.loads((built / "gate-no-policy" / "gate.json").read_text())
    assert not fail["passed"] and [v["rule_id"] for v in fail["violations"]] == ["qr.py.rsa-keygen"]
    ok = json.loads((built / "gate-with-policy" / "gate.json").read_text())
    assert ok["passed"] and ok["allowed"][0]["exception"]["approved_by"].startswith("J. Mensah")


def test_an_expired_exception_no_longer_applies(built):
    policy = gate.load_policy(POLICY)
    r = gate.evaluate(B(built, "2026-09-01"), B(built, "2026-06-01"), policy, date(2027, 7, 1))
    assert not r["passed"] and r["expired_exceptions"][0]["expires"] == "2027-06-30"


def test_fixes_and_edited_lines_pass(built):
    # June against March: MD5, TLS and the library fixed; the RSA-PSS line edited, which is not new
    r = gate.evaluate(B(built, "2026-06-01"), B(built, "2026-03-01"), gate.load_policy(None), date(2026, 6, 2))
    assert r["passed"] and r["new"] == [] and r["edited"] == 1 and r["pq_added"] == 1


def test_ceiling_and_post_quantum_removal(built, tmp_path):
    p = tmp_path / "p.json"
    p.write_text(json.dumps({"max_open": {"Critical": 1}}))
    r = gate.evaluate(B(built, "2026-06-01"), B(built, "2026-03-01"), gate.load_policy(p), date(2026, 6, 2))
    assert not r["passed"] and r["ceilings"] == [{"band": "Critical", "open": 4, "max": 1}]
    # going backwards from December to September removes ML-DSA
    r = gate.evaluate(B(built, "2026-09-01"), B(built, "2026-12-01"), gate.load_policy(None), date(2026, 12, 2))
    assert any(v["why"] == "post-quantum use removed" and v["algorithm"] == "ML-DSA-65" for v in r["violations"])


def test_findings_in_tests_are_ignored_by_default(tmp_path):
    src = tmp_path / "src"
    (src / "tests").mkdir(parents=True)
    (src / "app.py").write_text("x = 1\n")
    key = str(tmp_path / "k.key")
    assert main(["scan", str(src), "--asset", "A", "--as-of", "2026-01-01", "--key", key, "--out", str(tmp_path / "a")]) == 0
    (src / "tests" / "test_x.py").write_text("import hashlib\nhashlib.md5(b'x')\n")
    assert main(["scan", str(src), "--asset", "A", "--as-of", "2026-01-02", "--key", key, "--out", str(tmp_path / "b")]) == 0
    a, b = certify.Bundle(tmp_path / "a", None), certify.Bundle(tmp_path / "b", None)
    assert any(f.in_tests for f in b.live)
    assert gate.evaluate(b, a, gate.load_policy(None), date(2026, 1, 3))["passed"]
    strict = tmp_path / "strict.json"
    strict.write_text(json.dumps({"ignore_tests": False}))
    assert not gate.evaluate(b, a, gate.load_policy(strict), date(2026, 1, 3))["passed"]


def test_sarif_marks_only_violations_as_errors(built):
    s = json.loads((built / "gate-no-policy" / "gate.sarif").read_text())
    assert s["version"] == "2.1.0"
    results = s["runs"][0]["results"]
    errors = [r for r in results if r["level"] == "error"]
    assert [r["ruleId"] for r in errors] == ["qr.py.rsa-keygen"]
    assert errors[0]["locations"][0]["physicalLocation"] == {"artifactLocation": {"uri": "src/partner_export.py"},
                                                            "region": {"startLine": 5}}
    assert all(r["partialFingerprints"]["qreadyFindingId/v1"] for r in results)
    rules = s["runs"][0]["tool"]["driver"]["rules"]
    assert all(r["ruleId"] == rules[r["ruleIndex"]]["id"] for r in results)
    allowed = json.loads((built / "gate-with-policy" / "gate.sarif").read_text())["runs"][0]["results"]
    suppressed = [r for r in allowed if r.get("suppressions")]
    assert len(suppressed) == 1 and suppressed[0]["level"] == "note"


def test_bad_policies_and_mismatched_assets_are_refused(built, tmp_path):
    for bad, msg in (({"fail_on_new": ["Severe"]}, "not a band"), ({"colour": 1}, "unknown keys"),
                     ({"allow": [{"rule_id": "x", "reason": "r", "approved_by": "a"}]}, "needs expires"),
                     ({"allow": [{"reason": "r", "approved_by": "a", "expires": "2027-01-01"}]}, "id or a rule_id"),
                     ({"max_open": {"High": -1}}, "whole number")):
        p = tmp_path / "bad.json"
        p.write_text(json.dumps(bad))
        with pytest.raises(ValueError, match=msg):
            gate.load_policy(p)
    src = tmp_path / "o"
    src.mkdir()
    (src / "x.py").write_text("x = 1\n")
    assert main(["scan", str(src), "--asset", "Other", "--key", str(tmp_path / "k.key"), "--out", str(tmp_path / "s")]) == 0
    with pytest.raises(ValueError, match="baseline is for"):
        gate.evaluate(certify.Bundle(tmp_path / "s", None), B(built, "2026-03-01"), gate.load_policy(None), date.today())


def test_workflow_example_is_valid_yaml():
    yaml = pytest.importorskip("yaml")
    wf = yaml.safe_load((ROOT / "examples" / "ci" / "qready-gate.yml").read_text())
    steps = wf["jobs"]["gate"]["steps"]
    assert any("qr gate" in s.get("run", "") for s in steps)
    assert any(s.get("uses", "").startswith("github/codeql-action/upload-sarif") for s in steps)
