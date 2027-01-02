"""Q-Platform API (qr serve): the console and JSON API over the Q-Ready engine, and its safety rules."""

import http.client
import hashlib
import base64
import json
import re
import shutil
import threading
import time
from datetime import date, timedelta
from pathlib import Path

import pytest

from qready import certify, evidence, risk, server
from qready.lab import supported as lab_supported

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
    st, html, r = call(s, "GET", "/")  # the Q-Platform app, built from platform-ui/
    assert st == 200 and b"Starrdam Q-Platform" in html
    csp = r.getheader("Content-Security-Policy")
    assert "frame-ancestors 'none'" in csp and "script-src 'self';" in csp  # no inline script in the app
    asset = re.search(rb'src="\./assets/([^"]+\.js)"', html).group(1).decode()
    st, js, r = call(s, "GET", f"/assets/{asset}")
    assert st == 200 and r.getheader("Content-Type").startswith("text/javascript") and b"/api/health" in js
    assert "immutable" in r.getheader("Cache-Control")
    st, html, r = call(s, "GET", "/classic")  # the single-page console stays available
    assert st == 200 and b"Starrdam Q-Console" in html and b"/api/health" in html
    for bad in ("/assets/../../server.py", "/assets/x/../../server.py", "/..%2Fserver.py", "/server.py", "/web/index.html",
                "/assets/.hidden.js", "/sw.js/x"):
        assert call(s, "GET", bad)[0] == 404, bad
    assert call(s, "GET", "/sw.js")[0] == 200
    st, h, _ = call(s, "GET", "/api/health")
    assert st == 200 and h["ok"] is True and h["model_version"] == risk.MODEL_VERSION and h["scans"] == 0


def test_scan_list_detail_files_and_verify(srv):
    s, tmp = srv
    (tmp / "estate" / "app" / "vendor").mkdir()  # third-party code: left out, and listed as not scanned
    (tmp / "estate" / "app" / "vendor" / "lib.py").write_text("import hashlib\nhashlib.md5(b'x')\n")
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
    assert made["skipped"] == det["skipped"] == [
        {"path": "vendor", "reason": "third-party code, covered by the dependency findings"}]
    assert not any((i["path"] or "").startswith("vendor/") for i in det["items"])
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


@pytest.fixture
def public(tmp_path):
    root = tmp_path / "estate"
    shutil.copytree(FIXTURES / "code", root / "payments")
    (root / "payments" / "inner").mkdir()
    (root / "payments" / "inner" / "a.py").write_text("import rsa\n")
    s = server.make_server(tmp_path / "ws", root, 0, bind="127.0.0.1", public_hosts=["demo.example.org"],
                           writes_per_minute=3, keep=2)
    t = threading.Thread(target=s.serve_forever, daemon=True)
    t.start()
    yield s, tmp_path
    s.shutdown()
    s.server_close()


def test_public_mode(public):
    s, tmp = public
    port = s.server_address[1]
    host = "demo.example.org"
    # only the named host, with or without a port; health checks answer any host
    assert call(s, "GET", "/api/health", host=host)[0] == 200
    assert call(s, "GET", "/api/health", host=f"{host}:443")[0] == 200
    assert call(s, "GET", "/api/health")[0] == 403  # 127.0.0.1 is not the public name
    assert call(s, "GET", "/healthz", host="10.0.0.9:8080")[:2] == (200, {"ok": True})
    st, h, _ = call(s, "GET", "/api/health", host=host)
    assert h["public"] is True and h["folders"] == ["payments"]
    # only top-level folders of the estate
    assert call(s, "POST", "/api/scans", {"path": "payments/inner", "asset": "x"}, host=host)[0] == 403
    assert call(s, "POST", "/api/scans", {"path": ".", "asset": "x"}, host=host)[0] == 403
    # no server paths in what a visitor sees
    st, made, _ = call(s, "POST", "/api/scans", {"path": "payments", "asset": "A"}, host=host)
    assert st == 201 and not any(str(tmp) in line for line in made["log"])
    assert any("workspace/scans/a-1" in line for line in made["log"])
    # writes are capped across all callers: 3 a minute here, and the two refusals above counted
    st, e, _ = call(s, "POST", "/api/scans", {"path": "payments", "asset": "B"}, host=host)
    assert st == 429 and "busy" in e["error"]
    # reads still work while writes are capped
    assert call(s, "GET", "/api/scans", host=host)[0] == 200


def test_public_keeps_newest(public):
    s, tmp = public
    ws_scans = tmp / "ws" / "scans"
    host = "demo.example.org"
    for name in ("A", "B", "C"):  # three writes: exactly the allowance
        st, m, _ = call(s, "POST", "/api/scans", {"path": "payments", "asset": name}, host=host)
        assert st == 201, m
        time.sleep(0.02)  # distinct modification times
    assert sorted(d.name for d in ws_scans.iterdir()) == ["b-1", "c-1"]  # keep=2: the oldest went


def test_bind_needs_public(tmp_path):
    (tmp_path / "e").mkdir()
    with pytest.raises(ValueError, match="needs --public"):
        server.make_server(tmp_path / "ws", tmp_path / "e", 0, bind="0.0.0.0")


@pytest.mark.skipif(lab_supported() is not None, reason="needs OpenSSL 3.5 in Python's ssl")
def test_lab_endpoints(srv):
    s, _ = srv
    assert call(s, "GET", "/api/lab")[:2] == (200, None)
    assert call(s, "POST", "/api/lab", {"rounds": 2})[0] == 400
    st, r, _ = call(s, "POST", "/api/lab", {"rounds": 5})
    assert st == 201 and r["verified"] is True and len(r["result"]["cells"]) == 9
    st, latest, _ = call(s, "GET", "/api/lab")
    assert latest["bundle_id"] == r["bundle_id"]


def test_review_writes_a_new_signed_bundle(srv):
    s, tmp = srv
    st, made, _ = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway", "impact": 5,
                                                 "exposure": "external", "as_of": "2026-12-27"})
    sid = made["id"]
    orig = tmp / "ws" / "scans" / sid
    before = (orig / evidence.MANIFEST).read_bytes()
    items = call(s, "GET", f"/api/scans/{sid}")[1]["items"]
    top, second = items[0], items[1]
    body = {"reviewer": "A. Assessor", "decisions": [
        {"id": top["id"], "decision": "false-positive", "note": "test helper, never shipped"},
        {"id": second["id"], "decision": "confirm"}]}
    st, rev, _ = call(s, "POST", f"/api/scans/{sid}/review", body)
    assert st == 201, rev
    assert rev["id"] == f"{sid}-r1" and rev["verified"] is True
    assert rev["parent"]["bundle_id"] == made["bundle_id"]
    assert rev["findings"] == made["findings"] - 1  # the false positive leaves the live count
    assert rev["review"]["false-positive"] == 1 and rev["review"]["confirm"] == 1 and rev["review"]["signed"] is False
    # the original bundle is untouched and still verifies
    assert (orig / evidence.MANIFEST).read_bytes() == before and evidence.verify_bundle(orig) == []
    det = call(s, "GET", f"/api/scans/{rev['id']}")[1]
    by = {i["id"]: i for i in det["items"]}
    assert by[top["id"]]["dismissed"] is True and by[top["id"]]["review"]["reviewer"] == "A. Assessor"
    assert by[second["id"]]["confidence"] == "high"
    st, sheet, _ = call(s, "GET", f"/api/scans/{rev['id']}/reviews")
    assert st == 200 and b"test helper, never shipped" in sheet
    assert call(s, "GET", f"/api/scans/{sid}/reviews")[0] == 404  # an unreviewed scan has no sheet
    # reviewing the reviewed bundle keeps earlier decisions and numbers on from the same base
    st, rev2, _ = call(s, "POST", f"/api/scans/{rev['id']}/review",
                       {"reviewer": "B. Checker", "decisions": [{"id": items[2]["id"], "decision": "accept-risk"}]})
    assert st == 201 and rev2["id"] == f"{sid}-r2" and rev2["parent"]["bundle_id"] == rev["bundle_id"]
    assert rev2["review"]["false-positive"] == 1 and rev2["review"]["accept-risk"] == 1
    # refused inputs, and none of them leaves a bundle behind
    fid = top["id"]
    for bad in ({"reviewer": "", "decisions": [{"id": fid, "decision": "confirm"}]},
                {"reviewer": "A", "decisions": []},
                {"reviewer": "A", "decisions": [{"id": "nope", "decision": "confirm"}]},
                {"reviewer": "A", "decisions": [{"id": fid, "decision": "delete"}]},
                {"reviewer": "A", "decisions": [{"id": fid}]},
                {"reviewer": "A", "decisions": [{"id": fid, "decision": "confirm"}, {"id": fid, "decision": "confirm"}]},
                {"reviewer": "=HYPERLINK(1)", "decisions": [{"id": fid, "decision": "confirm"}]},
                {"reviewer": "A", "decisions": [{"id": fid, "decision": "confirm", "note": "@SUM(A1)"}]},
                {"reviewer": "A", "decisions": [{"id": fid, "decision": "confirm", "note": "two\nlines"}]},
                {"reviewer": "A", "decisions": [{"id": fid, "exposure": "everywhere"}]}):
        assert call(s, "POST", f"/api/scans/{sid}/review", bad)[0] == 400, bad
    assert sorted(x["id"] for x in call(s, "GET", "/api/scans")[1]) == sorted([sid, f"{sid}-r1", f"{sid}-r2"])
    assert not list((tmp / "ws").glob(".sheet-*"))
    assert call(s, "POST", "/api/scans/no-such/review", body)[0] == 404


