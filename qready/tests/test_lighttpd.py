"""lighttpd: the scanner against real servers and lighttpd's own parser (tests/fixtures/lighttpd, SOURCE.md there)."""

import json
from pathlib import Path

import pytest

from qready.scanners import config, lighttpd as L

FIX = Path(__file__).parent / "fixtures" / "lighttpd"
CASES = {c["name"]: c for c in json.loads((FIX / "handshakes.json").read_text())["cases"]}
PARSE = json.loads((FIX / "parse.json").read_text())
REFUSE = L.FIX_REFUSE.split("{")[0]
PQ = "X25519MLKEM768"
HEAD = 'server.modules = ("mod_openssl")\n'
SSL = 'ssl.engine = "enable"\nssl.pemfile = "/etc/lighttpd/tls/a.pem"\n'


def cmd(s):
    return f"ssl.openssl.ssl-conf-cmd = ({s})\n"


def _write(tmp, case):
    sub = lambda t: t.replace("@PEM@", "/etc/lighttpd-lab/a.pem").replace("@LAB@", str(tmp))
    for rel, text in {"lighttpd.conf": case["conf"], **case.get("files", {})}.items():
        (tmp / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp / rel).write_bytes(sub(text).encode())


def observed(hs: dict) -> str:
    if not any(hs.values()):
        return "none"
    if not any(v and v[0] == PQ for v in hs.values()):
        return "classical"
    if hs["classical"]:
        return "fallback"
    return "pq-tls12" if any(v and v[1] == "TLSv1.2" for v in hs.values()) else "pq-only"


def verdict(res: tuple) -> str:
    fix = res[3]
    for name, text in (("refuse", L.FIX_REFUSE), ("refuse", L.FIX_CIPHERS_UNKNOWN), ("none", L.FIX_EMPTY),
                       ("none", L.FIX_NO_VERSION), ("default", L.FIX_DEFAULT), ("default", L.FIX_EC_CURVE),
                       ("fallback", L.FIX_LIB_DEFAULT), ("fallback", L.FIX_FALLBACK), ("pq-only", L.FIX_OK),
                       ("pq-tls12", L.FIX_TLS12)):
        if fix.startswith(text.split("{")[0]):
            return name
    return "classical" if res[0] == "broken" else f"? {res}"


NOT_FOLLOWED = {"include-missing", "include-dot", "include-shell", "include-shell-cat",
                "include-glob-none"}  # the last: a folder the copy does not have
NOT_BUILT = {"socket-match", "gnutls"}  # the lab builds have neither PCRE nor GnuTLS


@pytest.mark.parametrize("name", sorted(set(CASES) - NOT_BUILT))
def test_verdict_matches_the_real_servers(tmp_path, name):
    case = CASES[name]
    _write(tmp_path, case)
    r, found, refused = L._evaluate(tmp_path / "lighttpd.conf", tmp_path)
    if name in NOT_FOLLOWED:
        assert not r.complete
        assert {f.confidence for f in config.scan(tmp_path) if f.rule_id == "qr.cfg.lighttpd-kex"} == {"low"}
        return
    assert r.complete
    says = {"refuse"} if refused else {verdict(L.judge(x, None)) for x in found}
    seen = set()
    for build, res in case["results"].items():
        _, release, _, lib = build.split()
        patch = int(release.split(".")[2])
        if lib == "3.0.13" and "refuse" not in says:
            continue  # test_openssl_30
        if patch < 69 and (r.dropped or r.newer):
            assert "start_error" in res, build
            continue
        got = {"refuse"} if "start_error" in res else {observed(h) for h in res.values()}
        want = set(says)
        if "default" in want:
            want = want - {"default"} | {"classical" if 77 <= patch <= 82 or "ssl.ec-curve" in case["conf"] and patch < 68
                                         else "fallback"}
            if name == "ec-curve-bad" and patch < 68:
                want = {"refuse"}
        if "none" in got and "none" not in want and (len(got) > 1 or not want):
            got.discard("none")  # a plain port
        if name in ("proto-max12-only", "proto-proto-old") and patch >= 77:
            assert got == {"none"}  # the oldest version is TLS 1.3 by default there, so nothing is left
            continue
        seen |= got
        if "pq-tls12" in want and "pq-only" in got:
            got = got - {"pq-only"} | {"pq-tls12"}  # an ECDSA certificate, or a later release: nothing for TLS 1.2
        assert got == want, (build, res)
    if "pq-tls12" in says and case.get("cert") == "rsa":
        assert "pq-tls12" in seen


