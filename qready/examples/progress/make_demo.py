"""Migration progress demo: four quarterly scans of a fictional product as it migrates.

"Harbour Gateway" (fictional) starts 2026 on classical cryptography. Each quarter its team changes
the code, and Q-Ready scans it:

    2026-03-01  baseline: ECDH and X25519 sessions, RSA-PSS signing, MD5 checksums, TLS 1.2,
                cryptography 41
    2026-06-01  MD5 replaced, library upgraded to 48, TLS 1.3 with the hybrid key exchange;
                the RSA signing line is edited (a new comment), which is not a fix
    2026-09-01  sessions moved to hybrid ML-KEM; a new feature adds RSA key generation
    2026-12-01  signing moved to ML-DSA; the new RSA key generation is still there

Then `qr progress` reads the four signed bundles and reports what was fixed, what is new, and
whether the Critical and High findings will be gone by the end of 2027. Run from qready/:

    python3 examples/progress/make_demo.py OUT_DIR
"""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent.parent))

from qready.cli import main  # noqa: E402

SESSION_V1 = '''"""Gateway session keys."""
from cryptography.hazmat.primitives.asymmetric import ec, x25519


def new_session(peer):
    mine = ec.generate_private_key(ec.SECP256R1())
    shared = mine.exchange(ec.ECDH(), peer)
    return shared, x25519.X25519PrivateKey.generate()
'''
SESSION_V3 = '''"""Gateway session keys: hybrid X25519 + ML-KEM-768."""
from cryptography.hazmat.primitives.asymmetric import mlkem, x25519


def new_session():
    return mlkem.MLKEM768PrivateKey.generate(), x25519.X25519PrivateKey.generate()
'''
SIGN_V1 = '''"""Signs gateway reports."""
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import padding


def sign(key, data):
    return key.sign(data, padding.PSS(mgf=padding.MGF1(hashes.SHA384()), salt_length=32), hashes.SHA384())
'''
SIGN_V2 = SIGN_V1.replace("def sign(key, data):\n", "def sign(key, data):\n    # reports are kept for 15 years\n") \
    .replace("padding.PSS(mgf", "padding.PSS(  mgf")
SIGN_V4 = '''"""Signs gateway reports with ML-DSA-65."""
from cryptography.hazmat.primitives.asymmetric import mldsa


def signer():
    return mldsa.MLDSA65PrivateKey.generate()
'''
CHECKSUM_V1 = '''import hashlib


def checksum(blob):
    return hashlib.md5(blob).hexdigest()
'''
CHECKSUM_V2 = '''import hashlib


def checksum(blob):
    return hashlib.sha384(blob).hexdigest()
'''
NGINX_V1 = '''server {
    listen 443 ssl;
    ssl_protocols TLSv1.2;
    ssl_ciphers ECDHE+AESGCM:ECDHE+CHACHA20;
    ssl_ecdh_curve prime256v1;
}
'''
NGINX_V2 = '''server {
    listen 443 ssl;
    ssl_protocols TLSv1.3;
    ssl_ecdh_curve X25519MLKEM768:X25519;
}
'''
EXPORT_V3 = '''from cryptography.hazmat.primitives.asymmetric import rsa


def partner_key():
    return rsa.generate_private_key(public_exponent=65537, key_size=2048)
'''

VERSIONS = [
    ("2026-03-01", {"src/session.py": SESSION_V1, "src/sign.py": SIGN_V1, "src/checksum.py": CHECKSUM_V1,
                    "deploy/nginx.conf": NGINX_V1, "requirements.txt": "cryptography==41.0.0\n"}),
    ("2026-06-01", {"src/sign.py": SIGN_V2, "src/checksum.py": CHECKSUM_V2, "deploy/nginx.conf": NGINX_V2,
                    "requirements.txt": "cryptography>=48.0.0\n"}),
    ("2026-09-01", {"src/session.py": SESSION_V3, "src/partner_export.py": EXPORT_V3}),
    ("2026-12-01", {"src/sign.py": SIGN_V4}),
]


def build(out: Path) -> int:
    out = Path(out)
    src, keys = out / "harbour-gateway", out / "keys"
    shutil.rmtree(out, ignore_errors=True)
    src.mkdir(parents=True)
    bundles = []
    for as_of, files in VERSIONS:
        for name, text in files.items():
            path = src / name
            if text is None:
                path.unlink()
                continue
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(text)
        bundle = out / f"scan-{as_of}"
        rc = main(["scan", str(src), "--asset", "Harbour Gateway (fictional)", "--impact", "4",
                   "--secrecy-years", "15", "--exposure", "external", "--as-of", as_of,
                   "--key", str(keys / "collector.key"), "--out", str(bundle)])
        if rc:
            return rc
        bundles += ["--bundle", str(bundle)]
    return main(["progress", *bundles, "--target", "2027-12-31", "--out", str(out / "progress")])


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    sys.exit(build(Path(sys.argv[1])))