ALBION = Path(__file__).resolve().parents[1] / "examples" / "qrbd" / "albion"


def _serve(tmp_path, supply_dir):
    root = tmp_path / "estate"
    root.mkdir(exist_ok=True)
    s = server.make_server(tmp_path / "ws", root, 0, supply_dir=supply_dir)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


def test_supply_view(tmp_path):
    s = _serve(tmp_path, ALBION)
    try:
        assert call(s, "GET", "/api/health")[1]["supply"] is True
        st, v, _ = call(s, "GET", "/api/supply")
        assert st == 200 and v["as_of"] == v["sample_as_of"] == "2026-12-20"
        # the same view `qr supply-chain` wrote when the sample was built
        saved = json.loads((ALBION / "view" / "supply-chain.json").read_text())
        assert {k: v[k] for k in saved} == saved
        assert v["shared_bundles"] == ["S3", "S4", "S6"]
        by = {r["id"]: r for r in v["suppliers"]}
        assert by["S2"]["status"] == "suspended"  # no fresh evidence for 120 days (QRbD v0.9 7.4)
        assert by["S4"]["effective_level"] == 1 and by["S4"]["limited_by"] == "S4a"
        assert by["S5"]["uncovered"] == ["Civic Sign"] and by["S5"]["own_level"] == 0
        assert by["S6"]["status"] == "fix-window" and by["S7"]["standing"] == "exempt"
        # another day: the level 2 requirement is in force on 31 December 2027
        st, later, _ = call(s, "GET", "/api/supply?on=2027-12-31")
        assert st == 200 and later["requirement_now"]["level"] == 2 and later["as_of"] == "2027-12-31"
        for bad in ("on=2027-02-30", "on=1999-01-01", "on=soon"):
            assert call(s, "GET", f"/api/supply?{bad}")[0] == 400, bad
        # the migration plan lists as dependencies the suppliers that neither meet the requirement
        # nor hold a sound exemption
        st, pl, _ = call(s, "GET", "/api/plan")
        deps = {d["id"] for d in pl["suppliers"]}
        assert st == 200 and pl["suppliers_loaded"]
        assert deps == {r["id"] for r in v["suppliers"] if r["standing"] not in ("meets", "exempt") or r["exemption"]["problem"]}
        assert "S7" not in deps and all(by[d]["standing"] != "meets" for d in deps)
        # supplier requests: drafts for every supplier with something to act on
        st, rq, _ = call(s, "GET", "/api/supply/requests?reply_by=" + (date.today() + timedelta(days=30)).isoformat())
        assert st == 200
        got = {r["id"]: r for r in rq["requests"]}
        assert set(got) | {n["id"] for n in rq["no_request"]} == set(by) and not set(got) & {n["id"] for n in rq["no_request"]}
        assert "S7" not in got and all(by[i]["action"] != "No action." for i in got)
        for r in got.values():
            # the letter restates the engine's action for the supplier: every date, level and name in it
            said = " ".join(r["asks"])
            toks = re.findall(r"\d{4}-\d{2}-\d{2}|level \d", r["internal_action"])
            toks += re.findall(r"sub-supplier ([A-Z][\w ]+?):", r["internal_action"])
            toks += [x.strip() for x in re.findall(r"does not cover ([^:]+):", r["internal_action"])]
            assert toks and all(t for t in toks)
            for tok in toks:
                assert tok.replace("level ", "") in said, (r["id"], tok)
            assert all(a in r["letter"] for a in r["asks"]) and "Please reply by" in r["letter"]
            assert r["internal_action"] not in r["letter"]  # written for the prime, not sent
        assert got["S4a"]["via"] == by["S4"]["name"] and "(through " in got["S4a"]["letter"].splitlines()[0]
        for bad in ("reply_by=2020-01-01", "reply_by=soon", "reply_by=" + (date.today() + timedelta(days=400)).isoformat()):
            assert call(s, "GET", "/api/supply/requests?" + bad)[0] == 400, bad
    finally:
        s.shutdown()
        s.server_close()


def test_supply_needs_a_verified_register(tmp_path):
    s = _serve(tmp_path, None)
    try:
        assert call(s, "GET", "/api/supply")[0] == 404
        assert call(s, "GET", "/api/health")[1]["supply"] is False
    finally:
        s.shutdown()
        s.server_close()
    bad = tmp_path / "albion"
    shutil.copytree(ALBION, bad)
    reg = bad / "register" / "register.jsonl"
    reg.write_text(reg.read_text().replace('"level": 1', '"level": 3', 1))
    with pytest.raises(ValueError, match="does not verify"):
        server.make_server(tmp_path / "ws2", tmp_path / "estate", 0, supply_dir=bad)


def test_device_scan_and_update_signature(tmp_path):
    import sys
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "examples" / "firmware"))
    from build_image import build
    root = tmp_path / "estate"
    build(root / "rc7-firmware")
    (root / "app").mkdir()
    (root / "app" / "a.py").write_text("from cryptography.hazmat.primitives.asymmetric import rsa\n")
    s = server.make_server(tmp_path / "ws", root, 0)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    try:
        st, dev, _ = call(s, "POST", "/api/device", {"path": "rc7-firmware"})
        assert st == 201, dev
        assert dev["verified"] is True and dev["asset_profile"]["component_kind"] == "firmware"
        assert dev["binaries"] and dev["binaries"][0]["path"].endswith(".zip") and dev["binaries"][0]["unpacked"] >= 3
        streams = [(i["label"], i["stream"]) for i in dev["plan"]]
        assert streams[0][1] == "rotate-key"  # the baked-in device key: rotate first
        assert ("RSA-2048", "trust-anchor") in streams  # the update-signing key
        fw = [i for i in dev["plan"] if i["stream"] == "firmware"]
        assert fw and all("RSA-2048 (trust anchor)" in i["needs"] for i in fw)  # every firmware change waits for it
        [sig] = dev["update_signing"]
        assert sig["file"].endswith(".zip") and len(sig["sha384"]) == 96
        assert sig["algorithm"] == "ML-DSA-65" and sig["signature_bytes"] == 3309 and sig["public_key_bytes"] == 1952
        assert sig["verified"] is True and sig["changed_rejected"] is True
        assert sig["rsa2048"]["signature_bytes"] == 256
        # the update-signing key is kept, so its id is stable across runs
        st, dev2, _ = call(s, "POST", "/api/device", {"path": "rc7-firmware"})
        assert dev2["update_key_id"] == dev["update_key_id"] and dev2["id"] != dev["id"]
        st, plain, _ = call(s, "POST", "/api/device", {"path": "app"})
        assert st == 201 and plain["update_signing"] == []
        assert call(s, "POST", "/api/device", {"path": "../etc"})[0] == 403
        assert call(s, "POST", "/api/device", {})[0] == 400
    finally:
        s.shutdown()
        s.server_close()


