"""`qr`: the Q-Ready prototype command line.

    qr scan [PATH] [--endpoint tls://host:443 ...] --asset NAME [--impact 4 --secrecy-years 25 --exposure external ...] --out DIR
    qr review-sheet DIR [--out sheet.csv]
    qr apply-review DIR sheet.csv --out NEWDIR
    qr verify DIR [--pubkey FILE]
    qr keygen [--key FILE]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

from . import __version__, cbom, evidence, probe, report, review, risk
from .models import DEFAULT_MIGRATION_YEARS, EXPOSURES, AssetProfile, Finding
from .scanners import code, config, deps, pki


def _cmd_keygen(args) -> int:
    key, created = evidence.load_or_create_key(Path(args.key))
    pub = evidence.public_raw(key)
    print(("Created" if created else "Using existing") + f" collector key {evidence.key_id(pub)} at {args.key}")
    return 0


def _cmd_scan(args) -> int:
    target = Path(args.path) if args.path else None
    endpoints = args.endpoint or []
    if target is None and not endpoints:
        print("error: give a folder to scan, one or more --endpoint, or both", file=sys.stderr)
        return 2
    if target is not None and not target.exists():
        print(f"error: {target} does not exist", file=sys.stderr)
        return 2
    for spec in endpoints:
        probe.parse_endpoint(spec)  # fail early on a malformed endpoint (ValueError -> rc 2)
    asset = AssetProfile(name=args.asset, impact=args.impact, secrecy_years=args.secrecy_years,
                         exposure=args.exposure, component_kind=args.component_kind)
    as_of = date.fromisoformat(args.as_of) if args.as_of else date.today()
    out = Path(args.out)
    if out.exists() and any(out.iterdir()):
        print(f"error: output folder {out} is not empty", file=sys.stderr)
        return 2
    out.mkdir(parents=True, exist_ok=True)

    started = datetime.now(timezone.utc)
    key, created = evidence.load_or_create_key(Path(args.key))
    if created:
        print(f"Created a new collector key at {args.key}")

    snippets = not args.no_snippets
    findings = []
    if target is not None:
        findings += (code.scan(target, snippets=snippets) + pki.scan(target)
                     + config.scan(target, snippets=snippets) + deps.scan(target, snippets=snippets))
    findings += probe.scan(endpoints, timeout=args.timeout)
    review.assign_ids(findings, target)
    extra = {}
    if args.reviews:
        sheet = Path(args.reviews).read_text(encoding="utf-8")
        counts = review.apply(findings, review.read_sheet(sheet))
        extra["reviews.csv"] = sheet
        print(f"Carried forward {counts.get('reviewed', 0)} earlier decisions"
              + (f"; {counts['unmatched']} no longer match a finding (fixed or moved)" if counts.get("unmatched") else ""))

    label = ", ".join(([target.resolve().name] if target else []) + endpoints)
    meta = {"target": label, "commit": evidence.git_commit(target) if target else None}
    options = {"snippets": snippets, "as_of": as_of.isoformat(), "model_version": risk.MODEL_VERSION,
               "asset_profile": {"impact": asset.impact, "secrecy_years": asset.secrecy_years,
                                 "exposure": asset.exposure, "component_kind": asset.component_kind}}
    manifest = _emit(out, findings, asset, as_of, meta, key, started, options, target, endpoints, extra)
    _print_summary(label, findings, out, manifest)
    return 0


def _emit(out, findings, asset, as_of, meta, key, started, options, target, endpoints, extra=None, parent=None):
    """Score, then write findings.jsonl, cbom.json, report.pdf and any extra files, and sign them."""
    risk.score_all(findings, asset, as_of)
    with (out / "findings.jsonl").open("w", encoding="utf-8") as fh:
        for f in findings:
            fh.write(json.dumps(f.to_dict(), sort_keys=True, ensure_ascii=False) + "\n")
    (out / "cbom.json").write_text(json.dumps(cbom.build(findings, asset.name), indent=2) + "\n", encoding="utf-8")
    for name, text in (extra or {}).items():
        (out / name).write_text(text, encoding="utf-8")
    meta = dict(meta, key_id=evidence.key_id(evidence.public_raw(key)),
                parent=parent["bundle_id"] if parent else None)
    report.build(out / "report.pdf", findings, asset, as_of, meta)
    return evidence.write_bundle(out, key, target, asset.name, started, options, endpoints, parent)


def _print_summary(label, findings, out, manifest):
    live = [f for f in findings if not f.dismissed]
    bands = Counter(f.band for f in live)
    dismissed = len(findings) - len(live)
    print(f"Scanned {label} -> {len(live)} findings "
          f"(Critical {bands['Critical']}, High {bands['High']}, Medium {bands['Medium']}, Low {bands['Low']})"
          + (f", {dismissed} dismissed" if dismissed else ""))
    print(f"Wrote report.pdf, cbom.json, findings.jsonl to {out}; signed manifest {manifest['bundle_id']} "
          f"with {manifest['collector']['key_id']}")


def _load_bundle(scan_dir: Path, pubkey: str | None):
    problems = evidence.verify_bundle(scan_dir, Path(pubkey).read_bytes() if pubkey else None)
    if problems:
        raise ValueError(f"{scan_dir} does not verify: " + "; ".join(problems))
    manifest_bytes = (scan_dir / evidence.MANIFEST).read_bytes()
    manifest = json.loads(manifest_bytes)
    findings = [Finding.from_dict(json.loads(line))
                for line in (scan_dir / "findings.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
    return manifest, manifest_bytes, findings


def _cmd_review_sheet(args) -> int:
    _, _, findings = _load_bundle(Path(args.scan), args.pubkey)
    sheet = review.write_sheet(findings)
    if args.out == "-":
        sys.stdout.write(sheet)
    else:
        Path(args.out).write_text(sheet, encoding="utf-8")
        print(f"Wrote a review sheet for {len(findings)} findings to {args.out}. Fill in decision "
              f"({' / '.join(review.DECISIONS)}), exposure, note and reviewer, then run qr apply-review.")
    return 0


def _cmd_apply_review(args) -> int:
    scan_dir, out = Path(args.scan), Path(args.out)
    if out.exists() and any(out.iterdir()):
        print(f"error: output folder {out} is not empty", file=sys.stderr)
        return 2
    manifest, manifest_bytes, findings = _load_bundle(scan_dir, args.pubkey)
    sheet = Path(args.sheet).read_text(encoding="utf-8")
    counts = review.apply(findings, review.read_sheet(sheet))
    if counts.get("unmatched"):
        raise ValueError(f"{counts['unmatched']} review rows name findings that are not in this scan")
    opts = manifest["options"]
    prof = opts["asset_profile"]
    asset = AssetProfile(name=manifest["asset_ref"], impact=prof["impact"], secrecy_years=prof["secrecy_years"],
                         exposure=prof["exposure"], component_kind=prof["component_kind"])
    as_of = date.fromisoformat(opts["as_of"])
    out.mkdir(parents=True, exist_ok=True)
    key, _ = evidence.load_or_create_key(Path(args.key))
    tgt = manifest["target"]
    label = ", ".join(([tgt["locator"]] if tgt.get("locator") else []) + tgt.get("endpoints", []))
    parent = {"bundle_id": manifest["bundle_id"], "manifest_sha384": hashlib.sha384(manifest_bytes).hexdigest()}
    options = dict(opts, model_version=risk.MODEL_VERSION,
                   review={k: counts.get(k, 0) for k in ("reviewed", "total", *review.DECISIONS, "exposure")})
    meta = {"target": label, "commit": tgt.get("git_commit")}
    new = _emit(out, findings, asset, as_of, meta, key, datetime.now(timezone.utc), options,
                tgt.get("locator"), tgt.get("endpoints", []), {"reviews.csv": sheet}, parent)
    print(f"Applied {counts.get('reviewed', 0)} decisions and {counts.get('exposure', 0)} exposure overrides "
          f"to {counts['total']} findings")
    _print_summary(label, findings, out, new)
    return 0


def _cmd_verify(args) -> int:
    trusted = Path(args.pubkey).read_bytes() if args.pubkey else None
    problems = evidence.verify_bundle(Path(args.dir), trusted)
    if problems:
        for p in problems:
            print(f"FAIL: {p}")
        return 1
    note = "" if trusted else " (against the key inside the bundle; pass --pubkey to pin a trusted key)"
    print(f"OK: signature and all file hashes verify{note}")
    return 0


def build_parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(prog="qr", description="Q-Ready prototype: quantum-vulnerable crypto scanner.")
    ap.add_argument("--version", action="version", version=f"qready {__version__}")
    sub = ap.add_subparsers(dest="cmd", required=True)

    kg = sub.add_parser("keygen", help="create (or show) the collector's ML-DSA-65 signing key")
    kg.add_argument("--key", default=str(evidence.DEFAULT_KEY))
    kg.set_defaults(func=_cmd_keygen)

    sc = sub.add_parser("scan", help="scan a folder (code, certificates, configs, dependencies) and/or live endpoints")
    sc.add_argument("path", nargs="?", help="folder or file to scan")
    sc.add_argument("--endpoint", action="append", metavar="tls://HOST:PORT|ssh://HOST:PORT",
                    help="probe a live server's key exchange (repeatable); only probe systems you are authorised to test")
    sc.add_argument("--timeout", type=float, default=probe.TIMEOUT, help="seconds per endpoint probe (default 8)")
    sc.add_argument("--asset", required=True, help="name of the product or system")
    sc.add_argument("--impact", type=float, default=3.0, help="I: impact if its crypto fails, 1 to 5 (default 3)")
    sc.add_argument("--secrecy-years", type=int, default=10, help="x: years the data must stay secret (default 10)")
    sc.add_argument("--exposure", choices=EXPOSURES, default="internal")
    sc.add_argument("--component-kind", choices=tuple(DEFAULT_MIGRATION_YEARS), default="application")
    sc.add_argument("--as-of", help="score as of this date, YYYY-MM-DD (default today)")
    sc.add_argument("--no-snippets", action="store_true", help="do not keep code snippets in the evidence")
    sc.add_argument("--key", default=str(evidence.DEFAULT_KEY))
    sc.add_argument("--out", required=True, help="empty output folder")
    sc.add_argument("--reviews", help="review sheet from an earlier scan: carry its decisions forward by finding ID")
    sc.set_defaults(func=_cmd_scan)

    rs = sub.add_parser("review-sheet", help="write a CSV review sheet for a scan, for an assessor to fill in")
    rs.add_argument("scan", help="scan output folder")
    rs.add_argument("--out", default="-", help="CSV file to write (default: standard output)")
    rs.add_argument("--pubkey", help="trusted collector public key to verify the scan with")
    rs.set_defaults(func=_cmd_review_sheet)

    ar = sub.add_parser("apply-review", help="apply a filled-in review sheet: writes a new signed bundle")
    ar.add_argument("scan", help="scan output folder (left unchanged)")
    ar.add_argument("sheet", help="filled-in review sheet (CSV)")
    ar.add_argument("--out", required=True, help="empty output folder for the reviewed bundle")
    ar.add_argument("--pubkey", help="trusted collector public key to verify the scan with")
    ar.add_argument("--key", default=str(evidence.DEFAULT_KEY), help="signing key for the reviewed bundle")
    ar.set_defaults(func=_cmd_apply_review)

    vf = sub.add_parser("verify", help="check a scan folder's signature and hashes")
    vf.add_argument("dir")
    vf.add_argument("--pubkey", help="trusted collector public key file (raw ML-DSA-65)")
    vf.set_defaults(func=_cmd_verify)
    return ap


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
