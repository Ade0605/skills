"""PostgreSQL: the server's TLS key exchange from postgresql.conf, its includes and postgresql.auto.conf.

Pinned to real TLS handshakes against PostgreSQL 17.12, 18.7 and 19.0 built with OpenSSL 3.5.10, and to what
postgres -C printed for a tricky configuration (tests/fixtures/postgres/SOURCE.md)."""

import json
from pathlib import Path

from qready.scanners import config, postgres

FIX = Path(__file__).parent / "fixtures" / "postgres"
HANDSHAKES = json.loads((FIX / "handshakes.json").read_text())
VERSIONS = ("17.12", "18.7", "19.0")


def _write(root: Path, files: dict[str, str]) -> Path:
    for name, body in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(body)
    return root


def _scan(root: Path, files: dict[str, str], rule: str | None = "qr.cfg.postgres-kex"):
    return [f for f in config.scan(_write(root, files)) if rule is None or f.rule_id == rule]


def _short(fs) -> str:
    kex = [f for f in fs if f.rule_id == "qr.cfg.postgres-kex"]
    rest = sorted({f.rule_id.split(".")[-1] for f in fs if f.rule_id != "qr.cfg.postgres-kex"})
    rest = [r.replace("tls-cipher-", "c:").replace("postgres-ciphers-default", "cdef") for r in rest]
    return (f"{kex[0].quantum_status}/{kex[0].confidence}" if kex else "-") + ("+" + ",".join(rest) if rest else "")


