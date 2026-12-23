"""Build a demo QRbD register and a prime's supply-chain view, using only the real Q-Ready flow.

    python3 examples/qrbd/supply_chain_demo.py OUT_DIR

Every company and product here is fictional. Each supplier's product is a few files of real code that
is scanned, reviewed, assessed against the QRbD levels, decided by a panel and published. Nothing is
written into the register by hand. The script then runs `qr supply-chain` for the prime's programme.
"""

from __future__ import annotations

import csv
import io
import json
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))
from qready.cli import main  # noqa: E402

HYBRID = ("from cryptography.hazmat.primitives.asymmetric import mlkem, x25519\n\n"
          "def session():\n    return mlkem.MLKEM768PrivateKey.generate(), x25519.X25519PrivateKey.generate()\n")
MLDSA = ("from cryptography.hazmat.primitives.asymmetric import mldsa\n\n"
         "def signer():\n    return mldsa.MLDSA65PrivateKey.generate()\n")
RSA = ("from cryptography.hazmat.primitives.asymmetric import rsa\n\n"
       "def legacy():\n    return rsa.generate_private_key(public_exponent=65537, key_size=2048)\n")
ECDSA = ("from cryptography.hazmat.primitives.asymmetric import ec\n\n"
         "def attest():\n    return ec.generate_private_key(ec.SECP256R1())\n")

AGILE = {"abstraction": "One crypto interface; algorithms set in configuration (design note)",
         "swap_test": {"ref": "Swap test report", "date": None, "passed": True}}

# product -> files; supplier application tweaks; dates (scan, assess, decide)
SUPPLIERS = [
    {"product": "FieldLink", "applicant": "Example Avionics Ltd", "files": None, "level": 4,
     "app": "application.json", "dates": ("2026-12-01", "2026-12-10", "2026-12-12")},
    {"product": "HSM firmware", "applicant": "Northgate Crypto Modules", "files": {"fw.py": RSA, "att.py": ECDSA},
     "level": 2, "agility": None, "dates": ("2026-10-01", "2026-10-08", "2026-10-09")},
    {"product": "SeaWatch", "applicant": "Harbour Radar Systems", "files": {"link.py": HYBRID, "sig.py": MLDSA,
                                                                            "old.py": RSA},
     "level": 3, "agility": "2025-01-05", "dates": ("2025-01-20", "2025-02-01", "2025-02-03")},
    {"product": "MissionPlanner Core", "applicant": "Brightwater Software", "files": {"net.py": HYBRID},
     "level": 3, "agility": "2026-09-01", "dates": ("2026-09-10", "2026-09-20", "2026-09-22")},
    {"product": "LinkBox", "applicant": "Kestrel Comms", "files": {"link.py": HYBRID, "sig.py": MLDSA},
     "level": 3, "agility": "2026-08-01", "dates": ("2026-09-01", "2026-09-05", "2026-09-06")},
]


# Harbour Radar's SeaWatch: surveyed on fresh evidence at least every 120 days since its 2025 certificate
# As Q-Day nears, its legacy RSA export scores Critical: the July 2026 run opens a 90-day fix window,
# and Harbour removes the RSA export before the October run, which closes it.
SEAWATCH_SURVEYS = ["2025-05-14", "2025-08-31", "2025-12-14", "2026-03-31", "2026-07-14", "2026-10-05",
                    "2026-12-13"]
SEAWATCH_FIXED = "2026-10-05"


def run(*args) -> None:
    rc = main([str(a) for a in args])
    if rc != 0:
        raise SystemExit(f"step failed ({rc}): qr {' '.join(map(str, args))}")


