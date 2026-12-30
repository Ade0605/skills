"""SSH public keys in authorized_keys, known_hosts and *.pub files.

Each line is reported only if it parses as an OpenSSH public key: a known key type, then a base64 blob
whose first field repeats that type (RFC 4253 section 6.6). Key sizes are read from the blob, never from
the file name or comment:

* ssh-rsa: string "ssh-rsa", mpint e, mpint n; the size is the bit length of n (RFC 4253 6.6).
* ecdsa-sha2-nistp256/384/521: string name, string curve identifier, string Q (RFC 5656 3.1).
* ssh-dss: string name, mpint p, q, g, y (RFC 4253 6.6).
* ssh-ed25519: string name, string key (RFC 8709).
* The FIDO security-key types (sk-...@openssh.com) and OpenSSH certificates (...-cert-v01@openssh.com)
  carry the same algorithms; a certificate is reported as one, by its key type.

known_hosts lines may start with a marker: @cert-authority lines are SSH certificate authorities, reported
as such; @revoked lines name keys that must not be trusted, so they are not in use and not reported.
authorized_keys lines may start with options, which are skipped (a quoted option may contain spaces);
the cert-authority option marks a key trusted to sign user certificates. Which file a key is in decides
its role: known_hosts holds the host keys a client trusts, the others hold user keys.

The comment at the end of a key line is usually user@host: personal data, so it is never copied into a
finding. The evidence is the key type, its size and its SHA256 fingerprint as OpenSSH prints it.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import re
import struct
from pathlib import Path

from ..models import Finding
from . import keyid

FILE_NAMES = {"authorized_keys", "authorized_keys2", "known_hosts", "known_hosts2", "ssh_known_hosts"}
FIX_SSH = ("SSH keys sign with RSA, ECDSA, Ed25519 or DSA, all broken by a large quantum computer. Make the "
           "key exchange hybrid post-quantum now (mlkem768x25519-sha256 or sntrup761x25519-sha512), track "
           "post-quantum signature support in your SSH software, and prefer short-lived SSH certificates "
           "over long-lived keys so a later change of key type is quick.")
_CURVES = {"nistp256": "secp256r1", "nistp384": "secp384r1", "nistp521": "secp521r1"}
_TYPE = re.compile(r"^(?:sk-)?(ssh-rsa|ssh-dss|ssh-ed25519|ssh-ed448|ecdsa-sha2-nistp(?:256|384|521))"
                   r"(?:@openssh\.com)?(-cert-v01@openssh\.com)?$")


def is_key_file(path: Path) -> bool:
    return path.name in FILE_NAMES or path.suffix == ".pub"


def _strings(blob: bytes, n: int) -> list[bytes]:
    """The first n length-prefixed strings of an SSH wire blob (RFC 4251 5: uint32 length, then bytes).
    Only as many as asked: a certificate holds plain integers further on, which are not strings."""
    out, i = [], 0
    for _ in range(n):
        if i + 4 > len(blob):
            raise ValueError("truncated length")
        (size,) = struct.unpack(">I", blob[i:i + 4])
        if i + 4 + size > len(blob):
            raise ValueError("truncated field")
        out.append(blob[i + 4:i + 4 + size])
        i += 4 + size
    return out


# key fields after the type name (and, in a certificate, after the nonce)
_KEY_FIELDS = {"ssh-rsa": 2, "ssh-dss": 4, "ssh-ed25519": 1, "ssh-ed448": 1}


def describe(keytype: str, blob: bytes) -> tuple[str, str | None, str] | None:
    """(algorithm, params, status) from the key blob, or None if the blob does not match its type."""
    m = _TYPE.match(keytype)
    if not m:
        return None
    base, cert = m.group(1), bool(m.group(2))
    skip = 2 if cert else 1  # the type name, and a certificate's nonce (OpenSSH PROTOCOL.certkeys)
    try:
        head = _strings(blob, 1)
        if head[0].decode("ascii", "replace") != keytype:
            return None
        f = _strings(blob, skip + _KEY_FIELDS.get(base, 2))[skip:]
    except ValueError:
        return None
    if base == "ssh-rsa":
        n = int.from_bytes(f[1], "big")  # mpint e, mpint n
        return ("RSA", str(n.bit_length()), "broken") if n else None
    if base == "ssh-dss":
        return "DSA", None, "broken"
    if base.startswith("ecdsa-sha2-"):
        curve = base.rsplit("-", 1)[1]
        return ("ECDSA", _CURVES[curve], "broken") if f[0].decode("ascii", "replace") == curve else None
    if base == "ssh-ed25519":
        return ("Ed25519", None, "broken") if len(f[0]) == 32 else None
    if base == "ssh-ed448":
        return ("Ed448", None, "broken") if len(f[0]) == 57 else None
    return None


def _split(line: str) -> list[str]:
    """Split on spaces outside double quotes (authorized_keys options may quote spaces)."""
    out, cur, quoted, prev = [], "", False, ""
    for ch in line:
        if ch == '"' and prev != "\\":  # an escaped quote inside an option does not end it
            quoted = not quoted
        prev = ch
        if ch in " \t" and not quoted:
            if cur:
                out.append(cur)
                cur = ""
        else:
            cur += ch
    if cur:
        out.append(cur)
    return out


def file_kind(path: Path) -> str:
    """known_hosts files hold the host keys a client trusts; the others hold user keys."""
    return "known_hosts" if "known_hosts" in path.name else "keys"


def parse_line(line: str, kind: str) -> dict | None:
    """One key from one line: {keytype, blob, role}, or None. Role: key, host-key or cert-authority."""
    line = line.strip()
    if not line or line.startswith("#"):
        return None
    parts = _split(line)
    if kind == "known_hosts":
        role = "host-key"
        if parts[0].startswith("@"):  # a marker (OpenSSH sshd(8), SSH_KNOWN_HOSTS FILE FORMAT)
            if parts[0] != "@cert-authority":
                return None  # @revoked: a key that must not be trusted, so not in use
            role, parts = "cert-authority", parts[1:]
    else:
        role = "key"
    for i, p in enumerate(parts[:-1]):  # before the key: options (authorized_keys) or host patterns
        if _TYPE.match(p):
            if kind != "known_hosts" and i > 0 and any(o == "cert-authority" for o in parts[0].split(",")):
                role = "cert-authority"  # authorized_keys: a CA trusted to sign user certificates
            try:
                blob = base64.b64decode(parts[i + 1], validate=True)
            except (binascii.Error, ValueError):
                return None
            return {"keytype": p, "blob": blob, "role": role}
    return None


def _wire(*parts: bytes) -> bytes:
    return b"".join(struct.pack(">I", len(p)) + p for p in parts)


def key_blob(keytype: str, blob: bytes) -> bytes:
    """The plain public key blob. For a certificate, the key it certifies, rebuilt from its fields, so the
    fingerprint is the key's, as ssh-keygen -l prints it, and matches the same key elsewhere."""
    m = _TYPE.match(keytype)
    if not m or not m.group(2):
        return blob
    base = m.group(1)
    plain = keytype[: -len(m.group(2))]
    if plain.startswith("sk-"):
        plain += "@openssh.com"
    n = _KEY_FIELDS.get(base, 2) + (1 if plain.startswith("sk-") else 0)  # a security key adds its application
    return _wire(plain.encode(), *_strings(blob, 2 + n)[2:])


