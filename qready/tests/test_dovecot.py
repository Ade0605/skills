"""Dovecot: the server's TLS key exchange from dovecot.conf and the files it includes.

Pinned to real IMAP handshakes against Dovecot 2.4.5 and 2.3.21.1 built with OpenSSL 3.5.10, and to
doveconf's own reading of a tricky configuration (tests/fixtures/dovecot/SOURCE.md)."""

import json
from pathlib import Path

from qready.scanners import config, dovecot

FIX = Path(__file__).parent / "fixtures" / "dovecot"
HANDSHAKES = json.loads((FIX / "handshakes.json").read_text())
V24 = "dovecot_config_version = 2.4.5\n"


def _write(root: Path, files: dict[str, str]) -> Path:
    for name, body in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(body)
    return root


def _scan(root: Path, files: dict[str, str], rule: str | None = "qr.cfg.dovecot-kex"):
    return [f for f in config.scan(_write(root, files)) if rule is None or f.rule_id == rule]


def _rated(findings) -> str:
    return ";".join(f"{f.quantum_status}/{f.confidence}" + (
        "" if f.fix_hint.startswith("Dovecot server:") else "[" + f.fix_hint.split(":")[0][len("Dovecot "):] + "]")
        for f in findings)


LAB = {"local 127.0.0.1", "remote 127.0.0.1", "protocol imap", "service imap-login"}  # the lab connection


def test_findings_agree_with_real_handshakes(tmp_path):
    """93 cases, each with three OpenSSL 3.5.10 clients (default groups, X25519:P-256 only, TLS 1.2 only) on
    IMAPS and on IMAP with STARTTLS. The rating that applies to the lab connection is checked against them:
    quantum-vulnerable never got ML-KEM; resistant with high confidence got ML-KEM, or nothing, and never gave
    a classical-only or TLS 1.2 client a connection; a list that makes every TLS connection fail, and TLS
    switched off, had no handshake at all."""
    assert len(HANDSHAKES["cases"]) == 93
    expected = {
        "default": "unknown/medium", "classical": "broken/high", "hybrid-fallback": "resistant/medium",
        "hybrid-only": "resistant/high", "space-list": "unknown/high", "unknown-name": "unknown/high",
        "unknown-ignored": "broken/high", "min-tls13-classical": "broken/high", "ssl-no": "",
        "ssl-required": "unknown/medium", "rsa-hybrid-only": "resistant/high",
        "rsa-hybrid-only-dh": "resistant/medium", "rsa-hybrid-only-dh-min13": "resistant/high",
        "ec-hybrid-only-dh": "resistant/medium", "openssl-conf": "unknown/medium",
        "openssl-conf-with-list": "resistant/high", "tuples": "resistant/medium", "default-minus": "broken/medium",
        "default-keyword": "unknown/medium", "lowercase": "resistant/high", "ffdhe-in-list": "broken/high",
        "mlkem-pure": "resistant/high", "quoted": "resistant/high", "later-wins": "broken/high",
        "comment": "resistant/high", "continuation": "resistant/medium",
        "local-filter": "resistant/high;broken/high[local 127.0.0.1]",
        "local-other": "resistant/high;broken/high[local 192.0.2.1]",
        "remote-filter": "resistant/high;broken/high[remote 127.0.0.1]",
        "protocol-filter": "resistant/high;broken/high[protocol imap]", "ssl-server-filter": "broken/high",
        "ssl-client-filter": "resistant/high", "ssl-no-local-yes": "", "rsa-hybrid-only-all": "resistant/medium",
        "rsa-hybrid-only-all-nokrsa": "resistant/high", "rsa-hybrid-only-all-min13": "resistant/high",
        "service-block": "resistant/high;broken/high[service imap-login]", "listener-block": "resistant/high",
        "include-order": "broken/high", "include-then-override": "resistant/high",
        "include-try-missing": "resistant/high", "heredoc": "resistant/high", "imap-filter-name": "resistant/high",
        "protocol-pop3": "resistant/high;broken/high[protocol pop3]",
        "filter-before-global": "resistant/high;broken/high[local 127.0.0.1]", "only-ignored": "unknown/high",
        "ssl-server-dh-short": "resistant/medium", "min-latest": "resistant/medium", "min-invalid": "unknown/high",
        "duplicate": "broken/high", "ffdhe-with-hybrid": "resistant/medium", "prefix-star": "resistant/medium",
        "remove-unknown": "unknown/high", "remove-all": "unknown/high", "empty-quoted": "unknown/medium",
        "tab-separated": "resistant/medium", "default@2.3": "unknown/medium", "classical@2.3": "broken/high",
        "hybrid-fallback@2.3": "resistant/medium", "hybrid-only@2.3": "resistant/high",
        "unknown-name@2.3": "unknown/high", "unknown-ignored@2.3": "broken/high",
        "rsa-hybrid-only@2.3": "resistant/high", "rsa-hybrid-only-dh@2.3": "resistant/medium",
        "rsa-hybrid-only-all@2.3": "resistant/medium", "rsa-hybrid-only-all-latest@2.3": "resistant/high",
        "rsa-hybrid-only-all-min13@2.3": "resistant/high",
        "local-filter@2.3": "resistant/high;broken/high[local 127.0.0.1]",
        "filter-before-global@2.3": "resistant/high;broken/high[local 127.0.0.1]",
        "protocol-filter@2.3": "resistant/high;broken/high[protocol imap]", "service-block@2.3": "resistant/high",
        "ssl-no@2.3": "", "continuation@2.3": "resistant/medium", "later-wins@2.3": "broken/high",
        "latest": "broken/high", "tls13": "broken/high", "tlsv1.2-lower": "broken/high",
        "latest@2.3": "broken/high", "tls13@2.3": "broken/high", "tlsv1.2-lower@2.3": "broken/high",
        "local-name-sni": "resistant/high", "local-name-sni@2.3": "resistant/high",
        # 2.4 groups: a group fills in what the scope does not set itself, whichever comes first
        "group-in-protocol": "broken/high;resistant/high[protocol imap]",
        "group-then-own": "resistant/high;broken/high[protocol imap]",
        "own-then-group": "resistant/high;broken/high[protocol imap]", "group-top-after-own": "broken/high",
        "group-top-before-own": "broken/high", "group-top-only": "resistant/high",
        "group-nested-filter": "broken/high", "group-unused": "broken/high",
        "group-top-vs-protocol": "resistant/high;broken/high[protocol imap]",
        "group-later-label": "resistant/high", "group-later-label-rev": "broken/high",  # a later @tls wins
    }
    assert set(expected) == {c["name"] for c in HANDSHAKES["cases"]}
    for i, c in enumerate(HANDSHAKES["cases"]):
        found = _scan(tmp_path / str(i), {"dovecot.conf": HANDSHAKES["base"][c["dovecot"]] + c["conf"],
                                          **c.get("files", {})})
        assert _rated(found) == expected[c["name"]], c["name"]
        if "handshakes" not in c:
            assert "Fatal" in c["start_error"], c["name"]  # Dovecot refused the configuration: nothing to check
            continue
        hs = c["handshakes"]
        got = [v[0] for v in hs.values() if v]
        lab = [f for f in found if not f.fix_hint.startswith("Dovecot server:")
               and set(f.fix_hint.split(":")[0][len("Dovecot "):].split(", ")) <= LAB]
        applies = (lab or [f for f in found if f.fix_hint.startswith("Dovecot server:")])[:1]
        if not applies:  # TLS off
            assert not got, c["name"]
            continue
        status, conf = applies[0].quantum_status, applies[0].confidence
        if status == "broken":
            assert got and not any("MLKEM" in g for g in got), c["name"]
        if status == "resistant" and conf == "high":
            assert all("MLKEM" in g for g in got), c["name"]
            assert not any(v for k, v in hs.items() if k.endswith(("classical", "tls12"))), c["name"]
        if status == "resistant":
            assert any("MLKEM" in g for g in got) or not got, c["name"]
        if status == "unknown" and conf == "high":
            assert not got, c["name"]  # the list or the protocol floor makes every TLS connection fail


