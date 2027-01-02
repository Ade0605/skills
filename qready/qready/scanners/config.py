"""Configuration scanner: SSH and TLS settings that decide key exchange whatever the code does.

Reads OpenSSH server and client configs, nginx, Apache httpd and OpenSSL config files, VPN
configurations (strongSwan and WireGuard, scanners/vpn.py; OpenVPN, scanners/openvpn.py), mail
servers (Postfix, scanners/postfix.py; Dovecot, scanners/dovecot.py), PostgreSQL
(scanners/postgres.py), Redis and Valkey (scanners/redis.py) and lighttpd (scanners/lighttpd.py). It reports the key exchange
groups, host keys and protocol floors they set, and also flags where nothing is set. In that case
the result depends on the installed version, which this scanner cannot see.
"""

from __future__ import annotations

import re
from pathlib import Path

from ..models import Finding
from ..rules import FIX_3DES, FIX_DES, FIX_KEX, FIX_RC4, FIX_SIGN, FIX_TLS
from . import MAX_FILE_BYTES, iter_files, looks_like_test, rel_path, sha384_hex
from . import dovecot, lighttpd, openvpn, postfix, postgres, redis, vpn
from .ciphers import _RANK, evaluate as evaluate_ciphers

# Hybrid post-quantum key exchanges, as named in OpenSSH and in OpenSSL/IANA TLS group lists.
SSH_PQ_KEX = {"mlkem768x25519-sha256", "sntrup761x25519-sha512", "sntrup761x25519-sha512@openssh.com"}
TLS_PQ_GROUPS = {"x25519mlkem768", "secp256r1mlkem768", "secp384r1mlkem1024", "mlkem768", "mlkem1024", "mlkem512"}
LEGACY_TLS = {"sslv2", "sslv3", "tlsv1", "tlsv1.0", "tlsv1.1"}

FIX_SSH_KEX = ("Add mlkem768x25519-sha256 to KexAlgorithms, first in client configs since the client's order "
               "decides (OpenSSH 9.9 or later; on 8.5 to 9.8 use sntrup761x25519-sha512@openssh.com), and remove "
               "classical-only exchanges once clients support it.")
FIX_SSH_DEFAULT = ("Key exchange is left to the OpenSSH default, which is hybrid post-quantum from 9.0 "
                   "(sntrup761x25519) and uses ML-KEM (mlkem768x25519-sha256) first from 10.0. Before 9.0 "
                   "the default is classical. Confirm the installed version, or set KexAlgorithms explicitly.")
FIX_NGINX_DEFAULT_CIPHERS = (
    "No ssl_ciphers is set, so nginx uses its built-in default HIGH:!aNULL:!MD5 (NGX_DEFAULT_CIPHERS in "
    "its source), which allows static RSA key exchange in TLS 1.2: no forward secrecy, so whoever records "
    "such sessions and later recovers the server's RSA key, with a quantum computer or a leak, can decrypt "
    "them. Some distribution packages change this default, and a list set in a file outside this scan "
    "applies too: if so, dismiss this finding. Otherwise set ssl_ciphers ECDHE+AESGCM:ECDHE+CHACHA20 and "
    "offer TLS 1.3 with X25519MLKEM768.")
FIX_TLS_DEFAULT = ("Key exchange groups are left to the TLS library default: OpenSSL offers X25519MLKEM768 "
                   "by default only from 3.5. Confirm the version, or set the groups explicitly.")
FIX_FALLBACK = "Hybrid post-quantum exchange is offered, but a classical-only fallback is still allowed: remove it once all peers support the hybrid."
FIX_HOSTKEY = "SSH host keys sign with a quantum-broken algorithm. " + FIX_SIGN
FIX_DSA_HOSTKEY = "DSA host keys are already weak today, before any quantum computer: remove now. " + FIX_SIGN

_SSH_NAMES = {"sshd_config", "ssh_config"}
_SSH_DIRS = {"sshd_config.d", "ssh_config.d", ".ssh"}
_TLS_SUFFIXES = {".conf", ".cnf", ".cfg", ".config", ""}
_HOSTKEY_ALGO = (("ed25519", "Ed25519"), ("ecdsa", "ECDSA"), ("dsa", "DSA"), ("rsa", "RSA"))


def _is_ssh(path: Path) -> bool:
    return path.name in _SSH_NAMES or path.parent.name in _SSH_DIRS and (
        path.suffix == ".conf" or path.name == "config")


