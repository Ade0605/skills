"""Redis and Valkey: the scanner against real servers (tests/fixtures/redis, SOURCE.md there)."""

import json
from pathlib import Path

import pytest

from qready.scanners import config, redis

FIX = Path(__file__).parent / "fixtures" / "redis"
H = json.loads((FIX / "handshakes.json").read_text())
CASES = {c["name"]: c for c in H["cases"]}


def _write(tmp: Path, case: dict, name: str = "redis.conf") -> Path:
    base = H["base"].replace("{cert}", case.get("cert", "ec"))
    (tmp / name).write_text(base + case["conf"])
    for rel, text in case.get("files", {}).items():
        (tmp / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp / rel).write_text(text)
    return tmp / name


def observed(res: dict) -> str:
    """What the real server did, in the scanner's terms."""
    if "start_error" in res:
        return "refuse"
    hs = res["handshakes"]
    if not any(hs.values()):
        return "none"
    if not any(v and v[0] in ("X25519MLKEM768", "MLKEM768") for v in hs.values()):
        return "classical"
    if hs["classical"]:
        return "fallback"
    tls12 = [v for k, v in hs.items() if k.startswith("tls12") and v]
    return "pq-tls12" if tls12 else "pq-only"


def verdict(res: tuple | None) -> str:
    """What the scanner says, in the same terms."""
    if res is None:
        return "none"
    status, alg, conf, fix = res[:4]
    if fix.startswith(REFUSE):
        return "refuse"
    if fix.startswith(redis.FIX_EMPTY) or fix.startswith(redis.FIX_CIPHERS_UNKNOWN.split("{")[0]):  # the latter: see test
        return "none" if fix.startswith(redis.FIX_EMPTY) else "refuse"
        return "none"
    if status == "broken":
        return "classical"
    if fix.startswith(redis.FIX_OPENSSL[:40]) or fix.startswith(redis.FIX_LIB_DEFAULT):
        return "default"
    if fix.startswith(redis.FIX_FALLBACK):
        return "fallback"
    if fix.startswith(redis.FIX_TLS12[:60]):
        return "pq-tls12"
    if fix.startswith(redis.FIX_OK):
        return "pq-only"
    return f"? {status} {fix[:40]}"


REFUSE = redis.FIX_REFUSE.split("{")[0]
SERVERS = [("redis 8.12.2", False), ("valkey 9.2.2", True)]


@pytest.mark.parametrize("name", sorted(CASES))
def test_matches_real_servers(tmp_path, name):
    """Every case, read as Redis 8.12.2 and as Valkey 9.2.2 read it, gives what those servers did."""
    case = CASES[name]
    main = _write(tmp_path, case)
    for server, valkey9 in SERVERS:
        res, complete, _ = redis._result(main, tmp_path, valkey9)
        saw, said = observed(case[server]), verdict(res)
        if name == "include-missing":  # a file not in the copy may be on the server: the finding says so
            assert not complete and saw == "refuse" and said == "pq-tls12", (server, said)
            continue
        if name == "tls-port-zero":
            assert res is None and saw == "none"
            continue
        if said == "default":  # OpenSSL's own list: 3.5.10 offers X25519MLKEM768 first with a fallback
            assert saw == "fallback", (server, saw)
            continue
        if said == "pq-tls12" and case.get("cert", "ec") == "ec":
            # an EC certificate has neither DHE-RSA nor RSA transport: the scanner cannot see the certificate
            assert saw == "pq-only", (server, saw)
            continue
        assert said == saw, (server, said, saw, res and res[3][:120])


def test_older_releases_refuse_tls_groups():
    """Redis 7.2.17 and Valkey 8.1.13 refuse every case that sets tls-groups, and otherwise act as 8.12.2 does."""
    for case in H["cases"]:
        for old in ("redis 7.2.17", "valkey 8.1.13", "redis 7.2.17 openssl 3.0.13"):
            sets = "tls-groups" in case["conf"].lower() or any(
                "tls-groups" in t for t in case.get("files", {}).values())
            if sets:
                assert "start_error" in case[old], (case["name"], old)
            elif old != "redis 7.2.17 openssl 3.0.13":
                assert observed(case[old]) == observed(case["redis 8.12.2"]), (case["name"], old)