def test_readiness_check(srv):
    s, tmp = srv
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway", "secrecy_years": 10})[1]
    base = {"owner": "Head of Cryptography", "policy": "Crypto migration policy v1",
            "data_classes": [{"name": "Payments data", "secrecy_years": 10}], "level_sought": 2}
    st, r, _ = call(s, "POST", "/api/assess", dict(base, scans=[made["id"]]))
    assert st == 200, r
    assert r["signed"] is False and "not an assessment" in r["note"]
    assert r["level_met"] == 1 and r["level_name"] == "Aware"
    checks = {c["id"]: c for c in r["checks"]}
    assert checks["owner"]["met"] and checks["asset-list"]["met"] and checks["fresh"]["met"]
    assert checks["resample"]["met"] and r["samples"][0]["not_in_evidence"] == 0  # the sample rescan matches
    assert not checks["cbom-reviewed"]["met"] and [g["id"] for g in r["gaps"]] == ["cbom-reviewed"]
    # a person reviews every finding: the evidence now supports level 2
    items = call(s, "GET", f"/api/scans/{made['id']}")[1]["items"]
    rev = call(s, "POST", f"/api/scans/{made['id']}/review",
               {"reviewer": "A. Assessor", "decisions": [{"id": i["id"], "decision": "confirm"} for i in items]})[1]
    st, r2, _ = call(s, "POST", "/api/assess", dict(base, scans=[rev["id"]]))
    assert r2["level_met"] == 2 and r2["gaps"] == [] and r2["evidence"][0]["reviewed"] == len(items)
    assert any(a["id"] == "review-signed" for a in r2["advisories"])  # unsigned review: advisory only in v0.9
    # declarations matter: no owner, no level; a longer secrecy life than the scan used is a gap
    assert call(s, "POST", "/api/assess", dict(base, scans=[rev["id"]], owner=""))[1]["level_met"] == 0
    long = call(s, "POST", "/api/assess", dict(base, scans=[rev["id"]], data_classes=[{"name": "Mortgages", "secrecy_years": 25}]))[1]
    assert long["level_met"] == 1 and [g["id"] for g in long["gaps"]] == ["secrecy-scored"]
    # stale evidence
    old = call(s, "POST", "/api/scans", {"path": "app", "asset": "Old gateway", "as_of": "2025-01-01"})[1]
    assert call(s, "POST", "/api/assess", dict(base, scans=[old["id"]]))[1]["level_met"] == 0
    # refused: bad input, unknown scan, tampered evidence
    for bad in ({"scans": []}, dict(base, scans=[made["id"]], level_sought=7),
                dict(base, scans=[made["id"]], data_classes=[{"name": "x", "secrecy_years": "long"}]),
                dict(base, scans=[made["id"]], agility={"swap_test": {"ref": "t", "date": "soon", "passed": True}})):
        assert call(s, "POST", "/api/assess", bad)[0] == 400, bad
    assert call(s, "POST", "/api/assess", dict(base, scans=["nope"]))[0] == 404
    (tmp / "ws" / "scans" / made["id"] / "plan.json").write_text("{}")
    st, bad, _ = call(s, "POST", "/api/assess", dict(base, scans=[made["id"]]))
    assert st == 400 and "does not verify" in bad["error"] and str(tmp) not in bad["error"]


def test_readiness_check_uses_the_supplier_register(tmp_path):
    root = tmp_path / "estate"
    (root / "app").mkdir(parents=True)
    (root / "app" / "a.py").write_text("from cryptography.hazmat.primitives.asymmetric import rsa\n")
    s = server.make_server(tmp_path / "ws", root, 0, supply_dir=ALBION)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    try:
        made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
        r = call(s, "POST", "/api/assess", {"scans": [made["id"]], "owner": "o", "policy": "p", "level_sought": 5})[1]
        [tree] = [c for c in r["checks"] if c["id"] == "supplier-tree"]
        assert not tree["met"]
        assert "Northstar Core Banking: not on the register" in tree["detail"]  # uncertified
        assert "Clearline Payments: " in tree["detail"]  # level 1 only, so never enough for level 5
        # Kingsway's no-cryptography exemption is honoured, as Q-Supply honours it, until its review date
        assert "exempt as holding no cryptography: Kingsway Facilities (review by 2027-09-30)" in tree["detail"]
        assert "Kingsway Facilities:" not in tree["detail"]
    finally:
        s.shutdown()
        s.server_close()


def _browser_signoff(s, did, name, role, key):
    """What the web app does: fetch the payload, sign its exact bytes with a key held in the browser."""
    import base64
    from qready import evidence
    st, got, _ = call(s, "POST", f"/api/drafts/{did}/payload", {"name": name, "role": role})
    assert st == 200, got
    message = base64.b64decode(got["message"])
    assert json.loads(message) == got["payload"]  # what the signer is shown is what is signed
    pub = evidence.public_raw(key)
    return {"payload": got["payload"], "signature": {
        "alg": got["alg"], "role": role, "key_id": evidence.key_id(pub),
        "public_key": base64.b64encode(pub).decode(), "value": base64.b64encode(key.sign(message)).decode()}}


def test_signed_review_draft_with_two_person_rule(srv):
    from cryptography.hazmat.primitives.asymmetric import mldsa
    s, tmp = srv
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    items = call(s, "GET", f"/api/scans/{made['id']}")[1]["items"]
    urgent = next(i for i in items if i["band"] in ("Critical", "High"))
    rest = [i for i in items if i["id"] != urgent["id"]]
    decisions = [{"id": urgent["id"], "decision": "false-positive", "note": "test key, never shipped"}] + \
                [{"id": i["id"], "decision": "confirm"} for i in rest]
    st, draft, _ = call(s, "POST", f"/api/scans/{made['id']}/drafts", {"reviewer": "Ada Reviewer", "decisions": decisions})
    assert st == 201 and not draft["ready"] and draft["decisions"] == len(items) and draft["reviewers"] == ["Ada Reviewer"]
    did = draft["id"]
    assert call(s, "GET", "/api/drafts")[1][0]["id"] == did
    detail = call(s, "GET", f"/api/drafts/{did}")[1]
    assert {i["id"] for i in detail["items"]} == {i["id"] for i in items}
    # nobody can apply it unsigned
    st, err, _ = call(s, "POST", f"/api/drafts/{did}/apply", {})
    assert st == 409 and "not every decision is signed for" in err["error"]

    ada, ben = mldsa.MLDSA65PrivateKey.generate(), mldsa.MLDSA65PrivateKey.generate()
    st, state, _ = call(s, "POST", f"/api/drafts/{did}/signoffs", {"signoff": _browser_signoff(s, did, "Ada Reviewer", "reviewer", ada)})
    assert st == 200, state
    assert state["two_person"] == {"required": 1, "met": 0} and not state["ready"]
    assert any("needs a second person" in p for p in state["problems"])
    # Ada cannot be her own checker, by name or by key
    st, state, _ = call(s, "POST", f"/api/drafts/{did}/signoffs", {"signoff": _browser_signoff(s, did, "Ada Reviewer", "checker", ada)})
    assert not state["ready"]
    st, state, _ = call(s, "POST", f"/api/drafts/{did}/signoffs", {"signoff": _browser_signoff(s, did, "Someone Else", "checker", ada)})
    assert not state["ready"]

    # refused: a forged signature, a payload changed after signing, someone with no decisions as reviewer
    good = _browser_signoff(s, did, "Ben Checker", "checker", ben)
    forged = json.loads(json.dumps(good))
    forged["signature"]["value"] = good["signature"]["value"][:-8] + "AAAAAAA="
    assert call(s, "POST", f"/api/drafts/{did}/signoffs", {"signoff": forged})[0] == 400
    changed = json.loads(json.dumps(good))
    changed["payload"]["decided"] = ["x"]
    assert call(s, "POST", f"/api/drafts/{did}/signoffs", {"signoff": changed})[0] == 400
    st, err, _ = call(s, "POST", f"/api/drafts/{did}/payload", {"name": "Ben Checker", "role": "reviewer"})
    assert st == 400 and "sign as checker instead" in err["error"]
    other = call(s, "POST", f"/api/scans/{made['id']}/drafts", {"reviewer": "Ada Reviewer", "decisions": decisions[:1]})[1]
    assert call(s, "POST", f"/api/drafts/{other['id']}/signoffs", {"signoff": good})[0] == 400  # another sheet
    assert call(s, "DELETE", f"/api/drafts/{other['id']}")[0] == 200
    assert call(s, "GET", f"/api/drafts/{other['id']}")[0] == 404

    st, state, _ = call(s, "POST", f"/api/drafts/{did}/signoffs", {"signoff": good})
    assert state["ready"] and state["two_person"] == {"required": 1, "met": 1}
    assert sorted((x["name"], x["role"]) for x in state["signers"]) == [
        ("Ada Reviewer", "checker"), ("Ada Reviewer", "reviewer"), ("Ben Checker", "checker"), ("Someone Else", "checker")]
    # (Ada's own check and "Someone Else" with Ada's key are recorded, but neither counts as the second person)
    st, rev, _ = call(s, "POST", f"/api/drafts/{did}/apply", {})
    assert st == 201 and rev["verified"] and rev["parent"]["bundle_id"] == made["bundle_id"]
    assert call(s, "GET", f"/api/drafts/{did}")[0] == 404  # applied drafts are gone
    b = certify.Bundle(tmp / "ws" / "scans" / rev["id"], None)
    assert b.signoff["problems"] == [] and b.signoff["two_person"] == {"required": 1, "met": 1}
    # and the readiness check now finds the review signed
    r = call(s, "POST", "/api/assess", {"scans": [rev["id"]], "owner": "o", "policy": "p",
                                        "data_classes": [{"name": "d", "secrecy_years": 10}]})[1]
    signed = next(c for c in r["checks"] if c["id"] == "review-signed")
    assert signed["met"] and "two-person 1/1" in signed["detail"]


