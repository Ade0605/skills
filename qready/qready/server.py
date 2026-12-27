"""Q-Platform API: a local web service over the Q-Ready engine, and the Q-Console that uses it.

    qr serve --workspace WS --scan-root DIR [--port 8765]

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
"""

from __future__ import annotations

import contextlib
import io
import json
import re
import threading
from datetime import date
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from importlib import resources
from pathlib import Path
from urllib.parse import parse_qs, urlparse

from . import evidence, risk
from .models import DEFAULT_MIGRATION_YEARS, EXPOSURES, Finding, band_for

VERSION = "0.1"
_ID = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$")
_FILES = {"cbom": ("cbom.json", "application/json"), "plan": ("plan.json", "application/json"),
          "report": ("report.pdf", "application/pdf"), "manifest": (evidence.MANIFEST, "application/json")}
_STATUSES = tuple(risk.BASE)


class ApiError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def console_html() -> bytes:
    return resources.files(__package__).joinpath("web/index.html").read_bytes()


class Workspace:
    """Bundles live in <workspace>/scans/<id>/; the collector key in <workspace>/collector.key."""

    def __init__(self, root: Path, scan_root: Path):
        self.root = root.resolve()
        self.scans = self.root / "scans"
        self.scans.mkdir(parents=True, exist_ok=True)
        self.key = self.root / "collector.key"
        self.scan_root = scan_root.resolve()
        self.lock = threading.Lock()  # one scan at a time: `qr scan` writes to stdout and the key file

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
                "asset_profile": opts.get("asset_profile"), "verified": not evidence.verify_bundle(d)}

    def list(self) -> list[dict]:
        out = [self.summary(d) for d in self.scans.iterdir() if (d / evidence.MANIFEST).is_file()]
        return sorted(out, key=lambda s: (s["as_of"] or "", s["id"]), reverse=True)

    def detail(self, scan_id: str) -> dict:
        d = self.bundle_dir(scan_id)
        rows = [{"id": f.id, "label": f.label, "band": f.band, "scores": f.scores, "rule_id": f.rule_id,
                 "quantum_status": f.quantum_status, "primitive": f.primitive, "path": f.path, "line": f.line,
                 "confidence": f.confidence, "fix_hint": f.fix_hint, "dismissed": f.dismissed}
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
        if rc != 0:
            raise ApiError(HTTPStatus.BAD_REQUEST, buf_err.getvalue().strip() or "scan failed")
        return dict(self.summary(out), log=buf_out.getvalue().strip().splitlines())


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


def make_handler(ws: Workspace, port_ref: list[int]):
    class Handler(BaseHTTPRequestHandler):
        server_version = f"Q-Platform/{VERSION}"

        def log_message(self, fmt, *args):  # quiet; the CLI prints one line per scan instead
            pass

        def _host_ok(self) -> bool:
            host = (self.headers.get("Host") or "").lower()
            return host in {f"127.0.0.1:{port_ref[0]}", f"localhost:{port_ref[0]}"}

        def _send(self, status: int, body: bytes, ctype: str, extra: dict | None = None):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Cache-Control", "no-store")
            for k, v in (extra or {}).items():
                self.send_header(k, v)
            self.end_headers()
            self.wfile.write(body)

        def _json(self, status: int, obj) -> None:
            self._send(status, json.dumps(obj, ensure_ascii=False).encode(), "application/json; charset=utf-8")

        def _route(self, method: str):
            if not self._host_ok():
                return self._json(HTTPStatus.FORBIDDEN, {"error": "unexpected Host header"})
            url = urlparse(self.path)
            parts = [p for p in url.path.split("/") if p]
            try:
                if method == "GET" and not parts:
                    return self._send(HTTPStatus.OK, console_html(), "text/html; charset=utf-8",
                                      {"Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; "
                                       "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
                                       "font-src https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'"})
                if parts[:1] != ["api"]:
                    raise ApiError(HTTPStatus.NOT_FOUND, "not found")
                p = parts[1:]
                if method == "GET" and p == ["health"]:
                    return self._json(HTTPStatus.OK, {"ok": True, "version": VERSION, "model_version": risk.MODEL_VERSION,
                                                      "scan_root": ws.scan_root.name, "scans": len(ws.list())})
                if method == "GET" and p == ["scans"]:
                    return self._json(HTTPStatus.OK, ws.list())
                if method == "POST" and p == ["scans"]:
                    if (self.headers.get("Content-Type") or "").split(";")[0].strip() != "application/json":
                        raise ApiError(HTTPStatus.UNSUPPORTED_MEDIA_TYPE, "send application/json")
                    length = int(self.headers.get("Content-Length") or 0)
                    if length > 64_000:
                        raise ApiError(HTTPStatus.REQUEST_ENTITY_TOO_LARGE, "request too large")
                    try:
                        body = json.loads(self.rfile.read(length) or b"{}")
                    except json.JSONDecodeError:
                        raise ApiError(HTTPStatus.BAD_REQUEST, "body is not JSON") from None
                    if not isinstance(body, dict):
                        raise ApiError(HTTPStatus.BAD_REQUEST, "body must be a JSON object")
                    return self._json(HTTPStatus.CREATED, ws.scan(body))
                if method == "GET" and len(p) == 2 and p[0] == "scans":
                    return self._json(HTTPStatus.OK, ws.detail(p[1]))
                if method == "GET" and len(p) == 3 and p[0] == "scans" and p[2] == "verify":
                    problems = evidence.verify_bundle(ws.bundle_dir(p[1]))
                    return self._json(HTTPStatus.OK, {"ok": not problems, "problems": problems})
                if method == "GET" and len(p) == 3 and p[0] == "scans" and p[2] in _FILES:
                    name, ctype = _FILES[p[2]]
                    d = ws.bundle_dir(p[1])
                    extra = {"Content-Disposition": f'attachment; filename="{d.name}-{name}"'} if name.endswith(".pdf") else None
                    return self._send(HTTPStatus.OK, (d / name).read_bytes(), ctype, extra)
                if method == "GET" and p == ["risk"]:
                    return self._json(HTTPStatus.OK, risk_values(parse_qs(url.query)))
                raise ApiError(HTTPStatus.NOT_FOUND, "not found")
            except ApiError as e:
                return self._json(e.status, {"error": str(e)})

        def do_GET(self):
            self._route("GET")

        def do_POST(self):
            self._route("POST")

    return Handler


def make_server(workspace: Path, scan_root: Path, port: int = 8765) -> ThreadingHTTPServer:
    ws = Workspace(workspace, scan_root)
    port_ref = [port]
    srv = ThreadingHTTPServer(("127.0.0.1", port), make_handler(ws, port_ref))
    port_ref[0] = srv.server_address[1]  # port 0 picks a free port
    return srv