def test_openssl_30_default_is_classical():
    """Without tls-groups, the same Redis built with OpenSSL 3.0.13 offers X25519: what FIX_OPENSSL says."""
    for name in ("default", "proto-13", "proto-both-quoted", "proto-empty"):
        hs = CASES[name]["redis 7.2.17 openssl 3.0.13"]["handshakes"]
        assert hs["default"][0] == "X25519" and CASES[name]["redis 8.12.2"]["handshakes"]["default"][0] == "X25519MLKEM768"
    assert "OpenSSL 3.4 or earlier, classical groups only" in redis.FIX_OPENSSL


def test_krsa_and_dhe_reach_tls12():
    """With only X25519MLKEM768 and an RSA certificate, TLS 1.2 clients still got DHE and RSA transport."""
    hs = CASES["rsa-hybrid-only"]["redis 8.12.2"]["handshakes"]
    assert hs["tls12/kRSA"] == ["?", "TLSv1.2"] and hs["tls12/DHE"][0] == "DH" and hs["tls12"][0] == "DH"
    hs = CASES["rsa-hybrid-ecdhe-only"]["redis 8.12.2"]["handshakes"]
    assert not any(v for k, v in hs.items() if k.startswith("tls12"))
    hs = CASES["rsa-hybrid-no-krsa"]["valkey 9.2.2"]["handshakes"]
    assert hs["tls12/kRSA"] is None and hs["tls12/DHE"][0] == "DH"


def test_split_args():
    s = redis.split_args
    assert s("tls-groups X25519MLKEM768") == ["tls-groups", "X25519MLKEM768"]
    assert s('tls-groups "a:b"') == ["tls-groups", "a:b"]
    assert s("tls-groups 'a:b'") == ["tls-groups", "a:b"]
    assert s('k "a\\x3ab"') == ["k", "a:b"]
    assert s('k "a\\x3"') == ["k", "ax3"]
    assert s('k "\\n\\t\\q"') == ["k", "\n\tq"]
    assert s("k 'it\\'s'") == ["k", "it's"]
    assert s("k 'a\\b'") == ["k", "a\\b"]
    assert s('k ""') == ["k", ""]
    assert s("k 'a:'b") is None and s("k 'a:'b", True) == ["k", "a:b"]
    assert s('k "a":b') is None and s('k "a":b', True) == ["k", "a:b"]
    assert s('k "a" b') == ["k", "a", "b"] == s('k "a" b', True)
    assert s('k "a') is None and s('k "a', True) is None
    assert s("k 'a") is None and s("k 'a", True) is None
    assert s("k a#b") == ["k", "a#b"]
    assert s("k\ta") == ["k", "a"]
    assert s('k "a\\"') is None  # an escaped quote does not close
    assert s("") == [] and s("   ") == []
    assert s('k x"y"z', True) == ["k", "xyz"] and s('k x"y"z') is None  # a quote opens mid-word in both
    assert s('k x"y"') == ["k", "xy"]


def test_pieces_join_files_without_newline(tmp_path):
    """A file a wildcard matched that ends without a newline runs into the next (include-glob-no-newline)."""
    a, b = tmp_path / "a.conf", tmp_path / "b.conf"
    got = redis._pieces([(a, "x 1\ntls-groups X25519"), (b, "MLKEM768\ny 2\n")])
    assert got[1] == (a, 2, "tls-groups X25519MLKEM768")
    assert got[2] == (b, 2, "y 2")


