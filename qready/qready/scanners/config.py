"""Configuration scanner: SSH and TLS settings that decide key exchange whatever the code does.

Reads OpenSSH server and client configs, nginx, Apache httpd and OpenSSL config files. It
reports the key exchange groups, host keys and protocol floors they set, and also flags where
nothing is set. In that case the result depends on the installed version, which this scanner
cannot see.
"""

from __future__ import annotations

import re
from pathlib import Path

from ..models import Finding
from ..rules import FIX_KEX, FIX_SIGN, FIX_TLS
from . import MAX_FILE_BYTES, iter_files, looks_like_test, rel_path, sha384_hex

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


def _legacy_protocols(key: str, value: str) -> list[str]:
    tokens = [t.lower() for t in value.split()]
    if key == "sslprotocol":  # Apache: all, +TLSv1, -TLSv1.1 ...
        enabled: set[str] = set()
        for t in tokens:
            name = t.lstrip("+-")
            if name == "all":
                group = {"tlsv1", "tlsv1.1", "tlsv1.2", "tlsv1.3"}
                enabled = enabled - group if t.startswith("-") else enabled | group
            elif t.startswith("-"):
                enabled.discard(name)
            else:
                enabled.add(name)
        return sorted(enabled & LEGACY_TLS)
    if key == "minprotocol":  # OpenSSL: the floor
        return [value] if value.lower() in LEGACY_TLS else []
    return [t for t in value.split() if t.lower() in LEGACY_TLS]  # nginx ssl_protocols


_GROUP_KEYS = {"ssl_ecdh_curve", "groups", "curves", "ecdhparameters"}
_PROTOCOL_KEYS = {"ssl_protocols", "sslprotocol", "minprotocol"}
_TLS_ON = {"ssl_certificate", "sslcertificatefile", "listen"}


def _scan_tls(out: _Out, text: str):
    groups_set, first_tls_line = False, None
    for no, key, value in _lines(text):
        if key in ("ssl_conf_command", "sslopensslconfcmd"):
            sub = value.split(None, 1)
            if len(sub) == 2 and sub[0].lower() in ("groups", "curves", "ecdhparameters"):
                key, value = sub[0].lower(), sub[1]
            else:
                continue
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
    if first_tls_line and not groups_set:
        out.add("qr.cfg.tls-groups-default", "TLS default key exchange", "key-agree", "unknown", None,
                first_tls_line, FIX_TLS_DEFAULT, confidence="medium")


_TLS_HINT = re.compile(r"^\s*(?:ssl_\w+|SSL(?:Engine|Protocol|CertificateFile|OpenSSLConfCmd)\b|Groups\s*=|Curves\s*=|MinProtocol\s*=)",
                       re.M | re.I)


def scan_file(root: Path, path: Path, snippets: bool = True) -> list[Finding]:
    ssh = _is_ssh(path)
    if not ssh and path.suffix.lower() not in _TLS_SUFFIXES:
        return []
    raw = path.read_bytes()
    if len(raw) > MAX_FILE_BYTES or b"\x00" in raw[:4096]:
        return []
    text = raw.decode("utf-8", errors="replace")
    out = _Out(root, path, raw, text, snippets)
    if ssh:
        _scan_ssh(out, text, is_server=path.name == "sshd_config")
    elif _TLS_HINT.search(text):
        _scan_tls(out, text)
    return out.items


def scan(root: Path, snippets: bool = True) -> list[Finding]:
    findings: list[Finding] = []
    for path in iter_files(root):
        findings.extend(scan_file(root, path, snippets))
    # A drop-in (sshd_config.d/*.conf) that sets KexAlgorithms overrides the main file's default.
    if any(f.rule_id == "qr.cfg.ssh-kex" and "sshd_config" in f.path for f in findings):
        findings = [f for f in findings if f.rule_id != "qr.cfg.ssh-kex-default"]
    # TLS settings are often split across included files (a certificate file and a policy file).
    # If groups are set anywhere under the same top-level folder, a block without them inherits them.
    explicit = {_top(f.path) for f in findings if f.rule_id == "qr.cfg.tls-groups"}
    return [f for f in findings if not (f.rule_id == "qr.cfg.tls-groups-default" and _top(f.path) in explicit)]


def _top(rel: str) -> str:
    return rel.split("/", 1)[0] if "/" in rel else ""
