"""Endpoint probe: asks a live TLS or SSH server which key exchange it will use.

The probe is deliberately small. It sends one opening message and reads one reply, then closes
the connection. It never completes a handshake, sends no credentials and reads no application
data. Probe only systems you own or are authorised to test.

TLS: a TLS 1.3 ClientHello offering the hybrid X25519MLKEM768 (with a real key share) and the
classical X25519, P-256 and P-384 (without shares). The ServerHello or HelloRetryRequest says
which group the server picked.

SSH: the server sends its KEXINIT, listing its key exchange and host key algorithms, in clear
before any key exchange. The probe reads it and stops.
"""

from __future__ import annotations

import os
import socket
import struct
from dataclasses import dataclass, field

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import mlkem, x25519

from .models import Finding
from .rules import FIX_KEX, FIX_SIGN, FIX_TLS

TIMEOUT = 8.0

# TLS NamedGroup code points. X25519MLKEM768 = 4588 (0x11EC) as in Go's crypto/tls API.
GROUPS = {0x0017: "secp256r1", 0x0018: "secp384r1", 0x0019: "secp521r1", 0x001D: "X25519", 0x001E: "X448",
          0x0100: "ffdhe2048", 0x0101: "ffdhe3072", 0x11EB: "SecP256r1MLKEM768", 0x11EC: "X25519MLKEM768",
          0x11ED: "SecP384r1MLKEM1024", 0x0200: "MLKEM512", 0x0201: "MLKEM768", 0x0202: "MLKEM1024"}
PQ_GROUPS = {0x11EB, 0x11EC, 0x11ED, 0x0200, 0x0201, 0x0202}
OFFERED = (0x11EC, 0x001D, 0x0017, 0x0018)
HRR_RANDOM = bytes.fromhex("cf21ad74e59a6111be1d8c021e65b891c2a211167abb8c5e079e09e2c8a8339c")
ALERTS = {40: "handshake_failure", 47: "illegal_parameter", 70: "protocol_version", 71: "insufficient_security",
          80: "internal_error", 112: "unrecognized_name"}
SSH_PQ_KEX = {"mlkem768x25519-sha256", "sntrup761x25519-sha512", "sntrup761x25519-sha512@openssh.com"}


@dataclass
class TlsResult:
    version: str | None = None  # "1.3" or "1.2"
    group: str | None = None
    retry: bool = False  # the group came in a HelloRetryRequest
    alert: str | None = None
    error: str | None = None


@dataclass
class SshResult:
    banner: str | None = None
    kex: list[str] = field(default_factory=list)
    host_keys: list[str] = field(default_factory=list)
    error: str | None = None


# ---------------------------------------------------------------- TLS


def _ext(kind: int, body: bytes) -> bytes:
    return struct.pack("!HH", kind, len(body)) + body


def _vec(body: bytes, width: int) -> bytes:
    return len(body).to_bytes(width, "big") + body


def client_hello(host: str) -> bytes:
    ek = mlkem.MLKEM768PrivateKey.generate().public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    xk = x25519.X25519PrivateKey.generate().public_key().public_bytes(
        serialization.Encoding.Raw, serialization.PublicFormat.Raw)
    share = struct.pack("!H", 0x11EC) + _vec(ek + xk, 2)  # ML-KEM key first, then X25519
    exts = [
        _ext(10, _vec(b"".join(struct.pack("!H", g) for g in OFFERED), 2)),  # supported_groups
        _ext(11, _vec(b"\x00", 1)),  # ec_point_formats
        _ext(13, _vec(b"".join(struct.pack("!H", s) for s in (
            0x0403, 0x0804, 0x0401, 0x0503, 0x0805, 0x0501, 0x0806, 0x0601, 0x0807)), 2)),  # signature_algorithms
        _ext(43, _vec(b"\x03\x04\x03\x03", 1)),  # supported_versions: 1.3, 1.2
        _ext(45, _vec(b"\x01", 1)),  # psk_key_exchange_modes
        _ext(51, _vec(share, 2)),  # key_share
    ]
    if host and not _is_ip(host):
        name = host.encode("idna")
        exts.insert(0, _ext(0, _vec(b"\x00" + _vec(name, 2), 2)))  # server_name
    suites = (0x1301, 0x1302, 0x1303, 0xC02B, 0xC02F, 0xC02C, 0xC030)
    body = (b"\x03\x03" + os.urandom(32) + _vec(os.urandom(32), 1)
            + _vec(b"".join(struct.pack("!H", s) for s in suites), 2) + _vec(b"\x00", 1)
            + _vec(b"".join(exts), 2))
    handshake = b"\x01" + _vec(body, 3)
    return b"\x16\x03\x01" + _vec(handshake, 2)


