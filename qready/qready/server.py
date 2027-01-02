"""Q-Platform API: a local web service over the Q-Ready engine, and the Q-Console that uses it.

    qr serve --workspace WS --scan-root DIR [--port 8765]
    qr serve --workspace WS --scan-root DIR --public HOST [--public HOST ...] [--bind 0.0.0.0]

serves the console at http://127.0.0.1:PORT/ and a JSON API under /api/. It is the middle layer of
the Q-Platform (strategy section 6.1): console -> API -> Q-Scan, Q-Risk, Q-Proof -> signed bundles.

Every scan runs the same code as `qr scan` (it calls the command itself), so a bundle made here and
one made on the command line are the same thing, signed with the workspace's collector key.

Safety, because a scanner reads files and a web page can try to reach localhost:
- it listens on 127.0.0.1 only, and refuses requests whose Host header is not that address or
  localhost (this blocks DNS rebinding);
- writes must be application/json, which a cross-site form cannot send without a CORS preflight,
  and the server answers no preflight;
- it scans only folders inside --scan-root, never probes live endpoints, and reads bundles only
  inside the workspace.

--public is for a hosted demo (see deploy/): it binds where --bind says, accepts only the named
Host headers, scans only the top-level folders of the scan root (a fixed sample estate), caps writes
to --writes-per-minute across all callers, keeps only the newest --keep scans, and shows no server
paths. It still needs HTTPS in front of it, which every container host provides.
"""

from __future__ import annotations

import base64
import contextlib
import csv
import hashlib
import os
import io
import json
import re
import shutil
import threading
import time
from collections import deque
from datetime import date, datetime, timedelta, timezone
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib import resources
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import certify, evidence, review, risk, roster, signoff, supply
from .models import DEFAULT_MIGRATION_YEARS, EXPOSURES, Finding, band_for
from .scanners import unread_files

VERSION = "0.1"
_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$")
_FILES = {"cbom": ("cbom.json", "application/json"), "plan": ("plan.json", "application/json"),
          "report": ("report.pdf", "application/pdf"), "manifest": (evidence.MANIFEST, "application/json"),
          "reviews": ("reviews.csv", "text/csv; charset=utf-8")}
_STATUSES = tuple(risk.BASE)


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def console_html() -> bytes:
    """The classic single-page console, served at /classic."""
    return resources.files(__package__).joinpath("web/index.html").read_bytes()


_APP_TYPES = {".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
              ".woff2": "font/woff2", ".woff": "font/woff", ".png": "image/png", ".svg": "image/svg+xml",
              ".webmanifest": "application/manifest+json", ".json": "application/json", ".ico": "image/x-icon"}
_APP_CSP = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; "
            "img-src 'self' data: blob:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; "
            "object-src 'none'; base-uri 'self'; frame-ancestors 'none'")
_CLASSIC_CSP = ("default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' "
                "https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'")


def app_file(parts: list[str]) -> tuple[bytes, str] | None:
    """A file of the Q-Platform app (built from platform-ui/ into web/app/), or None.

    Only names made of safe characters are looked up, and only inside web/app."""
    root = resources.files(__package__).joinpath("web/app")
    if not parts:
        parts = ["index.html"]
    if not all(re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,120}", p) for p in parts) or len(parts) > 2:
        return None
    if len(parts) == 2 and parts[0] != "assets":
        return None
    node = root
    for p in parts:
        node = node.joinpath(p)
    ext = "." + parts[-1].rsplit(".", 1)[-1] if "." in parts[-1] else ""
    if ext not in _APP_TYPES or not node.is_file():
        return None
    return node.read_bytes(), _APP_TYPES[ext]


def register_view(reg: Path, issuer: bytes, on: date) -> dict:
    """A register as of a date: the whole hash chain re-verified against the pinned issuer key, then each
    certificate's status replayed from its entries (certify.status)."""
    problems = certify.verify_register(reg, issuer)
    entries = certify.read_register(reg)
    issued = {e["payload"]["certificate_id"]: e["payload"]["certificate"]["payload"] for e in entries
              if e["payload"]["event"] == "issued"}
    certs = []
    for st in certify.all_status(reg, on).values():
        c = issued[st["certificate_id"]]
        certs.append({k: st.get(k) for k in ("certificate_id", "applicant", "scope", "level", "level_name", "issued", "expires",
                                                "status", "fix_by", "reason", "history", "evidence_as_of")}
                     | {"open_findings": len(st["open_findings"]), "standard": c.get("standard"), "assessor": c.get("assessor"),
                        "panel": c.get("panel"), "conditions": c.get("conditions")})
    certs.sort(key=lambda c: (c["applicant"], c["certificate_id"]))
    return {"on": on.isoformat(), "verified": not problems, "problems": problems, "entries": len(entries),
            "head_sha384": certify.doc_hash(entries[-1]) if entries else None, "issuer_key_id": evidence.key_id(issuer),
            "certificates": certs}


class Supply:
    """A prime's supply-chain view (qready.supply) over a programme folder, as albion_supply_demo.py
    writes one: programme.json, register/, issuer.pub, collector.pub, bundles/<supplier id>/ and
    supply.json ({"as_of"}). The register is verified against the pinned issuer key, and each shared
    bundle against the pinned collector key, before any view is computed."""

    def __init__(self, folder: Path):
        self.dir = folder.resolve()
        meta = certify.load_json(self.dir / "supply.json")
        self.as_of = date.fromisoformat(meta["as_of"])
        self.prog = supply.load_programme(self.dir / "programme.json")
        self.issuer = (self.dir / "issuer.pub").read_bytes()
        self.collector = (self.dir / "collector.pub").read_bytes()
        self.check()  # refuse to start on a register or bundle that does not verify
        self.cache: dict[str, dict] = {}
        self.lock = threading.Lock()

    def check(self) -> dict:
        problems = certify.verify_register(self.dir / "register", self.issuer)
        if problems:
            raise ValueError("supply register does not verify: " + "; ".join(problems))
        supplies = {s["id"]: s.get("supplies", []) for s in self.prog["suppliers"]}
        bundles = {}
        root = self.dir / "bundles"
        for d in sorted(root.iterdir()) if root.is_dir() else []:
            if d.name not in supplies:
                raise ValueError(f"shared bundle {d.name} names no supplier of the programme")
            b = certify.Bundle(d, self.collector)
            if b.asset not in supplies[d.name]:
                raise ValueError(f"shared bundle {d.name} is for {b.asset!r}, which that supplier does not supply")
            bundles[d.name] = b
        return bundles

    def view(self, q: dict[str, list[str]]) -> dict:
        try:
            on = date.fromisoformat(q["on"][0]) if "on" in q else self.as_of
        except ValueError:
            raise ApiError(HTTPStatus.BAD_REQUEST, "on: a date, YYYY-MM-DD") from None
        if not date(2025, 1, 1) <= on <= date(2035, 12, 31):
            raise ApiError(HTTPStatus.BAD_REQUEST, "on: between 2025-01-01 and 2035-12-31")
        key = on.isoformat()
        with self.lock:
            if key not in self.cache:
                if len(self.cache) >= 64:
                    self.cache.clear()
                self.cache[key] = supply.build_view(self.prog, self.dir / "register", on, self.check())
            v = self.cache[key]
        return dict(v, sample_as_of=self.as_of.isoformat(),
                    shared_bundles=sorted(p.name for p in (self.dir / "bundles").iterdir()) if (self.dir / "bundles").is_dir() else [])

    # ---- the programme's QRbD certificate register ----
    def _on(self, q: dict) -> date:
        try:
            on = date.fromisoformat(q["on"][0]) if q.get("on") else self.as_of
        except (ValueError, TypeError):
            raise ApiError(HTTPStatus.BAD_REQUEST, "on: a date, YYYY-MM-DD") from None
        if not date(2025, 1, 1) <= on <= date(2035, 12, 31):
            raise ApiError(HTTPStatus.BAD_REQUEST, "on: between 2025-01-01 and 2035-12-31")
        return on

    def _issued(self) -> dict[str, dict]:
        reg = self.dir / "register"
        return {e["payload"]["certificate_id"]: e["payload"]["certificate"] for e in certify.read_register(reg)
                if e["payload"]["event"] == "issued"}

    def register(self, q: dict) -> dict:
        return register_view(self.dir / "register", self.issuer, self._on(q))

    def certificate(self, cert_id: str) -> dict:
        doc = self._issued().get(cert_id)
        if doc is None:
            raise ApiError(HTTPStatus.NOT_FOUND, "no such certificate on the register")
        return doc

    def check_certificate(self, body: dict) -> dict:
        """A certificate someone presents: signed by the pinned issuer key, the same document the register
        published, and its status on the date asked (certify.status)."""
        doc, on = body.get("certificate"), self._on({"on": [body["on"]]} if body.get("on") else {})
        if not isinstance(doc, dict) or not isinstance(doc.get("payload"), dict) or doc["payload"].get("type") != "qrbd-certificate":
            raise ApiError(HTTPStatus.BAD_REQUEST, "certificate: a QRbD certificate (JSON)")
        cid = doc["payload"].get("certificate_id")
        problems = certify.verify_doc(doc, self.issuer, role="issuer")
        published = self._issued().get(cid) if isinstance(cid, str) else None
        if published is None:
            on_register = "not on the register"
        elif certify.doc_hash(published) == certify.doc_hash(doc):
            on_register = "matches the published certificate"
        else:
            on_register = "differs from the published certificate"
        st = certify.status(self.dir / "register", cid, on) if published is not None else None
        return {"certificate_id": cid, "on": on.isoformat(), "signature_ok": not problems, "problems": problems,
                "issuer_key_id": evidence.key_id(self.issuer), "on_register": on_register,
                "status": st["status"] if st else None, "fix_by": st["fix_by"] if st else None, "reason": st["reason"] if st else None,
                "valid": not problems and on_register == "matches the published certificate" and bool(st) and st["status"] in ("active", "fix-window")}