def test_read_matches_doveconf():
    """A configuration full of edge cases, read by the scanner and by doveconf -n (Dovecot 2.4.5): the same
    key exchange settings at the top level and in every filter, and ssl_client left out."""
    root = FIX / "parse"
    settings, complete = dovecot.load(root / "dovecot.conf", root)
    assert complete
    ours = {fp: {k: s["value"] for k, s in vals.items()}
            for fp, vals in dovecot._effective(settings, True).items()}
    ref: dict[tuple, dict[str, str]] = {}
    scope: list = []
    for st in dovecot.statements((root / "doveconf-n.txt").read_text()):
        if st[0] == "open":
            scope.append((st[2], st[3]))
        elif st[0] == "close":
            scope.pop()
        elif st[0] == "set":
            key = "ssl_server_" + st[2] if scope[:1] == [("ssl_server", None)] else st[2]
            fp = tuple(s for s in scope if s[0] != "ssl_server")
            if key in dovecot.KEYS and all(s[0] in dovecot.FILTERS for s in fp):
                ref.setdefault(fp, {})[key] = st[3]
    for fp, vals in ref.items():
        if fp:  # doveconf prints a filter's own values only; the scanner's include the inherited ones
            vals = {**ref[()], **vals}
        assert ours[fp] == vals, fp
    assert set(ours) == set(ref)
    assert ours[()]["ssl_curve_list"] == "X25519MLKEM768: X25519: prime256v1"  # a continued line
    assert ours[()]["ssl_min_protocol"] == "TLSv1.3"  # conf.d/10-a.conf, read after line 10
    assert ours[(("remote", "198.51.100.0/24"),)]["ssl_curve_list"] == "X25519MLKEM768:secp384r1\n"  # heredoc
    assert ours[(("local", "192.0.2.10"), ("protocol", "pop3"))]["ssl_curve_list"] == "X448"  # X448#ambiguous
    # doveconf stops at line 12 of this one ("Expecting '{'"): the comment line dropped the continued text
    broken = dovecot.statements((root / "broken-continuation.conf").read_text())
    assert not [s for s in broken if s[0] == "set" and s[2] == "ssl_curve_list"]


