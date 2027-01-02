"""`qr`: the Q-Ready prototype command line.

    qr scan [PATH] [--endpoint tls://host:443 ...] --asset NAME [--impact 4 --secrecy-years 25 --exposure external ...] --out DIR
    qr review-sheet DIR [--out sheet.csv]
    qr sign-review DIR sheet.csv --name NAME [--role reviewer|checker] --out SIGNOFF.json
    qr apply-review DIR sheet.csv --out NEWDIR [--signoff SIGNOFF.json ... --roster ROSTER.json --require-signoff]
    qr verify DIR [--pubkey FILE]
    qr keygen [--key FILE]

QRbD certification (see certify.py):
    qr assess APPLICATION.json --bundle DIR [--bundle DIR ...] --assessor NAME [--resample DIR=SOURCE] --out A.json
    qr certify A.json --assessor-pub FILE --panel NAME --decision approve|refuse --out CERT.json
    qr certify A.json ... --appeal-of REFUSAL.json        (an appeal, within 30 days, by another panel)
    qr register publish CERT.json --register REGDIR
    qr register status CERT_ID --register REGDIR
    qr register verify --register REGDIR [--issuer-pub FILE]
    qr register withdraw CERT_ID --reason TEXT --register REGDIR
    qr surveil CERT_ID --bundle DIR [...] --register REGDIR
    qr gate SCAN [--baseline DIR] [--policy POLICY.json] [--out DIR]
    qr progress --bundle DIR --bundle DIR [...] [--target YYYY-MM-DD] --out DIR
    qr supply-chain PROGRAMME.json --register REGDIR [--bundle SUPPLIER_ID=DIR ...] --out DIR
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from collections import Counter
from datetime import date, datetime, timezone
from pathlib import Path

from . import __version__, cbom, certify, evidence, probe, report, review, risk, signoff, supply
from . import plan as migration_plan
from . import gate, progress
from .models import DEFAULT_MIGRATION_YEARS, EXPOSURES, AssetProfile, Finding
from .scanners import (binary, code, config, deps, pki, recording_read_failures, rel_path, skipped_folders,
                       unread_files)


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
    extra_binaries = None
    read_failures: dict[Path, str] = {}
    if target is not None:
        with recording_read_failures() as read_failures:
            findings += (code.scan(target, snippets=snippets) + pki.scan(target)
                         + config.scan(target, snippets=snippets) + deps.scan(target, snippets=snippets))
            if not args.no_binaries:
                inventory: list[dict] = []
                findings += binary.scan(target, snippets=snippets, inventory=inventory)
                if inventory:
                    extra_binaries = json.dumps(inventory, indent=2) + "\n"
    findings += probe.scan(endpoints, timeout=args.timeout)
    review.assign_ids(findings, target)
    extra = {"binaries.json": extra_binaries} if extra_binaries else {}
    if args.reviews:
        sheet = Path(args.reviews).read_text(encoding="utf-8")
        counts = review.apply(findings, review.read_sheet(sheet), scored=False)
        extra["reviews.csv"] = sheet
        print(f"Carried forward {counts.get('reviewed', 0)} earlier decisions"
              + (f"; {counts['unmatched']} no longer match a finding (fixed or moved)" if counts.get("unmatched") else ""))

    label = ", ".join(([target.resolve().name] if target else []) + endpoints)
    skipped = skipped_folders(target) if target is not None else []
    listed = {s["path"] for s in skipped}
    skipped += [{"path": rel, "reason": why} for rel, why in
                sorted((rel_path(target, p), why) for p, why in read_failures.items()) if rel not in listed]
    meta = {"target": label, "commit": evidence.git_commit(target) if target else None, "skipped": skipped}
    options = {"snippets": snippets, "binaries": not args.no_binaries, "as_of": as_of.isoformat(),
               "skipped": skipped,
               "model_version": risk.MODEL_VERSION,
               "asset_profile": {"impact": asset.impact, "secrecy_years": asset.secrecy_years,
                                 "exposure": asset.exposure, "component_kind": asset.component_kind}}
    manifest = _emit(out, findings, asset, as_of, meta, key, started, options, target, endpoints, extra)
    _print_summary(label, findings, out, manifest)
    if skipped:
        unread = unread_files(skipped)
        print(f"Not scanned: {len(skipped) - unread} folder(s) left out, {unread} file(s) could not be read: "
              + "; ".join(f"{s['path']} ({s['reason']})" for s in skipped[:8])
              + ("; ..." if len(skipped) > 8 else "") + ". The full list is in the report and the manifest.")
    return 0


def _emit(out, findings, asset, as_of, meta, key, started, options, target, endpoints, extra=None, parent=None):
    """Score, then write findings.jsonl, cbom.json, report.pdf and any extra files, and sign them."""
    risk.score_all(findings, asset, as_of)
    with (out / "findings.jsonl").open("w", encoding="utf-8") as fh:
        for f in findings:
            fh.write(json.dumps(f.to_dict(), sort_keys=True, ensure_ascii=False) + "\n")
    (out / "cbom.json").write_text(json.dumps(cbom.build(findings, asset.name), indent=2) + "\n", encoding="utf-8")
    work = migration_plan.build([f for f in findings if not f.dismissed])
    (out / "plan.json").write_text(json.dumps({"asset": asset.name, "as_of": as_of.isoformat(), "items": work},
                                              indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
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
    print(f"Wrote report.pdf, cbom.json, plan.json, findings.jsonl to {out}; signed manifest {manifest['bundle_id']} "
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
    rows = review.read_sheet(sheet)
    signed = None
    if args.signoff or args.require_signoff:
        # Check against the scan's own bands, before the decisions change any score.
        roster_doc = certify.load_json(Path(args.roster)) if args.roster else None
        docs = [certify.load_json(Path(p)) for p in args.signoff or []]
        signed = signoff.check(sheet, rows, findings, manifest["bundle_id"],
                               hashlib.sha384(manifest_bytes).hexdigest(), docs,
                               signoff.load_roster(roster_doc) if roster_doc else None)
        if signed["problems"]:
            raise ValueError("review sign-off incomplete: " + "; ".join(signed["problems"]))
    counts = review.apply(findings, rows)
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
    review_opts = {k: counts.get(k, 0) for k in ("reviewed", "total", *review.DECISIONS, "exposure")}
    review_opts["signed"] = signed is not None
    if signed:
        review_opts.update(signers=signed["signers"], two_person=signed["two_person"], rostered=signed["rostered"])
    options = dict(opts, model_version=risk.MODEL_VERSION, review=review_opts)
    meta = {"target": label, "commit": tgt.get("git_commit"), "signoff": signed, "skipped": opts.get("skipped", [])}
    extra = {"reviews.csv": sheet}
    if (scan_dir / "binaries.json").exists():  # verified with the parent bundle above
        extra["binaries.json"] = (scan_dir / "binaries.json").read_text(encoding="utf-8")
    if signed:
        extra[signoff.SIGNOFF_FILE] = json.dumps({"signoffs": docs, "roster": roster_doc}, indent=2,
                                                 ensure_ascii=False) + "\n"
    new = _emit(out, findings, asset, as_of, meta, key, datetime.now(timezone.utc), options,
                tgt.get("locator"), tgt.get("endpoints", []), extra, parent)
    print(f"Applied {counts.get('reviewed', 0)} decisions and {counts.get('exposure', 0)} exposure overrides "
          f"to {counts['total']} findings")
    print("Review " + (signoff.summary_line(signed) if signed else "not signed (no --signoff given)"))
    _print_summary(label, findings, out, new)
    return 0


def _cmd_sign_review(args) -> int:
    manifest, manifest_bytes, _ = _load_bundle(Path(args.scan), args.pubkey)
    sheet = Path(args.sheet).read_text(encoding="utf-8")
    key, created = evidence.load_or_create_key(Path(args.key))
    if created:
        print(f"Created a new reviewer key at {args.key}")
    on = date.fromisoformat(args.as_of) if args.as_of else date.today()
    doc = signoff.sign(sheet, review.read_sheet(sheet), manifest, manifest_bytes, args.name, args.role, key, on)
    certify.write_json(Path(args.out), doc)
    n = len(doc["payload"]["decided"])
    print(f"{doc['payload']['signer']} signed the sheet as {args.role}"
          + (f" for {n} decision{'s' if n != 1 else ''}" if args.role == "reviewer" else "")
          + f" with {doc['signature']['key_id']}; wrote {args.out}")
    print(f"Public key for a roster: {doc['signature']['public_key'][:24]}... (full value in the sign-off)")
    return 0


def _cmd_gate(args) -> int:
    trusted = Path(args.pubkey).read_bytes() if args.pubkey else None
    current = certify.Bundle(Path(args.scan), trusted)
    baseline = certify.Bundle(Path(args.baseline), trusted) if args.baseline else None
    policy = gate.load_policy(Path(args.policy) if args.policy else None)
    on = date.fromisoformat(args.as_of) if args.as_of else date.today()
    result = gate.evaluate(current, baseline, policy, on)
    if args.out:
        gate.write(Path(args.out), current, result)
    for line in gate.summary_lines(result):
        print(line)
    if args.out:
        print(f"Wrote gate.json and gate.sarif to {args.out}")
    return 0 if result["passed"] else 1


def _cmd_progress(args) -> int:
    out = Path(args.out)
    if out.exists() and any(out.iterdir()):
        print(f"error: output folder {out} is not empty", file=sys.stderr)
        return 2
    trusted = Path(args.pubkey).read_bytes() if args.pubkey else None
    bundles = [certify.Bundle(Path(b), trusted) for b in args.bundle]
    view = progress.build(bundles, date.fromisoformat(args.target) if args.target else None)
    out.mkdir(parents=True, exist_ok=True)
    (out / "progress.json").write_text(json.dumps(view, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    progress.build_pdf(out / "progress.pdf", view)
    for line in progress.summary_lines(view):
        print(line)
    print(f"Wrote progress.pdf and progress.json to {out}")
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


def _day(value: str | None) -> date:
    return date.fromisoformat(value) if value else date.today()


def _key(path: str, role: str):
    key, created = evidence.load_or_create_key(Path(path))
    if created:
        print(f"Created a new {role} key {evidence.key_id(evidence.public_raw(key))} at {path}")
    return key


def _cmd_assess(args) -> int:
    on = _day(args.as_of)
    app = certify.load_json(Path(args.application))
    trusted = Path(args.collector_pub).read_bytes() if args.collector_pub else None
    bundles = [certify.Bundle(Path(b), trusted) for b in args.bundle]
    samples = []
    for spec in args.resample or []:
        bdir, sep, src = spec.partition("=")
        match = [b for b in bundles if b.path == Path(bdir)]
        if not sep or not match:
            raise ValueError(f"--resample {spec!r}: use BUNDLE_DIR=SOURCE_DIR with a bundle given by --bundle")
        samples.append(certify.resample(match[0], Path(src)))
    suppliers = certify.all_status(Path(args.register), on) if args.register else None
    payload = certify.assess(app, bundles, args.assessor, on, samples, suppliers)
    doc = certify.sign_doc(payload, _key(args.key, "assessor"), "assessor")
    certify.write_json(Path(args.out), doc)
    sought = app["level_sought"]
    print(f"Assessed {app['applicant']} for level {sought} ({certify.LEVELS[sought]}): "
          f"evidence supports level {payload['level_met']}"
          + (f" ({certify.LEVELS[payload['level_met']]})" if payload["level_met"] else " (no level)"))
    for c in payload["checks"]:
        if c["level"] <= max(sought, payload["level_met"] + 1):
            flag = ("ok  " if c["met"] else "note") if c.get("advisory") else ("ok  " if c["met"] else "GAP ")
            print(f"  L{c['level']} {flag} {c['requirement']}"
                  + (f": {c['detail']}" if c["detail"] else ""))
    print(f"Signed assessment written to {args.out}. A panel member (not {args.assessor}) decides with qr certify.")
    return 0


def _cmd_certify(args) -> int:
    on = _day(args.as_of)
    doc = certify.load_json(Path(args.assessment))
    key = _key(args.key, "issuer")
    appeal = certify.load_json(Path(args.appeal_of)) if args.appeal_of else None
    payload = certify.decide(doc, Path(args.assessor_pub).read_bytes(), args.panel, args.decision, on, args.level,
                             appeal_of=appeal, issuer_pub=certify.evidence.public_raw(key) if appeal else None)
    signed = certify.sign_doc(payload, key, "issuer")
    if appeal:
        print(f"Appeal against the refusal of {payload['appeal_of']['refused']} "
              f"(panel {payload['appeal_of']['refusing_panel']}), heard by {args.panel}.")
    certify.write_json(Path(args.out), signed)
    if payload["type"] == "qrbd-refusal":
        print(f"Refused. {len(payload['gaps'])} gap(s) listed in {args.out}:")
        for g in payload["gaps"]:
            print(f"  L{g['level']} {g['requirement']}" + (f": {g['detail']}" if g["detail"] else ""))
    else:
        print(f"Issued {payload['certificate_id']}: {payload['applicant']}, level {payload['level']} "
              f"({payload['level_name']}), valid to {payload['expires']}. Publish it with qr register publish.")
        ex = payload["legacy_exceptions"]
        if ex["count"]:
            print(f"  {ex['count']} legacy exception(s), the last ending {ex['latest_end']}; shown on the certificate.")
    return 0


def _cmd_register(args) -> int:
    reg = Path(args.register)
    if args.action == "publish":
        entry = certify.publish(reg, certify.load_json(Path(args.target)), _key(args.key, "issuer"))
        print(f"Published {entry['payload']['certificate_id']} as register entry {entry['payload']['seq']}; "
              f"index at {reg / 'index.html'}")
        return 0
    if args.action == "verify":
        problems = certify.verify_register(reg, Path(args.issuer_pub).read_bytes() if args.issuer_pub else None)
        for p in problems:
            print(f"FAIL: {p}")
        if not problems:
            n = len(certify.read_register(reg))
            print(f"OK: {n} entries, every signature and the hash chain verify"
                  + ("" if args.issuer_pub else " (against the register's own issuer.pub; pass --issuer-pub to pin it)"))
        return 1 if problems else 0
    if not args.target:
        raise ValueError("give a certificate ID")
    if args.action == "withdraw":
        entry = certify.withdraw(reg, args.target, _key(args.key, "issuer"), _day(args.as_of), args.reason or "")
        print(f"Withdrew {args.target} (register entry {entry['payload']['seq']}): {entry['payload']['reason']}")
        return 0
    st = certify.status(reg, args.target, _day(args.as_of))
    if st is None:
        print(f"{args.target}: not on the register")
        return 1
    print(f"{st['certificate_id']}: {st['status'].upper()}" + (f" (fix by {st['fix_by']})" if st["fix_by"] else "")
          + (f" ({st['reason']})" if st["reason"] else ""))
    print(f"  {st['applicant']}; scope {', '.join(st['scope'])}; level {st['level']} {st['level_name']}; "
          f"issued {st['issued']}, expires {st['expires']}")
    print(f"  last evidence {st['evidence_as_of']}; fresh evidence due every {certify.EVIDENCE_MAX_AGE_DAYS} days, "
          f"suspended after {certify.EVIDENCE_LAPSE_DAYS}")
    for h in st["history"]:
        print(f"  {h}")
    return 0 if st["status"] in ("active", "fix-window") else 1


def _cmd_surveil(args) -> int:
    on = _day(args.as_of)
    trusted = Path(args.collector_pub).read_bytes() if args.collector_pub else None
    bundles = [certify.Bundle(Path(b), trusted) for b in args.bundle]
    entry = certify.surveil(Path(args.register), args.certificate, bundles, _key(args.key, "issuer"), on)
    st = certify.status(Path(args.register), args.certificate, on)
    p = entry["payload"]
    print(f"{args.certificate}: {p['event']}" + (f", fix by {p['fix_by']}" if p.get("fix_by") else "")
          + (f"; {len(p['findings'])} critical finding(s)" if p["findings"] else "") + f"; now {st['status']}")
    return 0


def _cmd_supply_chain(args) -> int:
    on = _day(args.as_of)
    reg = Path(args.register)
    problems = certify.verify_register(reg, Path(args.issuer_pub).read_bytes() if args.issuer_pub else None)
    if problems:
        raise ValueError("register does not verify: " + "; ".join(problems))
    prog = supply.load_programme(Path(args.programme))
    supplies = {s["id"]: s.get("supplies", []) for s in prog["suppliers"]}
    trusted = Path(args.collector_pub).read_bytes() if args.collector_pub else None
    bundles = {}
    for spec in args.bundle or []:
        sid, sep, bdir = spec.partition("=")
        if not sep or sid not in supplies:
            raise ValueError(f"--bundle {spec!r}: use SUPPLIER_ID=BUNDLE_DIR with an id from the programme")
        b = certify.Bundle(Path(bdir), trusted)
        if b.asset not in supplies[sid]:
            raise ValueError(f"bundle {bdir} is for {b.asset!r}, which supplier {sid} does not supply")
        if sid in bundles:
            raise ValueError(f"supplier {sid}: one bundle each in this prototype")
        bundles[sid] = b
    view = supply.build_view(prog, reg, on, bundles)
    out = Path(args.out)
    if out.exists() and any(out.iterdir()):
        print(f"error: output folder {out} is not empty", file=sys.stderr)
        return 2
    out.mkdir(parents=True, exist_ok=True)
    (out / "supply-chain.json").write_text(supply.write_json(view), encoding="utf-8")
    (out / "suppliers.csv").write_text(supply.write_csv(view), encoding="utf-8")
    supply.build_pdf(out / "supply-chain.pdf", view)
    s = view["summary"]
    print(f"{view['programme']}: {s['meets_next']}/{s['counted']} suppliers meet the next requirement "
          f"({round(s['weighted_readiness'] * 100)}% weighted by criticality); "
          + ", ".join(f"{n} {k}" for k, n in sorted(s["standing"].items())))
    for a in view["actions"][:5]:
        print(f"  {a['supplier']}: {a['action']}")
    print(f"Wrote supply-chain.pdf, supply-chain.json and suppliers.csv to {out}")
    return 0


def _cmd_lab(args) -> int:
    from . import lab
    out = Path(args.out)
    if out.exists() and any(out.iterdir()):
        print(f"error: output folder {out} is not empty", file=sys.stderr)
        return 2
    result = lab.run(args.rounds)
    key = _key(args.key, "collector")
    manifest = lab.write(out, result, key)
    for line in lab.summary_lines(result):
        print(line)
    print(f"Wrote lab.json to {out}; signed manifest {manifest['bundle_id']} with {manifest['collector']['key_id']}")
    return 0


def _cmd_serve(args) -> int:
    from . import server
    port = args.port if args.port is not None else int(os.environ.get("PORT", "8765"))
    srv = server.make_server(Path(args.workspace), Path(args.scan_root), port, args.bind, args.public,
                             args.writes_per_minute, args.keep, Path(args.supply) if args.supply else None)
    port = srv.server_address[1]
    where = (f"public demo for {', '.join(args.public)} on {args.bind}:{port}" if args.public
             else f"http://127.0.0.1:{port}/")
    print(f"Q-Platform API and console: {where} (workspace {args.workspace}, "
          f"scans limited to {Path(args.scan_root).resolve()}). Ctrl+C stops it.", flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()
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
    sc.add_argument("--no-binaries", action="store_true",
                    help="skip compiled code and firmware images (they are scanned by default)")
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
    ar.add_argument("--signoff", action="append", help="a reviewer's or checker's signed sign-off (repeatable)")
    ar.add_argument("--require-signoff", action="store_true",
                    help="refuse the review unless every decision is signed for")
    ar.add_argument("--roster", help="JSON pinning reviewer names to public keys")
    ar.set_defaults(func=_cmd_apply_review)

    sr = sub.add_parser("sign-review", help="sign a filled-in review sheet with your own key (reviewer or checker)")
    sr.add_argument("scan", help="the scan the sheet reviews")
    sr.add_argument("sheet", help="the filled-in review sheet (CSV), exactly as it will be applied")
    sr.add_argument("--name", required=True, help="your name, as written in the sheet's reviewer column")
    sr.add_argument("--role", choices=signoff.ROLES, default="reviewer",
                    help="reviewer: you made decisions in the sheet; checker: you checked someone else's")
    sr.add_argument("--key", default=str(evidence.DEFAULT_KEY.with_name("reviewer_mldsa65.key")),
                    help="your personal signing key (created on first use)")
    sr.add_argument("--as-of", help="date of the sign-off (YYYY-MM-DD)")
    sr.add_argument("--pubkey", help="trusted collector public key to verify the scan with")
    sr.add_argument("--out", required=True, help="sign-off file to write (JSON)")
    sr.set_defaults(func=_cmd_sign_review)

    gt = sub.add_parser("gate", help="CI gate: fail on new quantum-vulnerable cryptography against a baseline")
    gt.add_argument("scan", help="the signed scan of this change")
    gt.add_argument("--baseline", help="signed scan to compare with, usually the main branch's last scan")
    gt.add_argument("--policy", help="policy JSON: fail_on_new, fail_on_pq_removed, max_open, ignore_tests, allow")
    gt.add_argument("--pubkey", help="trusted collector public key to verify both scans with")
    gt.add_argument("--as-of", help="date to judge exception expiry by (default today)")
    gt.add_argument("--out", help="folder for gate.json and gate.sarif")
    gt.set_defaults(func=_cmd_gate)

    pg = sub.add_parser("progress", help="migration progress across two or more signed scans of one product")
    pg.add_argument("--bundle", action="append", required=True, help="a signed scan or reviewed bundle (repeatable)")
    pg.add_argument("--target", help="date the Critical and High findings must be gone by (YYYY-MM-DD)")
    pg.add_argument("--pubkey", help="trusted collector public key to verify every bundle with")
    pg.add_argument("--out", required=True, help="empty output folder")
    pg.set_defaults(func=_cmd_progress)

    vf = sub.add_parser("verify", help="check a scan folder's signature and hashes")
    vf.add_argument("dir")
    vf.add_argument("--pubkey", help="trusted collector public key file (raw ML-DSA-65)")
    vf.set_defaults(func=_cmd_verify)

    issuer_key = str(evidence.DEFAULT_KEY.with_name("issuer_mldsa65.key"))
    assessor_key = str(evidence.DEFAULT_KEY.with_name("assessor_mldsa65.key"))

    asx = sub.add_parser("assess", help="QRbD: assess an application against signed evidence (assessor)")
    asx.add_argument("application", help="application JSON (see examples/qrbd)")
    asx.add_argument("--bundle", action="append", required=True, help="signed scan bundle, one per product in scope")
    asx.add_argument("--assessor", required=True, help="assessor's name (checked against the applicant's advisers)")
    asx.add_argument("--resample", action="append", metavar="BUNDLE=SOURCE",
                     help="re-run discovery on SOURCE and check BUNDLE holds everything found")
    asx.add_argument("--register", help="register folder, to check supplier certificates")
    asx.add_argument("--collector-pub", help="trusted collector public key for the bundles")
    asx.add_argument("--as-of", help="assessment date, YYYY-MM-DD (default today)")
    asx.add_argument("--key", default=assessor_key, help="assessor's signing key")
    asx.add_argument("--out", required=True)
    asx.set_defaults(func=_cmd_assess)

    ce = sub.add_parser("certify", help="QRbD: panel decision on a signed assessment; issues a certificate")
    ce.add_argument("assessment")
    ce.add_argument("--assessor-pub", required=True, help="the assessor's trusted public key")
    ce.add_argument("--panel", required=True, help="panel member's name (never the assessor)")
    ce.add_argument("--decision", required=True, choices=("approve", "refuse"))
    ce.add_argument("--level", type=int, choices=tuple(certify.LEVELS), help="level to award (default: highest supported)")
    ce.add_argument("--as-of", help="decision date, YYYY-MM-DD (default today)")
    ce.add_argument("--appeal-of", metavar="REFUSAL.json",
                    help="decide an appeal against this signed refusal (within 30 days, by a different panel)")
    ce.add_argument("--key", default=issuer_key, help="certification body's issuer key")
    ce.add_argument("--out", required=True)
    ce.set_defaults(func=_cmd_certify)

    rg = sub.add_parser("register", help="QRbD public register: publish, status, verify, withdraw")
    rg.add_argument("action", choices=("publish", "status", "verify", "withdraw"))
    rg.add_argument("target", nargs="?", help="certificate file (publish) or certificate ID (status, withdraw)")
    rg.add_argument("--reason", help="why the certificate is withdrawn (withdraw)")
    rg.add_argument("--register", required=True, help="register folder (register.jsonl, issuer.pub, index.html)")
    rg.add_argument("--issuer-pub", help="trusted issuer public key (verify)")
    rg.add_argument("--as-of", help="status as of this date (default today)")
    rg.add_argument("--key", default=issuer_key, help="issuer key (publish, withdraw)")
    rg.set_defaults(func=_cmd_register)

    sv = sub.add_parser("surveil", help="QRbD: re-check a certificate against fresh evidence")
    sv.add_argument("certificate", help="certificate ID")
    sv.add_argument("--bundle", action="append", required=True, help="fresh signed bundle, one per product in scope")
    sv.add_argument("--register", required=True)
    sv.add_argument("--collector-pub", help="trusted collector public key for the bundles")
    sv.add_argument("--as-of", help="date, YYYY-MM-DD (default today)")
    sv.add_argument("--key", default=issuer_key, help="issuer key")
    sv.set_defaults(func=_cmd_surveil)

    scv = sub.add_parser("supply-chain", help="QRbD: a prime's view of its suppliers' certificates on a programme")
    scv.add_argument("programme", help="programme JSON: requirements and supplier tree (see examples/qrbd)")
    scv.add_argument("--register", required=True, help="QRbD register folder")
    scv.add_argument("--issuer-pub", help="trusted issuer public key for the register")
    scv.add_argument("--bundle", action="append", metavar="SUPPLIER_ID=DIR",
                     help="a signed Q-Ready bundle a supplier shared (repeatable)")
    scv.add_argument("--collector-pub", help="trusted collector public key for the bundles")
    scv.add_argument("--as-of", help="date, YYYY-MM-DD (default today)")
    scv.add_argument("--out", required=True, help="empty output folder")
    scv.set_defaults(func=_cmd_supply_chain)
    lb = sub.add_parser("lab", help="Q-Lab: measure classical, hybrid and post-quantum TLS 1.3 handshakes")
    lb.add_argument("--out", required=True, help="empty output folder for the signed lab.json")
    lb.add_argument("--rounds", type=int, default=40, help="handshakes per cell (default 40)")
    lb.add_argument("--key", default=str(evidence.DEFAULT_KEY))
    lb.set_defaults(func=_cmd_lab)

    dr = sub.add_parser("desk-roster", help="pin who may sign as assessor or panel on a server's certification desk")
    dr.add_argument("action", choices=("list", "add", "remove"))
    dr.add_argument("name", nargs="?", help="the person's name (add, remove)")
    dr.add_argument("--workspace", required=True, help="the qr serve workspace")
    dr.add_argument("--role", action="append", choices=("assessor", "panel"), help="a role (add; repeatable)")
    dr.add_argument("--public-key", help="their ML-DSA-65 public key, base64, as the web app's key card shows it (add)")
    dr.add_argument("--key-id", help="remove only this key (remove)")
    dr.set_defaults(func=_cmd_desk_roster)

    se = sub.add_parser("serve", help="run the Q-Console and its JSON API on this machine (127.0.0.1 only)")
    se.add_argument("--workspace", required=True, help="folder for signed scan bundles and the collector key")
    se.add_argument("--scan-root", required=True, help="the API scans only folders inside this one")
    se.add_argument("--port", type=int, help="port (default $PORT, else 8765; 0 picks a free one)")
    se.add_argument("--public", action="append", metavar="HOST",
                    help="hosted demo: the host name visitors use (repeatable); limits scans to the scan root's "
                         "top-level folders and caps writes")
    se.add_argument("--bind", default="127.0.0.1", help="address to listen on; anything but 127.0.0.1 needs --public")
    se.add_argument("--writes-per-minute", type=int, default=6, help="with --public: scans and lab runs a minute, all callers")
    se.add_argument("--keep", type=int, default=50, help="with --public: newest scans and lab runs kept")
    se.add_argument("--supply", metavar="DIR", help="a supply programme folder for Q-Supply, as examples/qrbd/albion_supply_demo.py writes one")
    se.set_defaults(func=_cmd_serve)
    return ap


def _cmd_desk_roster(args) -> int:
    from . import roster
    desk = Path(args.workspace) / "desk"
    if args.action == "list":
        doc = roster.public(roster.load(desk))
        if not doc["enforced"]:
            print("no roster: the desk accepts any key (a demonstration)")
            return 0
        for p in doc["people"]:
            print(f"{p['name']}\t{', '.join(p['roles'])}\t{p['key_id']}")
        print(f"roster SHA-384 {doc['sha384']}")
        return 0
    if not args.name:
        print("error: a name is needed", file=sys.stderr)
        return 2
    try:
        if args.action == "add":
            e = roster.add(desk, args.name, args.role or [], args.public_key or "")
            print(f"pinned {e['name']} as {', '.join(e['roles'])}: {e['key_id']}")
        else:
            print(f"removed {roster.remove(desk, args.name, args.key_id)} entr(ies) for {args.name}")
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 2
    return 0


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