def _lines(text: str):
    """Yield (line number, directive lowercased, value) for each non-comment line."""
    for no, raw in enumerate(text.split("\n"), 1):
        line = raw.split("#", 1)[0].strip().rstrip(";").strip()
        if not line:
            continue
        parts = re.split(r"[\s=]+", line, maxsplit=1)
        yield no, parts[0].lower(), parts[1].strip().strip("\"'") if len(parts) > 1 else ""


def _split_list(value: str) -> list[str]:
    return [t for t in re.split(r"[\s,:]+", value) if t]


class _Out:
    def __init__(self, root: Path, path: Path, raw: bytes, text: str, snippets: bool = True):
        self.snippets = snippets
        self.rel = rel_path(root, path)
        self.digest = sha384_hex(raw)
        self.lines = text.split("\n")
        self.items: list[Finding] = []
        self.sets_server_ciphers = False  # an nginx/Apache/OpenSSL server cipher list, weak or not

    def add(self, rule_id, algorithm, primitive, status, params, line, fix, confidence="high"):
        snippet = self.lines[line - 1].strip() if line and self.snippets else None
        self.items.append(Finding(
            rule_id=rule_id, module="config", algorithm=algorithm, primitive=primitive,
            quantum_status=status, params=params, path=self.rel, line=line, confidence=confidence,
            fix_hint=fix, file_sha384=self.digest, snippet=snippet, in_tests=looks_like_test(self.rel),
        ))


def _kex_finding(out: _Out, rule_id: str, names: list[str], pq: set[str], line: int, fix: str, modifier: str = ""):
    lowered = [n.lower() for n in names]
    hybrids = [n for n in names if n.lower() in pq]
    if modifier == "-":  # removes from the default list
        if hybrids:
            out.add(rule_id, "classical key exchange", "key-agree", "broken", None, line,
                    "Removes the post-quantum hybrid from the default list. " + fix)
        return
    if modifier in ("+", "^"):  # appends or prepends to the default list
        if hybrids:
            out.add(rule_id, hybrids[0], "key-agree", "resistant", None, line,
                    "No action: a hybrid post-quantum exchange is enabled.", confidence="medium")
        else:
            out.add(rule_id, names[0] if names else "classical key exchange", "key-agree", "unknown", None, line,
                    "Adds classical exchanges to the version default. " + fix, confidence="medium")
        return
    if not hybrids:
        out.add(rule_id, names[0] if names else "classical key exchange", "key-agree", "broken", None, line, fix)
    elif all(n in pq for n in lowered):
        out.add(rule_id, hybrids[0], "key-agree", "resistant", None, line,
                "No action: only hybrid post-quantum exchanges are allowed.")
    else:
        out.add(rule_id, hybrids[0], "key-agree", "resistant", None, line, FIX_FALLBACK, confidence="medium")


def _scan_ssh(out: _Out, text: str, is_server: bool):
    kex_set = False
    for no, key, value in _lines(text):
        if key == "kexalgorithms":
            kex_set = True
            modifier = value[:1] if value[:1] in "+-^" else ""
            _kex_finding(out, "qr.cfg.ssh-kex", _split_list(value.lstrip("+-^")), SSH_PQ_KEX, no, FIX_SSH_KEX, modifier)
        elif key == "hostkey":
            name = Path(value).name.lower()
            pq = re.search(r"mldsa(44|65|87)", name)
            if pq:  # hybrid post-quantum host key, e.g. ssh_host_mldsa44_ed25519_key (OpenSSH 10.x)
                out.add("qr.cfg.ssh-hostkey", f"ML-DSA-{pq.group(1)} hybrid", "signature", "resistant", None, no,
                        "No action: hybrid post-quantum host key. Keep classical host keys only while clients need them.")
                continue
            algo = next((a for k, a in _HOSTKEY_ALGO if f"_{k}_" in name or name.endswith(f"_{k}_key")), None)
            if algo:
                out.add("qr.cfg.ssh-hostkey", algo, "signature", "broken", None, no,
                        FIX_DSA_HOSTKEY if algo == "DSA" else FIX_HOSTKEY)
    if is_server and not kex_set:
        out.add("qr.cfg.ssh-kex-default", "SSH default key exchange", "key-agree", "unknown", None, None,
                FIX_SSH_DEFAULT, confidence="medium")