def test_statements():
    st = dovecot.statements
    assert st("a = b # c\n") == [("set", 1, "a", "b", "value")]
    assert st("a = b#c\n") == [("set", 1, "a", "b", "value")]  # doveconf warns, then treats # as a comment
    assert st("a = 'b # c'\n") == [("set", 1, "a", "b # c", "value")]
    assert st('a = "b \\" # c"\n') == [("set", 1, "a", 'b " # c', "value")]
    assert st('a = "b\n') == [("set", 1, "a", '"b', "value")]  # no closing quote: kept as it is
    assert st("a=b\n") == [("set", 1, "a", "b", "value")]
    assert st("a =\n") == [("set", 1, "a", "", "value")]
    assert st("a = <  /etc/x\n") == [("set", 1, "a", "/etc/x", "file")]
    assert st("a = $SET:b\n") == [("set", 1, "a", "$SET:b", "var")]
    assert st("a = '$b'\n") == [("set", 1, "a", "$b", "value")]
    assert st("a = x\\\n  y\n") == [("set", 1, "a", "x y", "value")]
    assert st("a = x\\\n\\\n  y\n") == [("set", 1, "a", "x y", "value")]
    assert st("a = x\\\n# c\n  y\n") == []  # the comment line drops "a = x"; "y" alone is no statement
    assert st("a = x\\\n\n  y = z\n") == [("set", 3, "y", "z", "value")]
    assert st("a = <<EOT\nx\ny\nEOT\nb = c\n") == [("set", 1, "a", "x\ny\n", "value"), ("set", 5, "b", "c", "value")]
    assert st("a = <<\n") == [("set", 1, "a", "<", "file")]  # no marker: a file named "<"
    assert st('"a b" = c\n') == [("set", 1, "a b", "c", "value")]
    assert st("protocol imap {\n}\n") == [("open", 1, "protocol", "imap"), ("close", 2)]
    assert st('local "192.0.2.1" {\n') == [("open", 1, "local", "192.0.2.1")]
    assert st("ssl_server {\n") == [("open", 1, "ssl_server", None)]
    assert st("protocol imap\n") == []  # no {: an error in Dovecot
    assert st("!include conf.d/*.conf\n!include_try x\n") == [("include", 1, "conf.d/*.conf", False),
                                                              ("include", 2, "x", True)]
    assert st("  # c\n\n\t a = b\r\n") == [("set", 3, "a", "b", "value")]
    assert st('a = "b" # c\n') == [("set", 1, "a", "b", "value")]
    assert st('a = "b" \'c # d\'\n') == [("set", 1, "a", '"b" \'c # d\'', "value")]
    # each checked with doveconf 2.4.5 (tests/fixtures/dovecot/SOURCE.md)
    assert st("a = '\n") == [("set", 1, "a", "", "value")]  # one quote is a quoted empty value
    assert st("protocol imap{\n") == []  # "Expecting '{'": the name needs a blank after it
    assert st('local "192.0.2.1"{\n') == [("open", 1, "local", "192.0.2.1")]
    assert st('local "a\\"b" {\n') == []  # a quoted name ends at the next "
    assert st("a = b\r\nc = d \r\n") == [("set", 1, "a", "b", "value"), ("set", 2, "c", "d", "value")]
    assert st("group @tls strict {\n}\n") == [("open", 1, "group", "@tls strict"), ("close", 2)]
    assert st("group @tls {\n") == []
    assert st('"a"\xa0= c\n') == []  # not a blank, so no = follows the key
    assert st('"a\\"b" = c\n"a b"=c\n') == [("set", 1, 'a"b', "c", "value"), ("set", 2, "a b", "c", "value")]
    assert st('"a = b\n') == []  # no closing quote on the key
    assert st("a = {\n") == [("set", 1, "a", "{", "value")]  # = first: a value, not a block
    assert st("a = <<EOT\nx\n") == []  # no end marker: "Missing EOT", Dovecot refuses the file
    # Dovecot trims the blanks C's isspace() knows; a no-break space is part of the text
    assert st("\xa0a = \xa0b\xa0\n") == [("set", 1, "\xa0a", "\xa0b\xa0", "value")]
    assert st("a = <\xa0/x\n") == [("set", 1, "a", "\xa0/x", "file")]
    assert st("a = <<\xa0\n\xa0\nb = c\n") == [("set", 1, "a", "", "value"), ("set", 3, "b", "c", "value")]


