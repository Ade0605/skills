"""Build the Q-Platform's Q-Supply sample: Albion Mutual Bank's suppliers on a demo QRbD register.

    python3 examples/qrbd/albion_supply_demo.py OUT_DIR

Every company and product is fictional. As in supply_chain_demo.py, each supplier's certificate comes
from the real flow (scan, review, assess, panel decision, publish); nothing is written into the
register by hand. The register is signed by a demo issuer key made here, not by any real register.

OUT_DIR then holds what `qr serve --supply OUT_DIR` reads: programme.json, register/, issuer.pub,
collector.pub and bundles/<supplier id>/ (the reviewed scans three suppliers chose to share), plus
view/, the `qr supply-chain` output on AS_OF. Private keys and working files are removed.

The cast, as of 20 December 2026, against the bank's own (fictional) dated requirements:
- Oakfield Networks holds level 3, but its HSM firmware supplier holds level 1, which caps it.
- Clearline Payments was certified in March and has sent no fresh evidence since: past 120 days, its
  certificate counts as suspended (QRbD v0.9 7.4).
- Civic Document Cloud's certificate covers its archive, not the signing service it also supplies.
- Beacon Analytics added an RSA fallback; surveillance opened a 90-day fix window.
- Northstar Core Banking and its cloud host Meridian have no certificate.
- Kingsway Facilities holds an approved no-cryptography exemption.
"""

from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from supply_chain_demo import AGILE, ECDSA, HYBRID, MLDSA, RSA, review_all, run  # noqa: E402

AS_OF = "2026-12-20"

SUPPLIERS = [  # product, applicant, files, level sought, agility swap-test date, (scan, assess, decide)
    {"product": "Clearline Switch", "applicant": "Clearline Payments", "files": {"iso8583.py": RSA, "hsm.py": ECDSA},
     "level": 1, "dates": ("2026-02-20", "2026-03-05", "2026-03-10")},
    {"product": "Beacon Insights", "applicant": "Beacon Analytics", "files": {"ingest.py": HYBRID, "sign.py": MLDSA},
     "level": 3, "agility": "2026-08-10", "dates": ("2026-08-20", "2026-08-28", "2026-08-30")},
    {"product": "Oakfield Edge", "applicant": "Oakfield Networks", "files": {"vpn.py": HYBRID, "sig.py": MLDSA},
     "level": 3, "agility": "2026-09-15", "dates": ("2026-09-25", "2026-10-02", "2026-10-03")},
    {"product": "Aster ID", "applicant": "Aster Identity", "files": {"idp.py": ECDSA, "tokens.py": RSA},
     "level": 2, "dates": ("2026-10-20", "2026-10-28", "2026-10-30")},
    {"product": "Larch HSM firmware", "applicant": "Larch Secure Modules", "files": {"fw.py": RSA, "att.py": ECDSA},
     "level": 1, "dates": ("2026-11-02", "2026-11-09", "2026-11-10")},
    {"product": "Civic Archive", "applicant": "Civic Document Cloud", "files": {"store.py": ECDSA, "kms.py": RSA},
     "level": 1, "dates": ("2026-11-15", "2026-11-22", "2026-11-24")},
]
SHARED = {"S3": "Aster ID", "S4": "Oakfield Edge", "S6": "Beacon Insights"}  # supplier id -> product