def _apache_protocols(value: str) -> set[str]:
    """The protocols an Apache SSLProtocol line enables: all, +TLSv1, -TLSv1.1 ..."""
    enabled: set[str] = set()
    for t in (t.lower() for t in value.split()):
        name = t.lstrip("+-")
        if name == "all":
            group = {"tlsv1", "tlsv1.1", "tlsv1.2", "tlsv1.3"}
            enabled = enabled - group if t.startswith("-") else enabled | group
        elif t.startswith("-"):
            enabled.discard(name)
        else:
            enabled.add(name)
    return enabled


def _legacy_protocols(key: str, value: str) -> list[str]:
    if key == "sslprotocol":
        return sorted(_apache_protocols(value) & LEGACY_TLS)
    if key == "minprotocol":  # OpenSSL: the floor
        return [value] if value.lower() in LEGACY_TLS else []
    return [t for t in value.split() if t.lower() in LEGACY_TLS]  # nginx ssl_protocols


# Cipher lists (OpenSSL cipher strings). They govern TLS 1.2 and below only: TLS 1.3 suites are
# set apart (ssl_conf_command Ciphersuites, SSLCipherSuite TLSv1.3), are all AEAD and never use
# RSA key transport.
_CIPHER_KEYS = {"ssl_ciphers", "proxy_ssl_ciphers", "sslciphersuite", "sslproxyciphersuite", "cipherstring",
                "ssl-default-bind-ciphers", "ssl-default-server-ciphers"}
_HAPROXY_LINE = re.compile(r"(?:^|\s)ciphers\s+(\S+)")
_DROPPED_BY_DEFAULT = ("OpenSSL 1.1.0 and later refuse these at security level 1 and above, which is the default, "
                       "so they are offered only at @SECLEVEL=0 or by older versions and other TLS libraries")
FIX_CIPHER = {
    "kRSA": ("Allows static RSA key exchange (TLS 1.2 suites such as AES128-GCM-SHA256), chosen when a client "
             "offers no ECDHE or DHE suite the server accepts, or when the server's order puts it first. The "
             "client encrypts the session secret to the server's RSA key, so whoever records such sessions "
             "and later recovers that one key, with a quantum computer or a leak, can decrypt them all: there "
             "is no forward secrecy. Add !kRSA (or list only ECDHE suites) and offer TLS 1.3 with "
             "X25519MLKEM768."),
    "anon": ("Allows anonymous suites, which authenticate no one and are open to a man in the middle today. "
             f"{_DROPPED_BY_DEFAULT}. Add !aNULL."),
    "NULL": f"Allows suites with no encryption at all. {_DROPPED_BY_DEFAULT}. Add !eNULL.",
    "EXPORT": ("Allows export-grade suites (40- or 56-bit), broken today (FREAK, Logjam). OpenSSL removed them "
               "in 1.1.0, so they matter only on older versions or other TLS libraries. Add !EXPORT."),
    "DES": "Allows single-DES suites. OpenSSL removed them in 1.1.0. " + FIX_DES + " Add !DES.",
    "3DES": (FIX_3DES + " OpenSSL 1.1.1 and 3.x build 3DES suites only with enable-weak-ssl-ciphers, and "
             "refuse them at security level 3. Add !3DES."),
    "RC4": (FIX_RC4 + " OpenSSL 1.1.1 and 3.x build RC4 suites only with enable-weak-ssl-ciphers, and refuse "
            "them at security level 2 and above. Add !RC4."),
}
# rule, algorithm, primitive for each kind reported
_CIPHER_RULES = {
    "kRSA": ("qr.cfg.tls-cipher-rsa-kex", "RSA key exchange", "pke"),
    "anon": ("qr.cfg.tls-cipher-anon", "Anonymous key exchange", "key-agree"),
    "NULL": ("qr.cfg.tls-cipher-null", "No encryption (NULL)", "other"),
    "EXPORT": ("qr.cfg.tls-cipher-export", "Export-grade TLS", "other"),
    "DES": ("qr.cfg.tls-cipher-des", "DES", "block-cipher"),
    "3DES": ("qr.cfg.tls-cipher-3des", "Triple DES", "block-cipher"),
    "RC4": ("qr.cfg.tls-cipher-rc4", "RC4", "stream-cipher"),
}


