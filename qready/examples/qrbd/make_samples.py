"""Rebuild examples/qrbd/sample/ (assessment, certificate, refusal, register) through the real commands.

    python3 examples/qrbd/make_samples.py OUT_DIR

The applicant, FieldLink and every name here are fictional. Keys are made fresh in OUT_DIR/keys and are
not part of the sample: copy only assessment.json, certificate.json, refusal.json and register/.
"""

from __future__ import annotations

import csv
import io
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))
from qready.cli import main  # noqa: E402


def run(*args) -> None:
    rc = main([str(a) for a in args])
    if rc != 0:
        raise SystemExit(f"step failed ({rc}): qr {' '.join(map(str, args))}")


def scan(src: Path, out: Path, as_of: str, key: str) -> None:
    run("scan", src, "--asset", "FieldLink", "--impact", 4, "--secrecy-years", 15, "--exposure", "external",
        "--as-of", as_of, "--key", key, "--out", out)


def build(out: Path) -> None:
    if out.exists() and any(out.iterdir()):
        raise SystemExit(f"{out} is not empty")
    work, keys = out / "work", out / "keys"
    work.mkdir(parents=True)
    k = {r: str(keys / f"{r}.key") for r in ("collector", "assessor", "issuer")}
    src = work / "fieldlink"
    shutil.copytree(HERE / "fieldlink", src)
    app = HERE / "application.json"

    # evidence: a scan, reviewed in full by the supplier's security lead
    scan(src, work / "scan", "2026-12-01", k["collector"])
    sheet = work / "sheet.csv"
    run("review-sheet", work / "scan", "--out", sheet)
    rows = list(csv.DictReader(io.StringIO(sheet.read_text())))
    for r in rows:
        r["decision"] = "accept-risk" if r["status"] == "broken" else "confirm"
        r["reviewer"] = "Supplier security lead"
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(rows[0]))
    w.writeheader()
    w.writerows(rows)
    sheet.write_text(buf.getvalue())
    run("apply-review", work / "scan", sheet, "--out", work / "reviewed", "--key", k["collector"])

    common = ["--assessor", "R. Okafor", "--as-of", "2026-12-10", "--key", k["assessor"]]
    # a refusal: the unreviewed scan, with no sample rescan
    run("assess", app, "--bundle", work / "scan", *common, "--out", work / "early-assessment.json")
    decide = ["--assessor-pub", k["assessor"].replace(".key", ".pub"), "--panel", "M. Hughes",
              "--as-of", "2026-12-12", "--key", k["issuer"]]
    run("certify", work / "early-assessment.json", *decide, "--decision", "refuse", "--out", out / "refusal.json")
    # the certificate: reviewed evidence and a sample rescan
    run("assess", app, "--bundle", work / "reviewed", "--resample", f"{work / 'reviewed'}={src}", *common,
        "--out", out / "assessment.json")
    run("certify", out / "assessment.json", *decide, "--decision", "approve", "--out", out / "certificate.json")
    run("register", "publish", out / "certificate.json", "--register", out / "register", "--key", k["issuer"])

    # surveillance: a routine run, then a regression adds RSA key generation and opens a fix window
    scan(src, work / "rescan-1", "2027-02-01", k["collector"])
    cert_id = __import__("json").loads((out / "certificate.json").read_text())["payload"]["certificate_id"]
    run("surveil", cert_id, "--bundle", work / "rescan-1", "--register", out / "register", "--as-of", "2027-02-02",
        "--key", k["issuer"])
    (src / "src" / "rsa_fallback.py").write_text(
        "from cryptography.hazmat.primitives.asymmetric import rsa\n"
        "k = rsa.generate_private_key(public_exponent=65537, key_size=2048)\n")
    scan(src, work / "rescan-2", "2027-03-01", k["collector"])
    run("surveil", cert_id, "--bundle", work / "rescan-2", "--register", out / "register", "--as-of", "2027-03-02",
        "--key", k["issuer"])


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    build(Path(sys.argv[1]))