def test_findings_agree_with_real_handshakes(tmp_path):
    """70 cases on three versions, each with four OpenSSL 3.5.10 clients (STARTTLS with default groups, with
    X25519:P-256 only and with TLS 1.2 only, and direct TLS), and with TLS 1.2 clients that ask for RSA key
    transport, 3DES or DHE where the case says. No server rated quantum-vulnerable gave ML-KEM; none rated
    resistant with high confidence let a classical-only or TLS 1.2 client in; every one rated as not starting
    did not start, and every one rated as failing TLS had no handshake. The one exception is a missing include:
    PostgreSQL does not start, while the scanner, which may be reading a copy without that file, lowers its
    confidence."""
    assert len(HANDSHAKES["cases"]) == 70
    expected = {
        "default": "broken/high+cdef",
        "default-rsa": "broken/high+cdef",
        "ecdh-p256": "broken/high+cdef",
        "ecdh-p384": "broken/high+cdef",
        "ecdh-x25519": "unknown/high | broken/high+cdef | broken/high+cdef",
        "ecdh-hybrid": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ecdh-hybrid-list": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-hybrid": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-fallback": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-unquoted": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-no-equals": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-upper-name": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-comment": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-unknown": "unknown/high",
        "groups-qmark": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-qmark-unquoted": "unknown/high",
        "groups-default-kw": "unknown/high | unknown/medium+cdef | unknown/medium+cdef",
        "groups-default-minus": "unknown/high | broken/medium+cdef | broken/medium+cdef",
        "groups-empty": "unknown/high",
        "groups-space": "unknown/high",
        "groups-tuples": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "groups-mlkem-pure": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "rsa-hybrid-only": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "rsa-hybrid-only-min13": "unknown/high | resistant/high | resistant/high",
        "rsa-hybrid-only-nodhe": "unknown/high | resistant/high | resistant/high",
        "rsa-hybrid-only-dhe-only": "unknown/high | resistant/medium | resistant/medium",
        "rsa-hybrid-only-krsa-only": "unknown/high | resistant/medium+c:rsa-kex | resistant/medium+c:rsa-kex",
        "max12": "unknown/high | broken/high+cdef | broken/high+cdef",
        "min13-classical": "unknown/high | broken/high | broken/high",
        "min-invalid": "unknown/high",
        "min-lower": "unknown/high | resistant/high | resistant/high",
        "min-gt-max": "unknown/high",
        "max-empty": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ssl-off": "unknown/high | - | -",
        "ssl-off-then-on": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "include": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "include-dir": "unknown/high | broken/high+cdef | broken/high+cdef",
        "include-if-exists-missing": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "include-missing": "unknown/high | resistant/low+cdef | resistant/low+cdef",
        "auto-conf": "unknown/high | broken/high+cdef | broken/high+cdef",
        "auto-conf-before": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "alias-later": "unknown/high | broken/high+cdef | broken/high+cdef",
        "alias-earlier": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "later-wins": "unknown/high | broken/high+cdef | broken/high+cdef",
        "escaped-quote": "unknown/high",
        "backslash": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "unknown-param": "unknown/high",
        "bad-syntax-line": "unknown/high",
        "default-rsa-ciphers": "broken/high+cdef",
        "rsa-hybrid-ciphers-ecdhe-only": "unknown/high | resistant/high | resistant/high",
        "rsa-hybrid-ciphers-no-kdhe": "unknown/high | resistant/high | resistant/high",
        "rsa-hybrid-ciphers-no-krsa": "unknown/high | resistant/medium | resistant/medium",
        "rsa-hybrid-krsa-only-dhe-client": "unknown/high | resistant/medium+c:rsa-kex | resistant/medium+c:rsa-kex",
        "rsa-hybrid-rsa-alias": "unknown/high | resistant/medium+c:rsa-kex | resistant/medium+c:rsa-kex",
        "groups-recommended": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",  # the fixes' list
        "groups-recommended-min13": "unknown/high | resistant/medium | resistant/medium",
        "groups-qmark-only": "unknown/high",
        "groups-remove-all": "unknown/high",
        "groups-blank": "unknown/high",
        "ssl-bool-true": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ssl-bool-yes": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ssl-bool-1": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ssl-bool-t": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ssl-bool-On": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ssl-bool-of": "unknown/high | - | -",
        "ssl-bool-o": "unknown/high",
        "ssl-bool-y": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ssl-bool-TRUE": "unknown/high | resistant/medium+cdef | resistant/medium+cdef",
        "ssl-bool-0": "unknown/high | - | -",
        "ssl-bool-n": "unknown/high | - | -",
    }
    assert set(expected) == {c["name"] for c in HANDSHAKES["cases"]}
    for i, c in enumerate(HANDSHAKES["cases"]):
        row = []
        for ver in VERSIONS:
            d = tmp_path / f"{i}-{ver}" / "data"
            found = config.scan(_write(d, {"PG_VERSION": ver.split(".")[0] + "\n",
                                          "postgresql.conf": HANDSHAKES["base"].replace("{cert}", c.get("cert", "ec"))
                                          + c["conf"], **c.get("files", {})}).parent)
            row.append(_short(found))
            kex = [f for f in found if f.rule_id == "qr.cfg.postgres-kex"]
            r = c[ver]
            if "start_error" in r:
                if c["name"] == "include-missing" and ver != "17.12":
                    assert kex[0].confidence == "low" and kex[0].fix_hint.endswith(postgres.NOTE_INCLUDE)
                else:
                    assert kex and (kex[0].quantum_status, kex[0].confidence) == ("unknown", "high"), (c["name"], ver)
                    assert "does not start" in kex[0].fix_hint, (c["name"], ver)
                continue
            hs = r["handshakes"]
            got = [v[0] for v in hs.values() if v]
            if not kex:
                assert not got, (c["name"], ver)  # TLS off
                continue
            status, conf = kex[0].quantum_status, kex[0].confidence
            if status == "broken":
                assert got and not any("MLKEM" in g for g in got), (c["name"], ver)
            if status == "resistant":
                assert not got or any("MLKEM" in g for g in got), (c["name"], ver)
            if status == "resistant" and conf == "high":
                assert not any(v for k, v in hs.items() if k.endswith(("classical", "tls12")) or k.startswith("tls12/"))
            if status == "unknown" and conf == "high":
                assert not got, (c["name"], ver)
            if "cdef" in row[-1] and "tls12/kRSA" in hs:
                assert hs["tls12/kRSA"], (c["name"], ver)  # the default cipher list let RSA key transport in
        assert (" | ".join(row) if len(set(row)) > 1 else row[0]) == expected[c["name"]], c["name"]