def _cipher_confidence(kind: str, how: str, seclevel: int | None, source: str = "") -> str:
    if kind == "kRSA":  # security levels 1 and 2 keep it; level 3 removed it before this point
        return {"named": "high", "broad": "high", "possibly named": "medium"}.get(how, "low")
    if kind in ("anon", "NULL"):
        return "high" if seclevel == 0 and how in ("named", "broad") else "low"
    if kind in ("EXPORT", "DES"):
        return "low"
    # 3DES, RC4: present only in builds with weak ciphers. Naming them shows intent; MEDIUM is
    # empty in a default OpenSSL 1.1.1 or 3.x build.
    return "medium" if how == "named" and "MEDIUM" not in source.split("+") else "low"


_KIND_WORDS = {"kRSA": "static RSA key exchange", "anon": "anonymous", "NULL": "unencrypted (NULL)",
               "EXPORT": "export-grade", "DES": "single-DES", "3DES": "3DES", "RC4": "RC4"}
_HOW = {
    "named": "",
    "broad": "",
    "possibly named": " on OpenSSL builds that have such suites",
    "possible": " on OpenSSL builds that have such suites (weak ciphers enabled, or before 1.1.0)",
}


def _cipher_findings(out: _Out, spec: str, line: int, tls13_only: int | None = None):
    result = evaluate_ciphers(spec)
    kinds, source = dict(result["kinds"]), dict(result["source"])
    anon = [k for k in ("ADH", "AECDH") if k in kinds]
    if anon:
        best = max(anon, key=lambda k: _RANK[kinds[k]])
        kinds["anon"], source["anon"] = kinds[best], source[best]
    for kind in ("kRSA", "anon", "NULL", "EXPORT", "DES", "3DES", "RC4"):
        if kind in kinds:
            rule, algorithm, primitive = _CIPHER_RULES[kind]
            how = kinds[kind]
            why = f"{source[kind]} brings in {_KIND_WORDS[kind]} suites{_HOW[how]}. "
            fix, confidence = why + FIX_CIPHER[kind], _cipher_confidence(kind, how, result["seclevel"], source[kind])
            if tls13_only:
                fix = (f"Line {tls13_only} allows only TLS 1.3, which does not use this list; it matters only "
                       "where another block or a default allows TLS 1.2. " + fix)
                confidence = "low"
            out.add(rule, algorithm, primitive, "broken", None, line, fix, confidence=confidence)


# mod_ssl appends this to every SSLCipherSuite, SSLProxyCipherSuite and SSLOpenSSLConfCmd
# CipherString (ssl_engine_config.c, httpd 2.4 and trunk: "always disable null and export ciphers").
_APACHE_SUFFIX = ":!aNULL:!eNULL:!EXP"


def _cipher_spec(key: str, value: str, apache_cmd: bool = False) -> str | None:
    """The OpenSSL cipher string a directive sets, or None (not a cipher list, or TLS 1.3 only)."""
    if key in ("sslciphersuite", "sslproxyciphersuite"):
        # Apache: [protocol] cipher-spec; the protocol is SSL (TLS 1.2 and below) or TLSv1.3
        parts = value.split(None, 1)
        if len(parts) == 2:
            if parts[0] != "SSL":
                return None  # TLSv1.3 list, or a protocol Apache refuses
            value = parts[1].strip("\"'")
        return value + _APACHE_SUFFIX
    if key == "cipherstring":
        return value + (_APACHE_SUFFIX if apache_cmd else "")
    if key in _CIPHER_KEYS:
        return value
    if key in ("bind", "server", "default-server"):  # HAProxy: ... ciphers <list>
        m = _HAPROXY_LINE.search(value)
        return m.group(1) if m else None
    return None


def _allows_tls12(key: str, value: str) -> bool | None:
    """Whether a protocol directive allows TLS 1.2 or below (None: not a protocol directive)."""
    low = value.lower()
    if key == "ssl_protocols":
        return any(t in LEGACY_TLS | {"tlsv1.2"} for t in low.split())
    if key == "sslprotocol":
        return bool(_apache_protocols(value) & (LEGACY_TLS | {"tlsv1.2"}))
    if key == "minprotocol":
        return low != "tlsv1.3"
    if key in ("ssl-default-bind-options", "ssl-default-server-options", "bind", "server", "default-server"):
        # HAProxy: ... ssl-min-ver TLSv1.3 ... or force-tlsv13
        m = re.search(r"(?:^|\s)ssl-min-ver\s+(\S+)", value, re.I)
        if m:
            return m.group(1).lower() != "tlsv1.3"
        if re.search(r"(?:^|\s)force-tlsv13(?:\s|$)", value, re.I):
            return False
    return None


