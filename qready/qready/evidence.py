"""Evidence bundle: a manifest of SHA-384 hashes, signed with the collector's ML-DSA-65 key.

The manifest is the only thing signed; it lists the hash of every other file, so changing
any output file (or the manifest) breaks verification.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import uuid
from datetime import datetime, timezone
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import mldsa

from . import __version__

SCHEMA = "qre/0.1-prototype"
SIG_ALG = "ML-DSA-65"
DEFAULT_KEY = Path(os.environ.get("QREADY_HOME", Path.home() / ".qready")) / "collector_mldsa65.key"
MANIFEST = "manifest.json"
SIGNATURE = "manifest.sig"
PUBKEY = "collector.pub"


def canonical(obj: dict) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()


def key_id(public_raw: bytes) -> str:
    return "mldsa65:" + hashlib.sha384(public_raw).hexdigest()[:16]


def public_raw(key: mldsa.MLDSA65PrivateKey) -> bytes:
    return key.public_key().public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)


def load_or_create_key(path: Path = DEFAULT_KEY) -> tuple[mldsa.MLDSA65PrivateKey, bool]:
    """Load the 32-byte ML-DSA-65 seed at path, or create one. Returns (key, created)."""
    if path.exists():
        return mldsa.MLDSA65PrivateKey.from_seed_bytes(path.read_bytes()), False
    key = mldsa.MLDSA65PrivateKey.generate()
    path.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "wb") as fh:
        fh.write(key.private_bytes_raw())
    path.with_suffix(".pub").write_bytes(public_raw(key))
    return key, True


def git_commit(root: Path) -> str | None:
    if not (root / ".git").exists():
        return None
    try:
        out = subprocess.run(["git", "-C", str(root), "rev-parse", "HEAD"], capture_output=True, text=True, timeout=10)
    except (OSError, subprocess.SubprocessError):
        return None
    return out.stdout.strip() or None


def write_bundle(out_dir: Path, key: mldsa.MLDSA65PrivateKey, target: Path | None, asset: str,
                 started_at: datetime, options: dict, endpoints: list[str] | None = None,
                 parent: dict | None = None) -> dict:
    """Hash every file already in out_dir, write and sign the manifest. Returns the manifest."""
    files = []
    for path in sorted(out_dir.iterdir()):
        if path.name in {MANIFEST, SIGNATURE, PUBKEY} or not path.is_file():
            continue
        data = path.read_bytes()
        files.append({"path": path.name, "sha384": hashlib.sha384(data).hexdigest(), "bytes": len(data)})
    pub = public_raw(key)
    manifest = {
        "schema": SCHEMA,
        "bundle_id": str(uuid.uuid4()),
        "collector": {"name": "qready-prototype", "version": __version__, "key_id": key_id(pub),
                      "signature_algorithm": SIG_ALG},
        "asset_ref": asset,
        "target": {"locator": target.resolve().name if isinstance(target, Path) else target,
                   "git_commit": git_commit(target) if isinstance(target, Path) else None,
                   "endpoints": list(endpoints or [])},
        "started_at": started_at.isoformat(timespec="seconds"),
        "finished_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "files": files,
        "options": options,
    }
    if parent:
        manifest["parent"] = parent  # {"bundle_id", "manifest_sha384"} of the scan this bundle reviews
    (out_dir / MANIFEST).write_bytes(canonical(manifest))
    (out_dir / SIGNATURE).write_bytes(key.sign(canonical(manifest)))
    (out_dir / PUBKEY).write_bytes(pub)
    return manifest


def verify_bundle(out_dir: Path, trusted_pub: bytes | None = None) -> list[str]:
    """Return a list of problems; an empty list means the bundle verified."""
    problems: list[str] = []
    try:
        manifest_bytes = (out_dir / MANIFEST).read_bytes()
        signature = (out_dir / SIGNATURE).read_bytes()
        pub = trusted_pub if trusted_pub is not None else (out_dir / PUBKEY).read_bytes()
    except FileNotFoundError as exc:
        return [f"missing file: {exc.filename}"]
    manifest = json.loads(manifest_bytes)
    if manifest_bytes != canonical(manifest):
        problems.append("manifest is not in canonical form")
    try:
        mldsa.MLDSA65PublicKey.from_public_bytes(pub).verify(signature, manifest_bytes)
    except (InvalidSignature, ValueError):
        problems.append("signature does not verify")
    if manifest.get("collector", {}).get("key_id") != key_id(pub):
        problems.append("manifest key_id does not match the public key")
    for entry in manifest.get("files", []):
        path = out_dir / entry["path"]
        if not path.exists():
            problems.append(f"missing file: {entry['path']}")
        elif hashlib.sha384(path.read_bytes()).hexdigest() != entry["sha384"]:
            problems.append(f"hash mismatch: {entry['path']}")
    return problems