def test_effective_rules():
    st = lambda k, *a: {"key": k, "args": list(a), "path": Path("x"), "line": 1}
    eff, bad = redis.effective([st("tls-groups", "A"), st("tls-groups", "B"), st("port", "1", "2")])
    assert eff["tls-groups"]["args"] == ["B"] and bad is None
    assert "takes one value" in redis.effective([st("tls-groups", "A", "B")])[1]["why"]
    assert "no Redis or Valkey release" in redis.effective([st("tls-nonsense", "yes")])[1]["why"]
    assert redis._protocols("TLSv1.2 tlsv1.3") == ["tlsv1.2", "tlsv1.3"]
    assert redis._protocols("TLSv1.2  TLSv1.3") is None
    assert redis._protocols("") == ["tlsv1.2", "tlsv1.3"]
    assert redis._protocols("TLSv1 TLSv1.1") == ["tlsv1", "tlsv1.1"]


def test_more_ratings():
    st = lambda k, v: {"key": k, "args": [v], "path": Path("x"), "line": 1}
    on = {"tls-port": st("tls-port", "6380")}
    j = lambda **kw: redis.judge({**on, **{k.replace("_", "-"): st(k.replace("_", "-"), v) for k, v in kw.items()}}, None)
    assert j() [:3] == ("unknown", "OpenSSL default TLS groups", "medium")
    assert j(tls_protocols="TLSv1.2")[0] == "broken"
    assert j(tls_protocols="TLSv1.3", tls_groups="X25519MLKEM768")[:3] == ("resistant", "X25519MLKEM768", "high")
    assert j(tls_groups="X25519MLKEM768", tls_ciphers="ECDHE+AESGCM")[2] == "high"
    r = j(tls_groups="X25519MLKEM768", tls_ciphers="DHE+AESGCM")
    assert r[2] == "medium" and "Diffie-Hellman" in r[3] and "RSA key transport" not in r[3]
    r = j(tls_groups="X25519MLKEM768", tls_ciphers="AES256-SHA")
    assert "RSA key transport" in r[3] and "tls-ciphers" in r[3]
    assert j(tls_groups="DEFAULT")[3].startswith(redis.FIX_LIB_DEFAULT)
    assert j(tls_groups="DEFAULT:-X25519MLKEM768")[0] == "broken"
    assert j(tls_groups="DEFAULT:X25519MLKEM768")[:3] == ("resistant", "X25519MLKEM768", "medium")
    assert j(tls_groups="nope")[2] == "high" and "does not start" in j(tls_groups="nope")[3]
    assert redis.judge({"tls-port": st("tls-port", "0")}, None) is None
    assert redis.judge({}, None) is None
    assert "not a port number" in redis.judge({"tls-port": st("tls-port", "70000")}, None)[3]
    assert "not a port number" in redis.judge({"tls-port": st("tls-port", "-1")}, None)[3]
    assert redis.judge({"tls-port": st("tls-port", "65535")}, None)[1] == "OpenSSL default TLS groups"
    assert j(tls_groups="X25519MLKEM768:X25519")[:3] == ("resistant", "X25519MLKEM768", "medium")
    assert j(tls_groups="X25519")[:3] == ("broken", "X25519", "high")
    assert j(tls_groups="DEFAULT")[:3] == ("unknown", "OpenSSL DEFAULT TLS groups", "medium")
    assert j(tls_groups="DEFAULT:-X25519MLKEM768")[:3] == ("broken", "OpenSSL DEFAULT TLS groups", "medium")
    assert j(tls_groups="X25519:-X25519")[:3] == ("unknown", "TLS groups", "high")
    assert j(tls_protocols="TLSv1.2")[:3] == ("broken", "TLS groups", "high")
    assert j(tls_protocols="TLSv1.4")[:3] == ("unknown", "TLS groups", "high")
    assert j(tls_groups="X25519MLKEM768")[:3] == ("resistant", "X25519MLKEM768", "medium")
    r = j(tls_groups="X25519MLKEM768", tls_ciphers="DHE-RSA-AES256-SHA:AES256-SHA")
    assert " Diffie-Hellman, since the server sets automatic DH parameters and tls-ciphers allows DHE suites or " in r[3]
    assert redis.judge({"tls-port": st("tls-port", "65536")}, None)[2] == "high"
    r = j(tls_ciphers="NOPE", tls_protocols="TLSv1.3")
    assert r[:3] == ("unknown", "TLS groups", "medium") and "NOPE" in r[3]
    assert not redis.unknown_ciphers("HIGH:!NOPE") and redis.unknown_ciphers("NOPE:!HIGH")
    assert not redis.unknown_ciphers("ECDHE+AESGCM") and redis.unknown_ciphers("ECDHE+NOPE")
    assert not redis.unknown_ciphers("DEFAULT:NOPE") and not redis.unknown_ciphers("ECDHE-RSA-AES128-GCM-SHA256")
    assert not redis.unknown_ciphers("") and not redis.unknown_ciphers("HIGH@SECLEVEL=2")
    assert not redis.unknown_ciphers("!NOPE") and not redis.unknown_ciphers("HIGH:NOPE")
    assert redis.unknown_ciphers("@STRENGTH:NOPE")
    assert j(tls_groups="X25519MLKEM768")[3].endswith(redis.NEEDS)


