"""Cipher lists in nginx, Apache, HAProxy and OpenSSL configuration.

The reader's meaning of each cipher string was checked against OpenSSL's own: the expectations
below follow ``openssl ciphers -s -v`` (OpenSSL 3.0) and its source (ssl/ssl_ciph.c, ssl/s3_lib.c,
ssl/ssl_cert.c), and the last test compares the two directly when an openssl binary is present.
"""

import random
import re
import shutil
import subprocess

import pytest

from qready.scanners import config
from qready.scanners.ciphers import _A, evaluate


def kinds(spec):
    return evaluate(spec)["kinds"]


# Lists that must stay quiet: no static RSA, anonymous, NULL or weak suites left in them.
@pytest.mark.parametrize("spec", [
    "ECDHE+AESGCM:ECDHE+CHACHA20:DHE+AESGCM",
    "ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:DHE-RSA-AES256-GCM-SHA384",
    "EECDH+CHACHA20:EECDH+AES",                   # EECDH and AES meet only in ECDHE suites
    "kEECDH+AESGCM+AES128:kEDH+AESGCM+AES128:!aNULL",
    "HIGH:!aNULL:!kRSA:!MD5",
    "HIGH:!RSA:!aNULL",                           # RSA means static RSA (kRSA and aRSA)
    "!kRSA:HIGH:kRSA:!aNULL:!eNULL",              # ! removes for good: a later kRSA adds nothing
    "ALL:@SECLEVEL=3",                            # level 3 keeps only forward-secret suites
    "@SECLEVEL=3:ALL",                            # wherever it stands
    "HIGH@SECLEVEL=3",                            # glued to a word
    "DEFAULT@SECLEVEL=3",
    "SUITEB128:ALL",                              # a leading SUITEB keyword: ECDHE-ECDSA only
    "TLS_AES_256_GCM_SHA384:TLS_CHACHA20_POLY1305_SHA256",  # TLS 1.3 names are not read here
    "PROFILE=SYSTEM",                             # a distribution keyword, unknown: claim nothing
    "HIGH:kRSA:-kRSA:!aNULL:!eNULL",
    "ECDHE+AESGCM:+kRSA:+aNULL",                  # + only moves suites already in the list
])
def test_quiet_lists(spec):
    assert kinds(spec) == {}


def test_static_rsa():
    assert kinds("HIGH:!aNULL:!MD5") == {"kRSA": "broad"}           # nginx's built-in default
    assert kinds("DEFAULT") == {"kRSA": "broad"}
    assert kinds("DEFAULT@SECLEVEL=2") == {"kRSA": "broad"}           # levels 1 and 2 keep it
    assert kinds("ECDHE-RSA-AES128-GCM-SHA256:AES128-GCM-SHA256") == {"kRSA": "named"}
    assert kinds("kRSA+AESGCM") == {"kRSA": "named"}
    assert kinds("-kRSA:HIGH:!aNULL") == {"kRSA": "broad"}          # - removes only until re-added
    assert evaluate("ALL:!aNULL")["source"]["kRSA"] == "ALL"


def test_default_is_special_only_at_the_start():
    assert kinds("DEFAULT:ADH-AES128-SHA") == {"kRSA": "broad"}      # DEFAULT bans anonymous for good
    assert kinds("ADH-AES128-SHA:DEFAULT") == {"ADH": "named"}       # elsewhere DEFAULT matches nothing
    assert kinds("ECDHE+AESGCM:DEFAULT") == {}


def test_anonymous_and_null():
    assert kinds("HIGH:!ADH:!MD5") == {"kRSA": "broad", "AECDH": "broad"}  # ADH leaves AECDH in
    assert kinds("aNULL:@SECLEVEL=0") == {"ADH": "named", "AECDH": "named", "NULL": "broad"}
    # Level 1 refuses anonymous and NULL suites (and single DES, export); 3DES and RC4 stay.
    assert kinds("ALL:COMPLEMENTOFALL:@SECLEVEL=1") == {"kRSA": "broad", "3DES": "broad", "RC4": "broad"}
    # kRSA also brings the static-RSA NULL suites (NULL-SHA); a later !kRSA removes them in
    # OpenSSL, but here NULL stays: a known over-report, never a miss.
    assert kinds("HIGH:kRSA:!kRSA:!aNULL") == {"NULL": "broad"}
    assert kinds("ALL:!aNULL:!eNULL:!MEDIUM:!LOW:!EXPORT") == {"kRSA": "broad"}


