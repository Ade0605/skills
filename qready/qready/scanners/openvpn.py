"""OpenVPN configuration (client and server .ovpn and .conf files).

Read as OpenVPN reads them (src/openvpn/options_parse.c, master 2026-12-31): one option per line, a leading "--"
dropped, parameters split on spaces with "..." and '...' quoting and backslash escapes, a parameter that starts with
"#" or ";" starting a comment, and an option that is a lone "<name>" taking the lines up to "</name>" as its inline
content. Option names are matched exactly, and a later option replaces an earlier one.

In TLS mode the key exchange is TLS's, set by tls-groups (passed to the TLS library; when it is not set, the
library's own default applies). The data channel keys come out of that TLS session, so a recording of the handshake
is what a quantum computer would need. So:
- tls-groups with only post-quantum groups (the hybrids X25519MLKEM768, SecP256r1MLKEM768 and SecP384r1MLKEM1024,
  or ML-KEM alone: MLKEM512, MLKEM768, MLKEM1024) is
  resistant; with a classical group as well it is resistant with a "remove the fallback" hint; without one it is
  quantum-vulnerable;
- tls-version-max below 1.3 rules those groups out, as they are defined for TLS 1.3 only;
- tls-groups not set depends on the library: OpenSSL offers X25519MLKEM768 by default from 3.5;
- tls-crypt and tls-crypt-v2 encrypt the control channel with a pre-shared key, which OpenVPN's manual says
  "provides 'poor-man's' post-quantum security, against attackers who will never know the pre-shared key (i.e. no
  forward secrecy)". A classical key exchange with one is resistant, with medium confidence. tls-auth only
  authenticates ("It is not used to encrypt or authenticate any tunnel data"), so it changes nothing here.
Static key mode (secret) has no key exchange to break, but OpenVPN deprecated it in 2.6, disabled it by default in
2.7 and removed it in 2.8. Data channel ciphers with 64-bit blocks or DES are reported (the manual deprecates BF-CBC
and sets a renegotiation limit against SWEET32 for ciphers with blocks under 128 bits), and so is a tls-version-min
below 1.2. Inline static keys (tls-crypt, tls-crypt-v2, tls-auth, secret) are reported as stored secrets, never
shown; inline certificates and private keys are read by scanners/embedded.py.
"""

from __future__ import annotations

import re
from pathlib import Path

from ..models import Finding
from ..rules import FIX_3DES, FIX_DES
from . import looks_like_test, rel_path, sha384_hex

PQ_GROUPS = {"x25519mlkem768", "secp256r1mlkem768", "secp384r1mlkem1024", "mlkem512", "mlkem768", "mlkem1024"}
STATIC_KEY_TAGS = ("tls-crypt", "tls-crypt-v2", "tls-auth", "secret")
TLS_MODE = {"client", "server", "tls-client", "tls-server", "server-bridge"}
SPECIFIC = {"persist-tun", "persist-key", "remote-cert-tls", "tls-crypt", "tls-crypt-v2", "tls-auth", "tls-client",
            "tls-server", "data-ciphers", "data-ciphers-fallback", "nobind", "ifconfig-pool-persist",
            "verify-x509-name", "auth-user-pass", "tls-groups", "client-config-dir", "explicit-exit-notify"}

FIX_KEX = ("The TLS key exchange is classical only, so a recorded session can be decrypted once a quantum computer "
           "breaks it. Set tls-groups X25519MLKEM768:X25519 (OpenVPN with OpenSSL 3.5 or later, TLS 1.3), and "
           "X25519MLKEM768 alone once every peer supports it. Until then, tls-crypt adds a pre-shared layer.")
FIX_OK = "No action: only post-quantum TLS groups are allowed."
FIX_FALLBACK = ("A post-quantum TLS group is offered, but a classical group is still allowed: remove it once "
                "every peer supports the post-quantum group.")
FIX_DEFAULT = ("tls-groups is not set, so the TLS library's default applies: OpenSSL offers X25519MLKEM768 by "
               "default from 3.5, and earlier versions offer only classical groups. Confirm the OpenSSL version "
               "OpenVPN uses on both ends, or set tls-groups X25519MLKEM768:X25519.")
FIX_TLS12 = ("tls-version-max is below 1.3, and the post-quantum groups are defined for TLS 1.3 only, so the "
             "key exchange is classical. Remove tls-version-max and set tls-groups X25519MLKEM768:X25519.")
