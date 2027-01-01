"""Postfix main.cf and master.cf (scanners/postfix.py). How Postfix 3.11.8 with OpenSSL 3.5.10 read the fixtures and
what its real handshakes negotiated is in tests/fixtures/postfix/SOURCE.md."""

from __future__ import annotations

import json
import re
from pathlib import Path

from qready.scanners import config, postfix

FIX = Path(__file__).parent / "fixtures" / "postfix"
HANDSHAKES = json.loads((FIX / "handshakes.json").read_text())
POSTCONF = json.loads((FIX / "parse" / "postconf-reference.json").read_text())
BASE = ("compatibility_level = 3.11\nmyhostname = mx.albion.example\n"
        "smtpd_tls_chain_files = /etc/postfix/mx.key, /etc/postfix/mx.crt\nsmtpd_tls_security_level = may\n")


def _scan(tmp_path: Path, files: dict[str, str], snippets: bool = True):
    for name, text in files.items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text)
    return [f for f in config.scan(tmp_path, snippets) if f.rule_id == "qr.cfg.postfix-kex"]


def _rated(f):
    return f.quantum_status if f.quantum_status != "resistant" else f"resistant/{f.confidence}"


def _role(found, role):
    (f,) = [f for f in found if role in f.fix_hint.split(":")[0]]
    return f


def test_read_matches_postconf():
    """The values postconf -h and -hx printed for the fixture main.cf, and the -o settings postconf -P listed for
    its master.cf. Where postconf expanded an undefined name to nothing, or a ${name?value} form, the scanner has no
    value (unknown): it cannot know Postfix's built-in parameters."""
    text = (FIX / "parse" / "main.cf").read_text()
    params = postfix.read_main(text)
    squash = lambda v: re.sub(r"\s+", " ", v)
    for name, ref in POSTCONF["main"].items():
        if name == "my_groups":  # postconf -h prints nothing for a name Postfix does not use
            assert ref["postconf_h"] == "" and params[name][0] == "SecP256r1MLKEM768 secp256r1"
            continue
        raw, line = params.get(name, ("", 0))
        assert squash(raw) == ref["postconf_h"], name
        x = postfix.expand(raw, params)
        if name in ("smtp_tls_protocols", "smtpd_tls_mandatory_protocols"):
            assert x is None and ref["postconf_h"] != ref["postconf_hx"] or x is None
        else:
            assert squash(x) == ref["postconf_hx"], name
    services = [postfix._service(l) for _, l in postfix.logical_lines((FIX / "parse" / "master.cf").read_text())]
    listed = sorted(f"{s['name']}/{s['type']}/{k} = {v}" for s in services if s for k, v in s["opts"].items())
    # postconf -P shows "-otls_eecdh_auto_curves=..." as "_curves"; the daemon's getopt() reads the whole name
    assert listed == sorted(l.replace("/_curves", "/tls_eecdh_auto_curves") for l in POSTCONF["master_P"])


def test_logical_lines():
    text = "a = 1\n  2\n# c\n\t3\n   # indented comment\nb=x\n\n c\n"
    assert postfix.logical_lines(text) == [(1, "a = 1  2\t3"), (6, "b=x c")]
    assert postfix.logical_lines("  orphan\nz = 1\n") == [(2, "z = 1")]  # nothing to continue: dropped
    assert postfix.split_nameval("  name=  v a l  ") == ("name", "v a l")
    assert postfix.split_nameval("= x") is None and postfix.split_nameval("name value") is None
    params = postfix.read_main("x = 1\nx = 2\ny = $x ${x} $(x)\nz = $x$\nw = $nope\n")
    assert params["x"] == ("2", 2)
    assert postfix.expand(params["y"][0], params) == "2 2 2"
    assert postfix.expand(params["z"][0], params) is None and postfix.expand("$w", params) is None
    loop = postfix.read_main("a = $b\nb = $a\n")
    assert postfix.expand("$a", loop) is None
    chain = postfix.read_main("".join(f"v{i} = $v{i + 1}\n" for i in range(9)) + "v9 = end\n")
    assert postfix.expand("$v0", chain) == "end"  # ten levels deep is still followed