def test_read_matches_postgres():
    """postgres -C (19.0) for a configuration full of edge cases: the same values, with and without
    postgresql.auto.conf, and the same verdict on one-line files."""
    ref = json.loads((FIX / "parse" / "postgres-C.json").read_text())
    root = FIX / "parse"
    settings, complete, error = postgres.load(root / "postgresql.conf", root)
    assert complete and not error  # a missing include_if_exists is no error
    eff = postgres.effective(settings)
    assert eff["groups"]["value"] == ref["without_auto"]["ssl_groups"] and eff["groups"]["key"] == "ssl_ecdh_curve"
    assert eff["ssl_ciphers"]["value"] == ref["without_auto"]["ssl_ciphers"]
    auto, _, _ = postgres.load(root / "postgresql.auto.conf", root, _main=root / "postgresql.conf")
    eff = postgres.effective(settings + auto)
    w = ref["with_auto"]
    assert (eff["groups"]["value"], eff["ssl_ciphers"]["value"]) == (w["ssl_groups"], w["ssl_ciphers"])
    assert eff["ssl_min_protocol_version"]["value"] == w["ssl_min_protocol_version"]  # the later line in the main file
    assert eff["ssl_max_protocol_version"]["value"] == w["ssl_max_protocol_version"]
    assert postgres.parse_bool(eff["ssl"]["value"]) is True and w["ssl"] == "on"
    values = {s["key"]: s["value"] for s in settings}
    assert (values["max_connections"], values["listen_addresses"]) == (w["max_connections"], w["listen_addresses"])
    for line, want in ref["lines"].items():
        st = postgres.statements(line)
        if want is None:
            assert st == [("error", 1)], line
        elif line.startswith("random_page_cost"):
            assert float(st[0][3]) == float(want)
        else:
            assert st[0][3] == want, line


def test_statements():
    st = postgres.statements
    assert st("") == [] and st("  # x") == [] and st("\t\r") == []
    assert st("a b") == [("set", 1, "a", "b")] and st("A=b") == [("set", 1, "a", "b")]
    assert st("a = 'x''y'") == [("set", 1, "a", "x'y")]
    assert st(r"a = '\n\t\b\f\r\z\101\0101'") == [("set", 1, "a", "\n\t\b\f\rzA\x081")]  # octal: three digits
    assert st(r"a = '\777'") == [("set", 1, "a", "\xff")]  # (char) 0777: one byte
    assert st("a = 'x#y' # z") == [("set", 1, "a", "x#y")]
    assert st("a.b = c") == [("set", 1, "a.b", "c")]  # a custom setting
    assert st("a = b.c") == [("error", 1)]  # a qualified name is no value
    assert st("a = 0x1F") == [("set", 1, "a", "0x1F")] and st("a = -5kB") == [("set", 1, "a", "-5kB")]
    assert st("a = .5") == [("set", 1, "a", ".5")] and st("a = +1.e-3") == [("set", 1, "a", "+1.e-3")]
    assert st("a =") == [("error", 1)] and st("a = = b") == [("error", 1)] and st("1 = b") == [("error", 1)]
    assert st("a = ?x") == [("error", 1)] and st("a = *x") == [("error", 1)]
    assert st("a = x:y/z-1.2_3") == [("set", 1, "a", "x:y/z-1.2_3")]
    assert st("a = b\nc = 'd'\n") == [("set", 1, "a", "b"), ("set", 2, "c", "d")]


def test_parse_bool():
    b = postgres.parse_bool
    for v in ("on", "ON", "t", "tr", "true", "y", "yes", "1"):
        assert b(v) is True, v
    for v in ("off", "of", "f", "false", "n", "no", "0", "OFF"):
        assert b(v) is False, v
    for v in ("o", "", "2", "truee", "yess", "onn", "enable"):
        assert b(v) is None, v


def _one(tmp_path, body, version="19", extra=None, name="postgresql.conf"):
    files = {name: body, **(extra or {})}
    if version:
        files["PG_VERSION"] = version + "\n"
    found = _scan(tmp_path, files)
    assert len(found) == 1, [(f.algorithm, f.fix_hint) for f in found]
    return found[0]