def key_id(keytype: str, blob: bytes) -> str | None:
    """The key's SPKI identity (scanners/keyid.py), from the plain key's own fields."""
    m = _TYPE.match(keytype)
    if not m:
        return None
    base = m.group(1)
    try:
        f = _strings(key_blob(keytype, blob), 1 + _KEY_FIELDS.get(base, 2))[1:]
    except ValueError:
        return None
    num = lambda b: int.from_bytes(b, "big")  # noqa: E731  (mpints here are positive)
    if base == "ssh-rsa":
        return keyid.of(keyid.rsa_key(num(f[1]), num(f[0])))
    if base == "ssh-dss":
        return keyid.of(keyid.dsa_key(*(num(x) for x in f)))
    if base.startswith("ecdsa-sha2-"):
        return keyid.of(keyid.ec_point(_CURVES[base.rsplit("-", 1)[1]], f[1]))
    if base in ("ssh-ed25519", "ssh-ed448"):
        return keyid.of(keyid.raw("Ed25519" if base == "ssh-ed25519" else "Ed448", f[0]))
    return None


def fingerprint(keytype: str, blob: bytes) -> str:
    return "SHA256:" + base64.b64encode(hashlib.sha256(key_blob(keytype, blob)).digest()).decode().rstrip("=")


def scan_file(path: Path, rel: str, raw: bytes, in_tests: bool, file_sha: str) -> list[Finding]:
    out = []
    text = raw.decode("utf-8", "replace")
    for no, line in enumerate(text.split("\n"), 1):
        k = parse_line(line, file_kind(path))
        if not k:
            continue
        d = describe(k["keytype"], k["blob"])
        if not d:
            continue
        algorithm, params, status = d
        what = {"key": "SSH public key", "host-key": "SSH host key (trusted in known_hosts)",
                "cert-authority": "SSH certificate authority key"}[k["role"]]
        size = f", {params} bits" if algorithm == "RSA" else (f", {params}" if params else "")
        out.append(Finding(
            rule_id="qr.ssh.public-key" if k["role"] != "cert-authority" else "qr.ssh.cert-authority",
            module="pki", algorithm=algorithm, primitive="signature", quantum_status=status, params=params,
            path=rel, line=no, confidence="high", fix_hint=FIX_SSH, file_sha384=file_sha,
            key_id=key_id(k["keytype"], k["blob"]),
            snippet=f"{what}: {k['keytype']}{size}; {fingerprint(k['keytype'], k['blob'])}", in_tests=in_tests))
    return out
