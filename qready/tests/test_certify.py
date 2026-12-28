"""QRbD certification end to end: assess, decide, publish, surveil, and the rules that guard them."""

import csv
import io
import json
import shutil
from pathlib import Path

import pytest

from qready import certify
from qready.cli import main

EXAMPLE = Path(__file__).resolve().parents[1] / "examples" / "qrbd"


@pytest.fixture
def world(tmp_path):
    keys = tmp_path / "keys"
    w = {"tmp": tmp_path, "collector": str(keys / "c.key"), "assessor": str(keys / "a.key"),
         "issuer": str(keys / "i.key"), "reg": str(tmp_path / "register"), "src": tmp_path / "fieldlink"}
    shutil.copytree(EXAMPLE / "fieldlink", w["src"])
    app = json.loads((EXAMPLE / "application.json").read_text())
    w["app_data"] = app
    return w


def _scan(w, src, out, as_of):
    assert main(["scan", str(src), "--asset", "FieldLink", "--impact", "4", "--secrecy-years", "15",
                 "--exposure", "external", "--as-of", as_of, "--key", w["collector"], "--out", str(out)]) == 0


def _review_all(w, scan, out):
    sheet = w["tmp"] / "sheet.csv"
    assert main(["review-sheet", str(scan), "--out", str(sheet)]) == 0
    rows = list(csv.DictReader(io.StringIO(sheet.read_text())))
    for r in rows:
        r["decision"], r["reviewer"] = ("accept-risk" if r["status"] == "broken" else "confirm"), "Assessor A"
    buf = io.StringIO()
    wr = csv.DictWriter(buf, fieldnames=rows[0].keys())
    wr.writeheader()
    wr.writerows(rows)
    sheet.write_text(buf.getvalue())
    assert main(["apply-review", str(scan), str(sheet), "--out", str(out), "--key", w["collector"]]) == 0


def _app(w, **changes):
    data = dict(w["app_data"], **changes)
    path = w["tmp"] / f"app{len(list(w['tmp'].glob('app*.json')))}.json"
    path.write_text(json.dumps(data))
    return str(path)


def _assess(w, app, bundle, out, assessor="Assessor A", resample=True, as_of="2026-12-10"):
    args = ["assess", app, "--bundle", str(bundle), "--assessor", assessor, "--as-of", as_of,
            "--key", w["assessor"], "--out", str(out)]
    if resample:
        args += ["--resample", f"{bundle}={w['src']}"]
    return main(args)


@pytest.fixture
def certified(world):
    w = world
    _scan(w, w["src"], w["tmp"] / "scan", "2026-12-01")
    _review_all(w, w["tmp"] / "scan", w["tmp"] / "rev")
    assert _assess(w, _app(w), w["tmp"] / "rev", w["tmp"] / "a.json") == 0
    a = json.loads((w["tmp"] / "a.json").read_text())["payload"]
    assert a["level_met"] == 4 and not a["gaps"]
    assert main(["certify", str(w["tmp"] / "a.json"), "--assessor-pub", w["assessor"].replace(".key", ".pub"),
                 "--panel", "Panel P", "--decision", "approve", "--as-of", "2026-12-12",
                 "--key", w["issuer"], "--out", str(w["tmp"] / "c.json")]) == 0
    cert = json.loads((w["tmp"] / "c.json").read_text())
    assert main(["register", "publish", str(w["tmp"] / "c.json"), "--register", w["reg"], "--key", w["issuer"]]) == 0
    w["cert_id"] = cert["payload"]["certificate_id"]
    return w