def test_gate_between_two_versions(tmp_path):
    tls = Path(__file__).resolve().parents[1] / "examples" / "tls"
    root = tmp_path / "estate"
    for name, src in (("web-edge", "edge"), ("web-edge-fixed", "edge-fixed"), ("web-edge-rollback", "edge-rollback")):
        shutil.copytree(tls / src, root / name)
    s = server.make_server(tmp_path / "ws", root, 0)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    try:
        st, g, _ = call(s, "POST", "/api/gate", {"baseline": "web-edge", "candidate": "web-edge-fixed"})
        assert st == 200, g
        assert g["result"]["passed"] and g["summary"][0].startswith("PASS") and g["result"]["new"] == []
        assert sorted(x["algorithm"] for x in g["vulnerable_removed"]) == ["OpenSSL default TLS groups", "RC4", "RSA key exchange", "RSA key exchange", "RSA key exchange", "RSA key exchange", "RSA key exchange", "Triple DES", "X25519", "X25519", "X25519", "prime256v1"]
        st, g, _ = call(s, "POST", "/api/gate", {"baseline": "web-edge-fixed", "candidate": "web-edge-rollback"})
        r = g["result"]
        assert not r["passed"] and len(r["new"]) == 1 and r["asset"] == "Albion web edge (fictional)"
        assert sorted((v["why"], v["algorithm"]) for v in r["violations"]) == [("new", "X25519"), ("post-quantum use removed", "X25519MLKEM768")]
        assert g["sarif"]["version"] == "2.1.0" and g["sarif"]["runs"][0]["properties"]["passed"] is False
        st, g, _ = call(s, "POST", "/api/gate", {"baseline": "web-edge-fixed", "candidate": "web-edge"})
        # back to the found state: new classical uses, and the mail relay's SMTP and IMAP lose X25519MLKEM768
        assert not g["result"]["passed"] and {v["why"] for v in g["result"]["violations"]} == {
            "new", "post-quantum use removed"}
        assert call(s, "POST", "/api/gate", {"baseline": "web-edge", "candidate": "web-edge"})[0] == 400
        # the gate's scans are proposed changes, not the estate: the estate views leave them out
        assert call(s, "GET", "/api/timeline")[1]["scans"] == []
        own = call(s, "POST", "/api/scans", {"path": "web-edge-fixed", "asset": "Albion web edge (fictional)"})[1]
        assert [x["id"] for x in call(s, "GET", "/api/timeline")[1]["scans"]] == [own["id"]]
        assert call(s, "POST", "/api/gate", {"baseline": "../x", "candidate": "web-edge"})[0] == 403
    finally:
        s.shutdown()
        s.server_close()


def test_timeline_uses_the_latest_scan_of_each_asset(srv):
    s, tmp = srv
    assert call(s, "GET", "/api/timeline")[1]["totals"]["all"] == 0
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    st, t, _ = call(s, "GET", "/api/timeline")
    assert st == 200 and t["assets"] == 1 and t["source"].startswith("NIST IR 8547")
    algs = {u["algorithm"]: u["text"] for u in t["uses"]}
    assert algs["RSA-2048"] == "deprecated after 2030, disallowed after 2035"
    assert algs["RSA-3072"] == "deprecated after 2030, disallowed after 2035"  # final IR 8547: same at 128 bits
    assert all(u["algorithm"] not in ("AES-256", "SHA-1", "MD5", "X25519MLKEM768") for u in t["uses"])
    n = t["totals"]["all"]
    # dismiss the RSA-3072 finding in a review: the newer, reviewed scan is the one counted
    rsa3072 = next(u["id"] for u in t["uses"] if u["algorithm"] == "RSA-3072")
    rev = call(s, "POST", f"/api/scans/{made['id']}/review", {"reviewer": "A", "decisions": [{"id": rsa3072, "decision": "false-positive"}]})[1]
    t2 = call(s, "GET", "/api/timeline")[1]
    assert [x["id"] for x in t2["scans"]] == [rev["id"]] and t2["totals"]["all"] == n - 1


def test_signed_evidence_pack(srv, tmp_path):
    import copy
    s, tmp = srv
    assert call(s, "POST", "/api/pack", {})[0] == 409  # nothing scanned yet
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    assert call(s, "POST", "/api/pack", {"purpose": "x" * 121})[0] == 400
    st, pack, _ = call(s, "POST", "/api/pack", {"purpose": "Board  review"})
    assert st == 201 and pack["signature"]["alg"] == "ML-DSA-65" and pack["signature"]["role"] == "collector"
    p = pack["payload"]
    assert p["type"] == "qready-evidence-pack" and p["purpose"] == "Board review"
    assert [x["id"] for x in p["scans"]] == [made["id"]] and p["scans"][0]["signature_verified"] is True
    manifest = (tmp / "ws" / "scans" / made["id"] / "manifest.json").read_bytes()
    assert p["scans"][0]["manifest_sha384"] == hashlib.sha384(manifest).hexdigest()
    assert p["ir8547"]["all"] == call(s, "GET", "/api/timeline")[1]["totals"]["all"]
    assert any("awards no level" in x for x in p["limitations"])

    v = call(s, "POST", "/api/pack/verify", {"pack": pack})[1]
    assert v["ok"] and v["signature_ok"] and v["scans"] == [{"id": made["id"], "asset": "Payments gateway", "state": "matches"}]

    # any edit to the signed content is refused
    bad = copy.deepcopy(pack)
    bad["payload"]["scans"][0]["vulnerable_or_unknown"] = 0
    v = call(s, "POST", "/api/pack/verify", {"pack": bad})[1]
    assert not v["ok"] and v["problems"] == ["signature does not verify"]

    # a pack signed by another key, even one that names itself, is refused
    from qready import certify, evidence
    other, _ = evidence.load_or_create_key(tmp_path / "other.key")
    forged = certify.sign_doc(pack["payload"], other, "collector")
    v = call(s, "POST", "/api/pack/verify", {"pack": forged})[1]
    assert not v["ok"] and not v["signature_ok"]

    # a scan changed after the pack was made shows up
    (tmp / "ws" / "scans" / made["id"] / "manifest.json").write_bytes(manifest + b" ")
    v = call(s, "POST", "/api/pack/verify", {"pack": pack})[1]
    assert v["signature_ok"] and not v["ok"] and v["scans"][0]["state"] == "differs from the scan held here"
    assert call(s, "POST", "/api/pack/verify", {"pack": {"payload": {"type": "other"}}})[0] == 400


def test_progress_between_dated_scans(srv):
    s, tmp = srv
    assert call(s, "GET", "/api/progress?asset=Nope")[0] == 400
    call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway", "as_of": "2026-06-30"})
    one = call(s, "GET", "/api/progress?asset=Payments%20gateway")[1]
    assert one["view"] is None and one["dates"] == ["2026-06-30"]
    # the next quarter: one file's vulnerable uses removed
    shutil.copytree(tmp / "estate" / "app", tmp / "estate" / "app-q3")
    first = call(s, "GET", "/api/scans/payments-gateway-1")[1]["items"]
    urgent_file = next(i["path"] for i in first if i["band"] in ("Critical", "High") and i["quantum_status"] == "broken")
    gone = [i for i in first if i["path"] == urgent_file]
    (tmp / "estate" / "app-q3" / urgent_file).unlink()
    call(s, "POST", "/api/scans", {"path": "app-q3", "asset": "Payments gateway", "as_of": "2026-09-30"})
    # a CI gate scan of the same asset on another day is not progress
    (tmp / "ws" / "gate-scans.json").write_text('["payments-gateway-3"]')
    call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway", "as_of": "2026-10-15"})
    st, r, _ = call(s, "GET", "/api/progress?asset=Payments%20gateway&target=2027-06-30")
    assert st == 200 and r["dates"] == ["2026-06-30", "2026-09-30"]
    v = r["view"]
    assert [x["scan"] for x in v["scans"]] == ["payments-gateway-1", "payments-gateway-2"]
    step = v["steps"][0]
    assert sorted(x["id"] for x in step["fixed"]) == sorted(i["id"] for i in gone if i["quantum_status"] != "resistant")
    assert step["new"] == []
    urgent = sum(1 for i in gone if i["band"] in ("Critical", "High") and i["quantum_status"] != "resistant")
    assert v["projection"]["urgent_start"] - v["projection"]["urgent_now"] == urgent > 0
    assert v["projection"]["target"] == "2027-06-30" and v["projection"]["on_track"] in (True, False)
    assert call(s, "GET", "/api/progress?asset=Payments%20gateway&target=soon")[0] == 400