def test_judge(tmp_path):
    f = _one(tmp_path / "a", "ssl = on\n")
    assert (f.quantum_status, f.algorithm, f.confidence, f.line) == ("broken", "X25519", "high", 1)
    assert f.fix_hint == "PostgreSQL server: " + postgres.FIX_DEFAULT
    f = _one(tmp_path / "b", "ssl = on\n", version="16")
    assert (f.algorithm, f.fix_hint) == ("prime256v1", "PostgreSQL server: " + postgres.FIX_OLD)
    f = _one(tmp_path / "c", "ssl = on\n", version=None)
    assert (f.quantum_status, f.algorithm, f.confidence) == ("broken", "prime256v1", "high")  # in both defaults
    f = _one(tmp_path / "d", "ssl = on\nssl_ecdh_curve = 'secp256k1'\n", version="15")
    assert (f.algorithm, f.confidence, f.line) == ("secp256k1", "medium", 2)  # not one checked in the lab
    f = _one(tmp_path / "e", "ssl = on\nssl_ecdh_curve = 'X25519MLKEM768:X25519'\n", version=None)
    assert (f.quantum_status, f.confidence) == ("resistant", "medium") and f.fix_hint.endswith(postgres.NOTE_VERSION)
    f = _one(tmp_path / "f", "ssl = on\nssl_ecdh_curve = 'X25519MLKEM768'\nssl_min_protocol_version = TLSv1.3\n",
             version=None)
    assert (f.quantum_status, f.confidence) == ("resistant", "medium")  # 17 would not start
    f = _one(tmp_path / "g", "ssl = on\nssl_ecdh_curve = 'X448'\n", version=None)
    assert (f.quantum_status, f.confidence) == ("broken", "medium")
    f = _one(tmp_path / "h", "ssl = on\nssl_ecdh_curve = 'secp384r1'\n", version=None)
    assert (f.quantum_status, f.confidence) == ("broken", "high") and postgres.NOTE_VERSION not in f.fix_hint
    f = _one(tmp_path / "i", "ssl = on\nssl_groups = 'X25519MLKEM768'\nssl_max_protocol_version = 'TLSv1.2'\n")
    assert (f.quantum_status, f.line) == ("broken", 3)
    f = _one(tmp_path / "j", "ssl = on\nssl_groups = 'X25519MLKEM768'\nssl_ciphers = 'HIGH:!aNULL:!kRSA:!EDH'\n")
    assert f.confidence == "high"  # !EDH is another name for !kDHE
    f = _one(tmp_path / "k", "ssl = on\nssl_groups = 'X25519MLKEM768'\nssl_ciphers = 'RSA+AESGCM'\n")
    assert f.fix_hint.startswith("PostgreSQL server: Only post-quantum groups are set") and postgres.HOW_KRSA in f.fix_hint
    assert postgres.HOW_DHE not in f.fix_hint and "(the default, TLSv1.2)" in f.fix_hint
    f = _one(tmp_path / "l", "ssl = on\nssl_groups = 'X25519MLKEM768'\nssl_min_protocol_version = TLSv1.1\n"
                              "ssl_ciphers = 'ECDHE+AESGCM'\n")
    assert f.confidence == "high"
    f = _one(tmp_path / "m", "ssl = on\nssl_groups = 'X25519MLKEM768'\nssl_min_protocol_version = TLSv1.1\n")
    assert "(ssl_min_protocol_version = 'TLSv1.1')" in f.fix_hint and postgres.HOW_DHE in f.fix_hint
    f = _one(tmp_path / "n", "ssl = maybe\n")
    assert (f.quantum_status, f.confidence, f.line) == ("unknown", "high", 1) and "is not a boolean" in f.fix_hint
    f = _one(tmp_path / "o", "ssl = on\nssl_max_protocol_version = 'TLSv9'\n")
    assert (f.quantum_status, f.line) == ("unknown", 2)
    assert _scan(tmp_path / "p", {"postgresql.conf": "ssl = off\nssl_groups = 'X25519'\n", "PG_VERSION": "19\n"},
                 None) == []
    assert _scan(tmp_path / "q", {"postgresql.conf": "listen_addresses = '*'\n"}, None) == []  # ssl is off by default