def test_full_cycle_and_surveillance(certified):
    w = certified
    reg = Path(w["reg"])
    assert certify.status(reg, w["cert_id"], certify.date(2026, 12, 20))["status"] == "active"
    assert "Example Avionics" in (reg / "index.html").read_text()

    # a regression adds quantum-broken key generation: a 90-day fix window opens
    (w["src"] / "src" / "rsa_fallback.py").write_text(
        "from cryptography.hazmat.primitives.asymmetric import rsa\n"
        "k = rsa.generate_private_key(public_exponent=65537, key_size=2048)\n")
    _scan(w, w["src"], w["tmp"] / "s2", "2027-03-01")
    surveil = ["surveil", w["cert_id"], "--bundle", str(w["tmp"] / "s2"), "--register", w["reg"], "--key", w["issuer"]]
    assert main(surveil + ["--as-of", "2027-03-02"]) == 0
    st = certify.status(reg, w["cert_id"], certify.date(2027, 3, 2))
    assert st["status"] == "fix-window" and st["fix_by"] == "2027-05-31"
    assert certify.status(reg, w["cert_id"], certify.date(2027, 6, 1))["status"] == "overdue"
    # unfixed after the window: suspended
    assert main(surveil + ["--as-of", "2027-06-05"]) == 0
    assert certify.status(reg, w["cert_id"], certify.date(2027, 6, 5))["status"] == "suspended"
    # fixed: reinstated
    (w["src"] / "src" / "rsa_fallback.py").unlink()
    _scan(w, w["src"], w["tmp"] / "s3", "2027-06-20")
    assert main(["surveil", w["cert_id"], "--bundle", str(w["tmp"] / "s3"), "--register", w["reg"],
                 "--key", w["issuer"], "--as-of", "2027-06-21"]) == 0
    assert certify.status(reg, w["cert_id"], certify.date(2027, 6, 21))["status"] == "active"
    assert certify.status(reg, w["cert_id"], certify.date(2029, 1, 1))["status"] == "expired"
    assert certify.verify_register(reg, Path(w["issuer"].replace(".key", ".pub")).read_bytes()) == []


def test_register_tampering_is_detected(certified):
    reg = Path(certified["reg"]) / certify.REGISTER_FILE
    reg.write_text(reg.read_text().replace('"level": 4', '"level": 5'))
    problems = certify.verify_register(reg.parent, Path(certified["issuer"].replace(".key", ".pub")).read_bytes())
    assert any("signature" in p for p in problems)


def test_other_issuer_cannot_append(certified, tmp_path):
    other = str(tmp_path / "other.key")
    with pytest.raises(ValueError, match="issuer"):
        certify.publish(Path(certified["reg"]), json.loads((certified["tmp"] / "c.json").read_text()),
                        certify.evidence.load_or_create_key(Path(other))[0])


def test_conflict_of_interest_and_panel_rules(certified):
    w = certified
    assert _assess(w, _app(w, advisers=[{"name": "Assessor A", "until": "2025-06-01"}]),
                   w["tmp"] / "rev", w["tmp"] / "x.json") == 2
    # an adviser from more than 24 months ago may assess
    assert _assess(w, _app(w, advisers=[{"name": "Assessor A", "until": "2024-11-01"}]),
                   w["tmp"] / "rev", w["tmp"] / "x.json") == 0
    pub = w["assessor"].replace(".key", ".pub")
    base = ["certify", str(w["tmp"] / "a.json"), "--assessor-pub", pub, "--as-of", "2026-12-12",
            "--key", w["issuer"], "--out", str(w["tmp"] / "c2.json")]
    assert main(base + ["--panel", "assessor a", "--decision", "approve"]) == 2  # assessor may not decide
    assert main(base + ["--panel", "Panel P", "--decision", "approve", "--level", "5"]) == 2  # above evidence
    # a tampered assessment is rejected
    a = json.loads((w["tmp"] / "a.json").read_text())
    a["payload"]["level_met"] = 5
    (w["tmp"] / "a_bad.json").write_text(json.dumps(a))
    assert main(["certify", str(w["tmp"] / "a_bad.json")] + base[2:] + ["--panel", "Panel P",
                                                                         "--decision", "approve"]) == 2


def test_gaps_block_levels(world):
    w = world
    _scan(w, w["src"], w["tmp"] / "scan", "2026-12-01")
    # unreviewed evidence and no rescan: level 1 only, and a refusal lists the gaps
    assert _assess(w, _app(w), w["tmp"] / "scan", w["tmp"] / "a.json", resample=False) == 0
    a = json.loads((w["tmp"] / "a.json").read_text())["payload"]
    assert a["level_met"] == 1
    assert {g["id"] for g in a["gaps"]} == {"cbom-reviewed", "resample"}
    assert main(["certify", str(w["tmp"] / "a.json"), "--assessor-pub", w["assessor"].replace(".key", ".pub"),
                 "--panel", "Panel P", "--decision", "refuse", "--as-of", "2026-12-12", "--key", w["issuer"],
                 "--out", str(w["tmp"] / "r.json")]) == 0
    refusal = json.loads((w["tmp"] / "r.json").read_text())["payload"]
    assert refusal["type"] == "qrbd-refusal" and len(refusal["gaps"]) == 2
    with pytest.raises(ValueError, match="only certificates"):
        certify.publish(Path(w["reg"]), json.loads((w["tmp"] / "r.json").read_text()),
                        certify.evidence.load_or_create_key(Path(w["issuer"]))[0])