def test_certificate_register_and_check(tmp_path):
    import copy
    from qready import certify, evidence
    s = _serve(tmp_path, ALBION)
    try:
        st, r, _ = call(s, "GET", "/api/register")
        assert st == 200 and r["verified"] and r["entries"] == 7 and r["on"] == "2026-12-20"
        assert r["issuer_key_id"] == evidence.key_id((ALBION / "issuer.pub").read_bytes())
        by = {c["certificate_id"]: c for c in r["certificates"]}
        assert len(by) == 6
        fw = by["QRBD-2026-1589D9C153"]
        assert fw["status"] == "fix-window" and fw["fix_by"] == "2027-03-15" and fw["open_findings"] == 1
        # the same statuses certify.status replays
        for cid, c in by.items():
            assert c["status"] == certify.status(ALBION / "register", cid, date(2026, 12, 20))["status"]
        assert call(s, "GET", "/api/register?on=2027-03-16")[1]["certificates"] and \
            {c["certificate_id"]: c["status"] for c in call(s, "GET", "/api/register?on=2027-03-16")[1]["certificates"]}["QRBD-2026-1589D9C153"] == "overdue"
        assert call(s, "GET", "/api/register?on=1999-01-01")[0] == 400

        lapsed = by["QRBD-2026-31E17B16C1"]
        assert lapsed["status"] == "suspended" and lapsed["reason"].startswith("no fresh evidence since")
        old = call(s, "GET", "/api/register/QRBD-2026-31E17B16C1")[1]
        o = call(s, "POST", "/api/register/check", {"certificate": old})[1]
        assert o["signature_ok"] and o["on_register"] == "matches the published certificate" and o["status"] == "suspended" and not o["valid"]
        active = next(c for c in r["certificates"] if c["status"] == "active")
        cert = call(s, "GET", f"/api/register/{active['certificate_id']}")[1]
        assert cert["payload"]["applicant"] == active["applicant"]
        assert call(s, "GET", "/api/register/QRBD-NOPE")[0] == 404
        ok = call(s, "POST", "/api/register/check", {"certificate": cert})[1]
        assert ok["signature_ok"] and ok["on_register"] == "matches the published certificate" and ok["status"] == "active" and ok["valid"]
        # after its expiry date it no longer stands
        after = (date.fromisoformat(cert["payload"]["expires"]) + timedelta(days=1)).isoformat()
        assert call(s, "POST", "/api/register/check", {"certificate": cert, "on": after})[1]["status"] == "expired"

        edited = copy.deepcopy(cert)
        edited["payload"]["level"] = 3
        e = call(s, "POST", "/api/register/check", {"certificate": edited})[1]
        assert not e["signature_ok"] and e["on_register"] == "differs from the published certificate" and not e["valid"]

        other, _ = evidence.load_or_create_key(tmp_path / "other.key")
        forged = certify.sign_doc(edited["payload"], other, "issuer")
        f = call(s, "POST", "/api/register/check", {"certificate": forged})[1]
        assert not f["signature_ok"] and not f["valid"]

        ghost = copy.deepcopy(forged)
        ghost["payload"]["certificate_id"] = "QRBD-2026-000000000"
        g = call(s, "POST", "/api/register/check", {"certificate": ghost})[1]
        assert g["on_register"] == "not on the register" and g["status"] is None and not g["valid"]
        assert call(s, "POST", "/api/register/check", {"certificate": {"payload": {"type": "x"}}})[0] == 400
    finally:
        s.shutdown(); s.server_close()


def test_register_needs_a_programme(srv):
    s, _ = srv
    assert call(s, "GET", "/api/register")[0] == 404


def _browser_sign(key, to_sign, role):
    """What the web app does: sign the server's exact bytes with the person's own key."""
    from qready import evidence
    pub = evidence.public_raw(key)
    return {"alg": to_sign["alg"], "role": role, "key_id": evidence.key_id(pub), "public_key": base64.b64encode(pub).decode(),
            "value": base64.b64encode(key.sign(base64.b64decode(to_sign["message"]))).decode()}


def test_certification_desk(srv, tmp_path):
    from qready import certify, evidence
    s, tmp = srv
    ada, _ = evidence.load_or_create_key(tmp_path / "ada.key")
    ben, _ = evidence.load_or_create_key(tmp_path / "ben.key")
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    ask = {"scans": [made["id"]], "level_sought": 2, "owner": "Head of Security", "policy": "CP-7", "assessor": "Ada Obi",
           "applicant": "Albion Mutual Bank (fictional)"}
    assert call(s, "POST", "/api/desk", dict(ask, assessor=""))[0] == 400
    st, case, _ = call(s, "POST", "/api/desk", ask)
    assert st == 201 and case["assessor"] == "Ada Obi" and not case["assessor_signed"] and case["level_met"] >= 1
    cid, met = case["id"], case["level_met"]
    assert met < 5  # so the over-level refusal below is exercised
    p = case["sign"]
    assert json.loads(base64.b64decode(p["message"])) == p["payload"] and p["payload"]["type"] == "qrbd-assessment"

    assert call(s, "GET", f"/api/desk/{cid}")[1]["sign"]["message"] == p["message"]
    # nothing for the panel until the assessor signs
    assert call(s, "POST", f"/api/desk/{cid}/panel-payload", {"panel": "Ben Ade", "decision": "approve"})[0] == 409
    # a signature over anything but the server's bytes is refused
    forged = dict(p, message=base64.b64encode(b'{"type":"qrbd-assessment"}').decode())
    assert call(s, "POST", f"/api/desk/{cid}/assessment", {"signature": _browser_sign(ada, forged, "assessor")})[0] == 400
    assert call(s, "POST", f"/api/desk/{cid}/assessment", {"signature": _browser_sign(ada, p, "panel")})[0] == 400
    st, case, _ = call(s, "POST", f"/api/desk/{cid}/assessment", {"signature": _browser_sign(ada, p, "assessor")})
    assert st == 200 and case["assessor_signed"] and case["assessor_key"] == evidence.key_id(evidence.public_raw(ada))
    assert call(s, "POST", f"/api/desk/{cid}/assessment", {"signature": _browser_sign(ada, p, "assessor")})[0] == 409
    assert "sign" not in call(s, "GET", f"/api/desk/{cid}")[1]

    def decide(name, key, decision, level=None):
        d = {"panel": name, "decision": decision, "level": level}
        to = call(s, "POST", f"/api/desk/{cid}/panel-payload", d)[1]
        assert to["payload"]["type"] == "qrbd-panel-decision" and to["payload"]["panel"] == " ".join(name.split())
        return call(s, "POST", f"/api/desk/{cid}/decision", {"decision": d, "signature": _browser_sign(key, to, "panel")})

    st, r, _ = decide("Ben Ade", ada, "approve")  # the assessor's own key
    assert st == 400 and "second person" in r["error"]
    st, r, _ = decide("ada  obi", ben, "approve")  # the assessor's name, another key
    assert st == 400 and "may not be the assessor" in r["error"]
    st, r, _ = decide("Ben Ade", ben, "approve", met + 1 if met < 5 else 5)
    assert met == 5 or (st == 400 and f"supports level {met} at most" in r["error"])

    st, r, _ = decide("Ben Ade", ben, "approve")
    assert st == 200 and r["decision"]["published"] and r["decision"]["level"] == min(2, met)
    cert = r["document"]
    issuer = evidence.public_raw(evidence.load_or_create_key(tmp / "ws" / "desk" / "issuer.key")[0])
    assert certify.verify_doc(cert, issuer, role="issuer") == []
    c = cert["payload"]
    assert c["assessor"] == "Ada Obi" and c["panel"] == "Ben Ade" and c["panel_key"] == evidence.key_id(evidence.public_raw(ben))
    assert c["evidence"][0]["bundle_id"] == made["bundle_id"]
    reg = call(s, "GET", "/api/desk/register")[1]
    assert reg["verified"] and [x["certificate_id"] for x in reg["certificates"]] == [c["certificate_id"]]
    assert reg["certificates"][0]["status"] == "active"
    assert decide("Cy Eze", evidence.load_or_create_key(tmp_path / "cy.key")[0], "approve")[0] == 409
    assert call(s, "GET", f"/api/desk/{cid}")[1]["document"] == cert

    # a refusal is signed but not published
    case2 = call(s, "POST", "/api/desk", ask)[1]
    call(s, "POST", f"/api/desk/{case2['id']}/assessment", {"signature": _browser_sign(ada, case2["sign"], "assessor")})
    d = {"panel": "Ben Ade", "decision": "refuse"}
    to = call(s, "POST", f"/api/desk/{case2['id']}/panel-payload", d)[1]
    st, r, _ = call(s, "POST", f"/api/desk/{case2['id']}/decision", {"decision": d, "signature": _browser_sign(ben, to, "panel")})
    assert st == 200 and r["document"]["payload"]["type"] == "qrbd-refusal" and not r["decision"]["published"]
    assert len(call(s, "GET", "/api/desk/register")[1]["certificates"]) == 1
    assert {x["id"] for x in call(s, "GET", "/api/desk")[1]} == {cid, case2["id"]}

    # the demo register is capped
    server.Workspace.DESK_REGISTER_MAX, cap = 1, server.Workspace.DESK_REGISTER_MAX
    try:
        case3 = call(s, "POST", "/api/desk", ask)[1]
        call(s, "POST", f"/api/desk/{case3['id']}/assessment", {"signature": _browser_sign(ada, case3["sign"], "assessor")})
        d = {"panel": "Ben Ade", "decision": "approve"}
        to = call(s, "POST", f"/api/desk/{case3['id']}/panel-payload", d)[1]
        st, r, _ = call(s, "POST", f"/api/desk/{case3['id']}/decision", {"decision": d, "signature": _browser_sign(ben, to, "panel")})
        assert st == 409 and "full" in r["error"] and call(s, "GET", f"/api/desk/{case3['id']}")[1]["decision"] is None
    finally:
        server.Workspace.DESK_REGISTER_MAX = cap