FIX_TLS_CRYPT = ("The TLS key exchange is classical, but tls-crypt encrypts the handshake with a pre-shared key, "
                 "which OpenVPN's manual says gives \"poor-man's\" post-quantum security against attackers who never "
                 "learn that key, with no forward secrecy: anyone who later gets the key and a quantum computer can "
                 "decrypt recordings. Also set tls-groups X25519MLKEM768:X25519 (OpenSSL 3.5 or later).")
FIX_STATIC = ("Static key mode (secret) has no public-key exchange for a quantum computer to break, but it has no "
              "forward secrecy either, and OpenVPN deprecated it in 2.6, disabled it by default in 2.7 and removed it "
              "in 2.8. Move to TLS mode with tls-groups X25519MLKEM768:X25519 and tls-crypt.")
FIX_64BIT = ("This cipher has a 64-bit block, open to SWEET32 on long sessions (OpenVPN's manual deprecates BF-CBC and "
             "forces renegotiation every 64 MB for such ciphers). Use AES-256-GCM or CHACHA20-POLY1305.")
FIX_STORED = ("An OpenVPN static key is written into this file. Keep it out of source control and shared only with "
              "the peers that need it; if this file was shared, generate a new one with openvpn --genkey.")
FIX_LEGACY_TLS = "TLS 1.0 and 1.1 are deprecated (RFC 8996). Set tls-version-min 1.2 (OpenVPN's default from 2.6)."


def parse_line(line: str) -> list[str]:
    """OpenVPN's parse_line, state for state: parameters split on spaces, "..." and '...' quoting, backslash escapes
    outside single quotes (only of a backslash, a double quote or a space), and a comment where a parameter would
    start with "#" or ";". A line OpenVPN refuses (an unclosed quote, a bad escape) gives no parameters."""
    params, cur, state, backslash = [], [], "initial", False
    for ch in line + "\0":
        out = None
        if not backslash and ch == "\\" and state != "squoted":
            backslash = True
            continue
        if state == "initial":
            if not _space(ch):
                if ch in ";#":
                    break
                if not backslash and ch == '"':
                    state = "quoted"
                elif not backslash and ch == "'":
                    state = "squoted"
                else:
                    out, state = ch, "unquoted"
        elif state == "unquoted":
            if not backslash and _space(ch):
                state = "done"
            else:
                out = ch
        elif state == "quoted":
            if not backslash and ch == '"':
                state = "done"
            else:
                out = ch
        elif state == "squoted":
            if ch == "'":
                state = "done"
            else:
                out = ch
        if state == "done":
            params.append("".join(cur))
            cur, state = [], "initial"
        if backslash and out and out != "\0" and not (out in '\\"' or _space(out)):
            return []
        backslash = False
        if out and out != "\0":
            cur.append(out)
    if state != "initial":
        return []
    if params and len(params[0]) >= 3 and params[0].startswith("--"):
        params[0] = params[0][2:]
    return params


def _space(ch: str) -> bool:
    return ch == "\0" or ch in " \t\n\v\f\r"


def read(text: str) -> list[dict]:
    """Each option: {"name", "args", "line"}; an inline block has "inline" set (its content is not kept)."""
    opts, lines, i = [], text.split("\n"), 0
    if lines and lines[0].startswith("\ufeff"):
        lines[0] = lines[0][1:]
    while i < len(lines):
        p = parse_line(lines[i])
        no = i + 1
        i += 1
        if not p:
            continue
        if len(p) == 1 and len(p[0]) > 2 and p[0][0] == "<" and p[0][-1] == ">":
            name = p[0][1:-1]
            while i < len(lines) and not lines[i].lstrip().startswith(f"</{name}>"):
                i += 1
            i += 1
            opts.append({"name": name, "args": [], "line": no, "inline": True})
            continue
        opts.append({"name": p[0], "args": p[1:], "line": no, "inline": False})
    return opts


def kind(path: Path, text: str) -> bool:
    if path.suffix.lower() == ".ovpn":
        return True
    names = set()
    for raw in text.split("\n")[:2000]:
        p = parse_line(raw)
        if p:
            if p[0] == "dev" and len(p) > 1 and re.match(r"(tun|tap)", p[1]):
                names.add("dev-tun")
            names.add(p[0].strip("<>"))
    return "dev-tun" in names and bool(names & (SPECIFIC | TLS_MODE | {"remote", "ca", "secret"})) or \
        len(names & SPECIFIC) >= 2


def _last(opts: list[dict], name: str) -> dict | None:
    found = [o for o in opts if o["name"] == name]
    return found[-1] if found else None