def test_seclevel_details():
    # After an @command OpenSSL drops the rest of the word: this is level 0.
    assert evaluate("ALL:@SECLEVEL=0@SECLEVEL=1")["seclevel"] == 0
    # A command glued to a word OpenSSL may not know (RC4 is absent from many builds) is taken
    # only when it reports more.
    assert "kRSA" in kinds("ALL:RC4@SECLEVEL=3")
    assert evaluate("ALL:@SECLEVEL=3:RC4@SECLEVEL=0")["seclevel"] == 0


def test_weak_ciphers():
    assert kinds("HIGH:MEDIUM:!aNULL:!MD5") == {"kRSA": "broad", "3DES": "named", "RC4": "named"}
    assert evaluate("HIGH:MEDIUM:!aNULL")["source"]["3DES"] == "MEDIUM"
    assert kinds("HIGH:MEDIUM:!aNULL:!MD5:!RC4:!3DES") == {"kRSA": "broad"}
    assert kinds("DES-CBC3-SHA") == {"3DES": "named", "kRSA": "possibly named"}
    assert kinds("RC4+RSA") == {"RC4": "named", "kRSA": "possibly named"}   # RC4-SHA, RC4-MD5
    assert kinds("EECDH+aRSA+RC4") == {"RC4": "named"}
    assert kinds("ALL:!EXPORT56")["EXPORT"] == "broad"                       # EXPORT40 remains
    assert "EXPORT" not in kinds("ALL:!EXPORT")
    # Only named weak ciphers, or those from ALL, MEDIUM or COMPLEMENTOFDEFAULT, are reported.
    assert kinds("kEECDH:kEDH:!aNULL:!eNULL") == {}
    assert kinds("HIGH:MEDIUM:@SECLEVEL=2") == {"kRSA": "broad", "3DES": "named"}  # level 2 refuses RC4
    assert kinds("ALL:@SECLEVEL=1").keys() == {"kRSA", "3DES", "RC4"}


def _scan(tmp_path, name, text):
    root = tmp_path / name.replace("/", "_")  # one scan root per file
    path = root / name
    path.parent.mkdir(parents=True)
    path.write_text(text)
    return [f for f in config.scan(root) if "cipher" in f.rule_id]


def test_nginx(tmp_path):
    found = _scan(tmp_path, "nginx/site.conf", (
        "server {\n"
        "    listen 443 ssl;\n"
        "    # ssl_ciphers RC4:HIGH;\n"
        "    ssl_ciphers 'HIGH:!aNULL:!MD5';\n"
        "    proxy_ssl_ciphers ECDHE+AESGCM;\n"
        "}\n"))
    assert [(f.rule_id, f.line, f.confidence, f.quantum_status, f.primitive) for f in found] == [
        ("qr.cfg.tls-cipher-rsa-kex", 4, "high", "broken", "pke")]
    assert found[0].fix_hint.startswith("HIGH brings in static RSA key exchange suites. Allows static RSA")
    assert found[0].params is None
    assert "!kRSA" in found[0].fix_hint and "X25519MLKEM768" in found[0].fix_hint


def test_apache_adds_its_own_exclusions(tmp_path):
    # mod_ssl appends :!aNULL:!eNULL:!EXP, so HIGH brings no anonymous suites here (it does in nginx).
    found = _scan(tmp_path, "apache/ssl.conf", (
        "SSLCipherSuite HIGH:MEDIUM:!MD5:!RC4:!3DES\n"
        "SSLProxyCipherSuite SSL ALL\n"
        "SSLCipherSuite TLSv1.3 TLS_AES_256_GCM_SHA384:HIGH\n"))  # a TLS 1.3 list: not read here
    # ALL brings 3DES and RC4 on builds with weak ciphers, single DES before OpenSSL 1.1.0; the
    # appended !EXP removes export suites.
    assert {(f.rule_id, f.line, f.confidence) for f in found} == {
        ("qr.cfg.tls-cipher-rsa-kex", 1, "high"), ("qr.cfg.tls-cipher-rsa-kex", 2, "high"),
        ("qr.cfg.tls-cipher-des", 2, "low"), ("qr.cfg.tls-cipher-3des", 2, "low"),
        ("qr.cfg.tls-cipher-rc4", 2, "low")}
    nginx = _scan(tmp_path, "nginx/ssl.conf", "ssl_ciphers HIGH:!MD5;\n")
    assert [f.rule_id for f in nginx] == ["qr.cfg.tls-cipher-rsa-kex", "qr.cfg.tls-cipher-anon"]
    assert nginx[1].confidence == "low"  # OpenSSL 1.1.0+ refuses anonymous suites at level 1


