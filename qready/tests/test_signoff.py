"""Signed review sign-off: per-person signatures, the two-person rule, rosters and certification."""

from __future__ import annotations

import base64
import csv
import io
import json
import shutil
from datetime import date
from pathlib import Path

import pytest

from qready import certify
from qready.cli import main

EXAMPLE = Path(__file__).resolve().parent.parent / "examples" / "qrbd"


@pytest.fixture
def w(tmp_path):
    src = tmp_path / "fieldlink"
    shutil.copytree(EXAMPLE / "fieldlink", src)
    keys = tmp_path / "keys"
    assert main(["scan", str(src), "--asset", "FieldLink", "--impact", "4", "--secrecy-years", "15",
                 "--exposure", "external", "--as-of", "2026-12-01", "--key", str(keys / "c.key"),
                 "--out", str(tmp_path / "scan")]) == 0
    sheet = tmp_path / "sheet.csv"
    assert main(["review-sheet", str(tmp_path / "scan"), "--out", str(sheet)]) == 0
    rows = list(csv.DictReader(io.StringIO(sheet.read_text())))
    for r in rows:  # the Critical RSA export is accepted as a risk: that lowers risk, so needs a checker
        r["decision"] = "accept-risk" if r["status"] == "broken" else "confirm"
        r["reviewer"] = "R. Okafor"
    _write(sheet, rows)
    return {"tmp": tmp_path, "keys": keys, "sheet": sheet, "rows": rows, "app": json.loads(
        (EXAMPLE / "application.json").read_text()), "critical": [r for r in rows if r["band"] == "Critical"]}


def _write(path, rows):
    buf = io.StringIO()
    wr = csv.DictWriter(buf, fieldnames=rows[0].keys(), lineterminator="\n")
    wr.writeheader()
    wr.writerows(rows)
    path.write_text(buf.getvalue())


def _sign(w, name, role="reviewer", key=None, sheet=None, scan="scan"):
    out = w["tmp"] / f"so-{name.replace(' ', '').replace('.', '')}-{role}-{len(list(w['tmp'].glob('so-*')))}.json"
    rc = main(["sign-review", str(w["tmp"] / scan), str(sheet or w["sheet"]), "--name", name, "--role", role,
               "--key", str(w["keys"] / (key or f"{name.split()[-1]}.key")), "--as-of", "2026-12-02",
               "--out", str(out)])
    return out if rc == 0 else None


def _apply(w, *signoffs, out="rev", extra=()):
    args = ["apply-review", str(w["tmp"] / "scan"), str(w["sheet"]), "--out", str(w["tmp"] / out),
            "--key", str(w["keys"] / "c.key"), *extra]
    for s in signoffs:
        args += ["--signoff", str(s)]
    return main(args)


def _review_check(bundle_dir, app):
    checks = certify.evaluate(app, [certify.Bundle(bundle_dir, None)], date(2026, 12, 10), [])
    return next(c for c in checks if c["id"] == "review-signed"), certify.level_met(checks)


def test_two_people_sign_and_certification_sees_it(w, capsys):
    assert w["critical"], "the example needs a Critical finding"
    rev, chk = _sign(w, "R. Okafor"), _sign(w, "M. Hughes", "checker")
    assert rev and chk
    assert _apply(w, rev, chk) == 0
    out = capsys.readouterr().out
    assert "signed by R. Okafor (reviewer" in out and "two-person checks 1/1" in out
    manifest = json.loads((w["tmp"] / "rev" / "manifest.json").read_text())
    r = manifest["options"]["review"]
    assert r["signed"] and r["two_person"] == {"required": 1, "met": 1} and len(r["signers"]) == 2
    assert "signoffs.json" in {f["path"] for f in manifest["files"]}
    check, _ = _review_check(w["tmp"] / "rev", w["app"])
    assert check["met"] and check["advisory"] and "two-person 1/1" in check["detail"]


def test_one_person_cannot_lower_risk_on_a_critical_finding_alone(w, capsys):
    rev = _sign(w, "R. Okafor")
    assert _apply(w, rev) != 0
    assert "needs a second person" in capsys.readouterr().err
    # nor by signing again as checker under the same name, or under another name with the same key
    assert _apply(w, rev, _sign(w, "R. Okafor", "checker"), out="r2") != 0
    assert _apply(w, rev, _sign(w, "Someone Else", "checker", key="Okafor.key"), out="r3") != 0
    assert "needs a second person" in capsys.readouterr().err


def test_a_critical_false_positive_is_still_counted_after_it_scores_zero(w, capsys):
    """A false-positive scores 0, so in the reviewed bundle its finding is Low. The assessor's re-check
    must still count it as a two-person decision, on the band it was decided on."""
    crit = w["critical"][0]["id"]
    for r in w["rows"]:
        r["decision"] = "false-positive" if r["id"] == crit else "confirm"
    _write(w["sheet"], w["rows"])
    assert _apply(w, _sign(w, "R. Okafor")) != 0  # refused at apply time without a checker
    assert _apply(w, _sign(w, "R. Okafor"), _sign(w, "M. Hughes", "checker"), out="ok") == 0
    b = certify.Bundle(w["tmp"] / "ok", None)
    f = next(x for x in b.findings if x.id == crit)
    assert f.band == "Low" and f.review["band_at_review"] == "Critical"
    assert b.signoff["two_person"] == {"required": 1, "met": 1} and not b.signoff["problems"]
    check, _ = _review_check(w["tmp"] / "ok", w["app"])
    assert check["met"] and "two-person 1/1" in check["detail"]