def _version(value: str) -> float | None:
    try:
        return float(value)
    except ValueError:
        return None


def _weak_cipher(name: str):
    n = name.upper().lstrip("?")
    if n.startswith(("DES-EDE3", "DES-EDE")):
        return "Triple DES", FIX_3DES
    if n.startswith("DES-") or n == "DES":
        return "DES", FIX_DES
    for prefix, alg in (("BF-", "Blowfish"), ("CAST5-", "CAST5"), ("IDEA-", "IDEA"), ("RC2-", "RC2")):
        if n.startswith(prefix):
            return alg, FIX_64BIT
    return None


def scan_text(root: Path, path: Path, raw: bytes, text: str, snippets: bool) -> list[Finding]:
    rel = rel_path(root, path)
    lines = text.split("\n")
    base = {"module": "config", "path": rel, "file_sha384": sha384_hex(raw), "in_tests": looks_like_test(rel)}
    out: list[Finding] = []

    def add(rule, algorithm, primitive, status, line, fix, confidence="high", params=None, show=True):
        snippet = lines[line - 1].strip() if snippets and show and line else None
        out.append(Finding(rule_id=rule, algorithm=algorithm, primitive=primitive, quantum_status=status,
                           params=params, line=line, confidence=confidence, fix_hint=fix, snippet=snippet, **base))

    opts = read(text)
    names = {o["name"] for o in opts}
    first = opts[0]["line"] if opts else 1
    crypt = next((o for o in opts if o["name"] in ("tls-crypt", "tls-crypt-v2")), None)
    if "secret" in names and not names & TLS_MODE:
        add("qr.cfg.openvpn-kex", "pre-shared static key", "symmetric", "resistant", _last(opts, "secret")["line"],
            FIX_STATIC, confidence="medium", show=not _last(opts, "secret")["inline"])
    elif opts:
        groups_opt, vmax = _last(opts, "tls-groups"), _last(opts, "tls-version-max")
        groups = [g for g in groups_opt["args"][0].split(":") if g] if groups_opt and groups_opt["args"] else None
        tls12 = vmax and vmax["args"] and (_version(vmax["args"][0]) or 9) < 1.3
        pq = [g for g in groups or [] if g.lower() in PQ_GROUPS]
        if tls12:
            status, alg, line, fix, conf = "broken", (groups or ["TLS 1.2 key exchange"])[0], vmax["line"], FIX_TLS12, "high"
            if pq:
                alg = next((g for g in groups if g.lower() not in PQ_GROUPS), "TLS 1.2 key exchange")
        elif groups is None:
            status, alg, line, fix, conf = "unknown", "TLS default key exchange", first, FIX_DEFAULT, "medium"
        elif pq and len(pq) == len(groups):
            status, alg, line, fix, conf = "resistant", pq[0], groups_opt["line"], FIX_OK, "high"
        elif pq:
            status, alg, line, fix, conf = "resistant", pq[0], groups_opt["line"], FIX_FALLBACK, "medium"
        else:
            status, alg, line, fix, conf = "broken", groups[0], groups_opt["line"], FIX_KEX, "high"
        if crypt and status in ("broken", "unknown"):
            add("qr.cfg.openvpn-kex", f"{alg} + {crypt['name']} pre-shared key", "key-agree", "resistant", line,
                FIX_TLS_CRYPT, confidence="medium")
        else:
            add("qr.cfg.openvpn-kex", alg, "key-agree", status, line, fix, confidence=conf)
        vmin = _last(opts, "tls-version-min")
        if vmin and vmin["args"] and (_version(vmin["args"][0]) or 9) < 1.2:
            add("qr.cfg.legacy-tls", "TLS < 1.2", "other", "broken", vmin["line"], FIX_LEGACY_TLS)
    seen = set()
    for name in ("cipher", "data-ciphers", "data-ciphers-fallback", "ncp-ciphers"):
        for o in opts:
            if o["name"] != name or not o["args"]:
                continue
            for c in o["args"][0].split(":"):
                weak = _weak_cipher(c)
                if weak and (weak[0], o["line"]) not in seen:
                    seen.add((weak[0], o["line"]))
                    add("qr.cfg.openvpn-cipher", weak[0], "block-cipher", "broken", o["line"], weak[1])
    for o in opts:
        if o["name"] in STATIC_KEY_TAGS and o["inline"]:
            add("qr.cfg.openvpn-static-key-stored", f"OpenVPN {o['name']} key", "symmetric", "resistant", o["line"],
                FIX_STORED, confidence="medium", show=False)
    return out