def test_protocols():
    cases = {">=TLSv1": False, ">=TLSv1.2": False, "<=TLSv1.2": True, "<= TLSv1.2": True, ">=TLSv1 <=0x0303": True,
             "!SSLv2, !SSLv3, !TLSv1.3": True, "!SSLv2 !SSLv3": False, "TLSv1.2": True, "TLSv1.2 TLSv1.3": False,
             "<=TLSv1.3": False, "<=0x304": False, "": False, "<=TLSv9": None, "bogus": None, "<=": None,
             "!0x303": None, "0x303": None, "!tlsv1.3": True, ">=tlsv1.2": False}
    for value, want in cases.items():
        assert postfix.excludes_tls13(value) == want, value


def test_findings_agree_with_real_handshakes(tmp_path):
    """Each of 31 SMTP handshakes with Postfix 3.11.8: the lab server's settings (and, for posttls-finger, the
    client's), scanned. A side rated quantum-vulnerable never got ML-KEM, and a side rated resistant with high
    confidence got ML-KEM or refused a classical-only peer."""
    assert len(HANDSHAKES["handshakes"]) == 31
    expected = {
        "default": "unknown", "default-vs-classical-client": "unknown", "classical": "broken",
        "hybrid-list": "resistant/medium", "hybrid-list-vs-classical": "resistant/medium",
        "hybrid-only": "resistant/high", "hybrid-only-vs-classical": "resistant/high",
        "hybrid-only-ffdhe-vs-classical": "resistant/medium", "lowercase-comma": "resistant/medium",
        "unknown-names-only": "unknown", "unknown-then-classical": "broken", "both-empty": "unknown",
        "ffdhe-only": "broken", "tls12-cap": "broken", "tls13-excluded": "broken", "cap-only-mandatory": "unknown",
        "cap-mandatory-encrypt": "broken", "openssl-conf": "unknown", "default-keyword": "unknown",
        "default-keyword-vs-classical": "unknown", "default-minus-hybrid": "broken",
        "postfix-default-written": "resistant/medium", "tuple-syntax": "resistant/medium",
        "tuple-syntax-vs-classical": "resistant/medium", "pure-mlkem-vs-default-client": "resistant/high",
        "pure-mlkem": "resistant/high", "client-default": "unknown", "client-classical": "broken",
        "client-tls12": "broken", "client-hybrid-only": "resistant/high",
        "client-default-vs-classical-server": "unknown",
    }
    for i, h in enumerate(HANDSHAKES["handshakes"]):
        got = h["key_exchange"]
        pq = got is not None and "MLKEM" in got.upper()
        server = BASE + "".join(f"{k} = {v}\n" for k, v in h["server"].items())
        rated_server = _rated(_role(_scan(tmp_path / f"s{i}", {"main.cf": server}), "server"))
        rated = rated_server
        if h["client"].startswith("posttls-finger"):
            opts = [o.strip("'") for o in h["client"].split(" -o ")[1:]]
            client = BASE + "".join(f"smtp_tls_protocols = {o[2:]}\n" if o.startswith("p:") else
                                    o.replace("=", " = ", 1) + "\n" for o in opts)
            rated = _rated(_role(_scan(tmp_path / f"c{i}", {"main.cf": client}), "client"))
            if rated_server == "broken":
                assert not pq, h["name"]
        assert rated == expected[h["name"]], h["name"]
        if rated == "broken":
            assert not pq, h["name"]
        if rated == "resistant/high":
            assert pq or got is None, h["name"]