def test_parse_groups():
    p = dovecot.parse_groups
    assert p("X25519MLKEM768:X25519") == {"pq": ["X25519MLKEM768"], "classical": ["X25519"], "default": False,
                                           "default_hybrid": False}
    assert p("foo:X25519") == {"rejected": "foo"}
    assert p("X25519MLKEM768 X25519") == {"rejected": "X25519MLKEM768 X25519"}  # spaces do not separate
    assert p("?foo:X25519")["classical"] == ["X25519"]
    assert p("X25519MLKEM768:-foo") == {"rejected": "-foo"}
    assert p("??X25519") == {"rejected": "??X25519"} and p("--X25519") == {"rejected": "--X25519"}
    assert p("?DEFAULT") == {"rejected": "?DEFAULT"} and p("-DEFAULT") == {"rejected": "-DEFAULT"}
    assert p("-") == {"rejected": "-"} and p("?*") == {"rejected": "?*"}
    assert p("*?-X25519")["classical"] == [] and p("X25519:*?-X25519")["classical"] == []
    assert p("DEFAULT") == {"pq": [], "classical": [], "default": True, "default_hybrid": True}
    assert p("*DEFAULT")["default"] is True
    assert p("DEFAULT:-X25519MLKEM768")["default_hybrid"] is False
    assert p("-X25519MLKEM768:DEFAULT")["default_hybrid"] is True  # DEFAULT adds it back
    assert p("DEFAULT_SUITE_B")["classical"] == ["secp256r1", "secp384r1"]
    assert p("X25519:x25519:X25519")["classical"] == ["X25519"]
    assert p("X25519:-X25519")["classical"] == []
    assert p(" x25519mlkem768 / X25519 : ")["pq"] == ["x25519mlkem768"]
    assert p("GC256A") == {"rejected": "GC256A"}  # GOST groups need a GOST provider
    assert p("::")["pq"] == [] and "rejected" not in p("::")
    assert p("X25519MLKEM768:x25519mlkem768")["pq"] == ["X25519MLKEM768"]  # names are not case-sensitive
    assert p("X25519MLKEM768:X25519:-x25519mlkem768:-x25519") == {
        "pq": [], "classical": [], "default": False, "default_hybrid": False}
    assert p("X25519MLKEM768:X25519:-X25519")["pq"] == ["X25519MLKEM768"]
    assert p("secp384r1:DEFAULT_SUITE_B")["classical"] == ["secp384r1", "secp256r1"]


def _one(tmp_path, body, v24=True, name="dovecot.conf", extra=None):
    found = _scan(tmp_path, {name: (V24 if v24 else "") + body, **(extra or {})})
    assert len(found) == 1, [(f.algorithm, f.fix_hint) for f in found]
    return found[0]


def test_judge(tmp_path):
    f = _one(tmp_path / "a", "ssl_curve_list = X25519:prime256v1\n")
    assert (f.quantum_status, f.algorithm, f.confidence, f.line) == ("broken", "X25519", "high", 2)
    assert f.fix_hint == "Dovecot server: " + dovecot.FIX_KEX and f.primitive == "key-agree"
    f = _one(tmp_path / "b", "ssl_server_cert_file = /x\n")
    assert (f.quantum_status, f.algorithm, f.line) == ("unknown", "OpenSSL default TLS groups", 2)
    f = _one(tmp_path / "c", "ssl_curve_list = X25519MLKEM768\nssl_server_dh_file = /etc/dh.pem\n")
    assert f.fix_hint == "Dovecot server: " + dovecot.FIX_TLS12.format(
        min="the default, TLSv1.2", how=dovecot.HOW_DHE.format(key="ssl_server_dh_file"),
        undo=", or remove the DH file")
    f = _one(tmp_path / "d", "ssl_curve_list = X25519MLKEM768\nssl_cipher_list = ALL\nssl_min_protocol = LATEST\n")
    assert "(ssl_min_protocol = LATEST, which in Dovecot 2.4 sets no minimum at all)" in f.fix_hint
    assert ", or add !kRSA to ssl_cipher_list" in f.fix_hint and f.confidence == "medium"
    f = _one(tmp_path / "e", "ssl_curve_list = X25519MLKEM768\nssl_cipher_list = ALL\nssl_min_protocol = LATEST\n",
             v24=False)
    assert (f.confidence, f.fix_hint) == ("high", "Dovecot server: " + dovecot.FIX_OK)  # 2.3: TLS 1.3 only
    f = _one(tmp_path / "f", "ssl_curve_list = X25519MLKEM768\nssl_dh = </etc/dh.pem\nssl_cipher_list = ALL\n",
             v24=False)
    assert "Diffie-Hellman, since ssl_dh is set or RSA key transport" in f.fix_hint
    assert "Set ssl_min_protocol = TLSv1.3 once every client supports it." in f.fix_hint  # no single undo
    f = _one(tmp_path / "g", "ssl_curve_list = X25519MLKEM768\nssl_dh =\n", v24=False)
    assert f.confidence == "high"  # an empty DH setting is no DH file
    f = _one(tmp_path / "h", "ssl_curve_list = X25519MLKEM768\nssl_min_protocol = tlsv1.3\nssl_dh = </x\n")
    assert f.confidence == "high"
    f = _one(tmp_path / "i", "ssl_curve_list = $ENV:GROUPS\n")
    assert (f.quantum_status, f.confidence) == ("unknown", "low")
    assert f.fix_hint == "Dovecot server: " + dovecot.FIX_UNRESOLVED
    f = _one(tmp_path / "j", "ssl_curve_list = </etc/groups\n")
    assert (f.quantum_status, f.confidence) == ("unknown", "low")
    f = _one(tmp_path / "k", "ssl_curve_list = X25519 X448\n")
    assert f.fix_hint == "Dovecot server: " + dovecot.FIX_REJECTED.format(name="X25519 X448")
    f = _one(tmp_path / "l", "ssl_curve_list = X25519\nssl_min_protocol = TLSv1.4\n")
    assert (f.quantum_status, f.line) == ("unknown", 3) and "TLSv1.4 is not a value" in f.fix_hint
    f = _one(tmp_path / "m", "ssl_curve_list = DEFAULT\n")
    assert (f.quantum_status, f.algorithm) == ("unknown", "OpenSSL DEFAULT TLS groups")
    f = _one(tmp_path / "n", "ssl_curve_list = DEFAULT:-X25519MLKEM768\n")
    assert (f.quantum_status, f.confidence) == ("broken", "medium")
    f = _one(tmp_path / "n2", "ssl_curve_list = X448:DEFAULT:-X25519MLKEM768\n")
    assert (f.quantum_status, f.algorithm) == ("broken", "X448")
    f = _one(tmp_path / "o", "ssl_curve_list = DEFAULT:SecP384r1MLKEM1024\n")
    assert (f.quantum_status, f.algorithm, f.confidence) == ("resistant", "SecP384r1MLKEM1024", "medium")
    f = _one(tmp_path / "p", "ssl_curve_list = ?foo\n")
    assert f.fix_hint == "Dovecot server: " + dovecot.FIX_EMPTY
    assert _scan(tmp_path / "q", {"dovecot.conf": V24 + "ssl = no\nssl_curve_list = X25519\n"}) == []
    assert _scan(tmp_path / "r", {"dovecot.conf": V24 + "ssl = No\nssl_curve_list = X25519\n"}) == []
    assert _scan(tmp_path / "s", {"dovecot.conf": V24 + "protocols = imap\n"}) == []  # no TLS setting at all
    f = _one(tmp_path / "t", "ssl = required\n")
    assert (f.quantum_status, f.line, f.snippet) == ("unknown", 2, "ssl = required")