def test_kind():
    k = redis.kind
    assert k(Path("redis.conf"), "") == "main" and k(Path("valkey-6380.conf"), "") == "main"
    assert k(Path("redis.conf.bak"), "") is None
    assert k(Path("tls.conf"), "tls-port 6380\n") == "part"
    assert k(Path("tls.conf"), "  TLS-GROUPS X25519\n") == "part"
    assert k(Path("tls.conf"), "port 6379\n") is None
    assert k(Path("tls.conf"), "tls-port = 1\n") is None
    assert k(Path("nginx.conf"), "server {\n  ssl_protocols TLSv1.3;\n}\n") is None
    assert k(Path("redis.conf"), "server {\n") is None


def test_scan_findings(tmp_path):
    """Through config.scan: the line that decides, confidence, and the default cipher list finding."""
    (tmp_path / "redis.conf").write_text("port 0\ntls-port 6380\ntls-cert-file a\n")
    items = {f.rule_id: f for f in config.scan(tmp_path)}
    assert items["qr.cfg.redis-kex"].line == 2 and items["qr.cfg.redis-kex"].quantum_status == "unknown"
    d = items["qr.cfg.redis-ciphers-default"]
    assert (d.line, d.quantum_status, d.confidence, d.algorithm) == (2, "broken", "medium", "RSA key exchange")
    assert d.snippet == "tls-port 6380" and items["qr.cfg.redis-kex"].snippet == "tls-port 6380"
    (tmp_path / "redis.conf").write_text("tls-port 6380\ntls-protocols TLSv1.3\ntls-groups X25519MLKEM768\n")
    items = {f.rule_id: f for f in config.scan(tmp_path)}
    assert set(items) == {"qr.cfg.redis-kex"}
    assert (items["qr.cfg.redis-kex"].line, items["qr.cfg.redis-kex"].confidence) == (3, "high")
    (tmp_path / "redis.conf").write_text("tls-port 6380\ntls-groups X25519\ntls-ciphers RC4-SHA:AES256-SHA\n")
    items = config.scan(tmp_path)
    assert any(f.rule_id == "qr.cfg.redis-kex" and f.quantum_status == "broken" and f.line == 2 for f in items)
    assert any(f.line == 3 and f.rule_id != "qr.cfg.redis-kex" for f in items)
    (tmp_path / "redis.conf").write_text("port 6379\n")
    assert config.scan(tmp_path) == []