def test_openssl_30(tmp_path):
    """OpenSSL 3.0 refuses every list that names an ML-KEM group or DEFAULT, or is left empty."""
    checked = 0
    for name, case in CASES.items():
        for build in ("lighttpd 1.4.76 openssl 3.0.13", "lighttpd 1.4.85 openssl 3.0.13"):
            res = case["results"][build]
            if name.startswith("groups-") and name != "groups-classical":
                assert "start_error" in res, name
                checked += 1
            elif "start_error" not in res:
                assert not any(v and v[0] == PQ for h in res.values() for v in h.values()), name
    assert checked >= 20


@pytest.mark.parametrize("i", range(0, len(PARSE["cases"]), 10))
def test_the_grammar_matches_lighttpd(tmp_path, i):
    for rel, text in PARSE["files"].items():
        (tmp_path / rel).write_text(text)

    def show(v):
        if v[0] != "a":
            return f"{v}"
        keyed = v[1] and v[1][0]["key"]  # lighttpd -p prints the keys only when the first element has one
        return f"{('a', [(e['key'] if keyed else None, show(e['val'])) for e in v[1]])}"

    main = tmp_path / "lighttpd.conf"
    for case in PARSE["cases"][i:i + 10]:
        main.write_bytes(case["conf"].encode())
        r = L.Reader(main, tmp_path)
        try:
            r.read(main)
            got = sorted(str(sorted((k, show(v["val"])) for k, v in s.values.items() if k not in ("var.cwd", "var.pid")))
                         for s in r.scopes)
            got = [x for x in got if x != "[]"]
        except L.Refused:
            got = None
        assert got == case["1.4.85"], case["conf"]
        # up to 1.4.68 an unexpected token, and if or elif, stop the server
        assert (got is None or bool(r.dropped or r.newer)) == (case["1.4.67"] == "refused"), case["conf"]


def _scan(tmp, files):
    for rel, text in files.items():
        (tmp / rel).parent.mkdir(parents=True, exist_ok=True)
        (tmp / rel).write_text(text)
    return [(f.path, f.line, f.rule_id[7:], f.quantum_status, f.algorithm, f.confidence) for f in config.scan(tmp)]


KEX = "lighttpd-kex"


def test_findings(tmp_path):
    socket = '$SERVER["socket"] == "192.0.2.1:443" {\n'
    got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + cmd('"MinProtocol" => "TLSv1.3", "Groups" => "X25519MLKEM768"')
                           + socket + SSL + cmd('"MinProtocol" => "TLSv1", "CipherString" => "ECDHE:!aNULL", '
                                                '"Groups" => "X25519"') + "}\n"})
    assert got == [("lighttpd.conf", 4, KEX, "resistant", PQ, "high"), ("lighttpd.conf", 8, KEX, "broken", "X25519", "high"),
                   ("lighttpd.conf", 8, "legacy-tls", "broken", "TLS < 1.2", "medium")]
    (k,) = [f for f in config.scan(tmp_path) if f.line == 4]
    assert k.snippet.startswith("ssl.openssl") and k.primitive == "key-agree" and k.fix_hint.startswith("lighttpd server: No action")


@pytest.mark.parametrize("level,conf", [(' , "CipherString" => "ECDHE:@SECLEVEL=0"', "high"), ("", "medium")])
def test_legacy_versions(tmp_path, level, conf):
    for v in ("None", "SSLv3", "TLSv1", "TLSv1.1"):
        got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + cmd(f'"MinProtocol" => "{v}"{level}')})
        assert ("lighttpd.conf", 4, "legacy-tls", "broken", "TLS < 1.2", conf) in got, v
        fix = next(f.fix_hint for f in config.scan(tmp_path) if "legacy" in f.rule_id)
        assert ("security level" in fix) == (conf == "medium")
    assert not [g for g in _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + cmd('"MinProtocol" => "TLSv1.2"')})
                if g[2] == "legacy-tls"]


