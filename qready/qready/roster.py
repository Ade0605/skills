"""The certification desk's roster: who may sign as assessor or panel member, with which key.

The certification body pins each person's ML-DSA-65 public key against their name and roles in
<workspace>/desk/roster.json. Only the operator of the server edits it (`qr desk-roster`); the web app
only reads it. While a roster exists, the desk accepts an assessment or a decision only when the signer's
key is pinned for that name and role, and each certificate records the roster's SHA-384. With no roster
the desk is a demonstration: any key is accepted, and the web app says so.
"""

from __future__ import annotations

import base64
import hashlib
import json
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric import mldsa

from . import evidence

ROLES = ("assessor", "panel")
FILE = "roster.json"


def _norm(name: str) -> str:
    return " ".join(name.split()).casefold()


def load(desk: Path) -> dict | None:
    p = Path(desk) / FILE
    if not p.is_file():
        return None
    doc = json.loads(p.read_text(encoding="utf-8"))
    if not isinstance(doc.get("people"), list):
        raise ValueError(f"{p}: expected {{\"people\": [...]}}")
    return doc


def digest(doc: dict) -> str:
    return hashlib.sha384(evidence.canonical(doc)).hexdigest()


def _save(desk: Path, doc: dict) -> None:
    Path(desk).mkdir(parents=True, exist_ok=True)
    doc["people"].sort(key=lambda p: (_norm(p["name"]), p["key_id"]))
    (Path(desk) / FILE).write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def add(desk: Path, name: str, roles: list[str], public_key_b64: str) -> dict:
    name = " ".join(name.split())
    if not name:
        raise ValueError("a name is needed")
    bad = [r for r in roles if r not in ROLES]
    if not roles or bad:
        raise ValueError(f"roles: one or more of {', '.join(ROLES)}")
    try:
        raw = base64.b64decode(public_key_b64, validate=True)
        mldsa.MLDSA65PublicKey.from_public_bytes(raw)
    except ValueError:
        raise ValueError("public key: an ML-DSA-65 public key, base64") from None
    doc = load(desk) or {"people": []}
    kid = evidence.key_id(raw)
    for p in doc["people"]:
        if p["key_id"] == kid and _norm(p["name"]) != _norm(name):
            raise ValueError(f"that key is already pinned to {p['name']}: one key, one person")
    doc["people"] = [p for p in doc["people"] if not (_norm(p["name"]) == _norm(name) and p["key_id"] == kid)]
    entry = {"name": name, "roles": sorted(set(roles)), "key_id": kid, "public_key": base64.b64encode(raw).decode()}
    doc["people"].append(entry)
    _save(desk, doc)
    return entry


def remove(desk: Path, name: str, key_id: str | None = None) -> int:
    doc = load(desk)
    if doc is None:
        return 0
    keep = [p for p in doc["people"] if not (_norm(p["name"]) == _norm(name) and key_id in (None, p["key_id"]))]
    n = len(doc["people"]) - len(keep)
    doc["people"] = keep
    _save(desk, doc)
    return n


def check(doc: dict | None, name: str, role: str, public_key_b64: str) -> str | None:
    """None if the signer may act; otherwise why not. With no roster, anyone may (a demonstration)."""
    if doc is None:
        return None
    for p in doc["people"]:
        if _norm(p["name"]) == _norm(name) and p["public_key"] == public_key_b64:
            return None if role in p["roles"] else f"{p['name']} is on the roster, but not as {role}"
    if any(_norm(p["name"]) == _norm(name) for p in doc["people"]):
        return f"that key is not the one pinned for {name}"
    return f"{name} is not on the certification body's roster"


def public(doc: dict | None) -> dict:
    if doc is None:
        return {"enforced": False, "people": [], "sha384": None}
    return {"enforced": True, "sha384": digest(doc),
            "people": [{"name": p["name"], "roles": p["roles"], "key_id": p["key_id"]} for p in doc["people"]]}