def test_roles(tmp_path):
    def roles(text):
        return [r["role"] + ":" + ",".join(r["protocols"]) for r in postfix.roles(postfix.read_main(text))]
    assert roles("myhostname = a\n") == []  # compatibility_level 0: the client's default level is none
    assert roles("compatibility_level = 3.11\n") == ["client:smtp_tls_protocols"]
    assert roles("compatibility_level = 3.10\n") == [] and roles("compatibility_level = 3.10.9\n") == []
    assert roles("compatibility_level = 3.11.0\n") == roles("compatibility_level = 4\n") == ["client:smtp_tls_protocols"]
    assert roles("compatibility_level = level\n") == []
    assert roles("compatibility_level = 3.12\nsmtp_tls_security_level = none\n") == []
    assert roles("smtp_use_tls = yes\n") == ["client:smtp_tls_protocols"]
    assert roles("smtp_enforce_tls = yes\n") == ["client:smtp_tls_mandatory_protocols"]
    assert roles("smtp_tls_security_level = dane\n") == ["client:smtp_tls_protocols,smtp_tls_mandatory_protocols"]
    assert roles("smtp_tls_security_level = secure\n") == ["client:smtp_tls_mandatory_protocols"]
    assert roles("smtpd_tls_security_level = may\n") == ["server:smtpd_tls_protocols"]
    assert roles("smtpd_tls_security_level = encrypt\n") == ["server:smtpd_tls_mandatory_protocols"]
    assert roles("smtpd_tls_security_level = none\nsmtpd_use_tls = yes\n") == []  # the level wins
    assert roles("smtpd_use_tls = yes\n") == ["server:smtpd_tls_protocols"]
    assert roles("smtpd_enforce_tls = yes\n") == ["server:smtpd_tls_mandatory_protocols"]
    assert roles("smtpd_tls_security_level = none\nsmtpd_tls_wrappermode = yes\n") == [
        "server:smtpd_tls_mandatory_protocols"]  # wrapper mode ignores the level, as smtpd.c does
    assert roles("smtpd_tls_security_level = may # note\n") == []  # not a level: smtpd would not start


def test_findings(tmp_path):
    found = _scan(tmp_path / "a", {"main.cf": BASE + "tls_eecdh_auto_curves = X25519MLKEM768 X25519\n"
                                                      "smtp_tls_protocols = <=TLSv1.2\n"})
    got = [(f.quantum_status, f.algorithm, f.confidence, f.line, f.snippet) for f in found]
    assert got == [("resistant", "X25519MLKEM768", "medium", 5, "tls_eecdh_auto_curves = X25519MLKEM768 X25519"),
                   ("broken", "TLS 1.2 key exchange", "high", 6, "smtp_tls_protocols = <=TLSv1.2")]
    assert found[0].fix_hint.startswith("Postfix SMTP server: ") and postfix.FIX_FALLBACK in found[0].fix_hint
    assert found[1].fix_hint.startswith("Postfix SMTP client: TLS 1.3 is left out (smtp_tls_protocols = <=TLSv1.2)")
    (both,) = _scan(tmp_path / "b", {"main.cf": BASE})
    assert (both.quantum_status, both.algorithm, both.confidence, both.line) == (
        "unknown", "Postfix default TLS groups", "medium", 1)
    assert both.fix_hint == "Postfix SMTP server and client: " + postfix.FIX_DEFAULT
    (cnf,) = _scan(tmp_path / "c", {"main.cf": BASE + "tls_eecdh_auto_curves =\ntls_ffdhe_auto_groups =\n"
                                                    "tls_config_file = ${config_directory}/openssl.cnf\n"})
    assert (cnf.quantum_status, cnf.confidence) == ("unknown", "medium")
    assert cnf.algorithm == "OpenSSL default TLS groups" and "tls_config_file (${config_directory}/openssl.cnf)" in \
        cnf.fix_hint
    (none,) = _scan(tmp_path / "d", {"main.cf": BASE + "tls_eecdh_auto_curves =\ntls_ffdhe_auto_groups =\n"
                                                     "tls_config_file = none\n"})
    assert none.fix_hint.split(": ", 1)[1] == postfix.FIX_OPENSSL.format(where="its compiled-in default")
    (system,) = _scan(tmp_path / "d2", {"main.cf": BASE + "tls_eecdh_auto_curves =\ntls_ffdhe_auto_groups =\n"})
    assert system.fix_hint.split(": ", 1)[1] == postfix.FIX_OPENSSL.format(
        where="the system-wide openssl.cnf, if it sets Groups, or else its compiled-in default")
    (dflt,) = _scan(tmp_path / "d3", {"main.cf": BASE + "tls_eecdh_auto_curves =\ntls_ffdhe_auto_groups =\n"
                                                      "tls_config_file = default\n"})
    assert dflt.fix_hint == system.fix_hint
    capped = _scan(tmp_path / "d4", {"main.cf": BASE + "tls_eecdh_auto_curves = X448\nsmtpd_tls_protocols = <=TLSv1.2\n"})
    assert [(f.algorithm, f.line) for f in capped] == [("X448", 6), ("X448", 5)]  # server capped; client X448
    dane = _scan(tmp_path / "d5", {"main.cf": BASE + "smtpd_tls_security_level = none\nsmtp_tls_security_level = dane\n"
                                                    "smtp_tls_mandatory_protocols = <=TLSv1.2\n"})
    assert [(f.quantum_status, f.confidence, f.line) for f in dane] == [("broken", "medium", 7)]
    (unres,) = _scan(tmp_path / "e", {"main.cf": BASE + "tls_eecdh_auto_curves = $my_curves\n"})
    assert (unres.quantum_status, unres.confidence, unres.fix_hint.split(": ", 1)[1]) == (
        "unknown", "low", postfix.FIX_UNRESOLVED)
    quiet = _scan(tmp_path / "f", {"main.cf": BASE}, snippets=False)
    assert [f.snippet for f in quiet] == [None]
    assert _scan(tmp_path / "g", {"main.cf": "myhostname = a\n"}) == []  # no TLS in either role