def test_setting_names(tmp_path):
    f = _one(tmp_path / "a", "ssl = on\nssl_sni = on\n", version="18")
    assert (f.quantum_status, f.line) == ("unknown", 2) and "PostgreSQL 18 does not know the setting ssl_sni (it came in 19)" in f.fix_hint
    f = _one(tmp_path / "b", "ssl = off\nssl_groups = 'X25519MLKEM768'\n", version="17")
    assert "PostgreSQL 17 does not know the setting ssl_groups (it came in 18)" in f.fix_hint
    f = _one(tmp_path / "c", "ssl = on\nssl_tls13_cipher = 'x'\n", version=None)
    assert "no PostgreSQL version from 14 to 19 knows the setting ssl_tls13_cipher." in f.fix_hint
    assert _one(tmp_path / "d", "ssl = on\nssl_sni = on\n", version=None).quantum_status == "broken"  # 19 knows it
    assert _one(tmp_path / "e", "ssl = on\nssl_nonsense = 1\n", version="13").quantum_status == "broken"  # not checked
    assert _one(tmp_path / "f", "ssl = on\nssl.custom = 1\n").quantum_status == "broken"  # a custom setting


def test_version(tmp_path):
    v = lambda files, p: postgres._version(_write(tmp_path / p, files) / next(iter(files)), tmp_path / p, [])
    assert v({"postgresql.conf": "", "PG_VERSION": "16\n"}, "a") == 16
    assert v({"etc/postgresql/17/main/postgresql.conf": ""}, "b") == 17
    assert v({"var/lib/pgsql/18/data/postgresql.conf": ""}, "c") == 18
    assert v({"pgsql-19/postgresql.conf": ""}, "d") == 19
    assert v({"postgresql.conf": "", "PG_VERSION": "x"}, "e") is None
    assert postgres._version(tmp_path / "f.conf", tmp_path, [{"key": "ssl_groups"}]) == 18


def test_includes(tmp_path):
    main = "ssl = on\ninclude_dir 'conf.d'\ninclude_if_exists 'local.conf'\n"
    found = _scan(tmp_path / "a", {"postgresql.conf": main, "PG_VERSION": "19\n",
                                   "conf.d/10-tls.conf": "ssl_groups = 'X25519MLKEM768:X25519'\n",
                                   "conf.d/20-x.conf.bak": "ssl_groups = 'X25519'\n"}, None)
    assert [(f.path, f.line, f.quantum_status, f.rule_id) for f in found] == [
        ("conf.d/10-tls.conf", 1, "resistant", "qr.cfg.postgres-kex"),
        ("postgresql.conf", 1, "broken", "qr.cfg.postgres-ciphers-default")]
    # a conf.d file that postgresql.conf does not include is never read
    found = _scan(tmp_path / "b2", {"postgresql.conf": "ssl = on\n", "PG_VERSION": "19\n",
                                    "conf.d/10-tls.conf": "ssl_groups = 'X25519MLKEM768'\n"})
    assert [(f.path, f.algorithm) for f in found] == [("postgresql.conf", "X25519")]
    # an absolute include, matched inside a copy of /etc/postgresql/19/main
    found = _scan(tmp_path / "c", {"etc/postgresql/19/main/postgresql.conf": "ssl = on\n"
                                   "include '/etc/postgresql/19/main/tls.conf'\n",
                                   "etc/postgresql/19/main/tls.conf": "ssl_groups = 'X25519MLKEM768:X25519'\n"})
    assert [(f.path, f.quantum_status, f.confidence) for f in found] == [
        ("etc/postgresql/19/main/tls.conf", "resistant", "medium")]
    # a missing include (not _if_exists): low confidence
    f = _one(tmp_path / "d", "ssl = on\ninclude 'gone.conf'\n")
    assert (f.confidence, f.fix_hint.endswith(postgres.NOTE_INCLUDE)) == ("low", True)
    # postgresql.auto.conf beats postgresql.conf, and its finding stands in it
    found = _scan(tmp_path / "e", {"postgresql.conf": "ssl = on\nssl_groups = 'X25519MLKEM768'\n", "PG_VERSION": "19\n",
                                   "postgresql.auto.conf": "ssl_groups = 'X25519'\n"})
    assert [(f.path, f.quantum_status) for f in found] == [("postgresql.auto.conf", "broken")]
    # a file with PostgreSQL settings and no postgresql.conf nearby is read alone
    f = _one(tmp_path / "f", "ssl = on\nssl_cert_file = 'x'\n", version=None, name="db/tls.conf")
    assert (f.confidence, f.fix_hint.endswith(postgres.NOTE_NO_ROOT)) == ("low", True)
    f = _one(tmp_path / "g", "ssl = on\nssl_groups = 'X25519'\n", version=None, name="db/tls.conf")
    assert f.confidence == "high"  # decided by its own list
    # a syntax error anywhere refuses the file
    f = _one(tmp_path / "h", "ssl = on\nssl_groups = X25519.X448\n")
    assert (f.quantum_status, f.line) == ("unknown", 2) and "syntax error" in f.fix_hint
    # include cycles end
    found = _scan(tmp_path / "i", {"postgresql.conf": "include 'a.conf'\nssl = on\n", "a.conf": "include 'postgresql.conf'\n",
                                   "PG_VERSION": "19\n"})
    assert [(f.path, f.line) for f in found] == [("postgresql.conf", 2)]