def test_openssl_and_haproxy(tmp_path):
    found = _scan(tmp_path, "etc/openssl.cnf", (
        "[system_default_sect]\n"
        "MinProtocol = TLSv1.2\n"
        "CipherString = DEFAULT@SECLEVEL=2\n"))
    assert [(f.rule_id, f.line) for f in found] == [("qr.cfg.tls-cipher-rsa-kex", 3)]
    assert _scan(tmp_path, "etc2/openssl.cnf", "CipherString = DEFAULT@SECLEVEL=3\n") == []
    found = _scan(tmp_path, "haproxy/haproxy.cfg", (
        "global\n"
        "    ssl-default-bind-ciphers ECDHE+AESGCM:ECDHE+CHACHA20\n"
        "    ssl-default-bind-ciphersuites TLS_AES_128_GCM_SHA256\n"
        "frontend www\n"
        "    bind :443 ssl crt /etc/haproxy/site.pem ciphers AES128-SHA:ECDHE+AESGCM\n"))
    assert [(f.rule_id, f.line) for f in found] == [("qr.cfg.tls-cipher-rsa-kex", 5)]
    assert found[0].fix_hint.startswith("AES128-SHA brings in static RSA key exchange suites.")
    found = _scan(tmp_path, "nginx2/x.conf", "ssl_conf_command CipherString ALL:!aNULL:!EXPORT:!LOW;\n")
    assert [f.rule_id for f in found] == ["qr.cfg.tls-cipher-rsa-kex", "qr.cfg.tls-cipher-3des",
                                          "qr.cfg.tls-cipher-rc4"]


def test_build_dependent_static_rsa_is_less_certain(tmp_path):
    found = _scan(tmp_path, "a/site.conf", "ssl_ciphers ECDHE+AESGCM:RC4+RSA:@SECLEVEL=1;\n")
    assert [(f.rule_id, f.confidence) for f in found] == [
        ("qr.cfg.tls-cipher-rsa-kex", "medium"), ("qr.cfg.tls-cipher-rc4", "medium")]
    assert found[0].fix_hint.startswith("RC4+RSA brings in static RSA key exchange suites on OpenSSL builds "
                                        "that have such suites.")
    found = _scan(tmp_path, "b/site.conf", "ssl_ciphers ECDHE+AESGCM:MEDIUM:!aNULL;\n")
    assert [(f.rule_id, f.confidence) for f in found] == [
        ("qr.cfg.tls-cipher-rsa-kex", "low"), ("qr.cfg.tls-cipher-3des", "low"),
        ("qr.cfg.tls-cipher-rc4", "low")]  # MEDIUM is empty in a default 1.1.1 or 3.x build
    found = _scan(tmp_path, "c/site.conf", "ssl_ciphers ECDHE+AESGCM:DES-CBC3-SHA:!aNULL;\n")
    assert [(f.rule_id, f.confidence) for f in found] == [
        ("qr.cfg.tls-cipher-rsa-kex", "medium"), ("qr.cfg.tls-cipher-3des", "medium")]


def test_tls13_only_lowers_confidence(tmp_path):
    found = _scan(tmp_path, "nginx/site.conf", "ssl_protocols TLSv1.3;\nssl_ciphers HIGH:!aNULL;\n")
    assert [(f.rule_id, f.confidence) for f in found] == [("qr.cfg.tls-cipher-rsa-kex", "low")]
    assert found[0].fix_hint.startswith("Line 1 allows only TLS 1.3")
    assert "HIGH brings in static RSA" in found[0].fix_hint
    found = _scan(tmp_path, "haproxy/h.cfg", (
        "global\n    ssl-default-bind-options ssl-min-ver TLSv1.3\n    ssl-default-bind-ciphers HIGH\n"))
    assert {f.confidence for f in found} == {"low"}
    found = _scan(tmp_path, "nginx2/site.conf", "ssl_protocols TLSv1.2 TLSv1.3;\nssl_ciphers HIGH:!aNULL;\n")
    assert [f.confidence for f in found] == ["high"]


OPENSSL = shutil.which("openssl")


def _openssl(spec):
    """Kinds left in the list by the local OpenSSL, or None if it rejects the string."""
    args = [OPENSSL, "ciphers", "-v"] + (["-s"] if "@SECLEVEL" in spec else []) + [spec]
    run = subprocess.run(args, capture_output=True, text=True)
    if run.returncode:
        return None
    out = set()
    for line in run.stdout.splitlines():
        name, *fields = line.split()
        d = dict(f.split("=", 1) for f in fields if "=" in f)
        if name.startswith("TLS_"):
            continue
        if d.get("Enc") == "None":
            out.add("NULL")
        elif d.get("Au") == "None":
            out.add("ADH" if d.get("Kx") == "DH" else "AECDH")
        elif d.get("Kx") == "RSA":
            out.add("kRSA")
    return out