def test_judge_groups():
    j = lambda e, f=None: postfix.judge_groups(e, f)[:3]
    assert j("X25519MLKEM768", "") == ("resistant", "X25519MLKEM768", "high")
    assert j("X25519MLKEM768") == ("resistant", "X25519MLKEM768", "medium")  # ffdhe unset: build-dependent
    assert postfix.judge_groups("X25519MLKEM768", None)[3] == postfix.FIX_FFDHE_UNSET
    assert j("X25519MLKEM768 ffdhe2048", "") == ("resistant", "X25519MLKEM768", "medium")
    assert j("x25519mlkem768, mlkem1024", "") == ("resistant", "x25519mlkem768", "high")
    assert j("X25519MLKEM768 GC256A", "") == ("resistant", "X25519MLKEM768", "medium")  # a name not in OpenSSL 3.5
    assert j("?*SecP384r1MLKEM1024/?*X25519", "") == ("resistant", "SecP384r1MLKEM1024", "medium")
    assert j("DEFAULT") == ("unknown", "OpenSSL DEFAULT TLS groups", "medium")
    assert j("DEFAULT:-X25519MLKEM768") == ("broken", "OpenSSL DEFAULT TLS groups", "medium")
    assert j("DEFAULT -x25519mlkem768 X448") == ("broken", "X448", "medium")
    assert j("X25519MLKEM768 X25519 -X25519", "") == ("resistant", "X25519MLKEM768", "high")
    assert j("X25519MLKEM768 -X25519MLKEM768 X25519", "") == ("broken", "X25519", "high")
    assert j("", "ffdhe2048") == ("broken", "ffdhe2048", "high")
    assert j("P-256 brainpoolP256r1tls13", "") == ("broken", "P-256", "high")
    assert j("foo bar") == ("unknown", "Postfix default TLS groups", "medium")
    assert postfix.judge_groups("foo", None)[3] == postfix.FIX_UNKNOWN_NAMES
    assert postfix.FIX_UNKNOWN_NAMES.endswith("`postconf -d tls_eecdh_auto_curves` on the host.")
    # eecdh unset: its build-dependent default still applies, whatever ffdhe says
    assert postfix.judge_groups(None, "") == postfix.judge_groups(None, "ffdhe2048") == (
        "unknown", "Postfix default TLS groups", "medium", postfix.FIX_DEFAULT)
    assert postfix.judge_groups("", None) == ("unknown", "TLS groups", "medium", postfix.FIX_EECDH_EMPTY)