def test_cipher_lists(tmp_path):
    rules = lambda fs: sorted({f.rule_id for f in fs})
    base = {"PG_VERSION": "19\n"}
    got = _scan(tmp_path / "a", {**base, "postgresql.conf": "ssl = on\nssl_ciphers = 'AES256-SHA'\n"}, None)
    assert "qr.cfg.tls-cipher-rsa-kex" in rules(got) and "qr.cfg.postgres-ciphers-default" not in rules(got)
    got = _scan(tmp_path / "b", {**base, "postgresql.conf": "ssl = on\nssl_ciphers = 'AES256-SHA'\n"
                                                            "ssl_min_protocol_version = TLSv1.3\n"}, None)
    assert rules(got) == ["qr.cfg.postgres-kex"]
    got = _scan(tmp_path / "c", {**base, "postgresql.conf": "ssl = on\nssl_ciphers = 'HIGH:!aNULL:!kRSA'\n"}, None)
    assert rules(got) == ["qr.cfg.postgres-kex"]
    got = _scan(tmp_path / "d", {**base, "postgresql.conf": "ssl = on\nssl_groups = ''\n"}, None)
    assert rules(got) == ["qr.cfg.postgres-kex"]  # nothing connects
    f = [x for x in _scan(tmp_path / "e", {**base, "postgresql.conf": "ssl = on\n"}, None)
         if x.rule_id == "qr.cfg.postgres-ciphers-default"][0]
    assert (f.algorithm, f.quantum_status, f.confidence, f.line) == ("RSA key exchange", "broken", "medium", 1)


def test_kind(tmp_path):
    d = _write(tmp_path, {"postgresql.conf": "", "conf.d/10.conf": "", "x/tls.conf": "ssl_groups = 'a'\n",
                          "nginx.conf": "ssl_ecdh_curve X25519;\nssl_ciphers HIGH;\n", "y/conf.d/a.conf": "",
                          "dovecot.conf": "ssl_curve_list = X25519\n"})
    assert postgres.kind(d / "postgresql.conf", "") == "main"
    assert postgres.kind(d / "postgresql.auto.conf", "") == "main"
    assert postgres.kind(d / "conf.d/10.conf", "") == "part"
    assert postgres.kind(d / "x/tls.conf", "ssl_groups = 'a'\n") == "part"
    assert postgres.kind(d / "nginx.conf", (d / "nginx.conf").read_text()) is None
    assert postgres.kind(d / "y/conf.d/a.conf", "") is None
    assert postgres.kind(d / "dovecot.conf", "ssl_curve_list = X25519\n") is None


