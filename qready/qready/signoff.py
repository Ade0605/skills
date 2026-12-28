"""Signed review sign-off: who decided each finding, proven with their own key.

A review sheet's `reviewer` column is free text: anyone can type a name. A sign-off fixes that.
Each person who decided findings signs the sheet with their own ML-DSA-65 key (`qr sign-review`).
The signature binds their name to one scan (its bundle ID and manifest hash), to the exact sheet
(its SHA-384) and to the findings they decided.

Two-person rule. A decision that lowers risk (false-positive or accept-risk) on a Critical or High
finding needs a second person: someone other than the reviewer who decided it signs the same sheet
as checker. Confirming a finding never lowers risk, so one signature is enough.

A roster, if given, pins names to public keys: {"reviewers": [{"name", "public_key"}]}, the key in
base64 as `qr sign-review` prints it. Without one, a name is bound to whatever key signed for it,
and the bundle records that key's ID.

In QRbD v0.9 this is shown to the assessor as an advisory check. It is proposed as a level 2
requirement for v1.0.
"""

from __future__ import annotations

import base64
import hashlib
import json
from datetime import date

from . import certify, review
from .models import Finding

ROLES = ("reviewer", "checker")
LOWERS_RISK = ("false-positive", "accept-risk")
TWO_PERSON_BANDS = ("Critical", "High")
SIGNOFF_FILE = "signoffs.json"


def _norm(name: str) -> str:
    return " ".join(name.split()).casefold()


def sheet_hash(text: str) -> str:
    return hashlib.sha384(text.encode("utf-8")).hexdigest()


def sign(sheet_text: str, reviews: dict[str, dict], manifest: dict, manifest_bytes: bytes, name: str,
         role: str, key, on: date) -> dict:
    """A signed sign-off of one review sheet for one scan."""
    return certify.sign_doc(payload(sheet_text, reviews, manifest, manifest_bytes, name, role, on), key, role)


def payload(sheet_text: str, reviews: dict[str, dict], manifest: dict, manifest_bytes: bytes, name: str,
            role: str, on: date) -> dict:
    """What a sign-off signs. Built apart from the key, so a signer can hold their key elsewhere (the
    web app keeps it in the signer's browser) and sign evidence.canonical(payload) there."""
    name = " ".join(name.split())
    if not name:
        raise ValueError("a sign-off needs the signer's name")
    if role not in ROLES:
        raise ValueError(f"role must be one of {', '.join(ROLES)}")
    decided = sorted(fid for fid, r in reviews.items() if r.get("decision") and _norm(r.get("reviewer", "")) == _norm(name))
    if role == "reviewer" and not decided:
        raise ValueError(f"no decision in this sheet names {name} as reviewer: sign as checker instead")
    doc = {"type": "qready-review-signoff", "signer": name, "role": role, "date": on.isoformat(),
           "scan_bundle_id": manifest["bundle_id"],
           "scan_manifest_sha384": hashlib.sha384(manifest_bytes).hexdigest(),
           "sheet_sha384": sheet_hash(sheet_text), "decided": decided}
    return doc


def load_roster(doc: dict) -> dict[str, bytes]:
    out = {}
    for r in doc.get("reviewers", []):
        if not r.get("name") or not r.get("public_key"):
            raise ValueError("every roster entry needs a name and a public_key")
        out[_norm(r["name"])] = base64.b64decode(r["public_key"])
    return out