def _is_ip(host: str) -> bool:
    for family in (socket.AF_INET, socket.AF_INET6):
        try:
            socket.inet_pton(family, host)
            return True
        except OSError:
            pass
    return False


def _read_exact(sock: socket.socket, n: int) -> bytes:
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("connection closed by server")
        buf += chunk
    return buf


def parse_server_reply(sock: socket.socket) -> TlsResult:
    head = _read_exact(sock, 5)
    ctype, length = head[0], struct.unpack("!H", head[3:5])[0]
    body = _read_exact(sock, length)
    if ctype == 21:  # alert
        code = body[1] if len(body) > 1 else -1
        return TlsResult(alert=ALERTS.get(code, f"alert {code}"))
    if ctype != 22 or not body or body[0] != 2:
        return TlsResult(error=f"unexpected reply (record type {ctype})")
    hs_len = int.from_bytes(body[1:4], "big")
    while len(body) < 4 + hs_len:  # ServerHello split across records
        more = _read_exact(sock, 5)
        body += _read_exact(sock, struct.unpack("!H", more[3:5])[0])
    sh = body[4:4 + hs_len]
    random = sh[2:34]
    pos = 34
    pos += 1 + sh[pos]  # session id
    pos += 3  # cipher suite + compression
    result = TlsResult(version="1.2", retry=random == HRR_RANDOM)
    if pos + 2 > len(sh):
        return result
    end = pos + 2 + struct.unpack("!H", sh[pos:pos + 2])[0]
    pos += 2
    while pos + 4 <= end:
        kind, size = struct.unpack("!HH", sh[pos:pos + 4])
        data = sh[pos + 4:pos + 4 + size]
        if kind == 43 and data == b"\x03\x04":
            result.version = "1.3"
        elif kind == 51 and len(data) >= 2:
            code = struct.unpack("!H", data[:2])[0]
            result.group = GROUPS.get(code, f"0x{code:04x}")
        pos += 4 + size
    return result


def probe_tls(host: str, port: int = 443, timeout: float = TIMEOUT) -> TlsResult:
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            sock.sendall(client_hello(host))
            return parse_server_reply(sock)
    except (OSError, ConnectionError, ValueError, IndexError, struct.error) as exc:
        return TlsResult(error=str(exc) or type(exc).__name__)


# ---------------------------------------------------------------- SSH


def _name_list(payload: bytes, pos: int) -> tuple[list[str], int]:
    n = struct.unpack("!I", payload[pos:pos + 4])[0]
    raw = payload[pos + 4:pos + 4 + n].decode("ascii", errors="replace")
    return ([x for x in raw.split(",") if x], pos + 4 + n)


def probe_ssh(host: str, port: int = 22, timeout: float = TIMEOUT) -> SshResult:
    try:
        with socket.create_connection((host, port), timeout=timeout) as sock:
            reader = sock.makefile("rb")
            banner = None
            for _ in range(20):  # servers may send other lines before the version line
                line = reader.readline(512)
                if not line:
                    raise ConnectionError("connection closed before the SSH banner")
                if line.startswith(b"SSH-"):
                    banner = line.decode("ascii", errors="replace").strip()
                    break
            if banner is None:
                return SshResult(error="no SSH banner")
            sock.sendall(b"SSH-2.0-QReadyProbe_0.1\r\n")
            length = struct.unpack("!I", reader.read(4))[0]
            if not 16 <= length <= 256 * 1024:
                return SshResult(banner=banner, error=f"bad packet length {length}")
            packet = reader.read(length)
            payload = packet[1:length - packet[0]]
            if not payload or payload[0] != 20:
                return SshResult(banner=banner, error="first packet was not KEXINIT")
            kex, pos = _name_list(payload, 17)
            host_keys, _ = _name_list(payload, pos)
            return SshResult(banner=banner, kex=kex, host_keys=host_keys)
    except (OSError, ConnectionError, ValueError, struct.error) as exc:
        return SshResult(error=str(exc) or type(exc).__name__)


# ---------------------------------------------------------------- findings


def parse_endpoint(spec: str) -> tuple[str, str, int]:
    """'tls://host:port', 'ssh://host', 'host:443' -> (protocol, host, port)."""
    proto, _, rest = spec.rpartition("://")
    proto = (proto or "tls").lower()
    if proto not in ("tls", "ssh"):
        raise ValueError(f"unknown endpoint protocol {proto!r}: use tls:// or ssh://")
    if rest.startswith("["):  # [IPv6]:port
        host, _, port = rest[1:].partition("]")
        port = port.lstrip(":")
    else:
        host, _, port = rest.rpartition(":") if rest.count(":") == 1 else (rest, "", "")
    if not host:
        raise ValueError(f"no host in endpoint {spec!r}")
    return proto, host, int(port) if port else (443 if proto == "tls" else 22)