def test_include_rules(tmp_path):
    v19 = {"PG_VERSION": "19\n"}
    kex = lambda fs: [(f.path, f.quantum_status, f.confidence) for f in fs]
    # the longest ending of an absolute path wins: /x/conf.d/tls.conf is conf.d/tls.conf here, not tls.conf
    assert kex(_scan(tmp_path / "a", {**v19, "postgresql.conf": "ssl = on\ninclude '/x/conf.d/tls.conf'\n",
                                      "conf.d/tls.conf": "ssl_groups = 'X25519MLKEM768:X25519'\n",
                                      "tls.conf": "ssl_groups = 'X25519'\n"})) == [("conf.d/tls.conf", "resistant", "medium")]
    # an included file's absolute include found beside the main postgresql.conf
    assert kex(_scan(tmp_path / "b", {**v19, "postgresql.conf": "ssl = on\ninclude 'conf.d/a.conf'\n",
                                      "conf.d/a.conf": "include '/etc/x/tls.conf'\n",
                                      "tls.conf": "ssl_groups = 'X25519MLKEM768:X25519'\n"})) == [
        ("tls.conf", "resistant", "medium")]
    # include_dir: dot-files skipped ("-" sorts before "."), strcmp order ("B" before "a"), folders skipped
    assert kex(_scan(tmp_path / "c", {**v19, "postgresql.conf": "ssl = on\ninclude_dir 'conf.d'\n",
                                      "conf.d/-a.conf": "ssl_groups = 'X25519MLKEM768:X25519'\n",
                                      "conf.d/.b.conf": "ssl_groups = 'X25519'\n",
                                      "conf.d/sub.conf/x.conf": "ssl_groups = 'X25519'\n"})) == [
        ("conf.d/-a.conf", "resistant", "medium")]
    assert kex(_scan(tmp_path / "d", {**v19, "postgresql.conf": "ssl = on\ninclude_dir 'conf.d'\n",
                                      "conf.d/a.conf": "ssl_groups = 'X25519'\n",
                                      "conf.d/B.conf": "ssl_groups = 'X25519MLKEM768:X25519'\n"})) == [
        ("conf.d/a.conf", "broken", "high")]
    # PostgreSQL does not start without these: confidence drops
    for i, line in enumerate(("include_dir 'nope'\n", "include ''\n", "include_dir 'x.conf'\n")):
        f = _one(tmp_path / f"e{i}", "ssl = on\n" + line, extra={"x.conf": ""})
        assert f.confidence == "low" and f.fix_hint.endswith(postgres.NOTE_INCLUDE), line
    f = _one(tmp_path / "f", "ssl = on\ninclude 'a.conf'\n", extra={"a.conf": "include 'gone.conf'\n"})
    assert f.confidence == "low"  # a missing include one level down
    # a cycle ends, and is no missing file
    f = _one(tmp_path / "g", "include 'a.conf'\nssl = on\n", extra={"a.conf": "include 'postgresql.conf'\n"})
    assert (f.line, f.confidence) == (2, "high")
    # a syntax error in an included file or in postgresql.auto.conf: the finding is on that line, nowhere else
    for name in ("conf.d/bad.conf", "postgresql.auto.conf"):
        found = _scan(tmp_path / name.replace("/", "-"), {**v19, "postgresql.conf": "ssl = on\ninclude_dir 'conf.d'\n",
                                                          name: "ssl_groups = 'X25519'\nx = a b\n"}, None)
        assert [(f.path, f.line, f.quantum_status) for f in found] == [(name, 2, "unknown")], name
    f = _one(tmp_path / "h", "ssl = on\n", extra={"postgresql.auto.conf": "include 'gone.conf'\n"})
    assert f.confidence == "low"
    # a file near a postgresql.conf that does not include it is never read
    assert _scan(tmp_path / "i", {**v19, "postgresql.conf": "port = 5432\n",
                                  "conf.d/10-tls.conf": "ssl = on\nssl_groups = 'X25519'\n"}, None) == []