def review_all(work: Path, scan: Path, out: Path, key: str) -> None:
    sheet = work / f"{scan.name}.csv"
    run("review-sheet", scan, "--out", sheet)
    rows = list(csv.DictReader(io.StringIO(sheet.read_text())))
    for r in rows:
        r["decision"] = "accept-risk" if r["status"] == "broken" else "confirm"
        r["reviewer"] = "Supplier security lead"
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(rows[0]))
    w.writeheader()
    w.writerows(rows)
    sheet.write_text(buf.getvalue())
    run("apply-review", scan, sheet, "--out", out, "--key", key)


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
        if s["files"] is None:
            shutil.copytree(HERE / "fieldlink", src)
            app = json.loads((HERE / s["app"]).read_text())
        else:
            (src / "src").mkdir(parents=True)
            for name, text in s["files"].items():
                (src / "src" / name).write_text(text)
            app = {"applicant": s["applicant"] + " (fictional)", "scope": [s["product"]], "level_sought": s["level"],
                   "owner": {"name": "Head of Engineering"}, "policy": {"ref": "Crypto policy v1"},
                   "data_classes": [{"name": "Programme data", "secrecy_years": 10}],
                   "monitoring": {"enrolled": True}, "advisers": []}
            if s.get("agility"):
                app["agility"] = json.loads(json.dumps(AGILE))
                app["agility"]["swap_test"]["date"] = s["agility"]
        scan_d, assess_d, decide_d = s["dates"]
        years = max(c["secrecy_years"] for c in app["data_classes"])
        run("scan", src, "--asset", s["product"], "--secrecy-years", years, "--as-of", scan_d,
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

    # register entries go in date order: publications, and Harbour Radar's routine surveillance runs.
    # QRbD v0.9 7.4: a certificate with no fresh evidence for 120 days counts as suspended, so the 2025
    # SeaWatch certificate stays valid only because SeaWatch is rescanned and surveyed every few months.
    events = [(s["dates"][2], "publish", s) for s in SUPPLIERS]
    events += [(d, "survey", None) for d in SEAWATCH_SURVEYS]
    for when, kind, s in sorted(events, key=lambda e: e[0]):
        if kind == "publish":
            slug = s["product"].lower().replace(" ", "-")
            run("register", "publish", work / f"{slug}-certificate.json", "--register", reg, "--key", k["issuer"])
        else:
            if when == SEAWATCH_FIXED:  # the legacy RSA export has been migrated
                (work / "seawatch" / "src" / "old.py").unlink()
            rescan = work / f"seawatch-rescan-{when}"
            run("scan", work / "seawatch", "--asset", "SeaWatch", "--secrecy-years", 10, "--as-of", when,
                "--key", k["collector"], "--out", rescan)
            run("surveil", certs["SeaWatch"], "--bundle", rescan, "--register", reg, "--as-of", when,
                "--key", k["issuer"])

    # Kestrel's LinkBox regresses: a new RSA key path appears, and surveillance opens a fix window
    (work / "linkbox" / "src" / "fallback.py").write_text(RSA)
    run("scan", work / "linkbox", "--asset", "LinkBox", "--as-of", "2026-12-14", "--key", k["collector"],
        "--out", work / "linkbox-rescan")
    run("surveil", certs["LinkBox"], "--bundle", work / "linkbox-rescan", "--register", reg,
        "--as-of", "2026-12-15", "--key", k["issuer"])

    programme = {
        "prime": "Example Primes plc (fictional)",
        "programme": "Project KESTREL (fictional)",
        "requirements": [{"level": 1, "by": "2026-06-30"}, {"level": 2, "by": "2027-12-31"},
                         {"level": 3, "by": "2028-12-31"}, {"level": 4, "by": "2031-12-31"}],
        "suppliers": [
            {"id": "S1", "name": "Example Avionics", "tier": 1, "supplies": ["FieldLink"], "criticality": 5,
             "certificate": certs["FieldLink"]},
            {"id": "S1a", "name": "Northgate Crypto Modules", "tier": 2, "parent": "S1",
             "supplies": ["HSM firmware"], "criticality": 4, "certificate": certs["HSM firmware"]},
            {"id": "S2", "name": "Harbour Radar Systems", "tier": 1, "supplies": ["SeaWatch"], "criticality": 4,
             "certificate": certs["SeaWatch"]},
            {"id": "S3", "name": "Brightwater Software", "tier": 1, "supplies": ["MissionPlanner"],
             "criticality": 3, "certificate": certs["MissionPlanner Core"]},
            {"id": "S4", "name": "Kestrel Comms", "tier": 1, "supplies": ["LinkBox"], "criticality": 5,
             "certificate": certs["LinkBox"]},
            {"id": "S4a", "name": "Tor Logistics", "tier": 2, "parent": "S4", "supplies": ["Spares tracking"],
             "criticality": 2,
             "no_crypto": {"reason": "Paper and spreadsheet spares tracking; no software or data links supplied",
                           "approved_by": "Programme security lead", "review_by": "2027-06-30"}},
            {"id": "S5", "name": "Old Mill Engineering", "tier": 1, "supplies": ["Harness kits"],
             "criticality": 1, "certificate": "QRBD-2026-0000000000"},
        ],
    }
    (out / "programme.json").write_text(json.dumps(programme, indent=2) + "\n")
    run("supply-chain", out / "programme.json", "--register", reg,
        "--issuer-pub", k["issuer"].replace(".key", ".pub"),
        "--bundle", f"S1={bundles['FieldLink']}", "--bundle", f"S1a={bundles['HSM firmware']}",
        "--bundle", f"S2={bundles['SeaWatch']}",
        "--as-of", "2026-12-20", "--out", out / "view")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    build(Path(sys.argv[1]))