def _certify(s, scan_ids, ada, ben):
    ask = {"scans": scan_ids, "level_sought": 1, "owner": "Head of Security", "policy": "CP-7", "assessor": "Ada Obi"}
    case = call(s, "POST", "/api/desk", ask)[1]
    call(s, "POST", f"/api/desk/{case['id']}/assessment", {"signature": _browser_sign(ada, case["sign"], "assessor")})
    d = {"panel": "Ben Ade", "decision": "approve"}
    to = call(s, "POST", f"/api/desk/{case['id']}/panel-payload", d)[1]
    r = call(s, "POST", f"/api/desk/{case['id']}/decision", {"decision": d, "signature": _browser_sign(ben, to, "panel")})[1]
    return r["decision"]["certificate_id"]


def test_desk_surveillance(srv, tmp_path):
    from qready import certify, evidence
    s, tmp = srv
    ada, _ = evidence.load_or_create_key(tmp_path / "ada.key")
    ben, _ = evidence.load_or_create_key(tmp_path / "ben.key")
    first = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    cert = _certify(s, [first["id"]], ada, ben)
    assert call(s, "POST", "/api/desk/register/QRBD-NOPE/surveil")[0] == 404

    # nothing new: recorded as surveyed, still active
    st, r, _ = call(s, "POST", f"/api/desk/register/{cert}/surveil")
    assert st == 200 and r["event"] == "surveyed" and r["status"] == "active" and r["scans"] == [first["id"]]

    # a release adds a new RSA key: a new critical weakness opens a fix window
    shutil.copytree(tmp / "estate" / "app", tmp / "estate" / "app-v2")
    (tmp / "estate" / "app-v2" / "newkeys.py").write_text(
        "from cryptography.hazmat.primitives.asymmetric import rsa\n"
        "k = rsa.generate_private_key(public_exponent=65537, key_size=2048)\n")
    v2 = call(s, "POST", "/api/scans", {"path": "app-v2", "asset": "Payments gateway"})[1]
    new = [i for i in call(s, "GET", f"/api/scans/{v2['id']}")[1]["items"] if i["path"] == "newkeys.py"]
    assert new and all(i["band"] == "Critical" for i in new)
    st, r, _ = call(s, "POST", f"/api/desk/register/{cert}/surveil")
    assert st == 200 and r["event"] == "fix-window-opened" and r["status"] == "fix-window" and r["scans"] == [v2["id"]]
    assert sorted(r["findings"]) == sorted(i["id"] for i in new if i["quantum_status"] == "broken")
    assert r["fix_by"] == (date.today() + timedelta(days=certify.FIX_WINDOW_DAYS)).isoformat()

    # the fix ships: the window closes
    call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})
    st, r, _ = call(s, "POST", f"/api/desk/register/{cert}/surveil")
    assert st == 200 and r["event"] == "fix-window-closed" and r["status"] == "active"

    reg = call(s, "GET", "/api/desk/register")[1]
    assert reg["verified"] and reg["entries"] == 4
    assert [h.split(" ", 1)[1] for h in reg["certificates"][0]["history"]] == ["issued", "surveyed", "fix-window-opened", "fix-window-closed"]


def test_desk_roster(srv, tmp_path):
    from qready import cli, evidence, roster
    s, tmp = srv
    desk = tmp / "ws" / "desk"
    ada, _ = evidence.load_or_create_key(tmp_path / "ada.key")
    ben, _ = evidence.load_or_create_key(tmp_path / "ben.key")
    eve, _ = evidence.load_or_create_key(tmp_path / "eve.key")
    b64 = lambda k: base64.b64encode(evidence.public_raw(k)).decode()  # noqa: E731
    assert call(s, "GET", "/api/desk/roster")[1] == {"enforced": False, "people": [], "sha384": None}
    ws = str(tmp / "ws")
    assert cli.main(["desk-roster", "add", "Ada Obi", "--workspace", ws, "--role", "assessor", "--public-key", b64(ada)]) == 0
    assert cli.main(["desk-roster", "add", "Ben Ade", "--workspace", ws, "--role", "panel", "--public-key", b64(ben)]) == 0
    assert cli.main(["desk-roster", "add", "Cy Eze", "--workspace", ws, "--role", "panel", "--public-key", b64(ada)]) == 2  # one key, one person
    assert cli.main(["desk-roster", "add", "Cy Eze", "--workspace", ws, "--role", "panel", "--public-key", "not-a-key"]) == 2
    r = call(s, "GET", "/api/desk/roster")[1]
    assert r["enforced"] and [(p["name"], p["roles"]) for p in r["people"]] == [("Ada Obi", ["assessor"]), ("Ben Ade", ["panel"])]
    assert "public_key" not in r["people"][0]

    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    ask = {"scans": [made["id"]], "level_sought": 1, "owner": "Head", "policy": "P1"}
    # someone not on the roster cannot sign as assessor, nor Ada with another key
    c = call(s, "POST", "/api/desk", dict(ask, assessor="Eve Ola"))[1]
    st, e, _ = call(s, "POST", f"/api/desk/{c['id']}/assessment", {"signature": _browser_sign(eve, c["sign"], "assessor")})
    assert st == 403 and "not on the certification body's roster" in e["error"]
    c = call(s, "POST", "/api/desk", dict(ask, assessor="Ada Obi"))[1]
    st, e, _ = call(s, "POST", f"/api/desk/{c['id']}/assessment", {"signature": _browser_sign(eve, c["sign"], "assessor")})
    assert st == 403 and "not the one pinned for Ada Obi" in e["error"]
    assert call(s, "POST", f"/api/desk/{c['id']}/assessment", {"signature": _browser_sign(ada, c["sign"], "assessor")})[0] == 200

    def decide(name, key):
        d = {"panel": name, "decision": "approve"}
        to = call(s, "POST", f"/api/desk/{c['id']}/panel-payload", d)[1]
        return call(s, "POST", f"/api/desk/{c['id']}/decision", {"decision": d, "signature": _browser_sign(key, to, "panel")})
    st, e, _ = decide("Eve Ola", eve)
    assert st == 403 and "not on the certification body's roster" in e["error"]
    # Ada is pinned, but only as assessor
    assert cli.main(["desk-roster", "add", "Ada Obi", "--workspace", ws, "--role", "assessor", "--public-key", b64(ada)]) == 0
    st, r, _ = decide("Ben Ade", ben)
    assert st == 200 and r["document"]["payload"]["roster_sha384"] == roster.digest(roster.load(desk))
    assert r["document"]["payload"]["panel_key"] == evidence.key_id(evidence.public_raw(ben))

    # a panel member pinned only as assessor is refused as panel
    c = call(s, "POST", "/api/desk", dict(ask, assessor="Ada Obi"))[1]
    call(s, "POST", f"/api/desk/{c['id']}/assessment", {"signature": _browser_sign(ada, c["sign"], "assessor")})
    assert cli.main(["desk-roster", "add", "Cy Eze", "--workspace", ws, "--role", "assessor", "--public-key", b64(eve)]) == 0
    st, e, _ = decide("Cy Eze", eve)
    assert st == 403 and "not as panel" in e["error"]
    # removing the assessor from the roster stops decisions on her cases
    assert cli.main(["desk-roster", "remove", "Ada Obi", "--workspace", ws]) == 0
    st, e, _ = decide("Ben Ade", ben)
    assert st == 403 and e["error"].startswith("assessor:")