def test_quote_readings_disagree(tmp_path):
    (tmp_path / "redis.conf").write_text("tls-port 6380\n\ntls-groups 'X25519MLKEM768:'X25519\n")
    [f] = [f for f in config.scan(tmp_path) if f.rule_id == "qr.cfg.redis-kex"]
    assert (f.quantum_status, f.confidence, f.line) == ("unknown", "medium", 3)
    assert f.fix_hint.startswith("Redis or Valkey server: " + redis.NOTE_PARSERS.format(line=3, file="redis.conf"))
    assert f.algorithm == "TLS groups" and "Read as Redis reads it, unknown" in f.fix_hint
    assert "Read as Valkey 9 reads it, resistant" in f.fix_hint
    assert not [g for g in config.scan(tmp_path) if g.rule_id == "qr.cfg.redis-ciphers-default"]


def test_includes(tmp_path):
    (tmp_path / "conf.d").mkdir()
    (tmp_path / "redis.conf").write_text("tls-port 6380\ninclude /etc/redis/conf.d/*.conf\n")
    (tmp_path / "conf.d" / "10-tls.conf").write_text("tls-groups X25519\n")
    (tmp_path / "conf.d" / "20-tls.conf").write_text("tls-protocols TLSv1.3\ntls-groups X25519MLKEM768\n")
    items = config.scan(tmp_path)
    [f] = [f for f in items if f.rule_id == "qr.cfg.redis-kex"]
    assert (f.path, f.line, f.quantum_status, f.confidence) == ("conf.d/20-tls.conf", 2, "resistant", "high")
    assert not [g for g in items if g.path == "redis.conf"]
    (tmp_path / "other").mkdir()
    (tmp_path / "other" / "tls.conf").write_text("tls-groups X25519\n")
    assert not [g for g in config.scan(tmp_path) if g.path.startswith("other/")]
    (tmp_path / "alone").mkdir()
    (tmp_path / "alone" / "tls.conf").write_text("tls-port 6380\ntls-groups X25519\n")
    assert not [g for g in config.scan(tmp_path) if g.path == "alone/tls.conf"]  # redis.conf above skips it
    found = {g.rule_id: g for g in config.scan(tmp_path / "alone")}
    assert found["qr.cfg.redis-ciphers-default"].confidence == "low"
    g = found["qr.cfg.redis-kex"]
    assert g.quantum_status == "broken" and redis.NOTE_NO_ROOT in g.fix_hint and g.confidence == "high"
    (tmp_path / "redis.conf").write_text("tls-port 6380\ninclude missing.conf\ntls-groups X25519MLKEM768\n")
    [f] = [f for f in config.scan(tmp_path) if f.path == "redis.conf" and f.rule_id == "qr.cfg.redis-kex"]
    assert f.confidence == "low" and f.fix_hint.endswith(redis.NOTE_INCLUDE)


def test_include_cycle_and_refusal_line(tmp_path):
    (tmp_path / "redis.conf").write_text("tls-port 6380\ninclude a.conf\n")
    (tmp_path / "a.conf").write_text("include redis.conf\ntls-groups X25519MLKEM768 # note\n")
    items = [f for f in config.scan(tmp_path) if f.rule_id == "qr.cfg.redis-kex"]
    assert [(f.path, f.line, f.confidence) for f in items] == [("a.conf", 2, "high")]
    assert "takes one value, and here it has 3" in items[0].fix_hint
    (tmp_path / "a.conf").write_text('tls-groups "X25519MLKEM768\n')
    [f] = [f for f in config.scan(tmp_path) if f.rule_id == "qr.cfg.redis-kex"]
    assert (f.path, f.line, f.confidence) == ("a.conf", 1, "high") and "unbalanced quote" in f.fix_hint


def test_openvpn_is_not_redis(tmp_path):
    """OpenVPN has tls-groups too: its files stay with the OpenVPN scanner."""
    (tmp_path / "server.conf").write_text("dev tun\nproto udp\ntls-server\ntls-groups X25519MLKEM768:X25519\n")
    assert not [f for f in config.scan(tmp_path) if "redis" in f.rule_id]