def test_evidence_the_scan_missed_is_caught(world):
    w = world
    _scan(w, w["src"], w["tmp"] / "scan", "2026-12-01")
    _review_all(w, w["tmp"] / "scan", w["tmp"] / "rev")
    (w["src"] / "src" / "hidden.py").write_text(
        "from cryptography.hazmat.primitives.asymmetric import ec\nk = ec.generate_private_key(ec.SECP256R1())\n")
    assert _assess(w, _app(w), w["tmp"] / "rev", w["tmp"] / "a.json") == 0
    a = json.loads((w["tmp"] / "a.json").read_text())["payload"]
    assert a["level_met"] == 1 and any(g["id"] == "resample" for g in a["gaps"])


def test_level_rules(world, capsys):
    w = world
    _scan(w, w["src"], w["tmp"] / "scan", "2026-12-01")
    _review_all(w, w["tmp"] / "scan", w["tmp"] / "rev")
    # without the legacy exception the RSA export blocks level 4
    assert _assess(w, _app(w, exceptions=[]), w["tmp"] / "rev", w["tmp"] / "a.json") == 0
    assert json.loads((w["tmp"] / "a.json").read_text())["payload"]["level_met"] == 3
    # an exception that runs past 2031 does not count
    late = [{"finding": "b79d21a931ff", "reason": "x", "ends": "2033-01-01"}]
    assert _assess(w, _app(w, exceptions=late), w["tmp"] / "rev", w["tmp"] / "a.json") == 0
    assert json.loads((w["tmp"] / "a.json").read_text())["payload"]["level_met"] == 3
    # evidence older than 90 days fails level 1
    capsys.readouterr()
    assert _assess(w, _app(w), w["tmp"] / "rev", w["tmp"] / "a.json", as_of="2027-04-01") == 0
    assert json.loads((w["tmp"] / "a.json").read_text())["payload"]["level_met"] == 0
    assert "evidence supports level 0 (no level)" in capsys.readouterr().out  # QRbD 4.1.1
    # a data class with a longer secrecy life than the scan used fails level 2
    classes = [{"name": "Crypto keys", "secrecy_years": 30}]
    assert _assess(w, _app(w, data_classes=classes), w["tmp"] / "rev", w["tmp"] / "a.json") == 0
    assert json.loads((w["tmp"] / "a.json").read_text())["payload"]["level_met"] == 1


def test_supplier_tree_for_level_5(certified):
    w = certified
    on = certify.date(2026, 12, 20)
    status = certify.all_status(Path(w["reg"]), on)
    app = dict(w["app_data"], level_sought=5, suppliers=[{"name": "FieldLink supplier", "certificate": w["cert_id"]}])
    checks = certify.evaluate(app, [], on, [], status)
    assert next(c for c in checks if c["id"] == "supplier-tree")["met"]
    app["suppliers"].append({"name": "Unknown Ltd", "certificate": "QRBD-NOPE"})
    checks = certify.evaluate(app, [], on, [], status)
    assert "not on the register" in next(c for c in checks if c["id"] == "supplier-tree")["detail"]