def test_desk_cases_never_touch_the_roster(srv, tmp_path):
    from qready import cli, evidence
    s, tmp = srv
    key, _ = evidence.load_or_create_key(tmp_path / "a.key")
    pub = base64.b64encode(evidence.public_raw(key)).decode()
    assert cli.main(["desk-roster", "add", "Ada Obi", "--workspace", str(tmp / "ws"), "--role", "assessor", "--public-key", pub]) == 0
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    old, server.Workspace.DESK_MAX = server.Workspace.DESK_MAX, 2
    try:
        for _ in range(4):  # past the cap, so old cases are pruned
            assert call(s, "POST", "/api/desk", {"scans": [made["id"]], "assessor": "Ada Obi", "owner": "H", "policy": "P"})[0] == 201
    finally:
        server.Workspace.DESK_MAX = old
    assert (tmp / "ws" / "desk" / "roster.json").is_file()
    st, cases, _ = call(s, "GET", "/api/desk")
    assert st == 200 and len(cases) == 2


def test_desk_appeal(srv, tmp_path):
    from qready import certify, evidence
    s, tmp = srv
    ada, _ = evidence.load_or_create_key(tmp_path / "ada.key")
    ben, _ = evidence.load_or_create_key(tmp_path / "ben.key")
    cy, _ = evidence.load_or_create_key(tmp_path / "cy.key")
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    ask = {"scans": [made["id"]], "level_sought": 1, "owner": "Head", "policy": "P1", "assessor": "Ada Obi"}

    def run(case, name, key, decision):
        call(s, "POST", f"/api/desk/{case['id']}/assessment", {"signature": _browser_sign(ada, case["sign"], "assessor")})
        d = {"panel": name, "decision": decision}
        to = call(s, "POST", f"/api/desk/{case['id']}/panel-payload", d)[1]
        return call(s, "POST", f"/api/desk/{case['id']}/decision", {"decision": d, "signature": _browser_sign(key, to, "panel")})

    approved = call(s, "POST", "/api/desk", ask)[1]
    assert run(approved, "Ben Ade", ben, "approve")[0] == 200
    st, e, _ = call(s, "POST", "/api/desk", dict(ask, appeal_of=approved["id"]))
    assert st == 400 and "only a refused case" in e["error"]
    assert call(s, "POST", "/api/desk", dict(ask, appeal_of="0" * 16))[0] == 404

    refused = call(s, "POST", "/api/desk", ask)[1]
    st, r, _ = run(refused, "Ben Ade", ben, "refuse")
    assert st == 200 and r["document"]["payload"]["type"] == "qrbd-refusal"
    st, e, _ = call(s, "POST", "/api/desk", dict(ask, appeal_of=refused["id"], applicant="Other Bank (fictional)"))
    assert st == 400 and "different applicant" in e["error"]

    appeal = call(s, "POST", "/api/desk", dict(ask, appeal_of=refused["id"]))[1]
    assert appeal["appeal_of"]["refusing_panel"] == "Ben Ade"
    # a member of the refusing panel may not decide the appeal
    st, e, _ = run(appeal, "Ben Ade", ben, "approve")
    assert st == 400 and "refused" in e["error"]
    d = {"panel": "Cy Eze", "decision": "approve"}
    to = call(s, "POST", f"/api/desk/{appeal['id']}/panel-payload", d)[1]
    signed_over = json.loads(base64.b64decode(to["message"]))
    assert signed_over["appeal_of_refusal_sha384"] == appeal["appeal_of"]["refusal_sha384"]
    st, r, _ = call(s, "POST", f"/api/desk/{appeal['id']}/decision", {"decision": d, "signature": _browser_sign(cy, to, "panel")})
    cert = r["document"]["payload"]
    assert st == 200 and cert["type"] == "qrbd-certificate"
    assert cert["appeal_of"] == {"refusal_sha384": appeal["appeal_of"]["refusal_sha384"],
                                 "refused": date.today().isoformat(), "refusing_panel": "Ben Ade"}
    assert certify.doc_hash(call(s, "GET", f"/api/desk/{refused['id']}")[1]["document"]) == cert["appeal_of"]["refusal_sha384"]

    # past the appeal window
    case = certify.load_json(next((tmp / "ws" / "desk" / "cases").glob(f"{refused['id']}.json")))
    old = (date.today() - timedelta(days=certify.APPEAL_DAYS + 1)).isoformat()
    case["decision"]["payload"]["decided"] = old
    certify.write_json(tmp / "ws" / "desk" / "cases" / f"{refused['id']}.json", case)
    st, e, _ = call(s, "POST", "/api/desk", dict(ask, appeal_of=refused["id"]))
    assert st == 400 and "appeal window closed" in e["error"]


def test_deadlines(srv):
    from qready import deadlines
    s, _ = srv
    st, d, _ = call(s, "GET", "/api/deadlines")
    assert st == 200 and d["retrieved"] == deadlines.RETRIEVED and d["as_of"] == date.today().isoformat()
    by = {x["id"]: x for x in d["sources"]}
    assert set(by) == {"uk-ncsc", "ca-gc", "us-nist", "eu"}
    assert [m["when"] for m in by["uk-ncsc"]["milestones"]] == ["By 2028", "By 2031", "By 2035"]
    assert [m["deadline"] for m in by["eu"]["milestones"]] == ["2026-12-31", "2030-12-31", "2035-12-31"]
    assert [m["deadline"] for m in by["us-nist"]["milestones"]] == ["2030-12-31", "2030-12-31", "2035-12-31"]
    for src in d["sources"]:
        assert src["url"].startswith("https://") and src["published"]
        for m in src["milestones"]:
            assert m["passed"] == (m["deadline"] is not None and m["deadline"] < date.today().isoformat())
    # every completion milestone is a date the progress projection accepts
    assert all(date.fromisoformat(m["deadline"]) for x in d["sources"] for m in x["milestones"] if m["kind"] == "complete")


def test_estate_plan(srv):
    s, tmp = srv
    assert call(s, "GET", "/api/plan?source=nowhere")[0] == 400
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    st, d, _ = call(s, "GET", "/api/plan")
    assert st == 200 and d["source"]["id"] == "uk-ncsc" and d["as_of"] == date.today().isoformat()
    pri, done = d["phases"]
    assert pri["milestone"]["when"] == "By 2031" and done["milestone"]["when"] == "By 2035"
    items = pri["items"] + done["items"]
    assert items and all(i["scan"] == made["id"] for i in items)
    # each is a quantum-vulnerable public key or labelled as something else
    from qready import timeline
    for i in items:
        assert (i["kind"] == "quantum-vulnerable public key") == bool(timeline.family(i["label"]))
    # Phase 1 work is due by the priority milestone, the rest by completion
    assert all(i["engine_phase"] == "Phase 1" for i in pri["items"]) and all(i["engine_phase"] != "Phase 1" for i in done["items"])
    # the pace is the count over the days left, per 90 days
    days = (date.fromisoformat("2031-12-31") - date.today()).days
    assert pri["days_left"] == days and pri["needed_per_90_days"] == round(len(pri["items"]) / days * 90, 2)
    assert d["suppliers_loaded"] is False and d["suppliers"] == []
    st, eu, _ = call(s, "GET", "/api/plan?source=eu")
    assert eu["phases"][0]["milestone"]["deadline"] == "2030-12-31"