@pytest.mark.skipif(OPENSSL is None, reason="no openssl binary")
def test_agrees_with_openssl():
    """Static RSA, anonymous and NULL suites: never missed, and exact on real-world lists."""
    tracked = {"kRSA", "ADH", "AECDH", "NULL"}
    real = ["HIGH:!aNULL:!MD5", "DEFAULT", "ALL:!aNULL:!eNULL", "HIGH:MEDIUM:!aNULL:!MD5:!RC4",
            "EECDH+AESGCM:EDH+AESGCM", "ECDH+AESGCM:DH+AESGCM:RSA+AESGCM:!aNULL:!MD5:!DSS",
            "ALL:!kRSA", "HIGH:-kRSA:AES128-SHA", "AES:!ADH", "kEECDH+AESGCM+AES128:kEDH+AESGCM+AES128",
            "ECDHE-ECDSA-AES128-GCM-SHA256:AES128-GCM-SHA256:AES256-SHA:DES-CBC3-SHA",
            "DEFAULT:@SECLEVEL=2", "HIGH:!aNULL:!MD5:@SECLEVEL=3", "aNULL:@SECLEVEL=0", "SUITEB128:ALL"]
    rng = random.Random(5)
    words = [a for a in _A if _openssl(a) is not None]
    def rand():
        toks = [rng.choice(["", "", "!", "-", "+"]) + ("+".join(rng.sample(words, 2)) if rng.random() < 0.2
                                                       else rng.choice(words)) for _ in range(rng.randint(1, 4))]
        if rng.random() < 0.2:
            toks.insert(rng.randint(0, len(toks)), f"@SECLEVEL={rng.randint(0, 3)}")
        return ":".join(toks)
    for spec in real + [rand() for _ in range(300)]:
        theirs = _openssl(spec)
        if theirs is None:
            continue
        ev = evaluate(spec)["kinds"]
        ours = {k for k in ev if k in tracked}
        assert theirs <= ours, spec                                   # nothing missed
        if spec in real:
            sure = {k for k in ours if ev[k] in ("named", "broad")}
            assert sure == theirs, spec


def test_min_protocol_through_conf_command(tmp_path):
    (tmp_path / "a.conf").write_text("ssl_conf_command MinProtocol TLSv1;\nSSLOpenSSLConfCmd MinProtocol TLSv1.2\n")
    assert [(f.rule_id, f.line) for f in config.scan(tmp_path)] == [("qr.cfg.legacy-tls", 1)]


def test_tls_example():
    from pathlib import Path
    ex = Path(__file__).resolve().parent.parent / "examples" / "tls"
    got = {(f.path, f.line, f.rule_id, f.confidence) for f in config.scan(ex / "edge")}
    assert got == {
        ("nginx/gateway.conf", 8, "qr.cfg.tls-cipher-rsa-kex", "high"),
        ("nginx/gateway.conf", 9, "qr.cfg.tls-groups", "medium"),
        ("nginx/admin.conf", 8, "qr.cfg.tls-groups", "high"),
        ("apache/partners.conf", 6, "qr.cfg.tls-cipher-rsa-kex", "high"),
        ("apache/partners.conf", 6, "qr.cfg.tls-cipher-3des", "low"),
        ("apache/partners.conf", 6, "qr.cfg.tls-cipher-rc4", "low"),
        ("apache/partners.conf", 7, "qr.cfg.tls-groups", "medium"),
        ("haproxy/haproxy.cfg", 12, "qr.cfg.tls-cipher-rsa-kex", "high"),
        ("postfix/main.cf", 14, "qr.cfg.postfix-kex", "high"),  # the mail relay (tests/test_postfix.py)
        ("postfix/master.cf", 3, "qr.cfg.postfix-kex", "high"),
        ("dovecot/dovecot.conf", 14, "qr.cfg.dovecot-kex", "high"),  # its mailboxes (tests/test_dovecot.py)
        ("postgresql/postgresql.conf", 7, "qr.cfg.postgres-kex", "high"),  # the partner portal's database, 16
        ("postgresql/postgresql.conf", 7, "qr.cfg.postgres-ciphers-default", "medium"),  # (tests/test_postgres.py)
        ("redis/redis.conf", 5, "qr.cfg.redis-kex", "medium"),  # its session cache, Redis 7.2 (tests/test_redis.py)
        ("redis/redis.conf", 5, "qr.cfg.redis-ciphers-default", "medium"),
        ("lighttpd/lighttpd.conf", 13, "qr.cfg.lighttpd-kex", "high"),  # its downloads host (tests/test_lighttpd.py)
    }
    fixed = config.scan(ex / "edge-fixed")
    assert {(f.rule_id, f.quantum_status, f.confidence) for f in fixed} == {
        ("qr.cfg.tls-groups", "resistant", "high"), ("qr.cfg.postfix-kex", "resistant", "medium"),
        ("qr.cfg.dovecot-kex", "resistant", "medium"), ("qr.cfg.postgres-kex", "resistant", "medium"),
        ("qr.cfg.redis-kex", "resistant", "medium"), ("qr.cfg.lighttpd-kex", "resistant", "medium")}


