"""Q-Lab: measure real TLS 1.3 handshakes, classical against hybrid against post-quantum.

    qr lab --out DIR [--rounds 40]

For each key exchange (X25519, X25519MLKEM768, MLKEM768) and each server certificate (ECDSA P-256,
RSA-2048, ML-DSA-65) it runs real handshakes over loopback with the OpenSSL that Python's ssl module
uses, and records:

- what went over the wire, read from the bytes themselves through a counting relay: the group the
  server chose, both key-share sizes, the ClientHello size, the bytes each side sent;
- how many TCP segments the ClientHello needs at a 1460-byte MSS, and at 1448 bytes when TCP
  timestamps are on (the Linux default), the "middlebox" question: a
  ClientHello that no longer fits one segment breaks some old firewalls and load balancers;
- handshake time, median and 95th percentile over N rounds. Loopback has no network delay, so this is
  the computing cost alone; on a real link add the round trips and the extra bytes.

OpenSSL takes its group list from its config file, which it reads once per process, so each key
exchange runs in a child process with its own OPENSSL_CONF. Needs OpenSSL 3.5 or later in Python's ssl.
The result is written as lab.json and signed like a scan bundle.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import os
import platform
import socket
import ssl
import statistics
import struct
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, mldsa, rsa
from cryptography.x509.oid import NameOID

MSS = 1460  # TCP payload of one segment on a 1500-byte Ethernet MTU without TCP options
MSS_TS = 1448  # the same with TCP timestamps (12 bytes of options), which Linux turns on by default
KEX = [  # (name, kind, TLS NamedGroup code point)
    ("X25519", "Classical", 0x001D),
    ("X25519MLKEM768", "Hybrid", 0x11EC),
    ("MLKEM768", "Post-quantum only", 0x0201),
]
CERTS = [("ECDSA P-256", "ecdsa"), ("RSA-2048", "rsa"), ("ML-DSA-65", "mldsa65")]
GROUP_NAMES = {code: name for name, _, code in KEX}


def supported() -> str | None:
    """None when this Python's OpenSSL can run the lab, else the reason it cannot."""
    if ssl.OPENSSL_VERSION_INFO < (3, 5):
        return f"Q-Lab needs OpenSSL 3.5 or later in Python's ssl module; this one has {ssl.OPENSSL_VERSION}"
    return None