def build(out: Path) -> None:
    if out.exists() and any(out.iterdir()):
        raise SystemExit(f"{out} is not empty")
    work, keys, reg = out / "work", out / "keys", out / "register"
    work.mkdir(parents=True)
    k = {r: str(keys / f"{r}.key") for r in ("collector", "assessor", "issuer")}
    certs, bundles = {}, {}
    for s in SUPPLIERS:
        slug = s["product"].lower().replace(" ", "-")
        src = work / slug
        (src / "src").mkdir(parents=True)
        for name, text in s["files"].items():
            (src / "src" / name).write_text(text)
        app = {"applicant": s["applicant"] + " (fictional)", "scope": [s["product"]], "level_sought": s["level"],
               "owner": {"name": "Head of Engineering"}, "policy": {"ref": "Crypto policy v1"},
               "data_classes": [{"name": "Banking data", "secrecy_years": 10}],
               "monitoring": {"enrolled": True}, "advisers": []}
        if s.get("agility"):
            app["agility"] = json.loads(json.dumps(AGILE))
            app["agility"]["swap_test"]["date"] = s["agility"]
        scan_d, assess_d, decide_d = s["dates"]
        run("scan", src, "--asset", s["product"], "--secrecy-years", 10, "--as-of", scan_d,
            "--key", k["collector"], "--out", work / f"{slug}-scan")
        review_all(work, work / f"{slug}-scan", work / f"{slug}-rev", k["collector"])
        (work / f"{slug}-app.json").write_text(json.dumps(app, indent=2))
        run("assess", work / f"{slug}-app.json", "--bundle", work / f"{slug}-rev", "--assessor", "Assessor A",
            "--resample", f"{work / f'{slug}-rev'}={src}", "--as-of", assess_d, "--key", k["assessor"],
            "--out", work / f"{slug}-assessment.json")
        run("certify", work / f"{slug}-assessment.json", "--assessor-pub", k["assessor"].replace(".key", ".pub"),
            "--panel", "Panel member P", "--decision", "approve", "--as-of", decide_d, "--key", k["issuer"],
            "--out", work / f"{slug}-certificate.json")
        cert = json.loads((work / f"{slug}-certificate.json").read_text())["payload"]
        certs[s["product"]], bundles[s["product"]] = cert["certificate_id"], work / f"{slug}-rev"

    for s in sorted(SUPPLIERS, key=lambda s: s["dates"][2]):  # the register is append-only, in date order
        slug = s["product"].lower().replace(" ", "-")
        run("register", "publish", work / f"{slug}-certificate.json", "--register", reg, "--key", k["issuer"])

    # Beacon adds an RSA fallback; the next surveillance run opens a fix window
    (work / "beacon-insights" / "src" / "fallback.py").write_text(RSA)
    run("scan", work / "beacon-insights", "--asset", "Beacon Insights", "--secrecy-years", 10,
        "--as-of", "2026-12-14", "--key", k["collector"], "--out", work / "beacon-rescan")
    run("surveil", certs["Beacon Insights"], "--bundle", work / "beacon-rescan", "--register", reg,
        "--as-of", "2026-12-15", "--key", k["issuer"])

    programme = {
        "prime": "Albion Mutual Bank (fictional)",
        "programme": "Albion supplier PQC programme (fictional)",
        "requirements": [{"level": 1, "by": "2026-06-30"}, {"level": 2, "by": "2027-12-31"},
                         {"level": 3, "by": "2029-12-31"}, {"level": 4, "by": "2032-12-31"}],
        "suppliers": [
            {"id": "S1", "name": "Northstar Core Banking", "tier": 1, "supplies": ["Northstar Core"], "criticality": 5},
            {"id": "S1a", "name": "Meridian Cloud Services", "tier": 2, "parent": "S1",
             "supplies": ["Meridian hosting"], "criticality": 4},
            {"id": "S2", "name": "Clearline Payments", "tier": 1, "supplies": ["Clearline Switch"], "criticality": 5,
             "certificate": certs["Clearline Switch"]},
            {"id": "S3", "name": "Aster Identity", "tier": 1, "supplies": ["Aster ID"], "criticality": 4,
             "certificate": certs["Aster ID"]},
            {"id": "S4", "name": "Oakfield Networks", "tier": 1, "supplies": ["Oakfield Edge"], "criticality": 4,
             "certificate": certs["Oakfield Edge"]},
            {"id": "S4a", "name": "Larch Secure Modules", "tier": 2, "parent": "S4", "supplies": ["Larch HSM firmware"],
             "criticality": 4, "certificate": certs["Larch HSM firmware"]},
            {"id": "S5", "name": "Civic Document Cloud", "tier": 1, "supplies": ["Civic Archive", "Civic Sign"],
             "criticality": 4, "certificate": certs["Civic Archive"]},
            {"id": "S6", "name": "Beacon Analytics", "tier": 1, "supplies": ["Beacon Insights"], "criticality": 2,
             "certificate": certs["Beacon Insights"]},
            {"id": "S7", "name": "Kingsway Facilities", "tier": 1, "supplies": ["Branch facilities management"],
             "criticality": 1,
             "no_crypto": {"reason": "Cleaning and building maintenance; no software, devices or data links supplied",
                           "approved_by": "Third-party risk lead", "review_by": "2027-09-30"}},
        ],
    }
    (out / "programme.json").write_text(json.dumps(programme, indent=2) + "\n")
    for sid, product in SHARED.items():
        shutil.copytree(bundles[product], out / "bundles" / sid)
    shutil.copy(k["issuer"].replace(".key", ".pub"), out / "issuer.pub")
    shutil.copy(k["collector"].replace(".key", ".pub"), out / "collector.pub")
    run("supply-chain", out / "programme.json", "--register", reg, "--issuer-pub", out / "issuer.pub",
        "--collector-pub", out / "collector.pub",
        *[a for sid in SHARED for a in ("--bundle", f"{sid}={out / 'bundles' / sid}")],
        "--as-of", AS_OF, "--out", out / "view")
    (out / "supply.json").write_text(json.dumps({"as_of": AS_OF, "shared": sorted(SHARED)}, indent=2) + "\n")
    shutil.rmtree(work)
    shutil.rmtree(keys)  # private keys never leave the build


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    build(Path(sys.argv[1]))