def _tree(tmp_path, files):
    for name, text in files.items():
        (tmp_path / name).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / name).write_text(text)
    return sorted((f.path, f.line, f.confidence) for f in config.scan(tmp_path)
                  if f.rule_id == "qr.cfg.tls-ciphers-default")


SITE = "server {\n    listen 80;\n    listen 443 ssl;\n    ssl_certificate /etc/ssl/a.crt;\n}\n"


def test_nginx_default_cipher_list(tmp_path):
    # No ssl_ciphers anywhere: nginx's built-in HIGH:!aNULL:!MD5 applies, and it allows static RSA.
    assert _tree(tmp_path / "a", {"sites/a.conf": SITE}) == [("sites/a.conf", 3, "medium")]
    (f,) = [f for f in config.scan(tmp_path / "a") if f.rule_id == "qr.cfg.tls-ciphers-default"]
    assert (f.algorithm, f.primitive, f.quantum_status) == ("RSA key exchange", "pke", "broken")
    assert "HIGH:!aNULL:!MD5" in f.fix_hint and "dismiss" in f.fix_hint
    # A list in the same file, in nginx.conf at the top, or in the same top-level folder covers it.
    assert _tree(tmp_path / "b", {"a.conf": SITE.replace("}", "ssl_ciphers ECDHE+AESGCM;\n}")}) == []
    assert _tree(tmp_path / "c", {"nginx.conf": "http {\n ssl_ciphers HIGH:!kRSA;\n}\n", "sites/a.conf": SITE}) == []
    assert _tree(tmp_path / "d", {"sites/tls.conf": "ssl_ciphers HIGH:!kRSA;\n", "sites/a.conf": SITE}) == []
    assert _tree(tmp_path / "e", {"a.conf": SITE + "ssl_conf_command CipherString ECDHE+AESGCM;\n"}) == []
    # A list in another top-level folder does not; nor does a proxy (client-side) list.
    assert _tree(tmp_path / "f", {"other/tls.conf": "ssl_ciphers HIGH:!kRSA;\n", "sites/a.conf": SITE}) == [
        ("sites/a.conf", 3, "medium")]
    assert _tree(tmp_path / "g", {"a.conf": SITE + "proxy_ssl_ciphers ECDHE+AESGCM;\n"}) == [("a.conf", 3, "medium")]
    # TLS 1.3 only, Apache (its default is the TLS library's, not nginx's) and HAProxy stay quiet.
    assert _tree(tmp_path / "h", {"a.conf": SITE + "ssl_protocols TLSv1.3;\n"}) == []
    assert _tree(tmp_path / "i", {"a.conf": "<VirtualHost *:443>\nSSLEngine on\nSSLCertificateFile /x.crt\n"
                                            "</VirtualHost>\n"}) == []
    assert _tree(tmp_path / "j", {"h.cfg": "frontend f\n    bind :443 ssl crt /x.pem\n"}) == []


def test_nginx_default_per_file_and_apache_listen(tmp_path):
    a = tmp_path / "a.conf"
    a.write_text(SITE.replace("}", "ssl_ciphers ECDHE+AESGCM;\n}"))
    assert not [f for f in config.scan_file(tmp_path, a) if f.rule_id == "qr.cfg.tls-ciphers-default"]
    # Apache's Listen takes any protocol word; "ssl" there is not an nginx server.
    assert _tree(tmp_path / "k", {"a.conf": "Listen 8443 ssl\n<VirtualHost *:8443>\nSSLEngine on\n"
                                            "</VirtualHost>\n"}) == []


def test_a_listen_ssl_line_alone_is_read(tmp_path):
    only_listen = "http {\n    server {\n        listen *:443 default_server ssl;\n    }\n}\n"
    assert _tree(tmp_path / "a", {"foo.conf": only_listen}) == [("foo.conf", 3, "medium")]
    assert _tree(tmp_path / "b", {"foo.conf": only_listen.replace(" ssl;", ";") + "# listen 443 ssl;\n"}) == []