def _kex(root):
    return [f for f in config.scan(root) if f.rule_id == "qr.cfg.redis-kex"]


def test_quote_disagreement_in_included_file(tmp_path):
    (tmp_path / "redis.conf").write_text("tls-port 6380\ninclude tls.conf\n")
    (tmp_path / "tls.conf").write_text("# tls\ntls-groups 'X25519MLKEM768:'X25519\n")
    [f] = _kex(tmp_path)
    assert (f.path, f.line) == ("tls.conf", 2) and "line 2 of tls.conf" in f.fix_hint
    assert "Read as Redis reads it, unknown: The server does not start" in f.fix_hint
    assert "Read as Valkey 9 reads it, resistant" in f.fix_hint


def test_pieces_line_numbers(tmp_path):
    a, b, c = tmp_path / "a", tmp_path / "b", tmp_path / "c"
    got = redis._pieces([(a, "1\n2\n3\n"), (b, "x\ny\n"), (c, "p\nq")])
    assert [(p.name, n, t) for p, n, t in got] == [
        ("a", 1, "1"), ("a", 2, "2"), ("a", 3, "3"), ("b", 1, "x"), ("b", 2, "y"), ("c", 1, "p"), ("c", 2, "q")]


def test_include_paths(tmp_path):
    """An absolute path: its longest ending found beside the file wins. A folder, a wildcard in a folder name,
    a missing wildcard folder and an empty name."""
    for rel, groups in (("redis/conf/tls.conf", "X25519MLKEM768"), ("conf/tls.conf", "X25519"),
                        ("etc/redis/conf/tls.conf", "prime256v1")):
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / rel).write_text(f"tls-groups {groups}\n")
    (tmp_path / "redis.conf").write_text("tls-port 6380\ntls-protocols TLSv1.3\ninclude /etc/redis/conf/tls.conf\n")
    [f] = _kex(tmp_path)
    assert (f.path, f.quantum_status) == ("redis/conf/tls.conf", "resistant")
    for inc, complete in (("conf", False), ("/etc/*/tls.conf", False), ("/nowhere/*.conf", True), ('""', False)):
        (tmp_path / "redis.conf").write_text(f"tls-port 6380\ntls-groups X25519\ninclude {inc}\n")
        [f] = _kex(tmp_path)
        assert (f.confidence == "low") is not complete, inc


def test_include_from_subfolder_uses_main_folder(tmp_path):
    (tmp_path / "conf.d").mkdir()
    (tmp_path / "redis.conf").write_text("tls-port 6380\ninclude conf.d/a.conf\n")
    (tmp_path / "conf.d" / "a.conf").write_text("include tls.conf\n")  # relative to the working folder
    (tmp_path / "tls.conf").write_text("tls-groups X25519\n")
    [f] = _kex(tmp_path)
    assert (f.path, f.quantum_status, f.confidence) == ("tls.conf", "broken", "high")


def test_wildcard_order_and_folders(tmp_path):
    (tmp_path / "d").mkdir()
    (tmp_path / "d" / "B.conf").write_text("tls-groups X25519\n")
    (tmp_path / "d" / "a.conf").write_text("tls-groups X25519MLKEM768\n")
    (tmp_path / "d" / "c.conf").mkdir()
    (tmp_path / "redis.conf").write_text("tls-port 6380\ntls-protocols TLSv1.3\ninclude d/*.conf\n")
    [f] = _kex(tmp_path)  # byte order: B before a, so a wins; the folder c.conf is skipped
    assert (f.path, f.quantum_status, f.confidence) == ("d/a.conf", "resistant", "high")


def test_nested_missing_include(tmp_path):
    (tmp_path / "redis.conf").write_text("tls-port 6380\ntls-groups X25519\ninclude a.conf\n")
    (tmp_path / "a.conf").write_text("include gone.conf\n")
    [f] = _kex(tmp_path)
    assert f.confidence == "low" and f.fix_hint.endswith(redis.NOTE_INCLUDE)