def test_filters(tmp_path):
    body = ("ssl_curve_list = X25519MLKEM768\nprotocol imap {\n  ssl_curve_list = X25519\n}\n"
            "local 192.0.2.1 {\n  protocol pop3 {\n    ssl_min_protocol = TLSv1.3\n  }\n  ssl_curve_list = X448\n}\n"
            "remote 198.51.100.7 {\n  ssl = no\n  ssl_curve_list = X25519\n}\n"
            "protocol submission {\n  ssl_curve_list = X25519MLKEM768\n}\n"
            "ssl_client {\n  ssl_curve_list = X25519\n}\nlocal_name mail.example.org {\n  ssl_curve_list = X25519\n}\n"
            "service imap-login {\n  inet_listener imaps {\n    ssl_curve_list = X25519\n  }\n}\n")
    found = _scan(tmp_path / "a", {"dovecot.conf": V24 + body})
    assert [(f.fix_hint.split(":")[0], f.quantum_status, f.algorithm, f.line) for f in found] == [
        ("Dovecot server", "resistant", "X25519MLKEM768", 2),
        ("Dovecot local 192.0.2.1", "broken", "X448", 10),
        ("Dovecot protocol imap", "broken", "X25519", 4),
    ]  # local/pop3: the same as local; remote: TLS off; submission: the same as the server;
    # ssl_client, local_name, inet_listener: not the server's groups
    found = _scan(tmp_path / "a2", {"dovecot.conf": V24 + "ssl_curve_list = X25519\nlocal 192.0.2.1 {\n"
                                                          "  ssl_curve_list = X25519MLKEM768\n  protocol pop3 {\n"
                                                          "    ssl_curve_list = X448\n  }\n}\n"})
    assert [(f.fix_hint.split(":")[0], f.algorithm, f.line) for f in found] == [
        ("Dovecot server", "X25519", 2), ("Dovecot local 192.0.2.1", "X25519MLKEM768", 4),
        ("Dovecot local 192.0.2.1, protocol pop3", "X448", 6)]
    # a block inside a filter that sets nothing itself; the filter's last list decides, or else its first setting
    found = _scan(tmp_path / "a3", {"dovecot.conf": V24 + "ssl_curve_list = X25519MLKEM768\nlocal 192.0.2.1 {\n"
                                                          "  protocol pop3 {\n    ssl_curve_list = X25519\n"
                                                          "    ssl_curve_list = X448\n    ssl_min_protocol = TLSv1.3\n"
                                                          "  }\n}\nprotocol imap {\n  ssl_cipher_list = ALL\n"
                                                          "  ssl_server {\n    dh_file = /x\n  }\n}\n"})
    assert [(f.fix_hint.split(":")[0], f.algorithm, f.confidence, f.line) for f in found] == [
        ("Dovecot server", "X25519MLKEM768", "high", 2), ("Dovecot local 192.0.2.1, protocol pop3", "X448", "high", 6),
        ("Dovecot protocol imap", "X25519MLKEM768", "medium", 11)]
    # LATEST in a filter: TLS 1.3 only in 2.3, no minimum in 2.4
    body = ("ssl_curve_list = X25519MLKEM768\nssl_cipher_list = ALL\nssl_min_protocol = TLSv1.3\n"
            "protocol imap {\n  ssl_min_protocol = LATEST\n}\n")
    assert _rated(_scan(tmp_path / "a4", {"dovecot.conf": V24 + body})) == "resistant/high;resistant/medium[protocol imap]"
    assert _rated(_scan(tmp_path / "a5", {"dovecot.conf": body})) == "resistant/high"
    # 2.4 groups: without a list of its own, the filter's finding stands on its @label line
    found = _scan(tmp_path / "g1", {"dovecot.conf": V24 + "ssl_curve_list = X25519MLKEM768\nssl_server_dh_file = /x\n"
                                                          "group @tls strict {\n  ssl_min_protocol = TLSv1.3\n}\n"
                                                          "protocol imap {\n  @tls = strict\n}\n"})
    assert [(f.fix_hint.split(":")[0], f.confidence, f.line) for f in found] == [
        ("Dovecot server", "medium", 2), ("Dovecot protocol imap", "high", 8)]
    found = _scan(tmp_path / "g2", {"dovecot.conf": V24 + "group @tls a {\n  ssl_curve_list = X25519\n}\n"
                                                          "group @tls b {\n  ssl_curve_list = X25519MLKEM768\n}\n"
                                                          "@tls = a\n@tls = b\n"})
    assert [(f.algorithm, f.line) for f in found] == [("X25519MLKEM768", 6)]  # the later @tls replaces it (group-later-label)
    assert _scan(tmp_path / "g3", {"dovecot.conf": V24 + "group @tls a {\n  ssl_curve_list = X25519\n}\n"}) == []
    assert _scan(tmp_path / "g4", {"dovecot.conf": "group @tls a {\n  ssl_curve_list = X25519\n}\n@tls = a\n"}) == []
    # ssl_server inside a filter, and inside a group (doveconf 2.4.5 -f protocol=imap shows the group's DH file,
    # -f protocol=pop3 none)
    found = _scan(tmp_path / "g5", {"dovecot.conf": V24 + "ssl_curve_list = X25519MLKEM768\nlocal 192.0.2.1 {\n"
                                                          "  ssl_server {\n    dh_file = /x\n  }\n}\n"})
    assert [(f.fix_hint.split(":")[0], f.confidence, f.line) for f in found] == [
        ("Dovecot server", "high", 2), ("Dovecot local 192.0.2.1", "medium", 5)]
    found = _scan(tmp_path / "g6", {"dovecot.conf": V24 + "ssl_curve_list = X25519MLKEM768\ngroup @dh on {\n"
                                                          "  ssl_server {\n    dh_file = /x\n  }\n}\n"
                                                          "protocol imap {\n  @dh = on\n}\n"})
    assert [(f.fix_hint.split(":")[0], f.confidence, f.line) for f in found] == [
        ("Dovecot server", "high", 2), ("Dovecot protocol imap", "medium", 9)]
    # a filter is compared with the 2.4 reading of the scope around it (LATEST: no minimum)
    found = _scan(tmp_path / "g7", {"dovecot.conf": V24 + "ssl_curve_list = X25519MLKEM768\nssl_cipher_list = ALL\n"
                                                          "ssl_min_protocol = LATEST\nprotocol imap {\n"
                                                          "  ssl_cipher_list = ALL:!kRSA\n}\n"})
    assert _rated(found) == "resistant/medium;resistant/high[protocol imap]"
    # 2.3 has no service filter (Dovecot refuses ssl settings there) and no ssl_server section
    found = _scan(tmp_path / "b", {"dovecot.conf": "ssl_curve_list = X25519MLKEM768\nservice imap-login {\n"
                                                   "  ssl_curve_list = X25519\n}\nssl_server {\n  ssl_dh = </x\n}\n"})
    assert _rated(found) == "resistant/high"
    # 2.4: inside ssl_server, dh_file is ssl_server_dh_file and applies to every connection
    found = _scan(tmp_path / "c", {"dovecot.conf": V24 + "ssl_curve_list = X25519MLKEM768\nssl_server {\n"
                                                         "  dh_file = /etc/dh.pem\n}\n"})
    assert _rated(found) == "resistant/medium" and "since ssl_server_dh_file is set" in found[0].fix_hint
    found = _scan(tmp_path / "d", {"dovecot.conf": V24 + "ssl_server {\n  ssl_curve_list = X25519\n}\n"})
    assert [(f.quantum_status, f.line) for f in found] == [("broken", 3)]
    # a filter that only changes the floor, and gives the same result, adds no finding
    found = _scan(tmp_path / "e", {"dovecot.conf": V24 + "ssl_curve_list = X25519\nprotocol imap {\n"
                                                         "  ssl_min_protocol = TLSv1.3\n}\n"})
    assert _rated(found) == "broken/high"