def test_supplier_tree_honours_no_crypto_exemptions(certified):
    """The same rule as the supply-chain view: in force until its review date, void once shared evidence
    shows cryptography; a void exemption counts the supplier in full."""
    w = certified
    on = certify.date(2026, 12, 20)
    status = certify.all_status(Path(w["reg"]), on)
    ex = {"reason": "Cleaning only", "approved_by": "CISO", "review_by": "2027-06-30"}
    app = dict(w["app_data"], level_sought=5, suppliers=[
        {"name": "FieldLink supplier", "certificate": w["cert_id"]},
        {"id": "S9", "name": "Cleaners Ltd", "no_crypto": ex}])

    def tree(on, bundles=None):
        return next(c for c in certify.evaluate(app, [], on, [], status, bundles) if c["id"] == "supplier-tree")

    t = tree(on)
    assert t["met"] and t["detail"] == "2 supplier(s); exempt as holding no cryptography: Cleaners Ltd (review by 2027-06-30)"
    late = tree(certify.date(2027, 7, 1), None)  # past its review date: counts in full
    assert not late["met"] and "Cleaners Ltd: not on the register (no-cryptography exemption does not apply: " \
        "the exemption was due for review by 2027-06-30)" in late["detail"]
    rev = certify.Bundle(w["tmp"] / "rev", None)  # shared evidence with live cryptographic uses voids it
    shown = tree(on, {"S9": rev})
    assert not shown["met"] and f"shows {len(rev.live)} cryptographic use(s)" in shown["detail"]


# ---------------------------------------------------------------- QRbD v0.9 additions

def test_v09_standard_exceptions_and_model_on_record(certified):
    w = certified
    a = json.loads((w["tmp"] / "a.json").read_text())["payload"]
    c = json.loads((w["tmp"] / "c.json").read_text())["payload"]
    assert a["standard"] == c["standard"] == "QRbD v0.9 (consultation draft)"
    assert a["risk_model"] == certify.risk.MODEL_VERSION
    assert c["legacy_exceptions"] == {"count": 1, "latest_end": "2029-06-30"}  # v0.9 8.3


def test_evidence_lapse_suspends_and_fresh_evidence_reinstates(certified):
    w = certified
    reg = Path(w["reg"])
    # evidence from 2026-12-01: valid for 120 days, then counted as suspended without any register entry
    assert certify.status(reg, w["cert_id"], certify.date(2027, 3, 31))["status"] == "active"
    st = certify.status(reg, w["cert_id"], certify.date(2027, 4, 1))
    assert st["status"] == "suspended" and st["reason"] == "no fresh evidence since 2026-12-01"
    # a clean rescan reinstates it, and is recorded
    _scan(w, w["src"], w["tmp"] / "s2", "2027-04-10")
    assert main(["surveil", w["cert_id"], "--bundle", str(w["tmp"] / "s2"), "--register", w["reg"],
                 "--key", w["issuer"], "--as-of", "2027-04-11"]) == 0
    st = certify.status(reg, w["cert_id"], certify.date(2027, 4, 11))
    assert st["status"] == "active" and st["evidence_as_of"] == "2027-04-10"
    # a routine run with no change is recorded too, and keeps the evidence fresh
    _scan(w, w["src"], w["tmp"] / "s3", "2027-07-01")
    assert main(["surveil", w["cert_id"], "--bundle", str(w["tmp"] / "s3"), "--register", w["reg"],
                 "--key", w["issuer"], "--as-of", "2027-07-02"]) == 0
    st = certify.status(reg, w["cert_id"], certify.date(2027, 10, 1))
    assert st["status"] == "active" and st["history"][-1] == "2027-07-02 surveyed"


def test_lapsed_certificate_with_a_new_weakness_stays_suspended(certified):
    w = certified
    (w["src"] / "src" / "rsa_fallback.py").write_text(
        "from cryptography.hazmat.primitives.asymmetric import rsa\n"
        "k = rsa.generate_private_key(public_exponent=65537, key_size=2048)\n")
    _scan(w, w["src"], w["tmp"] / "s2", "2027-05-01")
    assert main(["surveil", w["cert_id"], "--bundle", str(w["tmp"] / "s2"), "--register", w["reg"],
                 "--key", w["issuer"], "--as-of", "2027-05-02"]) == 0
    st = certify.status(Path(w["reg"]), w["cert_id"], certify.date(2027, 5, 2))
    assert st["status"] == "suspended" and st["open_findings"] and not st.get("lapsed")