def test_master_cf(tmp_path):
    main = BASE + "tls_eecdh_auto_curves = X25519MLKEM768 X25519\ntls_ffdhe_auto_groups =\n"
    master = ("smtp      inet  n       -       y       -       -       smtpd\n"
              "submission inet n       -       y       -       -       smtpd\n"
              "  -o syslog_name=postfix/submission\n"
              "  -o smtpd_tls_security_level=encrypt\n"
              "  -o { smtpd_tls_mandatory_protocols = <=TLSv1.2 }\n"
              "submissions inet n - y - - smtpd -o smtpd_tls_wrappermode=yes -otls_eecdh_auto_curves=X25519MLKEM768\n"
              "relay     unix  -       -       y       -       -       smtp\n"
              "  -o smtp_tls_security_level=none\n"
              "out       unix  -       -       y       -       -       smtp -o tls_eecdh_auto_curves=X25519\n"
              "pickup    unix  n       -       y       60      1       pickup -o tls_eecdh_auto_curves=X25519\n")
    found = [f for f in _scan(tmp_path / "a", {"main.cf": main, "master.cf": master}) if f.path == "master.cf"]
    got = [(f.line, f.quantum_status, f.algorithm, f.confidence, f.fix_hint.split(":")[0]) for f in found]
    assert got == [
        (2, "broken", "TLS 1.2 key exchange", "high", "Postfix master.cf service submission (smtpd)"),
        (6, "resistant", "X25519MLKEM768", "high", "Postfix master.cf service submissions (smtpd)"),
        (9, "broken", "X25519", "high", "Postfix master.cf service out (smtp)"),
    ]
    alone = _scan(tmp_path / "b", {"master.cf": master})
    assert [(f.line, f.quantum_status, f.confidence) for f in alone] == [
        (2, "broken", "high"), (6, "resistant", "medium"), (9, "broken", "high")]
    lean = _scan(tmp_path / "c", {"master.cf": "submission inet n - y - - smtpd -o smtpd_tls_security_level=encrypt\n"})
    assert [(f.quantum_status, f.confidence) for f in lean] == [("unknown", "low")]
    assert all("No main.cf was found" in f.fix_hint for f in alone)
    assert postfix._service("smtp inet n - n - - smtpd -v -o smtpd_tls_security_level=encrypt -o")["opts"] == {
        "smtpd_tls_security_level": "encrypt"}
    assert postfix._service("smtp inet n - n - - smtpd --x=1 -o syslog_name=a} -o {b=c}")["opts"] == {
        "syslog_name": "a}", "b": "c"}
    tls12 = _scan(tmp_path / "d", {"master.cf": "submission inet n - y - - smtpd -o smtpd_tls_protocols=<=TLSv1.2\n"})
    assert [(f.quantum_status, f.confidence) for f in tls12] == [("broken", "high")]
    assert postfix._service("smtp inet n - n - - notadaemon") is None
    assert postfix._service("smtp bogus n - n - - smtpd") is None


def test_kind(tmp_path):
    assert postfix.kind(Path("main.cf"), "myhostname = a\n") == "main"
    assert postfix.kind(Path("main.cf"), "foo = bar\n") is None
    assert postfix.kind(Path("master.cf"), "smtp inet n - n - - smtpd\n") == "master"
    assert postfix.kind(Path("master.cf"), "# nothing\n") is None
    assert postfix.kind(Path("other.cf"), "myhostname = a\n") is None
    assert _scan(tmp_path, {"app.cf": "smtpd_tls_security_level = may\n"}) == []


def test_edge_demo():
    ex = Path(__file__).resolve().parents[1] / "examples" / "tls"
    got = {d: [(f.path, f.line, f.quantum_status, f.algorithm, f.confidence) for f in
               config.scan(ex / d) if f.rule_id == "qr.cfg.postfix-kex"] for d in ("edge", "edge-fixed", "edge-rollback")}
    assert got["edge"] == [("postfix/main.cf", 14, "broken", "X25519", "high"),
                           ("postfix/master.cf", 3, "broken", "X25519", "high")]
    assert got["edge-fixed"] == got["edge-rollback"] == [
        ("postfix/main.cf", 14, "resistant", "X25519MLKEM768", "medium"),
        ("postfix/master.cf", 3, "resistant", "X25519MLKEM768", "medium")]