def test_cipher_lists(tmp_path):
    rsa = lambda c: ("lighttpd.conf", 4, "tls-cipher-rsa-kex", "broken", "RSA key exchange", c)
    # TLS 1.2 surely on, unknown, and off
    for extra, want in (('"MinProtocol" => "TLSv1.2", ', rsa("high")), ("", rsa("medium")), ('"MinProtocol" => "TLSv1.3", ', None)):
        got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + cmd(extra + '"CipherString" => "AES256-SHA256"')})
        assert [g for g in got if g[2] != KEX] == ([want] if want else []), extra
    hint = L.NOTE_MAYBE12
    _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + 'ssl.cipher-list = "AES256-SHA256"\n'})
    assert [f.fix_hint.startswith(hint) for f in config.scan(tmp_path) if f.rule_id.endswith("rsa-kex")] == [True]
    # anonymous and export suites are always removed from a CipherString, never from ssl.cipher-list
    got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + cmd('"MinProtocol" => "TLSv1.2", "CipherString" => "HIGH"')})
    assert "tls-cipher-anon" not in {g[2] for g in got}
    got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + 'ssl.cipher-list = "HIGH"\n'})
    assert "tls-cipher-anon" in {g[2] for g in got}


def test_tls12_wording(tmp_path):
    def fix(body):
        _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + body})
        return next(f.fix_hint for f in config.scan(tmp_path) if f.rule_id.endswith(KEX))
    only = '"Groups" => "X25519MLKEM768"'
    assert "Up to lighttpd 1.4.74, a TLS 1.2 client" in fix(cmd(only)) and "RSA key transport up to 1.4.67" in fix(cmd(only))
    both = fix(cmd(only + ', "MinProtocol" => "TLSv1.2", "CipherString" => "HIGH"'))
    assert "TLS 1.2 is allowed here, so a TLS 1.2 client" in both and L.HOW_DHE in both and L.HOW_KRSA in both
    unset = fix(cmd(only + ', "CipherString" => "AES256-SHA256"'))
    assert "Up to lighttpd 1.4.76, where" in unset and L.HOW_DHE not in unset and L.HOW_KRSA in unset


def test_files(tmp_path):
    good = cmd('"Groups" => "X25519MLKEM768:X25519"')
    part = '$SERVER["socket"] == ":443" {\n' + SSL + good + "}\n"
    main = HEAD + 'include "/etc/lighttpd/conf.d/*.conf"\n'
    # a copy of /etc/lighttpd: an absolute include is matched by its ending; a file it does not read is not rated
    got = _scan(tmp_path / "a", {"lighttpd/lighttpd.conf": main, "lighttpd/conf.d/tls.conf": part, "lighttpd/old.conf": part})
    assert got == [("lighttpd/conf.d/tls.conf", 4, KEX, "resistant", PQ, "medium")]
    got = _scan(tmp_path / "b", {"any/lighttpd.conf": HEAD + 'include "/etc/lighttpd/tls.conf"\n', "any/tls.conf": part})
    assert got == [("any/tls.conf", 4, KEX, "resistant", PQ, "medium")]
    # Debian's layout: a command names the files, so the part is read alone
    got = _scan(tmp_path / "c", {"lighttpd.conf": 'include_shell "/usr/share/lighttpd/include-conf-enabled.pl"\n',
                                 "conf-available/10-ssl.conf": part})
    assert got == [("conf-available/10-ssl.conf", 4, KEX, "resistant", PQ, "medium")]
    got = _scan(tmp_path / "d", {"10-ssl.conf": '$SERVER["socket"] == addr {\n' + SSL + "}\n"})  # addr: set elsewhere
    assert got == [("10-ssl.conf", 2, KEX, "unknown", "lighttpd default TLS groups", "low")]
    (f,) = config.scan(tmp_path / "d")
    assert f.fix_hint.endswith(L.NOTE_NO_ROOT)
    # an include that leads out of the scan is not followed
    (tmp_path / "secret.conf").write_text(good)
    got = _scan(tmp_path / "e", {"lighttpd.conf": HEAD + SSL + 'include "../secret.conf"\n'})
    assert got == [("lighttpd.conf", 2, KEX, "unknown", "lighttpd default TLS groups", "low")]
    # nor is a file that includes itself read for ever
    assert _scan(tmp_path / "f", {"lighttpd.conf": 'include "lighttpd.conf"\n' + SSL})