def check(sheet_text: str, reviews: dict[str, dict], findings: list[Finding], scan_bundle_id: str,
          scan_manifest_sha384: str, signoffs: list[dict], roster: dict[str, bytes] | None = None) -> dict:
    """Check sign-offs against a sheet and the scan it reviews. Returns {"problems": [...], "signers":
    [...], "two_person": {"required", "met"}}: no problems means every decision is signed for."""
    problems: list[str] = []
    want_sheet = sheet_hash(sheet_text)
    signers: list[dict] = []  # verified: {name, role, key_id, decided}
    for n, doc in enumerate(signoffs, 1):
        p = doc.get("payload", {})
        who = p.get("signer", f"sign-off {n}")
        bad = certify.verify_doc(doc)
        if not bad and roster is not None:
            pinned = roster.get(_norm(p.get("signer", "")))
            if pinned is None:
                bad = [f"{who} is not on the roster"]
            else:
                bad = [f"{who}'s sign-off is not signed with the roster key"] if certify.verify_doc(doc, pinned) else []
        if not bad and p.get("type") != "qready-review-signoff":
            bad = ["not a review sign-off"]
        if not bad and (p.get("scan_bundle_id"), p.get("scan_manifest_sha384")) != (scan_bundle_id, scan_manifest_sha384):
            bad = ["signs a different scan"]
        if not bad and p.get("sheet_sha384") != want_sheet:
            bad = ["signs a different version of the sheet"]
        if not bad and (p.get("role") not in ROLES or doc["signature"].get("role") != p.get("role")):
            bad = ["has no valid role"]
        if bad:
            problems += [f"sign-off by {who}: {b}" for b in bad]
            continue
        signers.append({"name": p["signer"], "role": p["role"], "key_id": doc["signature"]["key_id"],
                        "decided": p["decided"], "date": p["date"]})

    keys_by_name: dict[str, set[str]] = {}
    for s in signers:
        keys_by_name.setdefault(_norm(s["name"]), set()).add(s["key_id"])
    for name, keys in keys_by_name.items():
        if len(keys) > 1:
            problems.append(f"{name} signed with {len(keys)} different keys")

    by_id = {f.id: f for f in findings}
    reviewer_signed = {_norm(s["name"]): set(s["decided"]) for s in signers if s["role"] == "reviewer"}
    required = met = 0
    for fid, r in sorted(reviews.items()):
        if not r.get("decision"):
            continue
        who = _norm(r.get("reviewer", ""))
        if not who:
            problems.append(f"finding {fid}: decision has no reviewer name")
            continue
        if fid not in reviewer_signed.get(who, set()):
            problems.append(f"finding {fid}: {r['reviewer']} has not signed for this decision")
            continue
        f = by_id.get(fid)
        # the band the decision was made on, not the one it led to (a false-positive scores 0)
        band = review.band_at_review(f, r["decision"]) if f is not None else None
        if r["decision"] in LOWERS_RISK and band in TWO_PERSON_BANDS:
            required += 1
            own_keys = keys_by_name.get(who, set())
            second = [s for s in signers if s["role"] == "checker" and _norm(s["name"]) != who
                      and s["key_id"] not in own_keys]
            if second:
                met += 1
            else:
                problems.append(f"finding {fid}: {r['decision']} on a {band} finding needs a second person "
                                "to sign as checker")
    public = [{k: s[k] for k in ("name", "role", "key_id", "date")} for s in signers]
    return {"problems": problems, "signers": public, "two_person": {"required": required, "met": met},
            "rostered": roster is not None}


def summary_line(result: dict) -> str:
    names = ", ".join(f"{s['name']} ({s['role']}, {s['key_id']})" for s in result["signers"]) or "nobody"
    tp = result["two_person"]
    return f"signed by {names}; two-person checks {tp['met']}/{tp['required']}"


def bundle_check(bundle) -> dict | None:
    """Re-check a reviewed bundle's sign-offs against the sheet inside it and the parent scan its
    manifest names. None if the bundle carries no sign-offs."""
    path = bundle.path / SIGNOFF_FILE
    if not path.exists():
        return None
    stored = json.loads(path.read_text(encoding="utf-8"))
    sheet = (bundle.path / "reviews.csv").read_text(encoding="utf-8")
    parent = bundle.manifest.get("parent") or {}
    return check(sheet, review.read_sheet(sheet), bundle.findings, parent.get("bundle_id", ""),
                 parent.get("manifest_sha384", ""), stored["signoffs"],
                 load_roster(stored["roster"]) if stored.get("roster") else None)
