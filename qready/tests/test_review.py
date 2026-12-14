import csv
import io
import json
from datetime import date
from pathlib import Path

import pytest

from qready import review, risk
from qready.cli import main
from qready.models import AssetProfile
from qready.scanners import code

FIXTURES = Path(__file__).parent / "fixtures"
AS_OF = date(2026, 12, 13)


def _write(path: Path, text: str) -> Path:
    path.write_text(text)
    return path


def test_ids_survive_lines_moving_and_tell_repeats_apart(tmp_path):
    src = "import hashlib\n\ndef a(d):\n    return hashlib.md5(d)\n\ndef b(d):\n    return hashlib.md5(d)\n"
    _write(tmp_path / "m.py", src)
    before = code.scan(tmp_path)
    review.assign_ids(before, tmp_path)
    _write(tmp_path / "m.py", "# new header\n\n" + src)
    after = code.scan(tmp_path)
    review.assign_ids(after, tmp_path)
    assert len({f.id for f in before}) == 2
    assert [f.id for f in sorted(before, key=lambda f: f.line)] == [f.id for f in sorted(after, key=lambda f: f.line)]


def _sheet(rows):
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=review.COLUMNS)
    w.writeheader()
    for r in rows:
        w.writerow({c: r.get(c, "") for c in review.COLUMNS})
    return out.getvalue()


def test_read_sheet_keeps_only_rows_with_a_decision_or_exposure():
    text = "﻿" + _sheet([{"id": "a", "decision": "Confirm", "reviewer": "R"}, {"id": "b"},
                              {"id": "c", "exposure": "offline"}])
    got = review.read_sheet(text)
    assert set(got) == {"a", "c"} and got["a"]["decision"] == "confirm" and got["c"]["exposure"] == "offline"


@pytest.mark.parametrize("rows, message", [
    ([{"id": "a", "decision": "maybe"}], "row 2: decision"),
    ([{"id": "a", "exposure": "cloud"}], "row 2: exposure"),
    ([{"id": "a", "decision": "confirm"}, {"id": "a", "decision": "confirm"}], "row 3: finding a appears twice"),
])
def test_read_sheet_rejects_bad_rows(rows, message):
    with pytest.raises(ValueError, match=message):
        review.read_sheet(_sheet(rows))


def test_read_sheet_needs_id_and_decision_columns():
    with pytest.raises(ValueError, match="missing columns"):
        review.read_sheet("id,note\na,x\n")


def test_decisions_change_scores():
    findings = code.scan(FIXTURES / "code")
    review.assign_ids(findings, FIXTURES / "code")
    asset = AssetProfile(name="x", impact=4, secrecy_years=15, exposure="external", component_kind="library")
    risk.score_all(findings, asset, AS_OF)
    broken = [f for f in findings if f.quantum_status == "broken" and f.confidence == "high"]
    fp, moved, low = broken[0], broken[1], broken[2]
    low.confidence = "low"
    before = {f.id: f.scores["central"] for f in findings}
    counts = review.apply(findings, {
        fp.id: {"decision": "false-positive", "reviewer": "R", "note": "dead code"},
        moved.id: {"decision": None, "exposure": "offline"},
        low.id: {"decision": "confirm"},
        "nope": {"decision": "confirm"},
    })
    risk.score_all(findings, asset, AS_OF)
    assert counts["unmatched"] == 1 and counts["reviewed"] == 2 and counts["exposure"] == 1
    assert fp.dismissed and fp.scores["central"] == 0.0
    assert moved.scores["central"] == pytest.approx(before[moved.id] * 0.4, abs=0.01)
    assert low.confidence == "high" and low.review["scanner_confidence"] == "low"


def _run(tmp_path, *args):
    return main([*args, "--key", str(tmp_path / "key")]) if args[0] in ("scan", "apply-review") else main(list(args))


def test_review_round_trip_through_the_cli(tmp_path, capsys):
    scan, reviewed, again = tmp_path / "scan", tmp_path / "reviewed", tmp_path / "again"
    assert _run(tmp_path, "scan", str(FIXTURES / "code"), "--asset", "demo", "--impact", "4", "--exposure",
                "external", "--as-of", "2026-12-13", "--out", str(scan)) == 0
    sheet = tmp_path / "sheet.csv"
    assert _run(tmp_path, "review-sheet", str(scan), "--out", str(sheet)) == 0
    rows = list(csv.DictReader(sheet.open()))
    assert len(rows) == 21 and all(r["id"] for r in rows)
    rows[0]["decision"], rows[0]["reviewer"], rows[0]["note"] = "false-positive", "R. Viewer", "dead code"
    rows[1]["decision"] = "accept-risk"
    rows[2]["exposure"] = "offline"
    with sheet.open("w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=rows[0].keys())
        w.writeheader()
        w.writerows(rows)

    assert _run(tmp_path, "apply-review", str(scan), str(sheet), "--out", str(reviewed)) == 0
    assert _run(tmp_path, "verify", str(reviewed)) == 0 and _run(tmp_path, "verify", str(scan)) == 0
    parent = json.loads((scan / "manifest.json").read_text())
    child = json.loads((reviewed / "manifest.json").read_text())
    assert child["parent"]["bundle_id"] == parent["bundle_id"]
    assert child["options"]["review"]["false-positive"] == 1 and (reviewed / "reviews.csv").exists()
    cbom = json.loads((reviewed / "cbom.json").read_text())
    occurrences = sum(len(c["evidence"]["occurrences"]) for c in cbom["components"])
    assert occurrences == 20  # the dismissed finding is left out of the inventory

    capsys.readouterr()
    assert _run(tmp_path, "scan", str(FIXTURES / "code"), "--asset", "demo", "--impact", "4", "--exposure",
                "external", "--as-of", "2026-12-13", "--reviews", str(sheet), "--out", str(again)) == 0
    assert "Carried forward 2 earlier decisions" in capsys.readouterr().out
    strip = lambda d: [{k: v for k, v in json.loads(l).items()} for l in (d / "findings.jsonl").read_text().splitlines()]
    assert strip(again) == strip(reviewed)


def test_apply_review_refuses_a_tampered_scan_or_unknown_ids(tmp_path, capsys):
    scan = tmp_path / "scan"
    _run(tmp_path, "scan", str(FIXTURES / "code"), "--asset", "demo", "--out", str(scan))
    sheet = _write(tmp_path / "s.csv", _sheet([{"id": "000000000000", "decision": "confirm"}]))
    assert _run(tmp_path, "apply-review", str(scan), str(sheet), "--out", str(tmp_path / "o1")) == 2
    assert "not in this scan" in capsys.readouterr().err
    with (scan / "findings.jsonl").open("a") as fh:
        fh.write("\n")
    assert _run(tmp_path, "review-sheet", str(scan)) == 2
    assert "does not verify" in capsys.readouterr().err