class Workspace:
    """Bundles live in <workspace>/scans/<id>/; the collector key in <workspace>/collector.key."""

    def __init__(self, root: Path, scan_root: Path, public: bool = False, keep: int = 50):
        self.root = root.resolve()
        self.scans = self.root / "scans"
        self.scans.mkdir(parents=True, exist_ok=True)
        self.labs = self.root / "lab"
        self.labs.mkdir(exist_ok=True)
        self.key = self.root / "collector.key"
        self.scan_root = scan_root.resolve()
        if not self.scan_root.is_dir():
            raise ValueError(f"scan root {scan_root} is not a folder")
        self.public = public
        self.keep = keep
        self.supply: Supply | None = None  # set by make_server with --supply
        self.lock = threading.Lock()  # one job at a time: `qr scan` writes to stdout and the key file

    def folders(self) -> list[str]:
        return sorted(d.name for d in self.scan_root.iterdir() if d.is_dir() and not d.name.startswith("."))

    def _tidy(self, text: str) -> list[str]:
        """Log lines with server paths replaced by names, so a hosted demo shows no file system."""
        text = text.replace(str(self.root) + "/", "workspace/").replace(str(self.scan_root) + "/", "")
        return [line for line in text.strip().splitlines() if line]

    def _prune(self, folder: Path) -> None:
        if not self.public:
            return
        done = sorted((d for d in folder.iterdir() if (d / evidence.MANIFEST).is_file()),
                      key=lambda d: d.stat().st_mtime, reverse=True)
        for d in done[self.keep:]:
            shutil.rmtree(d, ignore_errors=True)

    # ---- reading ----
    def bundle_dir(self, scan_id: str) -> Path:
        if not _ID.match(scan_id):
            raise ApiError(HTTPStatus.NOT_FOUND, "no such scan")
        d = (self.scans / scan_id).resolve()
        if d.parent != self.scans or not (d / evidence.MANIFEST).is_file():
            raise ApiError(HTTPStatus.NOT_FOUND, "no such scan")
        return d

    def findings(self, d: Path) -> list[Finding]:
        text = (d / "findings.jsonl").read_text(encoding="utf-8")
        return [Finding.from_dict(json.loads(line)) for line in text.splitlines() if line.strip()]

    def summary(self, d: Path) -> dict:
        m = json.loads((d / evidence.MANIFEST).read_text(encoding="utf-8"))
        live = [f for f in self.findings(d) if not f.dismissed]
        bands = {b: sum(1 for f in live if f.band == b) for b in ("Critical", "High", "Medium", "Low")}
        opts = m.get("options", {})
        return {"id": d.name, "asset": m.get("asset_ref"), "as_of": opts.get("as_of"), "bundle_id": m.get("bundle_id"),
                "key_id": m.get("collector", {}).get("key_id"), "findings": len(live), "bands": bands,
                "vulnerable": sum(1 for f in live if f.quantum_status in ("broken", "unknown")),
                "asset_profile": opts.get("asset_profile"), "verified": not evidence.verify_bundle(d),
                "parent": m.get("parent"), "review": opts.get("review"),
                "skipped": opts.get("skipped") or [],  # folders left out, and files and folders it could not read
                "unread_files": unread_files(opts.get("skipped") or [])}

    def list(self) -> list[dict]:
        gate = self.gate_scans()
        out = [dict(self.summary(d), gate=d.name in gate) for d in self.scans.iterdir() if (d / evidence.MANIFEST).is_file()]
        return sorted(out, key=lambda s: (s["as_of"] or "", s["id"]), reverse=True)

    def detail(self, scan_id: str) -> dict:
        d = self.bundle_dir(scan_id)
        rows = [{"id": f.id, "label": f.label, "band": f.band, "scores": f.scores, "rule_id": f.rule_id,
                 "quantum_status": f.quantum_status, "primitive": f.primitive, "path": f.path, "line": f.line,
                 "confidence": f.confidence, "fix_hint": f.fix_hint, "dismissed": f.dismissed,
                 "exposure": f.exposure, "review": f.review}
                for f in self.findings(d)]
        order = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
        rows.sort(key=lambda r: (r["dismissed"], order[r["band"]], -r["scores"].get("central", 0), r["path"] or ""))
        return dict(self.summary(d), items=rows)

    # ---- scanning ----
    def scan(self, body: dict) -> dict:
        from .cli import main  # late import: cli imports this module for `qr serve`

        rel = body.get("path")
        if not isinstance(rel, str) or not rel.strip():
            raise ApiError(HTTPStatus.BAD_REQUEST, "path: a folder inside the scan root")
        target = (self.scan_root / rel).resolve()
        if target != self.scan_root and self.scan_root not in target.parents:
            raise ApiError(HTTPStatus.FORBIDDEN, "path is outside the scan root")
        if self.public and rel not in self.folders():
            raise ApiError(HTTPStatus.FORBIDDEN, "this demo scans only: " + ", ".join(self.folders()))
        if not target.exists():
            raise ApiError(HTTPStatus.NOT_FOUND, f"{rel} does not exist under the scan root")
        asset = body.get("asset")
        if not isinstance(asset, str) or not asset.strip() or len(asset) > 120:
            raise ApiError(HTTPStatus.BAD_REQUEST, "asset: a product or system name, up to 120 characters")
        args = ["scan", str(target), "--asset", asset.strip(), "--key", str(self.key), "--no-snippets"]
        for field, flag, kind in (("impact", "--impact", float), ("secrecy_years", "--secrecy-years", int)):
            if body.get(field) is not None:
                try:
                    args += [flag, str(kind(body[field]))]
                except (TypeError, ValueError):
                    raise ApiError(HTTPStatus.BAD_REQUEST, f"{field}: a number") from None
        for field, flag, allowed in (("exposure", "--exposure", EXPOSURES),
                                     ("component_kind", "--component-kind", tuple(DEFAULT_MIGRATION_YEARS))):
            if body.get(field) is not None:
                if body[field] not in allowed:
                    raise ApiError(HTTPStatus.BAD_REQUEST, f"{field}: one of {', '.join(allowed)}")
                args += [flag, body[field]]
        if body.get("as_of") is not None:
            try:
                args += ["--as-of", date.fromisoformat(str(body["as_of"])).isoformat()]
            except ValueError:
                raise ApiError(HTTPStatus.BAD_REQUEST, "as_of: a date, YYYY-MM-DD") from None
        with self.lock:
            stem = re.sub(r"[^A-Za-z0-9]+", "-", asset).strip("-").lower()[:40] or "scan"
            n = 1
            while (self.scans / f"{stem}-{n}").exists():
                n += 1
            out = self.scans / f"{stem}-{n}"
            buf_out, buf_err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(buf_out), contextlib.redirect_stderr(buf_err):
                rc = main(args + ["--out", str(out)])
            self._prune(self.scans)
        if rc != 0:
            raise ApiError(HTTPStatus.BAD_REQUEST, " ".join(self._tidy(buf_err.getvalue())) or "scan failed")
        return dict(self.summary(out), log=self._tidy(buf_out.getvalue()))

    # ---- assessor review ----
    def _sheet(self, d: Path, body: dict) -> str:
        """The filled-in review sheet for these decisions on this scan, exactly as apply-review reads it."""
        reviewer = body.get("reviewer")
        if not isinstance(reviewer, str) or not reviewer.strip() or len(reviewer) > 80:
            raise ApiError(HTTPStatus.BAD_REQUEST, "reviewer: a name, up to 80 characters")
        rows = body.get("decisions")
        if not isinstance(rows, list) or not 1 <= len(rows) <= 500:
            raise ApiError(HTTPStatus.BAD_REQUEST, "decisions: a list of 1 to 500 rows")
        findings = self.findings(d)
        ids = {f.id for f in findings}
        wanted: dict[str, dict] = {}
        for n, r in enumerate(rows, start=1):
            if not isinstance(r, dict) or r.get("id") not in ids:
                raise ApiError(HTTPStatus.BAD_REQUEST, f"row {n}: id must name a finding of this scan")
            decision, exposure, note = r.get("decision") or "", r.get("exposure") or "", r.get("note") or ""
            if decision not in ("", *review.DECISIONS):
                raise ApiError(HTTPStatus.BAD_REQUEST, f"row {n}: decision is one of {', '.join(review.DECISIONS)}")
            if exposure not in ("", *EXPOSURES):
                raise ApiError(HTTPStatus.BAD_REQUEST, f"row {n}: exposure is one of {', '.join(EXPOSURES)}")
            if not decision and not exposure:
                raise ApiError(HTTPStatus.BAD_REQUEST, f"row {n}: give a decision or an exposure")
            if not isinstance(note, str) or len(note) > 300:
                raise ApiError(HTTPStatus.BAD_REQUEST, f"row {n}: note, up to 300 characters")
            if r["id"] in wanted:
                raise ApiError(HTTPStatus.BAD_REQUEST, f"row {n}: finding {r['id']} appears twice")
            wanted[r["id"]] = {"decision": decision, "exposure": exposure, "note": note.strip(), "reviewer": reviewer.strip()}
        for text in (reviewer, *(w["note"] for w in wanted.values())):
            # The sheet is a CSV an assessor may open in a spreadsheet: no formulas, no line breaks.
            if re.search(r"[\x00-\x1f\x7f]", text) or text.strip()[:1] in ("=", "+", "-", "@"):
                raise ApiError(HTTPStatus.BAD_REQUEST, "reviewer and notes: plain text, not starting with = + - @")
        sheet_rows = list(csv.DictReader(io.StringIO(review.write_sheet(findings))))
        for row in sheet_rows:
            if row["id"] in wanted:
                row.update(wanted[row["id"]])
        buf = io.StringIO()
        w = csv.DictWriter(buf, fieldnames=review.COLUMNS, lineterminator="\n")
        w.writeheader()
        w.writerows(sheet_rows)
        return buf.getvalue()

    def review(self, scan_id: str, body: dict) -> dict:
        """Apply decisions to a scan, as `qr apply-review` does with a filled-in sheet: a new signed
        bundle whose manifest names this one as its parent. The original is never changed.

        body: {"reviewer": name, "decisions": [{"id", "decision"?, "exposure"?, "note"?}]}. Decisions
        already on the scan are kept unless a row replaces them. The name is recorded as typed: for
        decisions signed by the people who made them, use a draft (draft_create) instead."""
        d = self.bundle_dir(scan_id)
        return self._apply(d, self._sheet(d, body))

    def _apply(self, d: Path, sheet_text: str, signoffs: list[dict] | None = None) -> dict:
        from .cli import main

        base = re.sub(r"-r\d+$", "", d.name)
        with self.lock:
            n = 1
            while (self.scans / f"{base}-r{n}").exists():
                n += 1
            out = self.scans / f"{base}-r{n}"
            sheet = self.root / f".sheet-{base}-r{n}.csv"
            sheet.write_text(sheet_text, encoding="utf-8")
            args = ["apply-review", str(d), str(sheet), "--out", str(out), "--key", str(self.key)]
            files = [sheet]
            for k, doc in enumerate(signoffs or [], 1):
                f = self.root / f".signoff-{base}-r{n}-{k}.json"
                certify.write_json(f, doc)
                files.append(f)
                args += ["--signoff", str(f)]
            if signoffs is not None:
                args.append("--require-signoff")
            buf_out, buf_err = io.StringIO(), io.StringIO()
            try:
                with contextlib.redirect_stdout(buf_out), contextlib.redirect_stderr(buf_err):
                    rc = main(args)
            finally:
                for f in files:
                    f.unlink(missing_ok=True)
            self._prune(self.scans)
        if rc != 0:
            shutil.rmtree(out, ignore_errors=True)
            raise ApiError(HTTPStatus.BAD_REQUEST, " ".join(self._tidy(buf_err.getvalue())) or "review failed")
        return dict(self.summary(out), log=self._tidy(buf_out.getvalue()))

    # ---- signed review drafts ----
    # A draft fixes a review sheet so the people who made its decisions, and a second person where the
    # two-person rule needs one, can each sign it with their own ML-DSA-65 key, which stays in their
    # own browser: the server builds what is signed and checks the signatures, and never sees a key.
    # Once every decision is signed for, the draft is applied with --require-signoff.
    MAX_DRAFTS = 20

    def _draft_path(self, did: str) -> Path:
        if not re.fullmatch(r"[0-9a-f]{16}", did or ""):
            raise ApiError(HTTPStatus.NOT_FOUND, "no such draft")
        p = self.root / "drafts" / f"{did}.json"
        if not p.is_file():
            raise ApiError(HTTPStatus.NOT_FOUND, "no such draft")
        return p

    def _draft_state(self, draft: dict) -> dict:
        d = self.bundle_dir(draft["scan"])
        m, raw = self._manifest(d)
        rows = review.read_sheet(draft["sheet"])
        result = signoff.check(draft["sheet"], rows, self.findings(d), m["bundle_id"],
                               hashlib.sha384(raw).hexdigest(), draft["signoffs"])
        decided = {r["reviewer"] for r in rows.values() if r.get("decision")}
        return {"id": draft["id"], "scan": draft["scan"], "asset": m.get("asset_ref"), "created": draft["created"],
                "sheet_sha384": signoff.sheet_hash(draft["sheet"]), "decisions": sum(1 for r in rows.values() if r.get("decision")),
                "reviewers": sorted(decided), "signers": result["signers"], "two_person": result["two_person"],
                "problems": result["problems"], "ready": not result["problems"]}

    def _manifest(self, d: Path) -> tuple[dict, bytes]:
        raw = (d / evidence.MANIFEST).read_bytes()
        return json.loads(raw), raw

    def draft_create(self, scan_id: str, body: dict) -> dict:
        d = self.bundle_dir(scan_id)
        sheet = self._sheet(d, body)
        folder = self.root / "drafts"
        folder.mkdir(exist_ok=True)
        draft = {"id": os.urandom(8).hex(), "scan": scan_id, "created": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                 "sheet": sheet, "signoffs": []}
        with self.lock:
            certify.write_json(folder / f"{draft['id']}.json", draft)
            old = sorted(folder.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True)
            for p in old[self.MAX_DRAFTS:]:
                p.unlink(missing_ok=True)
        return self._draft_state(draft)

    def drafts(self) -> list[dict]:
        folder = self.root / "drafts"
        out = []
        for p in sorted(folder.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True) if folder.is_dir() else []:
            try:
                out.append(self._draft_state(certify.load_json(p)))
            except ApiError:  # its scan was pruned
                p.unlink(missing_ok=True)
        return out

    def draft(self, did: str) -> dict:
        draft = certify.load_json(self._draft_path(did))
        rows = review.read_sheet(draft["sheet"])
        items = {i["id"]: i for i in self.detail(draft["scan"])["items"]}
        decisions = [{"id": fid, "decision": r.get("decision", ""), "exposure": r.get("exposure", ""), "note": r.get("note", ""),
                      "reviewer": r.get("reviewer", ""), "band": items.get(fid, {}).get("band"),
                      "label": items.get(fid, {}).get("label"), "path": items.get(fid, {}).get("path")}
                     for fid, r in sorted(rows.items())]
        return dict(self._draft_state(draft), items=decisions)

    def draft_payload(self, did: str, body: dict) -> dict:
        """What a signer signs: the payload and its exact bytes (evidence.canonical), base64."""
        draft = certify.load_json(self._draft_path(did))
        name, role = body.get("name"), body.get("role", "reviewer")
        if not isinstance(name, str) or not name.strip() or len(name) > 80 or re.search(r"[\x00-\x1f\x7f]", name):
            raise ApiError(HTTPStatus.BAD_REQUEST, "name: your name as in the sheet, up to 80 characters")
        d = self.bundle_dir(draft["scan"])
        m, raw = self._manifest(d)
        try:
            p = signoff.payload(draft["sheet"], review.read_sheet(draft["sheet"]), m, raw, name, role, date.today())
        except ValueError as e:
            raise ApiError(HTTPStatus.BAD_REQUEST, str(e)) from None
        return {"payload": p, "message": base64.b64encode(evidence.canonical(p)).decode(), "alg": evidence.SIG_ALG}

    def draft_sign(self, did: str, body: dict) -> dict:
        """Add a sign-off made in the signer's browser. It must verify and sign this draft's sheet and scan;
        a later sign-off by the same name and role replaces the earlier one."""
        path = self._draft_path(did)
        doc = body.get("signoff")
        if not isinstance(doc, dict) or not isinstance(doc.get("payload"), dict) or not isinstance(doc.get("signature"), dict):
            raise ApiError(HTTPStatus.BAD_REQUEST, "signoff: {payload, signature}")
        doc = {"payload": doc["payload"], "signature": {k: doc["signature"].get(k) for k in ("alg", "role", "key_id", "public_key", "value")}}
        if doc["signature"]["alg"] != evidence.SIG_ALG:
            raise ApiError(HTTPStatus.BAD_REQUEST, f"signature alg must be {evidence.SIG_ALG}")
        bad = certify.verify_doc(doc)
        if bad:
            raise ApiError(HTTPStatus.BAD_REQUEST, "sign-off: " + "; ".join(bad))
        with self.lock:
            draft = certify.load_json(path)
            d = self.bundle_dir(draft["scan"])
            m, raw = self._manifest(d)
            p = doc["payload"]
            try:  # it must sign exactly what the server would have built for this signer and role today or earlier
                want = signoff.payload(draft["sheet"], review.read_sheet(draft["sheet"]), m, raw, str(p.get("signer", "")),
                                       str(p.get("role", "")), date.fromisoformat(str(p.get("date"))))
            except ValueError as e:
                raise ApiError(HTTPStatus.BAD_REQUEST, f"sign-off: {e}") from None
            if p != want or doc["signature"]["role"] != p["role"] or p["date"] > date.today().isoformat():
                raise ApiError(HTTPStatus.BAD_REQUEST, "sign-off does not sign this draft as built for that signer")
            draft["signoffs"] = [s for s in draft["signoffs"]
                                 if (s["payload"]["signer"], s["payload"]["role"]) != (p["signer"], p["role"])] + [doc]
            certify.write_json(path, draft)
        return self._draft_state(draft)

    def draft_apply(self, did: str) -> dict:
        path = self._draft_path(did)
        draft = certify.load_json(path)
        state = self._draft_state(draft)
        if not state["ready"]:
            raise ApiError(HTTPStatus.CONFLICT, "not every decision is signed for: " + "; ".join(state["problems"][:3]))
        made = self._apply(self.bundle_dir(draft["scan"]), draft["sheet"], draft["signoffs"])
        path.unlink(missing_ok=True)
        return made

    def draft_delete(self, did: str) -> dict:
        self._draft_path(did).unlink(missing_ok=True)
        return {"deleted": did}

    # ---- QRbD readiness check ----
    CHECKER = "Q-Platform readiness check"

    def assess(self, body: dict) -> dict:
        """Run the QRbD v0.9 level checks (certify.assess, as `qr assess` does) on signed scans in this
        workspace and the applicant's declarations. It is a readiness check, not an assessment: nothing
        is signed and no level is awarded (QRbD 4.1.1). With resample, the assessor's sample rescan of
        each scan's source folder runs too."""
        payload, samples = self._assessment(body, self.CHECKER)
        met, level = payload["level_met"], payload["application"]["level_sought"]
        return {"standard": payload["standard"], "date": payload["date"], "risk_model": payload["risk_model"],
                "level_sought": level, "level_met": met, "level_name": certify.LEVELS.get(met),
                "checks": payload["checks"], "gaps": payload["gaps"], "advisories": payload["advisories"],
                "evidence": payload["evidence"],
                "samples": [{"asset": x["asset"], "rescanned": x["rescanned"], "not_in_evidence": len(x["not_in_evidence"])}
                            for x in samples],
                "signed": False,
                "note": "A readiness check on this evidence, not an assessment: only an assessor and a panel award "
                        "a level (QRbD 4.1.1)."}

    def _assessment(self, body: dict, assessor: str, applicant: str = "Albion Mutual Bank (fictional)") -> tuple[dict, list]:
        """certify.assess on the request's scans and declarations, by the named assessor, dated today."""
        def text(v, what, n=120, required=False):
            if v is None or v == "":
                if required:
                    raise ApiError(HTTPStatus.BAD_REQUEST, f"{what}: required")
                return None
            if not isinstance(v, str) or len(v) > n or re.search(r"[\x00-\x1f\x7f]", v):
                raise ApiError(HTTPStatus.BAD_REQUEST, f"{what}: plain text, up to {n} characters")
            return v.strip() or None

        ids = body.get("scans")
        if not isinstance(ids, list) or not 1 <= len(ids) <= 10 or not all(isinstance(i, str) for i in ids):
            raise ApiError(HTTPStatus.BAD_REQUEST, "scans: 1 to 10 scan ids")
        level = body.get("level_sought", 2)
        if level not in certify.LEVELS:
            raise ApiError(HTTPStatus.BAD_REQUEST, "level_sought: 1 to 5")
        classes = body.get("data_classes") or []
        if not isinstance(classes, list) or len(classes) > 5:
            raise ApiError(HTTPStatus.BAD_REQUEST, "data_classes: up to 5")
        data_classes = []
        for c in classes:
            if not isinstance(c, dict) or not isinstance(c.get("secrecy_years"), int) or not 0 <= c["secrecy_years"] <= 100:
                raise ApiError(HTTPStatus.BAD_REQUEST, "data_classes: each {name, secrecy_years 0 to 100}")
            data_classes.append({"name": text(c.get("name"), "data class name", 60, True), "secrecy_years": c["secrecy_years"]})
        ag = body.get("agility") or {}
        if not isinstance(ag, dict):
            raise ApiError(HTTPStatus.BAD_REQUEST, "agility: an object")
        agility = {}
        if text(ag.get("abstraction"), "agility abstraction", 200):
            agility["abstraction"] = text(ag.get("abstraction"), "agility abstraction", 200)
        swap = ag.get("swap_test")
        if swap:
            if not isinstance(swap, dict) or not isinstance(swap.get("passed"), bool):
                raise ApiError(HTTPStatus.BAD_REQUEST, "agility swap_test: {ref, date, passed}")
            try:
                when = date.fromisoformat(str(swap.get("date")))
            except ValueError:
                raise ApiError(HTTPStatus.BAD_REQUEST, "agility swap_test date: YYYY-MM-DD") from None
            agility["swap_test"] = {"ref": text(swap.get("ref"), "swap test reference", 120, True),
                                    "date": when.isoformat(), "passed": swap["passed"]}
        dirs = [self.bundle_dir(i) for i in dict.fromkeys(ids)]
        trusted = evidence.public_raw(evidence.load_or_create_key(self.key)[0])
        try:
            bundles = [certify.Bundle(d, trusted) for d in dirs]
        except ValueError as e:
            raise ApiError(HTTPStatus.BAD_REQUEST, " ".join(self._tidy(str(e))) or "evidence does not verify") from None
        owner, policy = text(body.get("owner"), "owner"), text(body.get("policy"), "policy")
        app = {"applicant": applicant, "scope": sorted({b.asset for b in bundles}),
               "level_sought": level, "owner": {"name": owner} if owner else {},
               "policy": {"ref": policy} if policy else {}, "data_classes": data_classes,
               "agility": agility, "monitoring": {"enrolled": body.get("monitoring") is True}, "advisers": []}
        samples = []
        if body.get("resample", True):
            for b in bundles:
                loc = b.manifest.get("target", {}).get("locator")
                src = (self.scan_root / loc).resolve() if loc else None
                if src and (src == self.scan_root or self.scan_root in src.parents) and src.exists():
                    with self.lock:
                        samples.append(certify.resample(b, src))
        on = date.today()
        statuses = shared = None
        if self.supply is not None:  # the supplier tree (L5) is the Q-Supply programme, checked on the register
            app["suppliers"] = [{k: x[k] for k in ("id", "name", "certificate", "no_crypto") if x.get(k)}
                                for x in self.supply.prog["suppliers"]]
            with self.supply.lock:
                statuses = certify.all_status(self.supply.dir / "register", on)
                shared = self.supply.check()  # verified shared evidence: it can void an exemption
        try:
            return certify.assess(app, bundles, assessor, on, samples, statuses, shared), samples
        except ValueError as e:
            raise ApiError(HTTPStatus.BAD_REQUEST, str(e)) from None

    # ---- certification desk: assessor and panel sign in their own browsers; the server issues ----
    DESK_MAX = 20
    DESK_REGISTER_MAX = 100  # a demo register: append-only, so capped

    @property
    def desk(self) -> Path:
        d = self.root / "desk"
        d.mkdir(exist_ok=True)
        return d

    @property
    def cases(self) -> Path:
        d = self.desk / "cases"  # apart from roster.json, issuer.key and register/
        d.mkdir(exist_ok=True)
        return d

    def _case_path(self, cid: str) -> Path:
        if not re.fullmatch(r"[0-9a-f]{16}", cid or ""):
            raise ApiError(HTTPStatus.NOT_FOUND, "no such case")
        p = self.cases / f"{cid}.json"
        if not p.is_file():
            raise ApiError(HTTPStatus.NOT_FOUND, "no such case")
        return p

    @staticmethod
    def _person(v, what: str) -> str:
        if not isinstance(v, str) or not v.strip() or len(v) > 80 or re.search(r"[\x00-\x1f\x7f]", v):
            raise ApiError(HTTPStatus.BAD_REQUEST, f"{what}: a name, up to 80 characters")
        return " ".join(v.split())

    @staticmethod
    def _to_sign(payload: dict) -> dict:
        return {"payload": payload, "message": base64.b64encode(evidence.canonical(payload)).decode(), "alg": evidence.SIG_ALG}

    @staticmethod
    def _signature(body: dict, role: str, payload: dict) -> dict:
        """The signature a browser made over the server's own bytes for payload. Only the signature is
        taken from the request: the payload is the one the server built and kept."""
        sig = body.get("signature")
        if not isinstance(sig, dict):
            raise ApiError(HTTPStatus.BAD_REQUEST, "signature: {alg, role, key_id, public_key, value}")
        doc = {"payload": payload, "signature": {k: sig.get(k) for k in ("alg", "role", "key_id", "public_key", "value")}}
        if doc["signature"]["alg"] != evidence.SIG_ALG or doc["signature"]["role"] != role:
            raise ApiError(HTTPStatus.BAD_REQUEST, f"signature: {evidence.SIG_ALG}, role {role}")
        bad = certify.verify_doc(doc, role=role)
        if bad:
            raise ApiError(HTTPStatus.BAD_REQUEST, "signature: " + "; ".join(bad) + " (over what the server built)")
        return doc

    def _case_state(self, case: dict) -> dict:
        a = case["assessment"]
        out = {"id": case["id"], "created": case["created"], "applicant": a["application"]["applicant"],
               "scope": a["application"]["scope"], "level_sought": a["application"]["level_sought"],
               "level_met": a["level_met"], "assessor": a["assessor"], "date": a["date"],
               "gaps": [{"level": g["level"], "requirement": g["requirement"], "detail": g["detail"]} for g in a["gaps"]],
               "evidence": [{k: e[k] for k in ("asset", "bundle_id", "as_of")} for e in a["evidence"]],
               "assessor_signed": case["signed"] is not None, "assessor_key": case["signed"]["signature"]["key_id"] if case["signed"] else None,
               "decision": None, "appeal_of": None}
        if case.get("appeal_of"):
            r = case["appeal_of"]["payload"]
            out["appeal_of"] = {"refused": r["decided"], "refusing_panel": r["panel"], "refusal_sha384": certify.doc_hash(case["appeal_of"])}
        if case.get("decision"):
            d = case["decision"]["payload"]
            out["decision"] = {"type": d["type"], "panel": d["panel"], "decided": d["decided"],
                               "panel_key": case["panel"]["signature"]["key_id"], "certificate_id": d.get("certificate_id"),
                               "level": d.get("level"), "level_name": d.get("level_name"), "expires": d.get("expires"),
                               "published": d["type"] == "qrbd-certificate"}
        return out

    def desk_cases(self) -> list[dict]:
        cases = [certify.load_json(p) for p in self.cases.glob("*.json")]
        return [self._case_state(c) for c in sorted(cases, key=lambda c: c["created"], reverse=True)]

    def desk_open(self, body: dict) -> dict:
        """An assessor opens a case: certify.assess on the scans and declarations, in the assessor's name,
        dated today. Returned with the exact bytes the assessor signs."""
        assessor = self._person(body.get("assessor"), "assessor")
        applicant = self._person(body.get("applicant") or "Albion Mutual Bank (fictional)", "applicant")
        payload, _ = self._assessment(body, assessor, applicant)
        refusal = None
        if body.get("appeal_of") not in (None, ""):
            if not isinstance(body["appeal_of"], str):
                raise ApiError(HTTPStatus.BAD_REQUEST, "appeal_of: a case id")
            old = certify.load_json(self._case_path(body["appeal_of"]))
            refusal = old["decision"]
            if refusal is None or refusal["payload"]["type"] != "qrbd-refusal":
                raise ApiError(HTTPStatus.BAD_REQUEST, "only a refused case can be appealed")
            r = refusal["payload"]
            if r["applicant"] != applicant:
                raise ApiError(HTTPStatus.BAD_REQUEST, "the refusal is for a different applicant")
            last = date.fromisoformat(r["decided"]) + timedelta(days=certify.APPEAL_DAYS)
            if date.today() > last:
                raise ApiError(HTTPStatus.BAD_REQUEST, f"the {certify.APPEAL_DAYS}-day appeal window closed on {last}")
        with self.lock:
            cases = sorted(self.cases.glob("*.json"), key=lambda p: p.stat().st_mtime)
            for old in cases[: max(0, len(cases) - self.DESK_MAX + 1)]:
                old.unlink()
            cid = os.urandom(8).hex()
            case = {"id": cid, "created": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "assessment": payload, "signed": None, "panel": None, "decision": None, "appeal_of": refusal}
            certify.write_json(self.cases / f"{cid}.json", case)
        return dict(self._case_state(case), sign=self._to_sign(payload))

    def desk_case(self, cid: str) -> dict:
        """A case; while the assessor has not signed, with the exact bytes to sign; once decided, with the
        signed certificate or refusal."""
        case = certify.load_json(self._case_path(cid))
        out = self._case_state(case)
        if case["signed"] is None:
            return dict(out, sign=self._to_sign(case["assessment"]))
        return dict(out, document=case["decision"]) if case["decision"] else out

    def desk_sign_assessment(self, cid: str, body: dict) -> dict:
        with self.lock:
            path = self._case_path(cid)
            case = certify.load_json(path)
            if case["signed"] is not None:
                raise ApiError(HTTPStatus.CONFLICT, "the assessor has already signed this case")
            doc = self._signature(body, "assessor", case["assessment"])
            why = roster.check(roster.load(self.desk), case["assessment"]["assessor"], "assessor", doc["signature"]["public_key"])
            if why:
                raise ApiError(HTTPStatus.FORBIDDEN, why)
            case["signed"] = doc
            certify.write_json(path, case)
        return self._case_state(case)

    def _panel_payload(self, case: dict, body: dict) -> dict:
        panel = self._person(body.get("panel"), "panel")
        decision = body.get("decision")
        if decision not in ("approve", "refuse"):
            raise ApiError(HTTPStatus.BAD_REQUEST, "decision: approve or refuse")
        level = body.get("level")
        if decision == "refuse" or level in (None, ""):
            level = None
        elif level not in certify.LEVELS:
            raise ApiError(HTTPStatus.BAD_REQUEST, "level: 1 to 5")
        out = {"type": "qrbd-panel-decision", "assessment_sha384": certify.doc_hash(case["signed"]),
               "panel": panel, "decision": decision, "level": level, "date": date.today().isoformat()}
        if case.get("appeal_of"):  # the panel signs that this decides an appeal, and against which refusal
            out["appeal_of_refusal_sha384"] = certify.doc_hash(case["appeal_of"])
        return out

    def desk_panel_payload(self, cid: str, body: dict) -> dict:
        case = certify.load_json(self._case_path(cid))
        if case["signed"] is None:
            raise ApiError(HTTPStatus.CONFLICT, "the assessor has not signed this case yet")
        return self._to_sign(self._panel_payload(case, body))

    def desk_decide(self, cid: str, body: dict) -> dict:
        """The panel member's signed decision on the signed assessment. A different person, with a different
        key, from the assessor; certify.decide enforces the rest. An approval is signed by this server's
        issuer key and published on the desk register; a refusal is signed and kept with the case."""
        with self.lock:
            path = self._case_path(cid)
            case = certify.load_json(path)
            if case["signed"] is None:
                raise ApiError(HTTPStatus.CONFLICT, "the assessor has not signed this case yet")
            if case["decision"] is not None:
                raise ApiError(HTTPStatus.CONFLICT, "this case has been decided")
            want = self._panel_payload(case, body.get("decision") if isinstance(body.get("decision"), dict) else {})
            panel_doc = self._signature(body, "panel", want)
            if panel_doc["signature"]["public_key"] == case["signed"]["signature"]["public_key"]:
                raise ApiError(HTTPStatus.BAD_REQUEST, "the panel member signed with the assessor's key: a decision needs a second person")
            pinned = roster.load(self.desk)
            why = roster.check(pinned, want["panel"], "panel", panel_doc["signature"]["public_key"])
            if why:
                raise ApiError(HTTPStatus.FORBIDDEN, why)
            if pinned is not None:  # the assessor too, as pinned now
                why = roster.check(pinned, case["assessment"]["assessor"], "assessor", case["signed"]["signature"]["public_key"])
                if why:
                    raise ApiError(HTTPStatus.FORBIDDEN, f"assessor: {why}")
            try:
                assessor_pub = base64.b64decode(case["signed"]["signature"]["public_key"])
                key, _ = evidence.load_or_create_key(self.desk / "issuer.key")
                out = certify.decide(case["signed"], assessor_pub, want["panel"], want["decision"], date.today(), want["level"],
                                     appeal_of=case.get("appeal_of"),
                                     issuer_pub=evidence.public_raw(key) if case.get("appeal_of") else None)
            except ValueError as e:
                raise ApiError(HTTPStatus.BAD_REQUEST, str(e)) from None
            out["panel_key"] = panel_doc["signature"]["key_id"]
            out["panel_decision_sha384"] = certify.doc_hash(panel_doc)
            out["roster_sha384"] = roster.digest(pinned) if pinned is not None else None
            signed = certify.sign_doc(out, key, "issuer")
            if out["type"] == "qrbd-certificate":
                if len(certify.read_register(self.desk / "register")) >= self.DESK_REGISTER_MAX:
                    raise ApiError(HTTPStatus.CONFLICT, f"this demo register is full ({self.DESK_REGISTER_MAX} entries)")
                try:
                    certify.publish(self.desk / "register", signed, key)
                except ValueError as e:
                    raise ApiError(HTTPStatus.CONFLICT, str(e)) from None
            case.update(panel=panel_doc, decision=signed)
            certify.write_json(path, case)
        return dict(self._case_state(case), document=signed)

    def desk_surveil(self, cert_id: str) -> dict:
        """Surveillance of a desk certificate (certify.surveil): the latest estate scan of each product in
        its scope, verified against the collector key, compared with the certified baseline. A new
        critical weakness opens a fix window; unfixed by its date, the certificate is suspended; fixed,
        the window closes. Every run is recorded on the register, signed by the issuer key."""
        reg = self.desk / "register"
        issued = {e["payload"]["certificate_id"]: e["payload"]["certificate"]["payload"] for e in certify.read_register(reg)
                  if e["payload"]["event"] == "issued"}
        if cert_id not in issued:
            raise ApiError(HTTPStatus.NOT_FOUND, "no such certificate on this server's register")
        latest = {s["asset"]: s for s in self.estate()}
        scope = issued[cert_id]["scope"]
        missing = [a for a in scope if a not in latest]
        if missing:
            raise ApiError(HTTPStatus.BAD_REQUEST, "no signed scan here of " + ", ".join(missing))
        trusted = evidence.public_raw(evidence.load_or_create_key(self.key)[0])
        try:
            bundles = [certify.Bundle(self.bundle_dir(latest[a]["id"]), trusted) for a in scope]
        except ValueError as e:
            raise ApiError(HTTPStatus.BAD_REQUEST, " ".join(self._tidy(str(e))) or "evidence does not verify") from None
        key, _ = evidence.load_or_create_key(self.desk / "issuer.key")
        with self.lock:
            if len(certify.read_register(reg)) >= self.DESK_REGISTER_MAX:
                raise ApiError(HTTPStatus.CONFLICT, f"this demo register is full ({self.DESK_REGISTER_MAX} entries)")
            try:
                entry = certify.surveil(reg, cert_id, bundles, key, date.today())
            except ValueError as e:
                raise ApiError(HTTPStatus.CONFLICT, str(e)) from None
        e = entry["payload"]
        st = certify.status(reg, cert_id, date.today())
        return {"certificate_id": cert_id, "event": e["event"], "at": e["at"], "findings": e.get("findings", []),
                "fix_by": e.get("fix_by"), "scans": [latest[a]["id"] for a in scope], "status": st["status"] if st else None}

    def desk_register(self, q: dict) -> dict:
        try:
            on = date.fromisoformat(q["on"][0]) if q.get("on") else date.today()
        except ValueError:
            raise ApiError(HTTPStatus.BAD_REQUEST, "on: a date, YYYY-MM-DD") from None
        key, _ = evidence.load_or_create_key(self.desk / "issuer.key")
        return register_view(self.desk / "register", evidence.public_raw(key), on)

    def gate_scans(self) -> set[str]:
        try:
            return set(json.loads((self.root / "gate-scans.json").read_text(encoding="utf-8")))
        except (OSError, ValueError):
            return set()

    # ---- Q-Sentinel: NIST IR 8547 impact ----
    @staticmethod
    def _order(s: dict) -> tuple:
        """As-of date, then scan number (name-N), then review (-rN), all as numbers: later is newer."""
        m = re.search(r"-(\d+)(?:-r(\d+))?$", s["id"])
        return (s["as_of"] or "", int(m.group(1)) if m else 0, int(m.group(2) or 0) if m else 0)

    def estate(self) -> list[dict]:
        """The latest scan of each asset (_order). Scans the CI gate made of proposed changes are not the
        estate, and are left out."""
        order = self._order
        best: dict[str, dict] = {}
        skip = self.gate_scans()
        for s in self.list():
            if s["id"] in skip:
                continue
            b = best.get(s["asset"])
            if b is None or order(s) > order(b):
                best[s["asset"]] = s
        return sorted(best.values(), key=lambda s: s["asset"] or "")

    def timeline(self) -> dict:
        """Every quantum-vulnerable public-key use in the latest scan of each asset (estate()), with when
        IR 8547 deprecates and disallows it (timeline.py)."""
        from . import timeline as tl
        best = self.estate()
        scans = [(s["id"], s["asset"], [f for f in self.findings(self.bundle_dir(s["id"])) if not f.dismissed]) for s in best]
        return dict(tl.impact(scans), scans=[{"id": s["id"], "asset": s["asset"], "as_of": s["as_of"]} for s in best])

    # ---- migration progress ----
    def progress(self, query: dict) -> dict:
        """Migration progress of one asset (progress.build, as `qr progress` does) over its estate scans:
        one per as-of date, the newest of that day (_order), CI gate scans left out. Each scan is verified
        against this workspace's collector key first. With target, a straight-line projection to it."""
        from . import progress as prog
        assets = sorted({s["asset"] for s in self.estate()})
        asset = (query.get("asset") or [""])[0]
        if asset not in assets:
            raise ApiError(HTTPStatus.BAD_REQUEST, "asset: one of the assets scanned here" if assets else "no signed scans yet")
        target = None
        if (query.get("target") or [""])[0]:
            try:
                target = date.fromisoformat(query["target"][0])
            except ValueError:
                raise ApiError(HTTPStatus.BAD_REQUEST, "target: a date, YYYY-MM-DD") from None
        skip = self.gate_scans()
        per_day: dict[str, dict] = {}
        for s in self.list():
            if s["asset"] == asset and s["id"] not in skip and s["as_of"]:
                b = per_day.get(s["as_of"])
                if b is None or self._order(s) > self._order(b):
                    per_day[s["as_of"]] = s
        if len(per_day) < 2:
            return {"asset": asset, "assets": assets, "dates": sorted(per_day), "view": None,
                    "note": "Progress needs scans of this asset on at least two different as-of dates."}
        trusted = evidence.public_raw(evidence.load_or_create_key(self.key)[0])
        chosen = [per_day[d] for d in sorted(per_day)]
        try:
            bundles = [certify.Bundle(self.bundle_dir(s["id"]), trusted) for s in chosen]
            view = prog.build(bundles, target)
        except ValueError as e:
            raise ApiError(HTTPStatus.BAD_REQUEST, str(e)) from None
        for sc, s in zip(view["scans"], chosen):
            sc["scan"] = s["id"]
        return {"asset": asset, "assets": assets, "dates": sorted(per_day), "view": view, "note": None}

    # ---- initial migration plan against one source's milestones ----
    def estate_plan(self, query: dict, supply_view: dict | None) -> dict:
        from . import estate_plan
        src = (query.get("source") or ["uk-ncsc"])[0]
        best = self.estate()
        scans = [(s, self.findings(self.bundle_dir(s["id"]))) for s in best]
        try:
            return estate_plan.build(src, scans, supply_view["suppliers"] if supply_view else None, date.today())
        except ValueError as e:
            raise ApiError(HTTPStatus.BAD_REQUEST, str(e)) from None

    # ---- Q-Proof: signed evidence pack ----
    PACK_TYPE = "qready-evidence-pack"
    PACK_LIMITS = ["Lists signed scans and what they found; it is not a certificate and awards no level (QRbD 4.1.1).",
                   "Covers only the scans listed: not a statement about anything they did not scan.",
                   "Signed with this workspace's collector key: it shows who made it and that it is unchanged, "
                   "not that the scans are complete.",
                   "Not a legal or regulatory compliance opinion."]

    def _manifest_sha384(self, scan_id: str) -> str:
        return hashlib.sha384((self.bundle_dir(scan_id) / evidence.MANIFEST).read_bytes()).hexdigest()

    def pack(self, body: dict) -> dict:
        """A signed evidence pack: the latest scan of each asset, with its manifest hash, signature check,
        findings and review state, and the NIST IR 8547 counts, signed with ML-DSA-65 by the collector key."""
        purpose = body.get("purpose") or ""
        if not isinstance(purpose, str) or len(purpose) > 120 or any(ord(c) < 32 for c in purpose):
            raise ApiError(HTTPStatus.BAD_REQUEST, "purpose: up to 120 characters of plain text")
        best = self.estate()
        if not best:
            raise ApiError(HTTPStatus.CONFLICT, "no signed scans in this workspace yet")
        t = self.timeline()
        scans = [{"id": s["id"], "asset": s["asset"], "as_of": s["as_of"], "bundle_id": s["bundle_id"],
                  "manifest_sha384": self._manifest_sha384(s["id"]), "collector_key_id": s["key_id"],
                  "signature_verified": s["verified"], "open_findings": s["findings"], "vulnerable_or_unknown": s["vulnerable"],
                  "bands": s["bands"], "review": {k: (s["review"] or {}).get(k) for k in ("reviewed", "total", "signed")} if s["review"] else None}
                 for s in best]
        payload = {"type": self.PACK_TYPE, "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                   "purpose": " ".join(purpose.split()) or None, "scans": scans,
                   "ir8547": {"source": t["source"], **t["totals"]}, "limitations": self.PACK_LIMITS}
        key, _ = evidence.load_or_create_key(self.key)
        return certify.sign_doc(payload, key, "collector")

    def pack_verify(self, body: dict) -> dict:
        """Check a pack: its signature against this workspace's collector key, then each scan it lists
        against the scan held here (same manifest bytes, still verifies)."""
        doc = body.get("pack")
        if not isinstance(doc, dict) or not isinstance(doc.get("payload"), dict) or doc["payload"].get("type") != self.PACK_TYPE:
            raise ApiError(HTTPStatus.BAD_REQUEST, "pack: a Q-Proof evidence pack (JSON)")
        trusted = evidence.public_raw(evidence.load_or_create_key(self.key)[0])
        problems = certify.verify_doc(doc, trusted_pub=trusted, role="collector")
        scans = self._scan_states(doc["payload"].get("scans"), trusted)
        return {"signature_ok": not problems, "problems": problems, "key_id": evidence.key_id(trusted), "scans": scans,
                "ok": not problems and all(x["state"] == "matches" for x in scans)}

    def _scan_states(self, listed, trusted: bytes) -> list[dict]:
        """Each scan a signed document lists, against the scan held here: same manifest bytes, still verifies."""
        scans = []
        for s in listed if isinstance(listed, list) else []:
            sid = s.get("id") if isinstance(s, dict) else None
            try:
                here = self._manifest_sha384(sid) if isinstance(sid, str) else None
            except (ApiError, OSError):
                here = None
            if here is None:
                state = "not held on this server"
            elif here != s.get("manifest_sha384"):
                state = "differs from the scan held here"
            else:
                state = "matches" if not evidence.verify_bundle(self.bundle_dir(sid), trusted) else "held here, but no longer verifies"
            scans.append({"id": sid, "asset": s.get("asset") if isinstance(s, dict) else None, "state": state})
        return scans

    # ---- statement of intent (UK NCSC, "Timelines for migration to post-quantum cryptography") ----
    STATEMENT_TYPE = "qready-pqc-statement-of-intent"
    STATEMENT_GUIDANCE = {
        "text": "To signal the demand to your suppliers and demonstrate to your customers and other stakeholders that "
                "you are actively addressing the threat, you could consider sharing a statement of intent for your PQC "
                "migration. This statement of intent could include recognition of the quantum threat, your proposed "
                "responses, level of ambition and timelines, and the desired end-state.",
        "source": "UK NCSC, Timelines for migration to post-quantum cryptography (2025-03-20)",
        "url": "https://www.ncsc.gov.uk/guidance/pqc-migration-timelines"}
    STATEMENT_THREAT = ("A sufficiently large quantum computer would break the public-key algorithms in wide use today, "
                        "RSA and elliptic-curve cryptography among them. Data protected by them today can be recorded "
                        "now and decrypted later, so data that must stay secret for years is at risk before such a computer "
                        "exists.")
    STATEMENT_LIMITS = [
        "The ambition and end state are the organisation's own words; the engine records them and does not check them.",
        "The paragraph recognising the threat is the engine's standard wording, not a quotation.",
        "The planned work covers only the assets scanned on this server, in their latest signed scans.",
        "The timelines are the named source's, quoted; which work comes first is the engine's rule, stated in the plan.",
        "Signed by this server's evidence collector key: it shows who made the statement's facts and that nothing changed "
        "since. It is not a certificate and awards no QRbD level.",
    ]

    @staticmethod
    def _text(body: dict, field: str, most: int, need: bool = True) -> str | None:
        v = body.get(field)
        if v in (None, "") and not need:
            return None
        if not isinstance(v, str) or not v.strip() or len(v) > most or any(ord(c) < 32 and c not in "\n\t" for c in v):
            raise ApiError(HTTPStatus.BAD_REQUEST, f"{field}: up to {most} characters of plain text")
        return " ".join(v.split())

    def statement(self, body: dict, supply_view: dict | None) -> dict:
        org = self._text(body, "organisation", 120)
        ambition = self._text(body, "ambition", 600)
        end_state = self._text(body, "end_state", 600)
        plan = self.estate_plan({"source": [body.get("source") or "uk-ncsc"]}, supply_view)
        if not plan["scans"]:
            raise ApiError(HTTPStatus.CONFLICT, "no signed scans in this workspace yet")
        from . import deadlines
        src = next(x for x in deadlines.SOURCES if x["id"] == plan["source"]["id"])
        payload = {
            "type": self.STATEMENT_TYPE, "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "as_of": plan["as_of"], "organisation": org, "guidance": self.STATEMENT_GUIDANCE,
            "recognition_of_the_threat": self.STATEMENT_THREAT,
            "timelines": {"source": {k: src[k] for k in ("authority", "title", "published", "url")},
                          "milestones": [{k: m[k] for k in ("when", "deadline", "text") } | ({"scope": m["scope"]} if m.get("scope") else {})
                                         for m in src["milestones"]]},
            "proposed_responses": {
                "rule": plan["rule"],
                "phases": [{"phase": ph["phase"], "due": ph["milestone"]["when"] if ph["milestone"] else None,
                            "deadline": ph["milestone"]["deadline"] if ph["milestone"] else None,
                            "work_items": ph["count"], "findings": ph["findings"], "assets": ph["assets"]} for ph in plan["phases"]],
                "suppliers_not_yet_meeting_requirement": len(plan["suppliers"]) if plan["suppliers_loaded"] else None},
            "in_the_organisations_words": {"level_of_ambition": ambition, "desired_end_state": end_state},
            "scans": [{"id": x["id"], "asset": x["asset"], "as_of": x["as_of"], "manifest_sha384": self._manifest_sha384(x["id"])}
                      for x in plan["scans"]],
            "limitations": self.STATEMENT_LIMITS}
        key, _ = evidence.load_or_create_key(self.key)
        return certify.sign_doc(payload, key, "collector")

    def statement_verify(self, body: dict) -> dict:
        doc = body.get("statement")
        if not isinstance(doc, dict) or not isinstance(doc.get("payload"), dict) or doc["payload"].get("type") != self.STATEMENT_TYPE:
            raise ApiError(HTTPStatus.BAD_REQUEST, "statement: a statement of intent made here (JSON)")
        trusted = evidence.public_raw(evidence.load_or_create_key(self.key)[0])
        problems = certify.verify_doc(doc, trusted_pub=trusted, role="collector")
        scans = self._scan_states(doc["payload"].get("scans"), trusted)
        return {"signature_ok": not problems, "problems": problems, "key_id": evidence.key_id(trusted), "scans": scans,
                "ok": not problems and all(x["state"] == "matches" for x in scans)}

    # ---- CI gate ----
    def gate(self, body: dict) -> dict:
        """Q-Agile: `qr gate` between two versions of one product. Scans the baseline folder and the
        candidate folder as the same asset, then applies the default gate policy: fail on new Critical or
        High quantum-vulnerable uses, and on any post-quantum use removed (a rollback). Also returns the
        SARIF a pull request would show."""
        from . import gate as ci_gate
        from .progress import _diff
        names = [body.get("baseline"), body.get("candidate")]
        if not all(isinstance(n, str) and n.strip() for n in names) or names[0] == names[1]:
            raise ApiError(HTTPStatus.BAD_REQUEST, "baseline and candidate: two different folders inside the scan root")
        # one product, two versions: name it by what the folder names share (web-edge, web-edge-fixed)
        shared = os.path.commonprefix([names[0].split("-"), names[1].split("-")])
        asset = f"Albion {' '.join(shared) if shared else names[0].replace('-', ' ')} (fictional)"
        made = [self.scan({"path": n, "asset": asset, "exposure": "external", "impact": 4}) for n in names]
        with self.lock:  # scans of proposed changes: kept out of the estate views (timeline, overview)
            ids = self.gate_scans() | {m["id"] for m in made}
            (self.root / "gate-scans.json").write_text(json.dumps(sorted(ids)), encoding="utf-8")
        trusted = evidence.public_raw(evidence.load_or_create_key(self.key)[0])
        base, cur = (certify.Bundle(self.bundle_dir(m["id"]), trusted) for m in made)
        policy = dict(ci_gate.DEFAULT_POLICY)
        result = ci_gate.evaluate(cur, base, policy, date.today())
        # what the change removed, by the gate's own matching (test code ignored, as the policy says)
        keep = lambda fs: [f for f in fs if not (policy["ignore_tests"] and f.in_tests)]  # noqa: E731
        fixed = [f for f in _diff(keep(base.live), keep(cur.live))["fixed"] if f.quantum_status != "resistant"]
        return {"result": result, "summary": ci_gate.summary_lines(result), "baseline_scan": made[0]["id"],
                "vulnerable_removed": [{"algorithm": f.label, "band": f.band, "path": f.path, "line": f.line} for f in fixed],
                "candidate_scan": made[1]["id"], "sarif": ci_gate.sarif(cur, result)}

    # ---- Q-Device ----
    UPDATE_SUFFIXES = (".zip", ".img", ".bin", ".fw", ".hex")

    def device(self, body: dict) -> dict:
        """Q-Device: scan a firmware folder as firmware, then sign each update file in it with a real
        ML-DSA-65 update-signing key and check the signature, next to RSA-2048 for size.

        The signature is over a small update manifest (file name, size, SHA-384), the way update
        systems sign a manifest rather than the whole image. It shows the post-quantum signature is
        made and checked for real; a device can only check it once its bootloader trusts the key."""
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import padding, rsa

        rel = body.get("path")
        if not isinstance(rel, str) or not rel.strip():
            raise ApiError(HTTPStatus.BAD_REQUEST, "path: a firmware folder inside the scan root")
        made = self.scan({"path": rel, "asset": f"Albion {rel.replace('-', ' ')} (fictional)", "component_kind": "firmware",
                          "impact": 4, "secrecy_years": 15, "exposure": "external"})
        folder = (self.scan_root / rel).resolve()
        files = sorted(p for p in (folder.iterdir() if folder.is_dir() else [folder])
                       if p.is_file() and p.suffix.lower() in self.UPDATE_SUFFIXES and p.stat().st_size <= 64 * 1024 * 1024)[:4]
        key, _ = evidence.load_or_create_key(self.root / "update-signing.key")
        pub = key.public_key()
        pub_raw = evidence.public_raw(key)
        rsa_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)  # for size only, never kept
        rsa_pub = rsa_key.public_key().public_bytes(serialization.Encoding.DER, serialization.PublicFormat.SubjectPublicKeyInfo)
        signed = []
        for f in files:
            manifest = {"file": f.name, "bytes": f.stat().st_size, "sha384": hashlib.sha384(f.read_bytes()).hexdigest()}
            msg = evidence.canonical(manifest)
            sig = key.sign(msg)
            pub.verify(sig, msg)  # raises if it does not verify
            changed = bytearray(msg)
            changed[-3] ^= 1  # one bit of the digest text changed: a different image
            try:
                pub.verify(sig, bytes(changed))
                rejected = False
            except InvalidSignature:
                rejected = True
            rsa_sig = rsa_key.sign(msg, padding.PKCS1v15(), hashes.SHA384())
            signed.append(dict(manifest, algorithm="ML-DSA-65", signature_bytes=len(sig), public_key_bytes=len(pub_raw),
                               verified=True, changed_rejected=rejected,
                               rsa2048={"signature_bytes": len(rsa_sig), "public_key_bytes": len(rsa_pub)}))
        d = self.bundle_dir(made["id"])
        binaries = json.loads((d / "binaries.json").read_text(encoding="utf-8")) if (d / "binaries.json").is_file() else []
        plan = json.loads((d / "plan.json").read_text(encoding="utf-8"))["items"]
        return dict(made, binaries=binaries, plan=plan, update_signing=signed,
                    update_key_id=evidence.key_id(pub_raw))

    # ---- Q-Lab ----
    def lab_latest(self) -> dict | None:
        done = sorted((d for d in self.labs.iterdir() if (d / "lab.json").is_file()), key=lambda d: d.name)
        if not done:
            return None
        d = done[-1]
        m = json.loads((d / evidence.MANIFEST).read_text(encoding="utf-8"))
        return {"id": d.name, "bundle_id": m["bundle_id"], "key_id": m["collector"]["key_id"],
                "verified": not evidence.verify_bundle(d),
                "result": json.loads((d / "lab.json").read_text(encoding="utf-8"))}

    def lab_run(self, body: dict) -> dict:
        from . import lab

        rounds = body.get("rounds", 20)
        if not isinstance(rounds, int) or not 5 <= rounds <= (40 if self.public else 1000):
            raise ApiError(HTTPStatus.BAD_REQUEST, f"rounds: a whole number from 5 to {40 if self.public else 1000}")
        why = lab.supported()
        if why:
            raise ApiError(HTTPStatus.NOT_IMPLEMENTED, why)
        with self.lock:
            try:
                result = lab.run(rounds)
            except ValueError as e:
                raise ApiError(HTTPStatus.INTERNAL_SERVER_ERROR, str(e)) from None
            key, _ = evidence.load_or_create_key(self.key)
            out = self.labs / time.strftime("%Y%m%dT%H%M%S", time.gmtime())
            n = 1
            while out.exists():
                out = out.with_name(out.name.split("-")[0] + f"-{n}")
                n += 1
            lab.write(out, result, key)
            self._prune(self.labs)
        return self.lab_latest()