def test_odd_lines_are_named(tmp_path):
    good = cmd('"MinProtocol" => "TLSv1.3", "Groups" => "X25519MLKEM768"')
    _scan(tmp_path, {"lighttpd.conf": HEAD + "}\n" + SSL + good})
    (f,) = config.scan(tmp_path)
    assert f.confidence == "medium" and "Line 2 of lighttpd.conf has a word or sign" in f.fix_hint
    _scan(tmp_path, {"lighttpd.conf": HEAD + 'if $SERVER["socket"] == ":443" {\n' + SSL + good + "}\n"})
    (f,) = config.scan(tmp_path)
    assert f.confidence == "medium" and "Line 2 of lighttpd.conf uses if, elif" in f.fix_hint


def test_other_tls_modules(tmp_path):
    for mods, want in (('"mod_gnutls"', "mod_gnutls"), ('"mod_access", "mod_mbedtls"', "mod_mbedtls"),
                       ('"mod_openssl", "mod_gnutls"', None), ('"mod_access"', None)):
        _scan(tmp_path, {"lighttpd.conf": f"server.modules = ({mods})\n" + SSL + cmd('"Groups" => "X25519"')})
        (f,) = config.scan(tmp_path)
        assert (f"TLS is served by {want}" in f.fix_hint) == bool(want) and (f.quantum_status == "broken") == (not want)


def test_a_variable_the_scan_cannot_read(tmp_path):
    got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + cmd('"Groups" => env.GROUPS')})
    assert got == [("lighttpd.conf", 4, KEX, "unknown", "TLS groups", "low")]


def test_kind():
    assert L.kind(Path("lighttpd.conf"), "") == "main" == L.kind(Path("lighttpd-internal.conf"), "")
    assert L.kind(Path("10-ssl.conf"), '  ssl.engine = "enable"') == "part"
    assert L.kind(Path("10-ssl.conf"), "ssl.keystore.path = a") is None  # Java and Elasticsearch settings
    assert L.kind(Path("x.conf"), "# ssl.engine = 1") is None and L.kind(Path("lighttpd.txt"), "ssl.engine = 1") is None
    assert not config.scan(Path(__file__).parent / "fixtures" / "lighttpd")


def test_example():
    ex = Path(__file__).resolve().parents[1] / "examples" / "tls"
    got = {d: [(f.line, f.quantum_status, f.algorithm, f.confidence) for f in config.scan(ex / d / "lighttpd")]
           for d in ("edge", "edge-fixed", "edge-rollback")}
    assert got == {"edge": [(13, "broken", "X25519", "high")], "edge-fixed": [(13, "resistant", PQ, "medium")],
                   "edge-rollback": [(13, "resistant", PQ, "medium")]}


@pytest.mark.parametrize("name,line,status,alg,conf", [
    ("default", 5, "unknown", "lighttpd default TLS groups", "medium"),
    ("ec-curve", 7, "unknown", "lighttpd default TLS groups", "medium"),
    ("groups-classical", 7, "broken", "X25519", "high"),
    ("groups-fallback", 7, "resistant", PQ, "medium"),
    ("groups-hybrid", 7, "resistant", PQ, "medium"),
    ("hybrid-min13", 7, "resistant", PQ, "high"),
    ("rsa-hybrid-min12", 7, "resistant", PQ, "medium"),
    ("rsa-cipherstring-high", 7, "resistant", PQ, "medium"),
    ("rsa-cipherstring-ecdhe", 7, "resistant", PQ, "high"),
    ("rsa-cipherstring-bad", 7, "unknown", "TLS groups", "medium"),
    ("groups-default-kw", 7, "unknown", "OpenSSL DEFAULT TLS groups", "medium"),
    ("groups-default-minus", 7, "broken", "OpenSSL DEFAULT TLS groups", "medium"),
    ("groups-empty", 7, "unknown", "TLS groups", "high"),
    ("groups-unknown", 7, "unknown", "TLS groups", "high"),
    ("proto-max12", 7, "broken", "TLS groups", "high"),
    ("no-version", 7, "unknown", "TLS groups", "high"),
    ("assign-twice", 8, "unknown", "TLS groups", "high"),
    ("no-pem", 5, "unknown", "TLS groups", "high"),
    ("ecdhparameters-automatic", 5, "unknown", "lighttpd default TLS groups", "medium"),
])
def test_status_line_and_confidence(tmp_path, name, line, status, alg, conf):
    _write(tmp_path, CASES[name])
    assert [(f.line, f.quantum_status, f.algorithm, f.confidence) for f in config.scan(tmp_path)
            if f.rule_id == "qr.cfg.lighttpd-kex"] == [(line, status, alg, conf)]