def test_statement_of_intent(srv):
    import copy
    from qready import certify, evidence
    s, tmp = srv
    ask = {"organisation": "Albion Mutual Bank (fictional)", "source": "eu",
           "ambition": "Move every customer-facing service first,\n then the rest.", "end_state": "No RSA or ECC in use by 2032."}
    assert call(s, "POST", "/api/statement", ask)[0] == 409  # nothing scanned yet
    made = call(s, "POST", "/api/scans", {"path": "app", "asset": "Payments gateway"})[1]
    for bad in ({"organisation": ""}, {"ambition": "x" * 601}, {"end_state": "a\x07b"}, {"source": "nowhere"}):
        assert call(s, "POST", "/api/statement", dict(ask, **bad))[0] == 400, bad
    st, doc, _ = call(s, "POST", "/api/statement", ask)
    p = doc["payload"]
    assert st == 200 and p["type"] == "qready-pqc-statement-of-intent" and p["organisation"] == ask["organisation"]
    # the organisation's words, whitespace tidied, kept apart from the engine's facts
    assert p["in_the_organisations_words"] == {"level_of_ambition": "Move every customer-facing service first, then the rest.",
                                              "desired_end_state": "No RSA or ECC in use by 2032."}
    assert [m["deadline"] for m in p["timelines"]["milestones"]] == ["2026-12-31", "2030-12-31", "2035-12-31"]
    assert "statement of intent" in p["guidance"]["text"] and p["guidance"]["url"].startswith("https://www.ncsc.gov.uk/")
    plan = call(s, "GET", "/api/plan?source=eu")[1]
    assert [(x["work_items"], x["deadline"]) for x in p["proposed_responses"]["phases"]] == \
        [(ph["count"], ph["milestone"]["deadline"]) for ph in plan["phases"]]
    assert [x["id"] for x in p["scans"]] == [made["id"]]
    # signed by the collector key; it checks here and independently
    pub = evidence.public_raw(evidence.load_or_create_key(tmp / "ws" / "collector.key")[0])
    assert certify.verify_doc(doc, trusted_pub=pub, role="collector") == []
    st, v, _ = call(s, "POST", "/api/statement/verify", {"statement": doc})
    assert st == 200 and v["ok"] and v["scans"][0]["state"] == "matches"
    # a doctored copy is refused
    bent = copy.deepcopy(doc)
    bent["payload"]["in_the_organisations_words"]["desired_end_state"] = "Done already."
    assert call(s, "POST", "/api/statement/verify", {"statement": bent})[1]["ok"] is False
    # a pack is not a statement
    pack = call(s, "POST", "/api/pack", {})[1]
    assert call(s, "POST", "/api/statement/verify", {"statement": pack})[0] == 400


def _cert(path, key, until, cn):
    from datetime import datetime, timezone
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import ed25519
    from cryptography.x509.oid import NameOID
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, cn)])
    c = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
         .serial_number(x509.random_serial_number()).not_valid_before(datetime(2019, 1, 1, tzinfo=timezone.utc))
         .not_valid_after(datetime(*until, 12, tzinfo=timezone.utc))
         .sign(key, None if isinstance(key, ed25519.Ed25519PrivateKey) else hashes.SHA256()))
    path.write_bytes(c.public_bytes(serialization.Encoding.PEM))


def test_certificates_past_milestones(srv):
    from cryptography.hazmat.primitives.asymmetric import ec, ed25519, rsa
    from qready import cert_horizon
    from qready.models import Finding
    s, tmp = srv
    pki = tmp / "estate" / "pki"
    pki.mkdir()
    rsa_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    _cert(pki / "long.pem", rsa_key, (2036, 6, 1), "long.example")
    _cert(pki / "edge.pem", rsa_key, (2035, 12, 31), "edge.example")
    _cert(pki / "ed.pem", ed25519.Ed25519PrivateKey.generate(), (2031, 6, 1), "ed.example")
    _cert(pki / "short.pem", ec.generate_private_key(ec.SECP256R1()), (2029, 1, 1), "short.example")
    _cert(pki / "old.pem", rsa_key, (2020, 1, 1), "old.example")
    call(s, "POST", "/api/scans", {"path": "pki", "asset": "Edge PKI"})
    st, d, _ = call(s, "GET", "/api/certificates")
    assert st == 200 and d["source"]["id"] == "us-nist"
    # OMB's key-establishment date is scoped, so not a certificate milestone
    assert [m["when"] for m in d["milestones"]] == ["after 2030", "after 2035"]
    by = {c["subject"]: c for c in d["certificates"]}
    assert by["CN=long.example"]["valid_past"] == ["after 2030", "after 2035"]
    assert by["CN=edge.example"]["valid_past"] == ["after 2030"]  # its last day is 2035-12-31: not after 2035
    assert by["CN=ed.example"]["valid_past"] == ["after 2030"] and by["CN=ed.example"]["not_after"] == "2031-06-01"
    assert by["CN=short.example"]["valid_past"] == [] and by["CN=old.example"]["expired"]
    assert all(c["date_from"] == "certificate" for c in d["certificates"])
    assert d["totals"]["valid_past_any"] == 3 and [m["certificates_valid_past"] for m in d["milestones"]] == [3, 1]
    uk = call(s, "GET", "/api/certificates?source=uk-ncsc")[1]
    uby = {c["subject"]: c for c in uk["certificates"]}
    assert uby["CN=ed.example"]["valid_past"] == []  # 2031-06-01 is not after "By 2031" (2031-12-31)
    assert uby["CN=long.example"]["valid_past"] == ["By 2031", "By 2035"]
    assert call(s, "GET", "/api/certificates?source=mars")[0] == 400
    # findings from before the field existed: the date the scanner wrote in the evidence text, else unknown
    old = Finding(rule_id="qr.pki.certificate", module="pki", algorithm="RSA", primitive="signature", quantum_status="broken",
                  params="2048", path="a.pem", line=None, confidence="high", fix_hint="", file_sha384="0",
                  snippet="certificate #1: CN=a; signed with sha256WithRSAEncryption; expires 2037-02-03")
    assert cert_horizon.not_after(old) == ("2037-02-03", "evidence text")
    old.snippet = None
    assert cert_horizon.not_after(old) == (None, "not recorded")


def test_key_inventory_matches_keys_across_assets_and_formats(srv):
    """One RSA key as a TLS certificate on one asset and an SSH key on another; an Ed25519 key also as a
    JWK on the second; and a leaked JWK private key."""
    import base64
    from cryptography.hazmat.primitives import serialization
    from cryptography.hazmat.primitives.asymmetric import ed25519, rsa
    s, tmp = srv
    shared = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    ed = ed25519.Ed25519PrivateKey.generate()
    web = tmp / "estate" / "web"
    web.mkdir()
    _cert(web / "tls.pem", shared, (2032, 1, 1), "web.example")
    ops = tmp / "estate" / "ops" / ".ssh"
    ops.mkdir(parents=True)
    ssh = lambda k: k.public_key().public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH).decode()  # noqa: E731
    (ops / "authorized_keys").write_text(ssh(shared) + " deploy\n" + ssh(ed) + " oncall\n")
    b64 = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")  # noqa: E731
    raw = ed.public_key().public_bytes_raw()
    leak = rsa.generate_private_key(public_exponent=65537, key_size=2048).private_numbers()
    num = lambda i: b64(i.to_bytes((i.bit_length() + 7) // 8, "big"))  # noqa: E731
    (tmp / "estate" / "ops" / "jwks.json").write_text(json.dumps({"keys": [
        {"kty": "OKP", "crv": "Ed25519", "x": b64(raw)},
        {"kty": "RSA", "n": num(leak.public_numbers.n), "e": num(leak.public_numbers.e), "d": num(leak.d)}]}))
    call(s, "POST", "/api/scans", {"path": "web", "asset": "Web"})
    call(s, "POST", "/api/scans", {"path": "ops", "asset": "Ops"})
    st, d, _ = call(s, "GET", "/api/keys")
    assert st == 200
    from qready.scanners import keyid
    by = {k["key_id"]: k for k in d["keys"]}
    sk, ek = by[keyid.of(shared.public_key())], by[keyid.of(ed.public_key())]
    assert sk["assets"] == ["Ops", "Web"] and sk["shared"] and sk["formats"] == ["SSH key", "X.509 certificate"]
    assert sk["algorithm"] == "RSA-3072" and sk["latest_expiry"] == "2032-01-01"
    assert ek["assets"] == ["Ops"] and not ek["shared"] and ek["formats"] == ["JSON Web Key", "SSH key"]
    (lk,) = [k for k in d["keys"] if k["private_exposed"]]
    assert lk["formats"] == ["JSON Web Key with private part"] and d["keys"][0] is not None
    assert d["keys"][0]["key_id"] == lk["key_id"]  # exposed keys first, then shared ones
    assert d["keys"][1]["key_id"] == sk["key_id"]
    t = d["totals"]
    assert (t["keys"], t["shared_between_assets"], t["in_more_than_one_format"], t["private_exposed"]) == (3, 1, 2, 1)
    assert t["quantum_vulnerable"] == 3 and t["uses"] == 5
    assert all("deploy" not in json.dumps(k) and "oncall" not in json.dumps(k) for k in d["keys"])