_GROUP_KEYS = {"ssl_ecdh_curve", "groups", "curves", "ecdhparameters"}
_PROTOCOL_KEYS = {"ssl_protocols", "sslprotocol", "minprotocol"}
_TLS_ON = {"ssl_certificate", "sslcertificatefile", "listen"}


def _scan_tls(out: _Out, text: str):
    groups_set, first_tls_line = False, None
    apache, nginx_line = False, None
    cipher_lines: list[tuple[int, str]] = []
    protocol_rules: list[tuple[int, bool]] = []
    for no, key, value in _lines(text):
        apache_cmd = key == "sslopensslconfcmd"
        if key in ("ssl_conf_command", "sslopensslconfcmd"):
            sub = value.split(None, 1)
            if len(sub) == 2 and sub[0].lower() in ("groups", "curves", "ecdhparameters", "cipherstring",
                                                    "minprotocol"):
                key, value = sub[0].lower(), sub[1]
            else:
                continue
        spec = _cipher_spec(key, value, apache_cmd)
        if spec:
            cipher_lines.append((no, spec))
        if key in ("ssl_ciphers", "cipherstring", "sslciphersuite"):
            out.sets_server_ciphers = True
        if key in ("sslengine", "sslcertificatefile", "sslprotocol", "sslciphersuite"):
            apache = True
        if nginx_line is None and (key == "ssl_certificate" or key == "listen" and " ssl" in f" {value}"):
            nginx_line = no
        allows = _allows_tls12(key, value)
        if allows is not None:
            protocol_rules.append((no, allows))
        if key in _GROUP_KEYS:
            groups_set = True
            _kex_finding(out, "qr.cfg.tls-groups", _split_list(value), TLS_PQ_GROUPS, no, FIX_KEX)
        elif key in _PROTOCOL_KEYS:
            legacy = _legacy_protocols(key, value)
            if legacy:
                out.add("qr.cfg.legacy-tls", "TLS < 1.2", "other", "broken", None, no,
                        f"Allows {' and '.join(legacy)}. " + FIX_TLS)
        if first_tls_line is None and (key in ("ssl_certificate", "sslcertificatefile")
                                       or key == "listen" and " ssl" in f" {value}"):
            first_tls_line = no
    # A cipher list governs TLS 1.2 and below. If every protocol setting in the file allows only
    # TLS 1.3 the list may never be used, but a block without a setting still allows TLS 1.2, so
    # the findings stay, at low confidence.
    tls13_only = protocol_rules[0][0] if protocol_rules and not any(a for _, a in protocol_rules) else None
    for no, spec in cipher_lines:
        _cipher_findings(out, spec, no, tls13_only)
    if nginx_line and not apache and not out.sets_server_ciphers and not tls13_only:
        # Dropped in scan() if a cipher list is set in another file under the same folder.
        out.add("qr.cfg.tls-ciphers-default", "RSA key exchange", "pke", "broken", None, nginx_line,
                FIX_NGINX_DEFAULT_CIPHERS, confidence="medium")
    if first_tls_line and not groups_set:
        out.add("qr.cfg.tls-groups-default", "TLS default key exchange", "key-agree", "unknown", None,
                first_tls_line, FIX_TLS_DEFAULT, confidence="medium")


_TLS_HINT = re.compile(r"^\s*(?:ssl_\w+|listen\s[^;#\n]*\bssl\b|proxy_ssl_ciphers\b|SSL(?:Engine|Protocol|CertificateFile|OpenSSLConfCmd|CipherSuite|ProxyCipherSuite)\b|"
                       r"Groups\s*=|Curves\s*=|MinProtocol\s*=|CipherString\s*=|ssl-default-(?:bind|server)-ciphers\b|"
                       r"(?:bind|server|default-server)\b.*\sciphers\s)",
                       re.M | re.I)