def test_confirming_needs_only_the_reviewer(w):
    for r in w["rows"]:
        r["decision"] = "confirm"
    _write(w["sheet"], w["rows"])
    assert _apply(w, _sign(w, "R. Okafor")) == 0


def test_every_decision_must_be_signed_by_the_person_named(w, capsys):
    w["rows"][0]["reviewer"] = "J. Doe"  # a name typed in, but J. Doe never signs
    _write(w["sheet"], w["rows"])
    assert _apply(w, _sign(w, "R. Okafor"), _sign(w, "M. Hughes", "checker")) != 0
    assert "J. Doe has not signed" in capsys.readouterr().err


def test_a_changed_sheet_or_another_scan_is_refused(w, capsys):
    rev, chk = _sign(w, "R. Okafor"), _sign(w, "M. Hughes", "checker")
    w["rows"][0]["note"] = "edited after signing"
    _write(w["sheet"], w["rows"])
    assert _apply(w, rev, chk) != 0
    assert "different version of the sheet" in capsys.readouterr().err

    w["rows"][0]["note"] = ""
    _write(w["sheet"], w["rows"])
    assert main(["scan", str(w["tmp"] / "fieldlink"), "--asset", "FieldLink", "--as-of", "2026-12-01",
                 "--key", str(w["keys"] / "c.key"), "--out", str(w["tmp"] / "scan2")]) == 0
    other = _sign(w, "R. Okafor", scan="scan2")
    assert _apply(w, other, chk, out="r2") != 0
    assert "signs a different scan" in capsys.readouterr().err


def test_roster_pins_names_to_keys(w, capsys):
    rev, chk = _sign(w, "R. Okafor"), _sign(w, "M. Hughes", "checker")
    pub = {n: json.loads(p.read_text())["signature"]["public_key"] for n, p in (("R. Okafor", rev), ("M. Hughes", chk))}
    roster = w["tmp"] / "roster.json"
    roster.write_text(json.dumps({"reviewers": [{"name": n, "public_key": k} for n, k in pub.items()]}))
    assert _apply(w, rev, chk, extra=["--roster", str(roster)]) == 0
    assert json.loads((w["tmp"] / "rev" / "manifest.json").read_text())["options"]["review"]["rostered"]
    # an impostor's key under M. Hughes's name is refused
    fake = _sign(w, "M. Hughes", "checker", key="impostor.key")
    assert _apply(w, rev, fake, out="r2", extra=["--roster", str(roster)]) != 0
    assert "not signed with the roster key" in capsys.readouterr().err
    roster.write_text(json.dumps({"reviewers": [{"name": "R. Okafor", "public_key": pub["R. Okafor"]}]}))
    assert _apply(w, rev, chk, out="r3", extra=["--roster", str(roster)]) != 0
    assert "M. Hughes is not on the roster" in capsys.readouterr().err


def test_unsigned_reviews_still_work_and_show_as_an_advisory(w, capsys):
    assert _apply(w) == 0
    assert "Review not signed" in capsys.readouterr().out
    check, level = _review_check(w["tmp"] / "rev", w["app"])
    assert not check["met"] and check["advisory"] and "review not signed" in check["detail"]
    signed_level = level
    assert _apply(w, _sign(w, "R. Okafor"), _sign(w, "M. Hughes", "checker"), out="rev2") == 0
    _, level2 = _review_check(w["tmp"] / "rev2", w["app"])
    assert level2 == signed_level  # advisory in v0.9: it does not change the level
    assert _apply(w, out="rev3", extra=["--require-signoff"]) != 0


def test_sign_review_refuses_a_reviewer_with_no_decisions(w, capsys):
    assert _sign(w, "Nobody Here") is None
    assert "sign as checker instead" in capsys.readouterr().err


def test_tampered_signoffs_break_the_bundle_and_the_recheck(w):
    assert _apply(w, _sign(w, "R. Okafor"), _sign(w, "M. Hughes", "checker")) == 0
    path = w["tmp"] / "rev" / "signoffs.json"
    doc = json.loads(path.read_text())
    doc["signoffs"][1]["payload"]["signer"] = "Q. Smith"
    path.write_text(json.dumps(doc))
    assert main(["verify", str(w["tmp"] / "rev")]) != 0
    with pytest.raises(ValueError, match="does not verify"):
        certify.Bundle(w["tmp"] / "rev", None)


def test_signoff_payload_binds_name_scan_and_sheet(w):
    doc = json.loads(_sign(w, "R. Okafor").read_text())
    p = doc["payload"]
    scan_manifest = (w["tmp"] / "scan" / "manifest.json").read_bytes()
    import hashlib
    assert p["scan_manifest_sha384"] == hashlib.sha384(scan_manifest).hexdigest()
    assert p["sheet_sha384"] == hashlib.sha384(w["sheet"].read_bytes()).hexdigest()
    assert sorted(p["decided"]) == sorted(r["id"] for r in w["rows"])
    assert doc["signature"]["role"] == "reviewer" and len(base64.b64decode(doc["signature"]["public_key"])) == 1952