def test_comment_with_quote(tmp_path):
    (tmp_path / "redis.conf").write_text("# don't change\ntls-port 6380\ntls-groups X25519\n")
    [f] = _kex(tmp_path)
    assert (f.line, f.quantum_status, f.confidence) == (3, "broken", "high")


def test_reverse_include_search(tmp_path):
    """Which main file reads a part: a quote only Valkey 9 reads, a cycle that never reaches it, two folders up."""
    (tmp_path / "redis.conf").write_text("tls-port 6380\ninclude \"tls\".conf\n")
    (tmp_path / "tls.conf").write_text("tls-groups X25519\n")
    assert [f.path for f in _kex(tmp_path)] == ["redis.conf"]  # the two readings differ on line 2
    (tmp_path / "redis.conf").write_text("tls-port 6380\ninclude b.conf\n")
    (tmp_path / "b.conf").write_text("include redis.conf\n")
    assert [f.path for f in _kex(tmp_path)] == ["redis.conf"]  # tls.conf is not read; the cycle ends
    deep = tmp_path / "x" / "y"
    deep.mkdir(parents=True)
    (deep / "tls.conf").write_text("tls-groups X25519\n")
    assert not [f for f in _kex(tmp_path) if f.path == "x/y/tls.conf"]
    (tmp_path / "valkey.conf").mkdir()  # a folder with a main file's name is not one
    (tmp_path / "tls.conf").write_text("tls-port 6381\ntls-groups X25519\n")  # still near redis.conf, so skipped
    assert [f.path for f in _kex(tmp_path)] == ["redis.conf"]


def test_reverse_search_quote_in_include(tmp_path):
    (tmp_path / "sub").mkdir()
    (tmp_path / "sub" / "redis.conf").write_text("tls-port 6380\ninclude 'tls'.conf\n")
    (tmp_path / "sub" / "tls.conf").write_text("tls-protocols TLSv1.3\ntls-groups X25519MLKEM768\n")
    items = _kex(tmp_path)
    assert [(f.path, f.line) for f in items] == [("sub/redis.conf", 2)]  # tls.conf is read, through Valkey 9's eyes


def test_confidence_levels(tmp_path):
    (tmp_path / "tls.conf").write_text("tls-port 6380\ntls-protocols TLSv1.2\n")
    [f] = _kex(tmp_path)
    assert (f.quantum_status, f.confidence) == ("broken", "low")
    (tmp_path / "tls.conf").write_text('tls-port 6380\ntls-protocols "TLSv1.2  TLSv1.3"\ntls-ciphers RC4-SHA\n')
    assert [(f.rule_id, f.confidence, f.line) for f in config.scan(tmp_path)] == [("qr.cfg.redis-kex", "low", 2)]
    (tmp_path / "tls.conf").write_text('tls-port 6380\ntls-groups "X25519\n')
    [f] = _kex(tmp_path)
    assert (f.quantum_status, f.confidence, f.line) == ("unknown", "low", 2)


def test_refusal_or_no_group_means_no_cipher_findings(tmp_path):
    for extra in ("tls-groups nope\n", "tls-groups ?nope\n"):
        (tmp_path / "redis.conf").write_text("tls-port 6380\ntls-ciphers RC4-SHA\n" + extra)
        assert [f.rule_id for f in config.scan(tmp_path)] == ["qr.cfg.redis-kex"], extra


def test_port_in_included_file(tmp_path):
    (tmp_path / "redis.conf").write_text("include tls.conf\ntls-groups X25519MLKEM768:X25519\n")
    (tmp_path / "tls.conf").write_text("tls-port 6380\n")
    got = sorted((f.path, f.rule_id, f.line) for f in config.scan(tmp_path))
    assert got == [("redis.conf", "qr.cfg.redis-kex", 2), ("tls.conf", "qr.cfg.redis-ciphers-default", 1)]