def test_includes(tmp_path):
    main = "protocols = imap\n!include conf.d/*.conf\n!include_try /usr/share/dovecot/protocols.d/*.protocol\n"
    found = _scan(tmp_path / "a", {"dovecot.conf": main, "conf.d/10-ssl.conf": "ssl = yes\nssl_cert = </x\n",
                                   "conf.d/99-local.conf": "ssl_curve_list = X25519\n",
                                   "conf.d/auth.conf.ext": "ssl_curve_list = X448\n"})
    assert [(f.path, f.line, f.algorithm, f.confidence) for f in found] == [
        ("conf.d/99-local.conf", 1, "X25519", "high")]
    # with no list set, the finding stands at the first TLS setting Dovecot reads
    found = _scan(tmp_path / "b", {"dovecot.conf": main, "conf.d/10-ssl.conf": "ssl = yes\n"})
    assert [(f.path, f.line, f.quantum_status) for f in found] == [("conf.d/10-ssl.conf", 1, "unknown")]
    # a copy of /etc/dovecot: the absolute include is matched inside the copy
    found = _scan(tmp_path / "c", {"etc/dovecot/dovecot.conf": "!include /etc/dovecot/conf.d/*.conf\n",
                                   "etc/dovecot/conf.d/10-ssl.conf": "ssl_curve_list = X25519MLKEM768\n"})
    assert [(f.path, f.confidence) for f in found] == [("etc/dovecot/conf.d/10-ssl.conf", "high")]
    # a file next to dovecot.conf that it does not include: Dovecot never reads it
    found = _scan(tmp_path / "d", {"dovecot.conf": "ssl_curve_list = X25519MLKEM768\n",
                                   "conf.d/10-ssl.conf": "ssl_curve_list = X25519\n"})
    assert [(f.path, f.algorithm) for f in found] == [("dovecot.conf", "X25519MLKEM768")]
    # a missing !include (not _try) lowers the confidence; a cycle is followed once
    found = _scan(tmp_path / "e", {"dovecot.conf": "ssl_curve_list = X25519\n!include conf.d/none.conf\n"})
    assert (found[0].confidence, found[0].fix_hint.endswith(dovecot.NOTE_INCLUDE)) == ("low", True)
    found = _scan(tmp_path / "f", {"dovecot.conf": "!include a.conf\nssl_curve_list = X25519\n",
                                   "a.conf": "!include dovecot.conf\nssl_min_protocol = TLSv1.3\n"})
    assert [(f.path, f.confidence) for f in found] == [("dovecot.conf", "high")]
    # includes inside a filter carry the filter
    found = _scan(tmp_path / "g", {"dovecot.conf": "ssl_curve_list = X25519MLKEM768\nprotocol imap {\n"
                                                   "  !include imap.conf\n}\n",
                                   "imap.conf": "ssl_curve_list = X25519\n"})
    assert [(f.path, f.fix_hint.split(":")[0]) for f in found] == [
        ("dovecot.conf", "Dovecot server"), ("imap.conf", "Dovecot protocol imap")]
    # a file that names Dovecot settings with no dovecot.conf nearby is read alone
    found = _scan(tmp_path / "h", {"mail/10-ssl.conf": "ssl_cert = </x\n"})
    assert (found[0].confidence, found[0].fix_hint.endswith(dovecot.NOTE_NO_ROOT)) == ("low", True)
    found = _scan(tmp_path / "i", {"mail/10-ssl.conf": "ssl_curve_list = X25519\n"})
    assert found[0].confidence == "high"  # decided by its own list
    found = _scan(tmp_path / "i2", {"mail/10-ssl.conf": "ssl_curve_list = X25519\nssl_min_protocol = TLSv1.4\n"})
    assert [(f.line, f.confidence) for f in found] == [(2, "low")]
    # a chain of includes, and a missing include deep in it
    chain = {"dovecot.conf": "!include a.conf\n", "a.conf": "!include b.conf\n", "b.conf": "!include c.conf\n",
             "c.conf": "!include d.conf\n", "d.conf": "!include e.conf\n", "e.conf": "ssl_curve_list = X25519\n"}
    assert [(f.path, f.confidence) for f in _scan(tmp_path / "j", chain)] == [("e.conf", "high")]
    found = _scan(tmp_path / "k", {**chain, "c.conf": "!include d.conf\n!include gone.conf\n"})
    assert [(f.path, f.confidence) for f in found] == [("e.conf", "low")]
    # a file beside a dovecot.conf whose includes loop and never reach it
    assert _scan(tmp_path / "l", {"dovecot.conf": "!include a.conf\n", "a.conf": "!include dovecot.conf\n",
                                  "conf.d/x.conf": "ssl_curve_list = X25519\n"}) == []
    # an absolute include from a conf.d file, of a file kept beside dovecot.conf (checked with doveconf 2.4.5)
    found = _scan(tmp_path / "m", {"dovecot/dovecot.conf": V24 + "ssl_curve_list = X25519MLKEM768\n"
                                                              "ssl_server_dh_file = /x\n!include conf.d/*.conf\n",
                                   "dovecot/conf.d/10-a.conf": "!include /etc/dovecot/local.conf\n",
                                   "dovecot/local.conf": "ssl_min_protocol = TLSv1.3\n"})
    assert [(f.path, f.confidence) for f in found] == [("dovecot/dovecot.conf", "high")]
    # the longest matching ending wins; folder names are not patterns
    found = _scan(tmp_path / "n[1]", {"dovecot.conf": "!include /etc/dovecot/conf.d/*.conf\n",
                                      "dovecot/conf.d/a.conf": "ssl_curve_list = X25519MLKEM768\n",
                                      "conf.d/b.conf": "ssl_curve_list = X25519\n"})
    assert [(f.path, f.algorithm) for f in found] == [("dovecot/conf.d/a.conf", "X25519MLKEM768")]