def test_nothing_more_is_said_about_a_server_that_does_not_start(tmp_path):
    for extra in ('"Groups" => "nope"', '"Groups" => ""', '"MaxProtocol" => "SSLv3"'):
        got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + cmd(
            f'"MinProtocol" => "TLSv1", "CipherString" => "AES256-SHA256", {extra}')})
        assert [g[2] for g in got] == [KEX], extra


def test_protocol_lists(tmp_path):
    def run(*cmds):
        vals = {k: {"key": k, "val": ("s", v)} for k, v in cmds}
        return L._versions({k.lower(): e for k, e in vals.items()})[:2]
    assert run() == (True, None) and run(("MinProtocol", "TLSv1.2")) == (True, True)
    assert run(("MinProtocol", "TLSv1.3")) == (True, False)
    assert run(("Protocol", "-ALL, TLSv1.3")) == (True, False)
    assert run(("Protocol", "-TLSv1.2")) == (True, None) and run(("Protocol", "-TLSv1.2,-TLSv1.1,-TLSv1")) == (True, False)
    assert run(("MinProtocol", "None"), ("MaxProtocol", "TLSv1.1")) == (False, True)
    assert run(("MinProtocol", "None"), ("MaxProtocol", "SSLv3")) == (False, False)
    assert run(("MinProtocol", "TLSv1.3"), ("MaxProtocol", "TLSv1.3")) == (True, False)


def test_merging_unknown_and_repeated_settings(tmp_path):
    body = cmd('"MinProtocol" => "TLSv1.3", "Groups" => "X25519MLKEM768"')
    # the same key with the same value may be repeated; the value the scan cannot read leaves the result open
    more = 'ssl.openssl.ssl-conf-cmd += ("groups" => "X25519MLKEM768")\n'
    assert _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + body + more}) == [("lighttpd.conf", 4, KEX, "resistant", PQ, "high")]
    got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + body + "ssl.openssl.ssl-conf-cmd += env.MORE\n"})
    assert got == [("lighttpd.conf", 5, KEX, "unknown", "TLS groups", "low")]
    got = _scan(tmp_path, {"lighttpd.conf": HEAD + 'ssl.engine = env.ON\nssl.pemfile = "a"\n'})
    assert got == [("lighttpd.conf", 2, KEX, "unknown", "lighttpd default TLS groups", "medium")]
    got = _scan(tmp_path, {"lighttpd.conf": HEAD + SSL + "include env.FILE\n"})
    assert got == [("lighttpd.conf", 2, KEX, "unknown", "lighttpd default TLS groups", "low")]
    got = _scan(tmp_path, {"lighttpd.conf": 'a = "x" + ("y")\n' + SSL})
    assert got == [("lighttpd.conf", 1, KEX, "unknown", "TLS groups", "high")]


def test_one_error_in_a_part_read_alone_has_low_confidence(tmp_path):
    got = _scan(tmp_path, {"10-ssl.conf": SSL + SSL})
    assert got == [("10-ssl.conf", 3, KEX, "unknown", "TLS groups", "low")]


def test_includes_by_name_order_and_folder(tmp_path):
    one = lambda g: f'ssl.openssl.ssl-conf-cmd := ("Groups" => "{g}")\n'
    d = {"srv/lighttpd.conf": HEAD + SSL + 'include "/etc/httpd/srv/x.conf"\ninclude "c/*.conf"\n', "srv/x.conf": "",
         "srv/c/B.conf": one("X25519"), "srv/c/a.conf": one("X25519MLKEM768:X25519")}
    assert _scan(tmp_path, d) == [("srv/c/a.conf", 1, KEX, "resistant", PQ, "medium")]  # a after B, as in the C locale
    (tmp_path / "srv" / "c" / "dir.conf").mkdir()
    assert {g[-1] for g in _scan(tmp_path, d)} == {"low"}  # lighttpd cannot read a folder as a file