class RateLimit:
    """At most `per_minute` writes in any 60 seconds, across all callers (no client address to trust)."""

    def __init__(self, per_minute: int):
        self.per_minute = per_minute
        self.times: deque[float] = deque()
        self.lock = threading.Lock()

    def take(self) -> bool:
        if self.per_minute <= 0:
            return True
        now = time.monotonic()
        with self.lock:
            while self.times and now - self.times[0] > 60:
                self.times.popleft()
            if len(self.times) >= self.per_minute:
                return False
            self.times.append(now)
            return True


def risk_values(q: dict[str, list[str]]) -> dict:
    """The same P = I x V x U as a scan, for the console's calculator."""
    def num(name, lo, hi, default):
        try:
            v = float(q.get(name, [default])[0])
        except ValueError:
            raise ApiError(HTTPStatus.BAD_REQUEST, f"{name}: a number") from None
        if not lo <= v <= hi:
            raise ApiError(HTTPStatus.BAD_REQUEST, f"{name}: between {lo} and {hi}")
        return v
    status = q.get("status", ["broken"])[0]
    exposure = q.get("exposure", ["internal"])[0]
    if status not in _STATUSES or exposure not in risk.EXPOSURE:
        raise ApiError(HTTPStatus.BAD_REQUEST, "status or exposure not recognised")
    try:
        today = date.fromisoformat(q["as_of"][0]) if "as_of" in q else date.today()
    except ValueError:
        raise ApiError(HTTPStatus.BAD_REQUEST, "as_of: a date, YYYY-MM-DD") from None
    i, x, y = num("impact", 1, 5, 3), num("secrecy_years", 0, 100, 10), num("migration_years", 0, 30, 3)
    scores = risk.score_values(i, risk.BASE[status] * risk.EXPOSURE[exposure], x, y, today)
    return {"model_version": risk.MODEL_VERSION, "scores": scores, "band": band_for(scores["central"]),
            "scenario_years": risk.SCENARIO_YEAR}