def test_never_reads_outside_the_scan(tmp_path):
    outside = tmp_path / "outside.conf"
    outside.write_text("ssl_curve_list = X25519\n")
    found = _scan(tmp_path / "in", {"dovecot.conf": f"ssl_curve_list = X25519MLKEM768\n!include {outside}\n"
                                                    "!include ../outside.conf\n"})
    assert [(f.algorithm, f.confidence) for f in found] == [("X25519MLKEM768", "low")]  # both unresolved


def test_cipher_lists(tmp_path):
    rules = lambda fs: sorted({f.rule_id for f in fs})
    assert "qr.cfg.tls-cipher-rsa-kex" in rules(_scan(tmp_path / "a", {
        "dovecot.conf": V24 + "ssl_cipher_list = AES256-SHA\n"}, None))
    assert rules(_scan(tmp_path / "b", {"dovecot.conf": V24 + "ssl_cipher_list = AES256-SHA\n"
                                        "ssl_min_protocol = TLSv1.3\n"}, None)) == ["qr.cfg.dovecot-kex"]
    assert rules(_scan(tmp_path / "c", {"dovecot.conf": "ssl_cipher_list = AES256-SHA\n"
                                        "ssl_min_protocol = LATEST\n"}, None)) == ["qr.cfg.dovecot-kex"]  # 2.3
    assert _scan(tmp_path / "d", {"dovecot.conf": V24 + "ssl = no\nssl_cipher_list = AES256-SHA\n"}, None) == []
    # TLS 1.3 only at the top, but a filter allows TLS 1.2: the list is used there
    assert "qr.cfg.tls-cipher-rsa-kex" in rules(_scan(tmp_path / "e", {
        "dovecot.conf": V24 + "ssl_cipher_list = AES256-SHA\nssl_min_protocol = TLSv1.3\n"
                        "protocol pop3 {\n  ssl_min_protocol = TLSv1.2\n}\n"}, None))
    assert _scan(tmp_path / "f", {"dovecot.conf": V24 + "ssl_client {\n  ssl_cipher_list = AES256-SHA\n}\n"
                                  "ssl_curve_list = X25519\n"}, "qr.cfg.tls-cipher-rsa-kex") == []
    # 2.3: no minimum is TLS 1.2; LATEST in 2.4 sets no minimum at all
    assert "qr.cfg.tls-cipher-rsa-kex" in rules(_scan(tmp_path / "f2", {
        "dovecot.conf": "ssl_cipher_list = AES256-SHA\n"}, None))
    assert "qr.cfg.tls-cipher-rsa-kex" in rules(_scan(tmp_path / "f3", {
        "dovecot.conf": V24 + "ssl_cipher_list = AES256-SHA\nssl_min_protocol = LATEST\n"}, None))
    # Dovecot's default list has !kRSA: nothing to report
    default = "ALL:!kRSA:!SRP:!kDHd:!DSS:!aNULL:!eNULL:!EXPORT:!DES:!3DES:!MD5:!PSK:!RC4:!ADH:!LOW@STRENGTH"
    assert rules(_scan(tmp_path / "g", {"dovecot.conf": V24 + f"ssl_cipher_list = {default}\n"}, None)) == [
        "qr.cfg.dovecot-kex"]