def test_withdrawal_is_final(certified, capsys):
    w = certified
    reg = Path(w["reg"])
    with pytest.raises(ValueError, match="reason"):
        certify.withdraw(reg, w["cert_id"], certify.evidence.load_or_create_key(Path(w["issuer"]))[0],
                         certify.date(2027, 1, 5), " ")
    assert main(["register", "withdraw", w["cert_id"], "--reason", "Evidence found to be false",
                 "--register", w["reg"], "--key", w["issuer"], "--as-of", "2027-01-05"]) == 0
    st = certify.status(reg, w["cert_id"], certify.date(2027, 1, 5))
    assert st["status"] == "withdrawn" and st["reason"] == "Evidence found to be false"
    assert "Evidence found to be false" in (reg / "index.html").read_text()
    _scan(w, w["src"], w["tmp"] / "s2", "2027-01-10")
    assert main(["surveil", w["cert_id"], "--bundle", str(w["tmp"] / "s2"), "--register", w["reg"],
                 "--key", w["issuer"], "--as-of", "2027-01-11"]) != 0
    assert "withdrawn" in capsys.readouterr().err
    assert main(["register", "withdraw", w["cert_id"], "--reason", "again", "--register", w["reg"],
                 "--key", w["issuer"], "--as-of", "2027-01-12"]) != 0
    assert "already withdrawn" in capsys.readouterr().err
    assert certify.verify_register(reg, Path(w["issuer"].replace(".key", ".pub")).read_bytes()) == []


def test_appeal_needs_a_new_panel_within_30_days(world, capsys):
    w = world
    _scan(w, w["src"], w["tmp"] / "scan", "2026-12-01")
    _review_all(w, w["tmp"] / "scan", w["tmp"] / "rev")
    assert _assess(w, _app(w), w["tmp"] / "rev", w["tmp"] / "a.json") == 0
    base = ["certify", str(w["tmp"] / "a.json"), "--assessor-pub", w["assessor"].replace(".key", ".pub"),
            "--key", w["issuer"]]
    assert main(base + ["--panel", "Panel P", "--decision", "refuse", "--as-of", "2026-12-12",
                        "--out", str(w["tmp"] / "r.json")]) == 0
    appeal = base + ["--appeal-of", str(w["tmp"] / "r.json"), "--decision", "approve", "--out", str(w["tmp"] / "c.json")]
    assert main(appeal + ["--panel", "panel p", "--as-of", "2026-12-20"]) != 0
    assert "panel that refused" in capsys.readouterr().err
    assert main(appeal + ["--panel", "Panel Q", "--as-of", "2027-01-12"]) != 0
    assert "within 30 days" in capsys.readouterr().err
    assert main(appeal + ["--panel", "Panel Q", "--as-of", "2027-01-11"]) == 0
    c = json.loads((w["tmp"] / "c.json").read_text())["payload"]
    assert c["type"] == "qrbd-certificate" and c["appeal_of"]["refusing_panel"] == "Panel P"
    # a refusal signed by someone else is not accepted
    other = str(w["tmp"] / "other.key")
    forged = certify.sign_doc(json.loads((w["tmp"] / "r.json").read_text())["payload"],
                              certify.evidence.load_or_create_key(Path(other))[0], "issuer")
    (w["tmp"] / "forged.json").write_text(json.dumps(forged))
    assert main(base + ["--appeal-of", str(w["tmp"] / "forged.json"), "--decision", "approve", "--panel", "Panel Q",
                 "--as-of", "2026-12-20", "--out", str(w["tmp"] / "c2.json")]) != 0
    assert "refusal does not verify" in capsys.readouterr().err


def test_binary_components_without_evidence_block_level_5(world):
    w = world
    _scan(w, w["src"], w["tmp"] / "scan", "2026-12-01")
    _review_all(w, w["tmp"] / "scan", w["tmp"] / "rev")
    bundle = certify.Bundle(w["tmp"] / "rev", None)
    app = dict(w["app_data"], binary_components=[{"name": "Radio DSP firmware", "product": "FieldLink"},
                                                 {"name": "FieldLink", "evidence": "FieldLink"}])
    assert certify.binary_gaps(app, [bundle]) == ["Radio DSP firmware in FieldLink"]
    checks = certify.evaluate(app, [bundle], certify.date(2026, 12, 10), [])
    pqc = next(c for c in checks if c["id"] == "pqc-only")
    assert not pqc["met"] and "Radio DSP firmware" in pqc["detail"]
    with pytest.raises(ValueError, match="name"):
        certify.binary_gaps({"binary_components": [{"product": "X"}]}, [bundle])