# ---------- certificates ----------
def make_certs(folder: Path) -> dict[str, dict]:
    """A self-signed certificate per kind; returns paths and sizes."""
    now = dt.datetime.now(dt.timezone.utc)
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "q-lab.invalid")])
    out = {}
    for label, kind in CERTS:
        if kind == "ecdsa":
            key, algo = ec.generate_private_key(ec.SECP256R1()), hashes.SHA256()
        elif kind == "rsa":
            key, algo = rsa.generate_private_key(public_exponent=65537, key_size=2048), hashes.SHA256()
        else:
            key, algo = mldsa.MLDSA65PrivateKey.generate(), None
        cert = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key())
                .serial_number(x509.random_serial_number()).not_valid_before(now - dt.timedelta(minutes=5))
                .not_valid_after(now + dt.timedelta(days=1)).sign(key, algo))
        der = cert.public_bytes(serialization.Encoding.DER)
        (folder / f"{kind}.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
        (folder / f"{kind}.key").write_bytes(key.private_bytes(serialization.Encoding.PEM,
                                                               serialization.PrivateFormat.PKCS8,
                                                               serialization.NoEncryption()))
        out[kind] = {"label": label, "cert_bytes": len(der), "signature_bytes": len(cert.signature)}
    return out


# ---------- reading the wire ----------
def _extensions(rec: bytes, server: bool):
    """Yield (type, body) for the extensions of a ClientHello or ServerHello in one TLS record."""
    p = 5 + 4 + 2 + 32
    p += 1 + rec[p]  # session id
    if server:
        p += 2 + 1  # cipher suite, compression
    else:
        p += 2 + struct.unpack("!H", rec[p:p + 2])[0]  # cipher suites
        p += 1 + rec[p]  # compression methods
    end = p + 2 + struct.unpack("!H", rec[p:p + 2])[0]
    p += 2
    while p < end:
        t, n = struct.unpack("!HH", rec[p:p + 4])
        yield t, rec[p + 4:p + 4 + n]
        p += 4 + n


def client_key_shares(rec: bytes) -> list[tuple[int, int]]:
    for t, body in _extensions(rec, server=False):
        if t == 51:  # key_share
            out, q = [], 2
            while q < len(body):
                g, n = struct.unpack("!HH", body[q:q + 4])
                out.append((g, n))
                q += 4 + n
            return out
    return []


def server_key_share(rec: bytes) -> tuple[int, int] | None:
    for t, body in _extensions(rec, server=True):
        if t == 51:
            return struct.unpack("!HH", body[:4])
    return None


def first_record(data: bytes) -> bytes:
    if len(data) < 5 or data[0] != 22:
        raise ValueError("no TLS handshake record")
    return data[:5 + struct.unpack("!H", data[3:5])[0]]


# ---------- one key exchange, run inside a child process ----------
def _server_ctx(folder: Path, kind: str) -> ssl.SSLContext:
    s = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    s.minimum_version = ssl.TLSVersion.TLSv1_3
    s.num_tickets = 0  # no session tickets, so the bytes counted are the handshake alone
    s.load_cert_chain(folder / f"{kind}.crt", folder / f"{kind}.key")
    return s


def _client_ctx() -> ssl.SSLContext:
    c = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    c.minimum_version = ssl.TLSVersion.TLSv1_3
    c.check_hostname = False
    c.verify_mode = ssl.CERT_NONE  # self-signed lab certificates; the lab measures, it does not authenticate
    return c


def _serve(listener: socket.socket, ctx: ssl.SSLContext, count: int) -> None:
    for _ in range(count):
        conn, _ = listener.accept()
        try:
            with ctx.wrap_socket(conn, server_side=True):
                pass
        except (ssl.SSLError, OSError):
            pass


def _handshake(port: int, ctx: ssl.SSLContext) -> float:
    t0 = time.perf_counter()
    with socket.create_connection(("127.0.0.1", port)) as raw:
        raw.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        tls = ctx.wrap_socket(raw)  # the handshake runs here
        took = time.perf_counter() - t0
        tls.close()
    return took


def _counted(port: int, ctx: ssl.SSLContext) -> tuple[bytes, bytes]:
    """One handshake through a relay that keeps every byte each way."""
    relay = socket.socket()
    relay.bind(("127.0.0.1", 0))
    relay.listen()
    got = {"c": bytearray(), "s": bytearray()}

    def pump(a, b, k):
        try:
            while data := a.recv(65536):
                got[k] += data
                b.sendall(data)
        except OSError:
            pass
        for s in (b,):
            try:
                s.shutdown(socket.SHUT_WR)
            except OSError:
                pass

    def run():
        a, _ = relay.accept()
        b = socket.create_connection(("127.0.0.1", port))
        ts = [threading.Thread(target=pump, args=(a, b, "c")), threading.Thread(target=pump, args=(b, a, "s"))]
        for t in ts:
            t.start()
        for t in ts:
            t.join(10)
        a.close()
        b.close()

    rt = threading.Thread(target=run)
    rt.start()
    _handshake(relay.getsockname()[1], ctx)
    rt.join(10)
    relay.close()
    return bytes(got["c"]), bytes(got["s"])


def run_group(folder: Path, rounds: int) -> list[dict]:
    """All certificates for the key exchange this process's OpenSSL config allows."""
    rows = []
    for _, kind in CERTS:
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(64)
        port = listener.getsockname()[1]
        st = threading.Thread(target=_serve, args=(listener, _server_ctx(folder, kind), rounds + 3), daemon=True)
        st.start()
        client = _client_ctx()
        try:
            c, s = _counted(port, client)
            _handshake(port, client)  # warm-up
            times = sorted(_handshake(port, client) for _ in range(rounds + 1))
        except (ssl.SSLError, OSError) as exc:
            rows.append({"cert": kind, "error": f"{type(exc).__name__}: {exc}"})
            continue
        finally:
            st.join(10)
            listener.close()
        ch = first_record(c)
        shares = client_key_shares(ch)
        chosen = server_key_share(first_record(s))
        ms = [t * 1000 for t in times]
        rows.append({
            "cert": kind, "group": GROUP_NAMES.get(chosen[0], hex(chosen[0])) if chosen else None,
            "client_key_shares": [{"group": GROUP_NAMES.get(g, hex(g)), "bytes": n} for g, n in shares],
            "server_key_share_bytes": chosen[1] if chosen else None,
            "client_hello_bytes": len(ch), "client_hello_segments": math.ceil(len(ch) / MSS),
            "client_hello_segments_ts": math.ceil(len(ch) / MSS_TS),
            "client_bytes": len(c), "server_bytes": len(s),
            "handshake_ms_median": round(statistics.median(ms), 3),
            "handshake_ms_p95": round(ms[max(0, math.ceil(0.95 * len(ms)) - 1)], 3),
            "rounds": len(ms),
        })
    return rows


def _child() -> None:  # python -c "from qready.lab import _child; _child()" FOLDER ROUNDS
    print(json.dumps(run_group(Path(sys.argv[1]), int(sys.argv[2]))))


def _run_child(folder: Path, rounds: int, groups: str | None) -> list[dict]:
    env = {k: v for k, v in os.environ.items() if not k.startswith(("OPENSSL", "SSL_"))}
    env["PYTHONPATH"] = str(Path(__file__).resolve().parents[1]) + os.pathsep + env.get("PYTHONPATH", "")
    if groups:
        conf = folder / f"{groups}.cnf"
        conf.write_text(f"openssl_conf = lab\n[lab]\nssl_conf = lab_ssl\n[lab_ssl]\nsystem_default = lab_sd\n"
                        f"[lab_sd]\nGroups = {groups}\n", encoding="ascii")
        env["OPENSSL_CONF"] = str(conf)
    proc = subprocess.run([sys.executable, "-c", "from qready.lab import _child; _child()", str(folder), str(rounds)],
                          capture_output=True, text=True, env=env, timeout=300)
    if proc.returncode != 0:
        raise ValueError(f"Q-Lab child for {groups or 'default'} failed: {proc.stderr.strip()[-400:]}")
    return json.loads(proc.stdout)


def run(rounds: int = 40) -> dict:
    why = supported()
    if why:
        raise ValueError(why)
    if not 5 <= rounds <= 1000:
        raise ValueError("rounds: between 5 and 1000")
    with tempfile.TemporaryDirectory(prefix="qlab-") as tmp:
        folder = Path(tmp)
        certs = make_certs(folder)
        cells = []
        for name, kind, _ in KEX:
            for row in _run_child(folder, rounds, name):
                row.update(kex=name, kex_kind=kind, cert_label=certs[row["cert"]]["label"],
                           cert_bytes=certs[row["cert"]]["cert_bytes"],
                           signature_bytes=certs[row["cert"]]["signature_bytes"])
                if "error" not in row and row["group"] != name:
                    row["error"] = f"asked for {name} but the server chose {row['group']}"
                cells.append(row)
        default = _run_child(folder, 5, None)[0]  # the ClientHello OpenSSL sends with no group setting
    return {
        "schema": "qready-lab/1",
        "measured_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "openssl": ssl.OPENSSL_VERSION, "python": platform.python_version(),
        "machine": f"{platform.system()} {platform.machine()}", "rounds": rounds, "mss": MSS, "mss_timestamps": MSS_TS,
        "note": "Loopback: times are computing cost only, with no network delay. Byte counts are read from "
                "the wire and are exact for this OpenSSL build.",
        "cells": cells,
        "openssl_default": {"client_key_shares": default.get("client_key_shares"),
                            "client_hello_bytes": default.get("client_hello_bytes"),
                            "client_hello_segments": default.get("client_hello_segments"),
                            "client_hello_segments_ts": default.get("client_hello_segments_ts"),
                            "group": default.get("group")},
    }


def summary_lines(result: dict) -> list[str]:
    lines = [f"Q-Lab on {result['openssl']}, {result['rounds']} handshakes per cell over loopback "
             "(computing cost only, no network delay)",
             f"{'Key exchange':<16}{'Certificate':<13}{'ClientHello':>12}{'Segs':>5}{'Server sent':>12}"
             f"{'Median ms':>10}{'p95 ms':>8}"]
    for c in result["cells"]:
        if "error" in c:
            lines.append(f"{c['kex']:<16}{c['cert_label']:<13}  failed: {c['error']}")
            continue
        lines.append(f"{c['kex']:<16}{c['cert_label']:<13}{c['client_hello_bytes']:>10} B{c['client_hello_segments']:>5}"
                     f"{c['server_bytes']:>10} B{c['handshake_ms_median']:>10.2f}{c['handshake_ms_p95']:>8.2f}")
    d = result["openssl_default"]
    shares = " + ".join(f"{s['group']} ({s['bytes']} B)" for s in d["client_key_shares"] or [])
    lines.append(f"OpenSSL's default ClientHello offers {shares}: {d['client_hello_bytes']} B, "
                 f"{d['client_hello_segments']} TCP segment(s) at {result['mss']} B, "
                 f"{d['client_hello_segments_ts']} at {result['mss_timestamps']} B with TCP timestamps")
    return lines


def write(out: Path, result: dict, key) -> dict:
    """Write lab.json into an empty folder and sign it as a bundle."""
    from . import evidence
    started = dt.datetime.fromisoformat(result["measured_at"])
    out.mkdir(parents=True, exist_ok=True)
    (out / "lab.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return evidence.write_bundle(out, key, None, "Q-Lab handshake benchmark", started,
                                 {"rounds": result["rounds"], "openssl": result["openssl"]})
