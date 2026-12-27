"""Q-Platform API (qr serve): the console and JSON API over the Q-Ready engine, and its safety rules."""

import http.client
import json
import shutil
import threading
from datetime import date
from pathlib import Path

import pytest

from qready import evidence, risk, server

FIXTURES = Path(__file__).parent / "fixtures"


@pytest.fixture
def srv(tmp_path):
    root = tmp_path / "estate"
    shutil.copytree(FIXTURES / "code", root / "app")
    (tmp_path / "secret").mkdir()
    (tmp_path / "secret" / "a.py").write_text("from cryptography.hazmat.primitives.asymmetric import rsa\n")
    s = server.make_server(tmp_path / "ws", root, 0)
    t = threading.Thread(target=s.serve_forever, daemon=True)
    t.start()
    yield s, tmp_path
    s.shutdown()
    s.server_close()


def call(s, method, path, body=None, headers=None, host=None):
    port = s.server_address[1]
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=60)
    h = {"Host": host or f"127.0.0.1:{port}"}
    data = None
    if body is not None:
        data = json.dumps(body).encode()
        h["Content-Type"] = "application/json"
    h.update(headers or {})
    c.request(method, path, body=data, headers=h)
    r = c.getresponse()
    raw = r.read()
    c.close()
    ctype = r.getheader("Content-Type") or ""
    return r.status, (json.loads(raw) if ctype.startswith("application/json") else raw), r


def test_console_and_health(srv):
    s, _ = srv
    st, html, r = call(s, "GET", "/")
    assert st == 200 and b"Starrdam Q-Console" in html and b"/api/health" in html
    assert "frame-ancestors 'none'" in r.getheader("Content-Security-Policy")
    st, h, _ = call(s, "GET", "/api/health")
    assert st == 200 and h["ok"] is True and h["model_version"] == risk.MODEL_VERSION and h["scans"] == 0


def test_scan_list_detail_files_and_verify(srv):
    s, tmp = srv
    st, made, _ = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway", "impact": 5,
                                                 "secrecy_years": 25, "exposure": "external", "as_of": "2026-12-27"})
    assert st == 201, made
    assert made["id"] == "payments-gateway-1" and made["asset"] == "Payments gateway"
    assert made["verified"] is True and made["findings"] > 0 and made["as_of"] == "2026-12-27"
    assert made["asset_profile"] == {"impact": 5.0, "secrecy_years": 25, "exposure": "external",
                                     "component_kind": "application"}
    # the bundle is the same thing `qr scan` writes, signed with the workspace key, and verifies offline
    d = tmp / "ws" / "scans" / "payments-gateway-1"
    assert evidence.verify_bundle(d) == []
    assert (tmp / "ws" / "collector.key").is_file()
    st, lst, _ = call(s, "GET", "/api/scans")
    assert [x["id"] for x in lst] == ["payments-gateway-1"]
    st, det, _ = call(s, "GET", "/api/scans/payments-gateway-1")
    assert st == 200 and len(det["items"]) == made["findings"] + sum(1 for i in det["items"] if i["dismissed"])
    assert sum(det["bands"].values()) == made["findings"]
    assert det["items"][0]["band"] == "Critical"  # sorted worst first
    assert all(i.get("snippet") is None for i in det["items"])  # the API keeps no code snippets
    st, cb, _ = call(s, "GET", "/api/scans/payments-gateway-1/cbom")
    assert st == 200 and cb["bomFormat"] == "CycloneDX"
    st, pdf, r = call(s, "GET", "/api/scans/payments-gateway-1/report")
    assert st == 200 and pdf[:5] == b"%PDF-" and "attachment" in r.getheader("Content-Disposition")
    st, v, _ = call(s, "GET", "/api/scans/payments-gateway-1/verify")
    assert v == {"ok": True, "problems": []}
    # tampering shows up
    (d / "plan.json").write_text("{}")
    st, v, _ = call(s, "GET", "/api/scans/payments-gateway-1/verify")
    assert v["ok"] is False and v["problems"]
    # a second scan of the same asset gets the next id
    st, made2, _ = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})
    assert made2["id"] == "payments-gateway-2"


def test_risk_matches_engine(srv):
    s, _ = srv
    q = "impact=5&secrecy_years=25&migration_years=4&status=broken&exposure=internal&as_of=2026-12-27"
    st, r, _ = call(s, "GET", "/api/risk?" + q)
    want = risk.score_values(5, risk.BASE["broken"] * risk.EXPOSURE["internal"], 25, 4, date(2026, 12, 27))
    assert st == 200 and r["scores"] == want and r["band"] == "Critical"
    assert call(s, "GET", "/api/risk?impact=9")[0] == 400
    assert call(s, "GET", "/api/risk?status=quantum")[0] == 400


def test_safety_rules(srv):
    s, tmp = srv
    port = s.server_address[1]
    # DNS rebinding: another Host is refused, on reads and writes
    assert call(s, "GET", "/api/scans", host="evil.example:80")[0] == 403
    assert call(s, "GET", "/", host=f"attacker.test:{port}")[0] == 403
    assert call(s, "GET", "/api/health", host=f"localhost:{port}")[0] == 200
    # writes must be JSON (a cross-site form cannot send it without a preflight, which is never answered)
    st, e, _ = call(s, "POST", "/api/scans", headers={"Content-Type": "text/plain"})
    assert st == 415
    port_c = http.client.HTTPConnection("127.0.0.1", port, timeout=10)
    port_c.request("OPTIONS", "/api/scans", headers={"Host": f"127.0.0.1:{port}", "Origin": "https://evil.example"})
    r = port_c.getresponse()
    assert r.status == 501 and r.getheader("Access-Control-Allow-Origin") is None
    port_c.close()
    # scans stay inside the scan root
    for bad in ("../secret", "/etc", "app/../../secret"):
        st, e, _ = call(s, "POST", "/api/scans", {"path": bad, "asset": "x"})
        assert st == 403, bad
    assert call(s, "POST", "/api/scans", {"path": "nope", "asset": "x"})[0] == 404
    assert call(s, "POST", "/api/scans", {"path": "app"})[0] == 400
    assert call(s, "POST", "/api/scans", {"path": "app", "asset": "x", "exposure": "space"})[0] == 400
    # the API never probes live endpoints: an endpoint field is ignored
    st, made, _ = call(s, "POST", "/api/scans", {"path": "app", "asset": "x", "endpoint": "tls://example.com:443"})
    assert st == 201
    m = json.loads((tmp / "ws" / "scans" / made["id"] / evidence.MANIFEST).read_text())
    assert m["target"]["endpoints"] == []
    # bundles are read only from the workspace
    for bad in ("..", "..%2F..%2Fsecret", ".hidden", "x" * 100):
        assert call(s, "GET", f"/api/scans/{bad}")[0] == 404, bad
    assert call(s, "GET", "/api/scans/x-1/../../secret")[0] == 404
    assert call(s, "GET", "/api/nothing")[0] == 404
    assert call(s, "GET", "/static/../../etc/passwd")[0] == 404