def make_handler(ws: Workspace, port_ref: list[int], public_hosts: frozenset[str] = frozenset(),
                 limit: RateLimit | None = None):
    limit = limit or RateLimit(0)

    class Handler(BaseHTTPRequestHandler):
        server_version = f"Q-Platform/{VERSION}"
        timeout = 30  # a client that stalls mid-request is dropped

        def log_message(self, fmt, *args):  # quiet; the CLI prints one line per scan instead
            pass

        def _host_ok(self) -> bool:
            host = (self.headers.get("Host") or "").lower()
            if public_hosts:
                return host in public_hosts or host.rsplit(":", 1)[0] in public_hosts
            return host in {f"127.0.0.1:{port_ref[0]}", f"localhost:{port_ref[0]}"}

        def _body(self, write: bool = True) -> dict:
            if (self.headers.get("Content-Type") or "").split(";")[0].strip() != "application/json":
                raise ApiError(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "send application/json")
            try:
                length = int(self.headers.get("Content-Length") or 0)
            except ValueError:
                raise ApiError(HTTPStatus.BAD_REQUEST, "bad Content-Length") from None
            if not 0 <= length <= 64_000:
                raise ApiError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "request too large")
            try:
                body = json.loads(self.rfile.read(length) or b"{}")
            except (json.JSONDecodeError, UnicodeDecodeError):
                raise ApiError(HTTPStatus.BAD_REQUEST, "body is not JSON") from None
            if not isinstance(body, dict):
                raise ApiError(HTTPStatus.BAD_REQUEST, "body must be a JSON object")
            if write and not limit.take():
                raise ApiError(HTTPStatus.TOO_MANY_REQUESTS, "this demo is busy: try again in a minute")
            return body

        def _send(self, status: int, body: bytes, ctype: str, extra: dict | None = None, cache: str = "no-store"):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", cache)
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _json(self, status: int, obj) -> None:
            self._send(status, json.dumps(obj, ensure_ascii=False).encode(), "application/json; charset=utf-8")

        def _route(self, method: str):
            url = urlparse(self.path)
            parts = [p for p in url.path.split("/") if p]
            if parts == ["healthz"] and method == "GET":  # for a host's health check, which may use any Host
                return self._json(HTTPStatus.OK, {"ok": True})
            if not self._host_ok():
                return self._json(HTTPStatus.FORBIDDEN, {"error": "unexpected Host header"})
            try:
                if method == "GET" and parts == ["classic"]:
                    return self._send(HTTPStatus.OK, console_html(), "text/html; charset=utf-8",
                                      {"Content-Security-Policy": _CLASSIC_CSP})
                if method == "GET" and parts[:1] != ["api"]:
                    found = app_file(parts)
                    if found is None and not parts:  # no built app: fall back to the classic console
                        return self._send(HTTPStatus.OK, console_html(), "text/html; charset=utf-8",
                                          {"Content-Security-Policy": _CLASSIC_CSP})
                    if found is None:
                        raise ApiError(HTTPStatus.NOT_FOUND, "not found")
                    body, ctype = found
                    immutable = parts[:1] == ["assets"]  # file names carry a content hash
                    return self._send(HTTPStatus.OK, body, ctype, {"Content-Security-Policy": _APP_CSP},
                                      cache="public, max-age=31536000, immutable" if immutable else "no-cache")
                if parts[:1] != ["api"]:
                    raise ApiError(HTTPStatus.NOT_FOUND, "not found")
                p = parts[1:]
                if method == "GET" and p == ["health"]:
                    return self._json(HTTPStatus.OK, {"ok": True, "version": VERSION, "model_version": risk.MODEL_VERSION,
                                                      "scan_root": ws.scan_root.name, "folders": ws.folders(),
                                                      "public": ws.public, "scans": len(ws.list()),
                                                      "supply": ws.supply is not None})
                if method == "GET" and p == ["scans"]:
                    return self._json(HTTPStatus.OK, ws.list())
                if method == "POST" and p == ["scans"]:
                    return self._json(HTTPStatus.CREATED, ws.scan(self._body()))
                if p[:1] == ["drafts"]:
                    if method == "GET" and len(p) == 1:
                        return self._json(HTTPStatus.OK, ws.drafts())
                    if method == "GET" and len(p) == 2:
                        return self._json(HTTPStatus.OK, ws.draft(p[1]))
                    if method == "DELETE" and len(p) == 2:
                        return self._json(HTTPStatus.OK, ws.draft_delete(p[1]))
                    if method == "POST" and len(p) == 3 and p[2] == "payload":
                        return self._json(HTTPStatus.OK, ws.draft_payload(p[1], self._body(write=False)))
                    if method == "POST" and len(p) == 3 and p[2] == "signoffs":
                        return self._json(HTTPStatus.OK, ws.draft_sign(p[1], self._body()))
                    if method == "POST" and len(p) == 3 and p[2] == "apply":
                        self._body()  # {} : counted as a write
                        return self._json(HTTPStatus.CREATED, ws.draft_apply(p[1]))
                if method == "POST" and p == ["statement"]:
                    return self._json(HTTPStatus.OK, ws.statement(self._body(), ws.supply.view({}) if ws.supply else None))
                if method == "POST" and p == ["statement", "verify"]:
                    return self._json(HTTPStatus.OK, ws.statement_verify(self._body(write=False)))
                if method == "GET" and p == ["certificates"]:
                    from . import cert_horizon
                    src = (parse_qs(url.query).get("source") or ["us-nist"])[0]
                    try:
                        return self._json(HTTPStatus.OK, cert_horizon.build(
                            src, [(x, ws.findings(ws.bundle_dir(x["id"]))) for x in ws.estate()], date.today()))
                    except ValueError as e:
                        raise ApiError(HTTPStatus.BAD_REQUEST, str(e)) from None
                if method == "GET" and p == ["keys"]:
                    from . import key_inventory
                    return self._json(HTTPStatus.OK, key_inventory.build(
                        [(x, ws.findings(ws.bundle_dir(x["id"]))) for x in ws.estate()]))
                if method == "GET" and p == ["plan"]:
                    return self._json(HTTPStatus.OK, ws.estate_plan(parse_qs(url.query), ws.supply.view({}) if ws.supply else None))
                if method == "GET" and p == ["deadlines"]:
                    from . import deadlines
                    return self._json(HTTPStatus.OK, deadlines.public(date.today()))
                if method == "POST" and p == ["assess"]:
                    return self._json(HTTPStatus.OK, ws.assess(self._body()))
                if p and p[0] == "desk":
                    if method == "GET" and p == ["desk"]:
                        return self._json(HTTPStatus.OK, ws.desk_cases())
                    if method == "POST" and p == ["desk"]:
                        return self._json(HTTPStatus.CREATED, ws.desk_open(self._body()))
                    if method == "POST" and len(p) == 4 and p[1] == "register" and p[3] == "surveil":
                        return self._json(HTTPStatus.OK, ws.desk_surveil(p[2]))
                    if method == "GET" and p == ["desk", "roster"]:
                        return self._json(HTTPStatus.OK, roster.public(roster.load(ws.desk)))
                    if method == "GET" and p == ["desk", "register"]:
                        return self._json(HTTPStatus.OK, ws.desk_register(parse_qs(url.query)))
                    if method == "GET" and len(p) == 2:
                        return self._json(HTTPStatus.OK, ws.desk_case(p[1]))
                    if method == "POST" and len(p) == 3 and p[2] == "assessment":
                        return self._json(HTTPStatus.OK, ws.desk_sign_assessment(p[1], self._body()))
                    if method == "POST" and len(p) == 3 and p[2] == "panel-payload":
                        return self._json(HTTPStatus.OK, ws.desk_panel_payload(p[1], self._body(write=False)))
                    if method == "POST" and len(p) == 3 and p[2] == "decision":
                        return self._json(HTTPStatus.OK, ws.desk_decide(p[1], self._body()))
                if method == "POST" and p == ["pack"]:
                    return self._json(HTTPStatus.CREATED, ws.pack(self._body()))
                if method == "POST" and p == ["pack", "verify"]:
                    return self._json(HTTPStatus.OK, ws.pack_verify(self._body(write=False)))
                if method == "GET" and p == ["progress"]:
                    return self._json(HTTPStatus.OK, ws.progress(parse_qs(url.query)))
                if method == "GET" and p == ["timeline"]:
                    return self._json(HTTPStatus.OK, ws.timeline())
                if method == "POST" and p == ["gate"]:
                    return self._json(HTTPStatus.OK, ws.gate(self._body()))
                if method == "POST" and p == ["device"]:
                    return self._json(HTTPStatus.CREATED, ws.device(self._body()))
                if method == "GET" and p == ["lab"]:
                    return self._json(HTTPStatus.OK, ws.lab_latest())  # null until the first run
                if method == "POST" and p == ["lab"]:
                    return self._json(HTTPStatus.CREATED, ws.lab_run(self._body()))
                if method == "GET" and len(p) == 2 and p[0] == "scans":
                    return self._json(HTTPStatus.OK, ws.detail(p[1]))
                if method == "POST" and len(p) == 3 and p[0] == "scans" and p[2] == "drafts":
                    return self._json(HTTPStatus.CREATED, ws.draft_create(p[1], self._body()))
                if method == "POST" and len(p) == 3 and p[0] == "scans" and p[2] == "review":
                    return self._json(HTTPStatus.CREATED, ws.review(p[1], self._body()))
                if method == "GET" and len(p) == 3 and p[0] == "scans" and p[2] == "verify":
                    problems = evidence.verify_bundle(ws.bundle_dir(p[1]))
                    return self._json(HTTPStatus.OK, {"ok": not problems, "problems": problems})
                if method == "GET" and len(p) == 3 and p[0] == "scans" and p[2] in _FILES:
                    name, ctype = _FILES[p[2]]
                    d = ws.bundle_dir(p[1])
                    if not (d / name).is_file():
                        raise ApiError(HTTPStatus.NOT_FOUND, f"this scan has no {name}")
                    extra = {"Content-Disposition": f'attachment; filename="{d.name}-{name}"'} if name.endswith(".pdf") else None
                    return self._send(HTTPStatus.OK, (d / name).read_bytes(), ctype, extra)
                if p and p[0] == "register" and ws.supply is None:
                    raise ApiError(HTTPStatus.NOT_FOUND, "no supply programme on this server (qr serve --supply DIR)")
                if method == "GET" and p == ["register"]:
                    return self._json(HTTPStatus.OK, ws.supply.register(parse_qs(url.query)))
                if method == "GET" and len(p) == 2 and p[0] == "register":
                    return self._json(HTTPStatus.OK, ws.supply.certificate(p[1]))
                if method == "POST" and p == ["register", "check"]:
                    return self._json(HTTPStatus.OK, ws.supply.check_certificate(self._body(write=False)))
                if method == "GET" and p == ["supply"]:
                    if ws.supply is None:
                        raise ApiError(HTTPStatus.NOT_FOUND, "no supply programme on this server (qr serve --supply DIR)")
                    return self._json(HTTPStatus.OK, ws.supply.view(parse_qs(url.query)))
                if method == "GET" and p == ["supply", "requests"]:
                    if ws.supply is None:
                        raise ApiError(HTTPStatus.NOT_FOUND, "no supply programme on this server (qr serve --supply DIR)")
                    from . import supplier_requests
                    q = parse_qs(url.query)
                    raw, today, reply_by = (q.get("reply_by") or [""])[0], date.today(), None
                    if raw:
                        try:
                            reply_by = date.fromisoformat(raw) if len(raw) == 10 else None
                        except ValueError:
                            reply_by = None
                        if reply_by is None or not today <= reply_by <= today + timedelta(days=366):
                            raise ApiError(HTTPStatus.BAD_REQUEST, "reply_by: a date (YYYY-MM-DD) from today to a year ahead")
                    return self._json(HTTPStatus.OK, supplier_requests.build(ws.supply.view({}), reply_by, today))
                if method == "GET" and p == ["risk"]:
                    return self._json(HTTPStatus.OK, risk_values(parse_qs(url.query)))
                raise ApiError(HTTPStatus.NOT_FOUND, "not found")
            except ApiError as e:
                return self._json(e.status, {"error": str(e)})

        def do_GET(self):
            self._route("GET")

        def do_POST(self):
            self._route("POST")

        def do_DELETE(self):
            self._route("DELETE")

    return Handler


def make_server(workspace: Path, scan_root: Path, port: int = 8765, bind: str = "127.0.0.1",
                public_hosts: list[str] | None = None, writes_per_minute: int = 6, keep: int = 50,
                supply_dir: Path | None = None) -> ThreadingHTTPServer:
    public = bool(public_hosts)
    if bind not in ("127.0.0.1", "localhost") and not public:
        raise ValueError("--bind beyond 127.0.0.1 needs --public HOST, the host name visitors use")
    ws = Workspace(workspace, scan_root, public=public, keep=keep)
    ws.supply = Supply(supply_dir) if supply_dir else None
    port_ref = [port]
    hosts = frozenset(h.lower() for h in public_hosts or [])
    srv = ThreadingHTTPServer((bind, port), make_handler(ws, port_ref, hosts, RateLimit(writes_per_minute if public else 0)))
    port_ref[0] = srv.server_address[1]  # port 0 picks a free port
    return srv