def test_more_ratings(tmp_path):
    rate = lambda d, body: (lambda f: (f.quantum_status, f.algorithm, f.confidence))(_one(tmp_path / d, "ssl = on\n" + body))
    assert rate("a", "ssl_groups = 'X25519MLKEM768'\nssl_ciphers = 'ECDHE+AESGCM:!aNULL:@STRENGTH'\n") == (
        "resistant", "X25519MLKEM768", "high")
    assert rate("b", "ssl_groups = 'X25519MLKEM768'\nssl_ciphers = 'ECDHE+AESGCM:DHE+AESGCM'\n")[2] == "medium"
    assert rate("c", "ssl_groups = 'X25519MLKEM768:DEFAULT'\n") == ("resistant", "X25519MLKEM768", "medium")
    assert rate("d", "ssl_groups = 'DEFAULT:-X25519MLKEM768'\n") == ("broken", "OpenSSL DEFAULT TLS groups", "medium")
    f = _one(tmp_path / "e", "ssl = on\nssl_max_protocol_version = 'TLSv9'\n")
    assert f.confidence == "high" and f.fix_hint.endswith("logs an error and keeps its old settings.")
    f = _one(tmp_path / "f", "ssl = on\nssl_ecdh_curve = 'X25519'\n", version="16")
    assert "PostgreSQL 16 takes one classical curve in ssl_ecdh_curve, and not 'X25519'" in f.fix_hint
    f = _one(tmp_path / "g", "ssl = on\nssl_groups = 'X25519MLKEM768'\nssl_min_protocol_version = TLSv1.3\n")
    assert "PostgreSQL then does not start" in f.fix_hint and "Dovecot" not in f.fix_hint
    # a file read on its own: an unknown setting and the default cipher list with low confidence
    f = _one(tmp_path / "h", "ssl = on\nssl_nonsense = 1\nssl_cert_file = 'x'\n", version=None, name="db/tls.conf")
    assert (f.quantum_status, f.confidence, f.line) == ("unknown", "low", 2)
    found = _scan(tmp_path / "i", {"db/tls.conf": "ssl = on\nssl_cert_file = 'x'\n"}, "qr.cfg.postgres-ciphers-default")
    assert [(f.confidence, f.line) for f in found] == [("low", 1)]


def test_snippet(tmp_path):
    found = _scan(tmp_path, {"postgresql.conf": "# TLS\nssl = on\nssl_groups = 'X25519'  # old guide\n",
                             "PG_VERSION": "19\n"})
    assert [(f.line, f.snippet) for f in found] == [(3, "ssl_groups = 'X25519'  # old guide")]


def test_unquote_end():
    assert postgres.statements(r"a = 'x\n'") == [("set", 1, "a", "x\n")]
    assert postgres.statements(r"a = 'x\\'") == [("set", 1, "a", "x\\")]


def test_include_search(tmp_path):
    """Whether postgresql.conf reaches a file: through three levels, past a cycle, and past a syntax error."""
    v19 = {"PG_VERSION": "19\n"}
    found = _scan(tmp_path / "a", {**v19, "postgresql.conf": "ssl = on\ninclude 'a.conf'\n", "a.conf": "include 'c.conf'\n",
                                   "c.conf": "include 'conf.d/b.conf'\n", "conf.d/b.conf": "ssl_groups = 'X25519'\n"})
    assert [(f.path, f.line) for f in found] == [("conf.d/b.conf", 1)]
    # a cycle among the files reached, and a conf.d file none of them includes
    found = _scan(tmp_path / "b", {**v19, "postgresql.conf": "ssl = on\ninclude 'a.conf'\n",
                                   "a.conf": "include 'postgresql.conf'\n",
                                   "conf.d/x.conf": "ssl = on\nssl_groups = 'X25519MLKEM768'\n"}, None)
    assert {f.path for f in found} == {"postgresql.conf"}
    # postgresql.conf has a syntax error: its line gets the finding, the file it includes none
    found = _scan(tmp_path / "c", {**v19, "postgresql.conf": "ssl = on\nx = a b\ninclude 'conf.d/x.conf'\n",
                                   "conf.d/x.conf": "ssl_groups = 'X25519'\n"}, None)
    assert [(f.path, f.line) for f in found] == [("postgresql.conf", 2)]