def _finding(locator, rule_id, algorithm, primitive, status, params, fix, snippet, confidence="high"):
    return Finding(rule_id=rule_id, module="endpoint", algorithm=algorithm, primitive=primitive,
                   quantum_status=status, params=params, path=locator, line=None, confidence=confidence,
                   fix_hint=fix, file_sha384="", snippet=snippet, in_tests=False)


def tls_findings(host: str, port: int, r: TlsResult) -> list[Finding]:
    loc = f"tls://{host}:{port}"
    if r.error or r.alert:
        why = r.error or f"server sent {r.alert}"
        return [_finding(loc, "qr.ep.tls-unreachable", "TLS endpoint", "key-agree", "unknown", None,
                         "The probe got no ServerHello: check the address, or that the server accepts TLS 1.3 "
                         "with the groups offered.", f"probe failed: {why}", confidence="low")]
    seen = f"TLS {r.version}, " + (f"server picked {r.group}" + (" (HelloRetryRequest)" if r.retry else "")
                                   if r.group else "no key share")
    if r.version != "1.3":
        return [_finding(loc, "qr.ep.tls-no13", "TLS 1.2", "key-agree", "broken", None,
                         "Server did not negotiate TLS 1.3, so no hybrid key exchange is possible. " + FIX_TLS, seen)]
    code = next((c for c, n in GROUPS.items() if n == r.group), None)
    if code in PQ_GROUPS:
        return [_finding(loc, "qr.ep.tls-kex", r.group, "key-agree", "resistant", None,
                         "No action: the server negotiates a hybrid post-quantum key exchange.", seen)]
    return [_finding(loc, "qr.ep.tls-kex", r.group or "unknown group", "key-agree", "broken", None,
                     "Server chose a classical group although X25519MLKEM768 was offered. " + FIX_KEX, seen)]


def ssh_findings(host: str, port: int, r: SshResult) -> list[Finding]:
    loc = f"ssh://{host}:{port}"
    if r.error:
        return [_finding(loc, "qr.ep.ssh-unreachable", "SSH endpoint", "key-agree", "unknown", None,
                         "The probe could not read the server's KEXINIT.", f"probe failed: {r.error}",
                         confidence="low")]
    out = []
    # Markers such as kex-strict-s-v00@openssh.com and ext-info-s are not key exchanges.
    kex = [k for k in r.kex if not k.startswith(("kex-strict-", "ext-info-"))]
    pq = [k for k in kex if k in SSH_PQ_KEX]
    kex_line = f"{r.banner}; kex: {','.join(kex)}"
    # The client's preference order picks the algorithm (RFC 4253, 7.1), so the server's order does
    # not matter: what matters is whether it still accepts a classical-only exchange.
    if not pq:
        out.append(_finding(loc, "qr.ep.ssh-kex", kex[0] if kex else "unknown", "key-agree", "broken", None,
                            "Server offers no hybrid post-quantum key exchange. Enable mlkem768x25519-sha256 "
                            "(OpenSSH 9.9 or later; the default from 10.0) or, on 8.5 to 9.8, "
                            "sntrup761x25519-sha512@openssh.com.", kex_line))
    elif len(pq) == len(kex):
        out.append(_finding(loc, "qr.ep.ssh-kex", pq[0], "key-agree", "resistant", None,
                            "No action: only hybrid post-quantum key exchanges are accepted.", kex_line))
    else:
        out.append(_finding(loc, "qr.ep.ssh-kex", pq[0], "key-agree", "resistant", None,
                            "Hybrid post-quantum key exchange offered, but classical-only exchanges are still "
                            "accepted, so a client without the hybrid falls back to them. Remove them once all "
                            "clients support the hybrid.", kex_line, confidence="medium"))
    classical_keys = [k for k in r.host_keys if "mldsa" not in k]
    pq_keys = [k for k in r.host_keys if "mldsa" in k]
    keys_line = f"host keys: {','.join(r.host_keys)}"
    if pq_keys:
        out.append(_finding(loc, "qr.ep.ssh-hostkey", pq_keys[0], "signature", "resistant", None,
                            "No action: a hybrid post-quantum host key is offered.", keys_line))
    if classical_keys:
        out.append(_finding(loc, "qr.ep.ssh-hostkey", classical_keys[0], "signature", "broken", None,
                            "Host keys sign with a quantum-broken algorithm. " + FIX_SIGN, keys_line,
                            confidence="medium" if pq_keys else "high"))
    return out


def scan(endpoints: list[str], timeout: float = TIMEOUT) -> list[Finding]:
    findings: list[Finding] = []
    for spec in endpoints:
        proto, host, port = parse_endpoint(spec)
        if proto == "tls":
            findings += tls_findings(host, port, probe_tls(host, port, timeout))
        else:
            findings += ssh_findings(host, port, probe_ssh(host, port, timeout))
    return findings