def test_kind(tmp_path):
    d = _write(tmp_path, {"dovecot.conf": "", "conf.d/10-ssl.conf": "", "x/y.conf": "ssl_min_protocol = TLSv1.2\n",
                          "nginx.conf": "ssl_ciphers HIGH;\nssl_protocols TLSv1.3;\n", "z/conf.d/a.conf": ""})
    assert dovecot.kind(d / "dovecot.conf", "") == "main"
    assert dovecot.kind(d / "conf.d/10-ssl.conf", "") == "part"
    assert dovecot.kind(d / "x/y.conf", "ssl_min_protocol = TLSv1.2\n") == "part"
    assert dovecot.kind(d / "nginx.conf", (d / "nginx.conf").read_text()) is None
    assert dovecot.kind(d / "z/conf.d/a.conf", "") is None  # no dovecot.conf above it


def test_edge_demo():
    """The Harbour Gateway demo: the mail relay's staff mailboxes, as found and after the migration."""
    ex = Path(__file__).resolve().parents[1] / "examples" / "tls"
    got = {d: [(f.path, f.line, f.quantum_status, f.algorithm, f.confidence) for f in config.scan(ex / d)
               if f.rule_id == "qr.cfg.dovecot-kex"] for d in ("edge", "edge-fixed", "edge-rollback")}
    assert got["edge"] == [("dovecot/dovecot.conf", 14, "broken", "X25519", "high")]
    assert got["edge-fixed"] == got["edge-rollback"] == [
        ("dovecot/dovecot.conf", 14, "resistant", "X25519MLKEM768", "medium")]