def _scan_one(root: Path, path: Path, snippets: bool = True) -> _Out | None:
    ssh = _is_ssh(path)
    if not ssh and path.suffix.lower() not in _TLS_SUFFIXES | {".ovpn"} and path.name not in ("main.cf", "master.cf"):
        return None
    raw = path.read_bytes()
    if len(raw) > MAX_FILE_BYTES or b"\x00" in raw[:4096]:
        return None
    text = raw.decode("utf-8", errors="replace")
    out = _Out(root, path, raw, text, snippets)
    if not ssh and postfix.kind(path, text):  # Postfix main.cf and master.cf (scanners/postfix.py)
        out.items = postfix.scan_text(root, path, raw, text, snippets)
        return out
    if not ssh and dovecot.kind(path, text):  # Dovecot (scanners/dovecot.py)
        out.items, cipher_lists = dovecot.scan_text(root, path, raw, text, snippets)
        for spec, line in cipher_lists:  # ssl_cipher_list: the same TLS 1.2 suite checks as other servers
            _cipher_findings(out, spec, line)
        return out
    if not ssh and postgres.kind(path, text):  # PostgreSQL (scanners/postgres.py)
        out.items, cipher_lists = postgres.scan_text(root, path, raw, text, snippets)
        for spec, line in cipher_lists:  # ssl_ciphers: the same TLS 1.2 suite checks as other servers
            _cipher_findings(out, spec, line)
        return out
    if not ssh and lighttpd.kind(path, text):  # lighttpd (scanners/lighttpd.py)
        out.items, cipher_lists = lighttpd.scan_text(root, path, raw, text, snippets)
        for spec, line, sure in cipher_lists:  # CipherString or ssl.cipher-list, used in TLS 1.2 only
            n = len(out.items)
            _cipher_findings(out, spec, line)
            for f in out.items[n:] if not sure else ():  # only releases before 1.4.77 allow TLS 1.2 unasked
                f.fix_hint = lighttpd.NOTE_MAYBE12 + f.fix_hint
                f.confidence = "low" if f.confidence == "low" else "medium"
        return out
    if not ssh and vpn.kind(path, text):  # strongSwan and WireGuard (scanners/vpn.py)
        out.items = vpn.scan_text(root, path, raw, text, snippets)
        return out
    if not ssh and openvpn.kind(path, text):  # OpenVPN (scanners/openvpn.py)
        out.items = openvpn.scan_text(root, path, raw, text, snippets)
        return out
    if not ssh and redis.kind(path, text):  # Redis and Valkey (scanners/redis.py), after OpenVPN: both have tls-groups
        out.items, cipher_lists = redis.scan_text(root, path, raw, text, snippets)
        for spec, line in cipher_lists:  # tls-ciphers: the same TLS 1.2 suite checks as other servers
            _cipher_findings(out, spec, line)
        return out
    if ssh:
        _scan_ssh(out, text, is_server=path.name == "sshd_config")
    elif _TLS_HINT.search(text):
        _scan_tls(out, text)
    return out


def scan_file(root: Path, path: Path, snippets: bool = True) -> list[Finding]:
    out = _scan_one(root, path, snippets)
    return out.items if out else []


def scan(root: Path, snippets: bool = True) -> list[Finding]:
    findings: list[Finding] = []
    cipher_tops: set[str] = set()
    for path in iter_files(root):
        out = _scan_one(root, path, snippets)
        if out:
            findings.extend(out.items)
            if out.sets_server_ciphers:
                cipher_tops.add(_top(out.rel))
    # nginx inherits ssl_ciphers from an enclosing block, often in nginx.conf: a cipher list set
    # anywhere under the same top-level folder (or at the top) covers the server blocks there.
    findings = [f for f in findings if not (f.rule_id == "qr.cfg.tls-ciphers-default"
                                            and (_top(f.path) in cipher_tops or "" in cipher_tops))]
    # A drop-in (sshd_config.d/*.conf) that sets KexAlgorithms overrides the main file's default.
    if any(f.rule_id == "qr.cfg.ssh-kex" and "sshd_config" in f.path for f in findings):
        findings = [f for f in findings if f.rule_id != "qr.cfg.ssh-kex-default"]
    # TLS settings are often split across included files (a certificate file and a policy file).
    # If groups are set anywhere under the same top-level folder, a block without them inherits them.
    explicit = {_top(f.path) for f in findings if f.rule_id == "qr.cfg.tls-groups"}
    return [f for f in findings if not (f.rule_id == "qr.cfg.tls-groups-default" and _top(f.path) in explicit)]


def _top(rel: str) -> str:
    return rel.split("/", 1)[0] if "/" in rel else ""
