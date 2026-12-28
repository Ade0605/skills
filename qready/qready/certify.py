"""QRbD certification: assessment, panel decision, certificate, public register and surveillance.

This is the "someone independent has to prove it" half of Q-Ready. It implements the QRbD v0.9
consultation draft (sections 4 to 8), which grew out of the business plan's "How a certificate is issued":

1. Scope. The applicant writes an application (JSON): products in scope, level sought, owner, policy,
   data classes, agility evidence, legacy exceptions, suppliers and who advised them.
2. Evidence. One signed Q-Ready bundle per product in scope, normally after an assessor review.
3. Assessment. A named assessor runs `qr assess`: every bundle is verified, each level's requirements
   are checked against the evidence, and the assessor can re-run discovery on a sample (--resample)
   to check the evidence is complete. The assessment is signed with the assessor's key.
4. Decision. A certification panel, never the assessor, runs `qr certify` to approve or refuse.
   An approval cannot exceed the level the assessment found; a refusal lists the gaps.
5. Publication. `qr register publish` appends the certificate to a hash-chained, signed register and
   rewrites its public index.html, so buyers can check scope, level, expiry and status.
6. Surveillance. `qr surveil` compares a fresh scan with the certified baseline. A new critical,
   quantum-broken finding opens a 90-day fix window; if it is still there after the window, the
   certificate is suspended. A clean rescan closes the window or reinstates the certificate. Every run
   is recorded; a certificate with no fresh evidence for 120 days counts as suspended (v0.9 7.4).
7. Withdrawal and appeal. `qr register withdraw` ends a certificate for good (v0.9 7.5). A refused
   applicant may appeal within 30 days to a panel with no member from the refusal (v0.9 6.6).

Conflict-of-interest rules enforced here: no assessor or panel member who advised the applicant in the
24 months before the assessment, and the panel member is never the assessor.

Prototype limits: one issuer key signs both certificates and register entries; keys are files, not
HSM-held; QRbD v0.9 is a consultation draft that has not been through a steering group or accreditation.
"""

from __future__ import annotations

import base64
import hashlib
import html
import json
from datetime import date, timedelta
from pathlib import Path

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric import mldsa

from . import evidence, risk
from .models import Finding

STANDARD = "QRbD v0.9 (consultation draft)"
LEVELS = {1: "Aware", 2: "Inventoried", 3: "Agile", 4: "Migrated", 5: "Quantum-native"}
VALID_YEARS = 2
EVIDENCE_MAX_AGE_DAYS = 90
COI_MONTHS = 24
FIX_WINDOW_DAYS = 90
EVIDENCE_LAPSE_DAYS = 120  # v0.9 7.4: no fresh evidence for this long and the certificate counts as suspended
APPEAL_DAYS = 30  # v0.9 6.6
LEGACY_EXCEPTION_LATEST = date(2031, 12, 31)  # NCSC: priority systems migrated by 2031
KEY_EXCHANGE = {"key-agree", "kem"}
REGISTER_FILE = "register.jsonl"
ISSUER_PUB = "issuer.pub"


# ---------------------------------------------------------------- signed documents

def sign_doc(payload: dict, key: mldsa.MLDSA65PrivateKey, role: str) -> dict:
    pub = evidence.public_raw(key)
    return {"payload": payload,
            "signature": {"alg": evidence.SIG_ALG, "role": role, "key_id": evidence.key_id(pub),
                          "public_key": base64.b64encode(pub).decode(),
                          "value": base64.b64encode(key.sign(evidence.canonical(payload))).decode()}}


def verify_doc(doc: dict, trusted_pub: bytes | None = None, role: str | None = None) -> list[str]:
    """Problems with a signed document; empty means it verifies (against trusted_pub when given)."""
    try:
        sig = doc["signature"]
        pub = trusted_pub if trusted_pub is not None else base64.b64decode(sig["public_key"])
        mldsa.MLDSA65PublicKey.from_public_bytes(pub).verify(base64.b64decode(sig["value"]),
                                                             evidence.canonical(doc["payload"]))
    except (KeyError, TypeError, ValueError, InvalidSignature):
        return ["signature does not verify"]
    problems = []
    if sig.get("key_id") != evidence.key_id(pub):
        problems.append("key_id does not match the public key")
    if role and sig.get("role") != role:
        problems.append(f"signed as {sig.get('role')!r}, expected {role!r}")
    return problems


def doc_hash(doc: dict) -> str:
    return hashlib.sha384(evidence.canonical(doc)).hexdigest()


def load_json(path: Path) -> dict:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write_json(path: Path, obj: dict) -> None:
    Path(path).write_text(json.dumps(obj, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- application

def _date(value, what: str) -> date:
    try:
        return date.fromisoformat(str(value))
    except ValueError:
        raise ValueError(f"{what}: {value!r} is not a YYYY-MM-DD date") from None


def check_application(app: dict) -> None:
    for field_ in ("applicant", "scope", "level_sought"):
        if not app.get(field_):
            raise ValueError(f"application is missing {field_!r}")
    if not isinstance(app["scope"], list) or not all(isinstance(s, str) and s for s in app["scope"]):
        raise ValueError("application scope must be a list of product or system names")
    if app["level_sought"] not in LEVELS:
        raise ValueError("level_sought must be 1 to 5")


def months_before(d: date, months: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 - months, 12)
    return date(y, m + 1, min(d.day, 28))


def conflicts(app: dict, person: str, on: date) -> list[str]:
    """Advisers to the applicant in the COI_MONTHS before `on` may not assess or decide."""
    since = months_before(on, COI_MONTHS)
    out = []
    for a in app.get("advisers", []):
        if a.get("name", "").strip().casefold() == person.strip().casefold():
            until = _date(a.get("until", on.isoformat()), "adviser until")
            if until >= since:
                out.append(f"{person} advised {app['applicant']} until {until} (within {COI_MONTHS} months)")
    return out


# ---------------------------------------------------------------- evidence

class Bundle:
    def __init__(self, path: Path, trusted_pub: bytes | None):
        self.path = Path(path)
        problems = evidence.verify_bundle(self.path, trusted_pub)
        if problems:
            raise ValueError(f"{path} does not verify: " + "; ".join(problems))
        raw = (self.path / evidence.MANIFEST).read_bytes()
        self.manifest = json.loads(raw)
        self.manifest_sha384 = hashlib.sha384(raw).hexdigest()
        self.findings = [Finding.from_dict(json.loads(line)) for line in
                         (self.path / "findings.jsonl").read_text(encoding="utf-8").splitlines() if line.strip()]
        self.asset = self.manifest["asset_ref"]
        self.as_of = _date(self.manifest["options"]["as_of"], "bundle as_of")
        self.review = self.manifest["options"].get("review") or {}
        self.exposure = self.manifest["options"]["asset_profile"]["exposure"]
        self.secrecy_years = self.manifest["options"]["asset_profile"]["secrecy_years"]
        inv = self.path / "binaries.json"  # signed with the bundle: the binaries this scan read
        self.binaries = json.loads(inv.read_text(encoding="utf-8")) if inv.exists() else []
        from . import signoff
        self.signoff = signoff.bundle_check(self)  # None if the review carries no sign-offs

    @property
    def live(self) -> list[Finding]:
        return [f for f in self.findings if not f.dismissed]

    def ref(self) -> dict:
        return {"asset": self.asset, "bundle_id": self.manifest["bundle_id"], "manifest_sha384": self.manifest_sha384,
                "as_of": self.as_of.isoformat(), "collector": self.manifest["collector"]["key_id"],
                "findings": len(self.findings), "reviewed": self.review.get("reviewed", 0),
                "review_signed": bool(self.signoff) and not self.signoff["problems"]}


def resample(bundle: Bundle, path: Path) -> dict:
    """Re-run discovery on the source the bundle came from; report findings the bundle does not hold."""
    from . import review
    from .scanners import binary, code, config, deps, pki
    path = Path(path)
    found = code.scan(path, snippets=False) + pki.scan(path) + config.scan(path, snippets=False) \
        + deps.scan(path, snippets=False)
    if bundle.manifest["options"].get("binaries", False):
        found += binary.scan(path, snippets=False)
    review.assign_ids(found, path)
    held = {f.id for f in bundle.findings}
    missing = sorted({f.id for f in found} - held)
    commit, claimed = evidence.git_commit(path), bundle.manifest["target"].get("git_commit")
    return {"asset": bundle.asset, "rescanned": len(found), "not_in_evidence": missing,
            "commit_matches": None if not (commit and claimed) else commit == claimed}


# ---------------------------------------------------------------- level requirements

def _check(level: int, cid: str, requirement: str, met: bool, detail: str = "", advisory: bool = False) -> dict:
    """advisory: shown to the assessor and panel, but not yet required for the level (a v1.0 proposal)."""
    out = {"level": level, "id": cid, "requirement": requirement, "met": bool(met), "detail": detail}
    if advisory:
        out["advisory"] = True
    return out


def evaluate(app: dict, bundles: list[Bundle], on: date, samples: list[dict],
             supplier_status: dict[str, dict] | None = None,
             supplier_bundles: dict[str, Bundle] | None = None) -> list[dict]:
    """Every requirement of every level, met or not. A level is met when it and all below it are."""
    checks = []
    by_asset = {}
    for b in bundles:
        by_asset.setdefault(b.asset, []).append(b)
    live = [(b, f) for b in bundles for f in b.live]
    exceptions = {e.get("finding"): e for e in app.get("exceptions", [])}

    # Level 1: Aware
    owner = app.get("owner") or {}
    checks.append(_check(1, "owner", "A named owner for cryptographic migration", owner.get("name"),
                         owner.get("name", "none named")))
    policy = app.get("policy") or {}
    checks.append(_check(1, "policy", "A cryptographic migration policy", policy.get("ref"),
                         policy.get("ref", "none referenced")))
    uncovered = [s for s in app["scope"] if s not in by_asset]
    checks.append(_check(1, "asset-list", "Every product in scope has signed Q-Ready evidence", not uncovered,
                         "missing: " + ", ".join(uncovered) if uncovered else f"{len(bundles)} bundle(s)"))
    stale = [f"{b.asset} ({b.as_of})" for b in bundles if (on - b.as_of).days > EVIDENCE_MAX_AGE_DAYS or b.as_of > on]
    checks.append(_check(1, "fresh", f"Evidence scanned within {EVIDENCE_MAX_AGE_DAYS} days of the assessment",
                         not stale, "stale or future-dated: " + ", ".join(stale) if stale else ""))

    # Level 2: Inventoried
    unreviewed = [f"{b.asset}: {sum(1 for f in b.findings if (f.review or {}).get('reviewer'))}/{len(b.findings)}"
                  for b in bundles if any(not (f.review or {}).get("reviewer") for f in b.findings)]
    checks.append(_check(2, "cbom-reviewed", "Complete CBOM: every finding reviewed, with the reviewer named",
                         not unreviewed, "reviewed: " + "; ".join(unreviewed) if unreviewed else ""))
    unsigned = []
    for b in bundles:
        r = b.signoff
        if r is None:
            unsigned.append(f"{b.asset}: review not signed")
        elif r["problems"]:
            unsigned.append(f"{b.asset}: " + "; ".join(r["problems"][:2]))
    signed_detail = "; ".join(unsigned) if unsigned else "; ".join(
        f"{b.asset}: {len(b.signoff['signers'])} signer(s), two-person {b.signoff['two_person']['met']}/"
        f"{b.signoff['two_person']['required']}" for b in bundles)
    checks.append(_check(2, "review-signed", "Review decisions signed by the people who made them; risk-lowering "
                         "decisions on Critical and High findings checked by a second person (proposed for v1.0)",
                         not unsigned, signed_detail, advisory=True))
    classes = [c for c in app.get("data_classes", []) if c.get("name") and isinstance(c.get("secrecy_years"), int)]
    checks.append(_check(2, "data-classes", "Data classes with a stated secrecy life", classes,
                         ", ".join(f"{c['name']} ({c['secrecy_years']}y)" for c in classes) or "none declared"))
    longest = max((c["secrecy_years"] for c in classes), default=0)
    understated = [f"{b.asset} scored with {b.secrecy_years}y" for b in bundles if b.secrecy_years < longest]
    checks.append(_check(2, "secrecy-scored", "Risk scored with the longest declared secrecy life "
                         f"({longest} years)", not understated, "; ".join(understated)))
    gaps = [f"{s['asset']}: {len(s['not_in_evidence'])} use(s) not in the evidence" for s in samples
            if s["not_in_evidence"]]
    gaps += [f"{s['asset']}: rescanned commit differs from the evidence" for s in samples
             if s["commit_matches"] is False]
    checks.append(_check(2, "resample", "Assessor's sample rescan finds nothing the evidence missed",
                         samples and not gaps,
                         "; ".join(gaps) if gaps else (f"{len(samples)} sample(s) match" if samples
                                                       else "no sample rescan done (use --resample)")))

    # Level 3: Agile
    agility = app.get("agility") or {}
    checks.append(_check(3, "abstraction", "Crypto abstraction layer in the products", agility.get("abstraction"),
                         agility.get("abstraction", "not evidenced")))
    swap = agility.get("swap_test") or {}
    swap_ok = bool(swap.get("passed") and swap.get("ref") and swap.get("date")
                   and (on - _date(swap["date"], "swap_test date")).days <= 365)
    checks.append(_check(3, "swap-test", "An algorithm swap tested in the last 12 months", swap_ok,
                         f"{swap.get('ref', 'no test')} {swap.get('date', '')}".strip()))
    ext = [f"{b.asset}: {f.label} at {f.path}" for b, f in live
           if (f.exposure or b.exposure) == "external" and f.primitive in KEY_EXCHANGE
           and f.quantum_status != "resistant"]
    checks.append(_check(3, "hybrid-external", "Hybrid or PQC key exchange on every external interface", not ext,
                         "; ".join(ext[:5]) + (f" and {len(ext) - 5} more" if len(ext) > 5 else "")))

    # Level 4: Migrated
    def excepted(f: Finding) -> bool:
        e = exceptions.get(f.id)
        if not e:
            return False
        ends = _date(e.get("ends", ""), f"exception for {f.id}")
        return on <= ends <= LEGACY_EXCEPTION_LATEST
    high_risk = [f"{b.asset}: {f.label} at {f.path}" for b, f in live
                 if f.band in ("Critical", "High") and f.quantum_status in ("broken", "unknown") and not excepted(f)]
    checks.append(_check(4, "migrated", "All Critical and High uses on PQC, or a legacy exception ending by "
                         f"{LEGACY_EXCEPTION_LATEST.year}", not high_risk,
                         f"{len(high_risk)} left, e.g. " + "; ".join(high_risk[:3]) if high_risk else ""))

    # Level 5: Quantum-native
    broken = [f for _, f in live if f.quantum_status in ("broken", "unknown")]
    binaries = binary_gaps(app, bundles)
    detail = "; ".join(([f"{len(broken)} finding(s) left"] if broken else [])
                       + ([f"{len(binaries)} binary component(s) without evidence, counted as unknown: "
                           + ", ".join(binaries)] if binaries else []))
    checks.append(_check(5, "pqc-only", "No quantum-broken or unknown cryptography left", not broken and not binaries,
                         detail))
    checks.append(_check(5, "monitoring", "Enrolled in continuous surveillance",
                         (app.get("monitoring") or {}).get("enrolled"), ""))
    # A supplier with an approved no-cryptography exemption in force is left out, by the same rule as the
    # supply-chain view (supply._exemption): void once its review date passes or its shared evidence shows
    # cryptography, and then it counts in full.
    from .supply import _exemption
    suppliers = app.get("suppliers", [])
    bad, exempt = [], []
    for s in suppliers:
        ex = _exemption(s, (supplier_bundles or {}).get(s.get("id", "")), on)
        if ex["applies"]:
            exempt.append(f"{s.get('name')} (review by {ex['review_by']})")
            continue
        st = (supplier_status or {}).get(s.get("certificate", ""))
        if not st or st["status"] not in ("active", "fix-window") or st["level"] < 4:
            bad.append(f"{s.get('name')}: " + (f"{st['status']}, level {st['level']}" if st else "not on the register")
                       + (f" (no-cryptography exemption does not apply: {ex['problem']})" if ex["problem"] else ""))
    note = f"exempt as holding no cryptography: {', '.join(exempt)}" if exempt else ""
    checks.append(_check(5, "supplier-tree", "Every supplier certified at level 4 or above, or exempt as holding "
                         "no cryptography", not bad,
                         "; ".join(bad + ([note] if note else [])) if bad
                         else f"{len(suppliers)} supplier(s)" + (f"; {note}" if note else "")))
    return checks


def binary_gaps(app: dict, bundles: list[Bundle]) -> list[str]:
    """Declared binary or firmware components with no evidence of their own (v0.9 5.3): unknown status.

    `evidence` names the bundle that covers the component: a scan of its source, or a binary scan of
    the shipped image. If the component also gives the image's `sha384`, that bundle must have
    scanned exactly that file and read every part of it."""
    by_asset = {b.asset: b for b in bundles}
    out = []
    for c in app.get("binary_components", []):
        if not c.get("name"):
            raise ValueError("every binary component needs a name")
        label = f"{c['name']}" + (f" in {c['product']}" if c.get("product") else "")
        bundle = by_asset.get(c.get("evidence"))
        if bundle is None:
            out.append(label)
            continue
        want = (c.get("sha384") or "").lower()
        if want:
            seen = [b for b in bundle.binaries if b.get("sha384") == want]
            if not seen:
                out.append(f"{label} (evidence {bundle.asset} did not scan an image with that SHA-384)")
            elif not all(b.get("complete") for b in seen):
                out.append(f"{label} (evidence {bundle.asset} could not read all of the image)")
    return out


def exception_summary(app: dict, on: date) -> dict:
    """Legacy exceptions in force on a date, for the certificate (v0.9 8.3)."""
    ends = [_date(e.get("ends", ""), f"exception for {e.get('finding')}") for e in app.get("exceptions", [])]
    live = [d for d in ends if on <= d <= LEGACY_EXCEPTION_LATEST]
    return {"count": len(live), "latest_end": max(live).isoformat() if live else None}


def level_met(checks: list[dict]) -> int:
    met = 0
    for n in LEVELS:
        if all(c["met"] for c in checks if c["level"] <= n and not c.get("advisory")):
            met = n
        else:
            break
    return met


# ---------------------------------------------------------------- assessment, decision, certificate

def assess(app: dict, bundles: list[Bundle], assessor: str, on: date, samples: list[dict],
           supplier_status: dict | None = None, supplier_bundles: dict | None = None) -> dict:
    check_application(app)
    coi = conflicts(app, assessor, on)
    if coi:
        raise ValueError("conflict of interest: " + "; ".join(coi))
    checks = evaluate(app, bundles, on, samples, supplier_status, supplier_bundles)
    met = level_met(checks)
    baseline = sorted({f.id for b in bundles for f in b.live if f.band == "Critical" and f.quantum_status == "broken"})
    return {"type": "qrbd-assessment", "standard": STANDARD, "risk_model": risk.MODEL_VERSION, "application": app,
            "application_sha384": hashlib.sha384(evidence.canonical(app)).hexdigest(),
            "assessor": assessor, "date": on.isoformat(), "evidence": [b.ref() for b in bundles],
            "samples": samples, "checks": checks, "level_met": met,
            "binary_components_without_evidence": binary_gaps(app, bundles),
            "gaps": [c for c in checks if not c["met"] and c["level"] <= app["level_sought"] and not c.get("advisory")],
            "advisories": [c for c in checks if not c["met"] and c.get("advisory")],
            "baseline_critical": baseline}


def decide(signed_assessment: dict, assessor_pub: bytes, panel: str, decision: str, on: date,
           level: int | None = None, appeal_of: dict | None = None, issuer_pub: bytes | None = None) -> dict:
    problems = verify_doc(signed_assessment, assessor_pub, role="assessor")
    if problems:
        raise ValueError("assessment does not verify: " + "; ".join(problems))
    a = signed_assessment["payload"]
    if panel.strip().casefold() == a["assessor"].strip().casefold():
        raise ValueError("the panel member may not be the assessor")
    appeal = _check_appeal(appeal_of, issuer_pub, a, panel, on) if appeal_of is not None else None
    coi = conflicts(a["application"], panel, on)
    if coi:
        raise ValueError("conflict of interest: " + "; ".join(coi))
    if on < _date(a["date"], "assessment date"):
        raise ValueError("decision is dated before the assessment")
    base = {"standard": STANDARD, "applicant": a["application"]["applicant"], "scope": a["application"]["scope"],
            "assessment_sha384": doc_hash(signed_assessment), "assessor": a["assessor"],
            "assessor_key": signed_assessment["signature"]["key_id"], "panel": panel, "decided": on.isoformat()}
    if appeal:
        base["appeal_of"] = appeal
    if decision == "refuse":
        return dict(base, type="qrbd-refusal", level_sought=a["application"]["level_sought"],
                    gaps=[{"level": g["level"], "requirement": g["requirement"], "detail": g["detail"]}
                          for g in a["gaps"]])
    if decision != "approve":
        raise ValueError("decision must be approve or refuse")
    level = level or min(a["application"]["level_sought"], a["level_met"])
    if a["level_met"] < 1:
        raise ValueError("the assessment met no level: refuse, listing the gaps")
    if level > a["level_met"]:
        raise ValueError(f"the assessment supports level {a['level_met']} at most, not {level}")
    try:
        expires = on.replace(year=on.year + VALID_YEARS)
    except ValueError:  # 29 February
        expires = on.replace(year=on.year + VALID_YEARS, day=28)
    cert_id = f"QRBD-{on.year}-{base['assessment_sha384'][:10].upper()}"
    return dict(base, type="qrbd-certificate", certificate_id=cert_id, level=level, level_name=LEVELS[level],
                issued=on.isoformat(), expires=expires.isoformat(),
                evidence=[{k: e[k] for k in ("asset", "bundle_id", "manifest_sha384", "as_of")} for e in a["evidence"]],
                baseline_critical=a["baseline_critical"],
                legacy_exceptions=exception_summary(a["application"], on),
                conditions=f"Valid while active on the public register. Fresh evidence at least every "
                           f"{EVIDENCE_MAX_AGE_DAYS} days; none for {EVIDENCE_LAPSE_DAYS} days suspends it. A new "
                           f"critical weakness opens a {FIX_WINDOW_DAYS}-day fix window; unfixed, the certificate "
                           f"is suspended.")


def _check_appeal(refusal: dict, issuer_pub: bytes | None, a: dict, panel: str, on: date) -> dict:
    """An appeal against a refusal: same applicant, within APPEAL_DAYS, no member of the refusing panel."""
    if issuer_pub is None:
        raise ValueError("an appeal needs the issuer public key to check the refusal")
    problems = verify_doc(refusal, issuer_pub, role="issuer")
    if problems:
        raise ValueError("refusal does not verify: " + "; ".join(problems))
    r = refusal["payload"]
    if r.get("type") != "qrbd-refusal":
        raise ValueError("only a refusal can be appealed this way")
    if r["applicant"] != a["application"]["applicant"]:
        raise ValueError("the refusal is for a different applicant")
    refused = _date(r["decided"], "refusal date")
    if not refused <= on <= refused + timedelta(days=APPEAL_DAYS):
        raise ValueError(f"an appeal must be decided within {APPEAL_DAYS} days of the refusal ({refused})")
    if panel.strip().casefold() == r["panel"].strip().casefold():
        raise ValueError("the appeal panel may not include a member of the panel that refused")
    return {"refusal_sha384": doc_hash(refusal), "refused": r["decided"], "refusing_panel": r["panel"]}


# ---------------------------------------------------------------- register

def read_register(reg: Path) -> list[dict]:
    path = Path(reg) / REGISTER_FILE
    if not path.exists():
        return []
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def verify_register(reg: Path, trusted_pub: bytes | None = None) -> list[str]:
    reg = Path(reg)
    pub = trusted_pub if trusted_pub is not None else (
        (reg / ISSUER_PUB).read_bytes() if (reg / ISSUER_PUB).exists() else None)
    entries = read_register(reg)
    if entries and pub is None:
        return ["no issuer public key"]
    problems, prev = [], None
    for n, e in enumerate(entries):
        problems += [f"entry {n}: {p}" for p in verify_doc(e, pub, role="issuer")]
        p = e.get("payload", {})
        if p.get("seq") != n:
            problems.append(f"entry {n}: sequence number {p.get('seq')}")
        if p.get("prev") != prev:
            problems.append(f"entry {n}: chain broken (prev hash does not match)")
        if p.get("event") == "issued":
            problems += [f"entry {n}: certificate {q}" for q in verify_doc(p.get("certificate", {}), pub, "issuer")]
        prev = doc_hash(e)
    return problems


def _append(reg: Path, key: mldsa.MLDSA65PrivateKey, event: str, cert_id: str, at: date, **data) -> dict:
    reg = Path(reg)
    reg.mkdir(parents=True, exist_ok=True)
    pub = evidence.public_raw(key)
    if (reg / ISSUER_PUB).exists():
        if (reg / ISSUER_PUB).read_bytes() != pub:
            raise ValueError("this key is not the register's issuer key")
    else:
        (reg / ISSUER_PUB).write_bytes(pub)
    problems = verify_register(reg, pub)
    if problems:
        raise ValueError("register does not verify: " + "; ".join(problems))
    entries = read_register(reg)
    if entries and at < _date(entries[-1]["payload"]["at"], "last entry"):
        raise ValueError("register entries must be in date order")
    entry = sign_doc({"seq": len(entries), "prev": doc_hash(entries[-1]) if entries else None, "event": event,
                      "certificate_id": cert_id, "at": at.isoformat(), **data}, key, "issuer")
    with (reg / REGISTER_FILE).open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry, sort_keys=True, ensure_ascii=False) + "\n")
    write_index(reg)
    return entry


def publish(reg: Path, signed_cert: dict, key: mldsa.MLDSA65PrivateKey) -> dict:
    problems = verify_doc(signed_cert, evidence.public_raw(key), role="issuer")
    if problems:
        raise ValueError("certificate was not signed by this issuer: " + "; ".join(problems))
    c = signed_cert["payload"]
    if c.get("type") != "qrbd-certificate":
        raise ValueError("only certificates are published; refusals stay with the applicant")
    if any(e["payload"]["certificate_id"] == c["certificate_id"] for e in read_register(reg)):
        raise ValueError(f"{c['certificate_id']} is already on the register")
    return _append(reg, key, "issued", c["certificate_id"], _date(c["issued"], "issued"), certificate=signed_cert)


def status(reg: Path, cert_id: str, on: date) -> dict | None:
    """Replay the register for one certificate as of a date."""
    entries = [e["payload"] for e in read_register(reg) if e["payload"]["certificate_id"] == cert_id]
    entries = [e for e in entries if _date(e["at"], "entry") <= on]
    if not entries or entries[0]["event"] != "issued":
        return None
    cert = entries[0]["certificate"]["payload"]
    st = {"certificate_id": cert_id, "applicant": cert["applicant"], "scope": cert["scope"], "level": cert["level"],
          "level_name": cert["level_name"], "issued": cert["issued"], "expires": cert["expires"],
          "status": "active", "fix_by": None, "open_findings": [], "history": [], "reason": None,
          "evidence_as_of": max(e["as_of"] for e in cert["evidence"])}
    for e in entries:
        st["history"].append(f"{e['at']} {e['event']}")
        for ref in e.get("evidence", []) if e["event"] != "issued" else []:
            st["evidence_as_of"] = max(st["evidence_as_of"], ref["as_of"])
        if e["event"] == "fix-window-opened":
            st.update(status="fix-window", fix_by=e["fix_by"], open_findings=e["findings"])
        elif e["event"] in ("fix-window-closed", "reinstated"):
            st.update(status="active", fix_by=None, open_findings=[])
        elif e["event"] == "suspended":
            st.update(status="suspended", fix_by=None, open_findings=e["findings"])
        elif e["event"] == "withdrawn":
            st.update(status="withdrawn", reason=e.get("reason"))
    if st["status"] == "fix-window" and on > _date(st["fix_by"], "fix_by"):
        st["status"] = "overdue"  # the window has passed; suspension is due at the next surveillance
    lapsed = (on - _date(st["evidence_as_of"], "evidence")).days > EVIDENCE_LAPSE_DAYS
    if st["status"] in ("active", "fix-window", "overdue") and lapsed:
        st.update(status="suspended", reason=f"no fresh evidence since {st['evidence_as_of']}", lapsed=True)
    if st["status"] != "withdrawn" and on > _date(cert["expires"], "expires"):
        st["status"] = "expired"
    return st


def all_status(reg: Path, on: date) -> dict[str, dict]:
    ids = dict.fromkeys(e["payload"]["certificate_id"] for e in read_register(reg))
    return {i: s for i in ids if (s := status(reg, i, on))}


def surveil(reg: Path, cert_id: str, bundles: list[Bundle], key: mldsa.MLDSA65PrivateKey, on: date) -> dict:
    """Compare fresh evidence with the certified baseline and record the result (every run is recorded)."""
    st = status(reg, cert_id, on)
    if st is None:
        raise ValueError(f"{cert_id} is not on the register")
    if st["status"] in ("withdrawn", "expired"):
        raise ValueError(f"{cert_id} is {st['status']}")
    cert = next(e["payload"]["certificate"]["payload"] for e in read_register(reg)
                if e["payload"]["certificate_id"] == cert_id and e["payload"]["event"] == "issued")
    missing = [s for s in cert["scope"] if s not in {b.asset for b in bundles}]
    if missing:
        raise ValueError("surveillance needs fresh evidence for every product in scope; missing " + ", ".join(missing))
    baseline = set(cert["baseline_critical"])
    new = sorted({f.id for b in bundles for f in b.live
                  if f.band == "Critical" and f.quantum_status == "broken"} - baseline)
    refs = [b.ref() for b in bundles]
    if st.get("lapsed"):  # suspended for want of evidence: this evidence settles it either way
        if new:
            return _append(reg, key, "suspended", cert_id, on, evidence=refs, findings=new)
        return _append(reg, key, "reinstated", cert_id, on, evidence=refs, findings=[])
    if st["status"] in ("fix-window", "overdue"):
        still = sorted(set(st["open_findings"]) & set(new))
        if not still:
            return _append(reg, key, "fix-window-closed", cert_id, on, evidence=refs, findings=[])
        if on > _date(st["fix_by"], "fix_by"):
            return _append(reg, key, "suspended", cert_id, on, evidence=refs, findings=still)
        return _append(reg, key, "surveyed", cert_id, on, evidence=refs, findings=still)
    if st["status"] == "suspended":
        if not new:
            return _append(reg, key, "reinstated", cert_id, on, evidence=refs, findings=[])
        return _append(reg, key, "surveyed", cert_id, on, evidence=refs, findings=new)
    if new:
        return _append(reg, key, "fix-window-opened", cert_id, on, evidence=refs, findings=new,
                       fix_by=(on + timedelta(days=FIX_WINDOW_DAYS)).isoformat())
    return _append(reg, key, "surveyed", cert_id, on, evidence=refs, findings=[])


def withdraw(reg: Path, cert_id: str, key: mldsa.MLDSA65PrivateKey, on: date, reason: str) -> dict:
    """End a certificate for good (v0.9 7.5): false evidence, or surveillance refused. It cannot be reinstated."""
    if not reason or not reason.strip():
        raise ValueError("a withdrawal needs a reason")
    st = status(reg, cert_id, on)
    if st is None:
        raise ValueError(f"{cert_id} is not on the register")
    if st["status"] == "withdrawn":
        raise ValueError(f"{cert_id} is already withdrawn")
    return _append(reg, key, "withdrawn", cert_id, on, reason=reason.strip())


# ---------------------------------------------------------------- public index

STATUS_COLOUR = {"active": "#1a7f37", "fix-window": "#9a6700", "overdue": "#cf222e", "suspended": "#cf222e", "expired": "#57606a",
                 "withdrawn": "#57606a"}


def write_index(reg: Path, on: date | None = None) -> None:
    reg = Path(reg)
    entries = read_register(reg)
    on = on or (max(_date(e["payload"]["at"], "entry") for e in entries) if entries else date.today())
    rows = []
    for st in all_status(reg, on).values():
        colour = STATUS_COLOUR.get(st["status"], "#57606a")
        note = f" until {st['fix_by']}" if st["fix_by"] else (f": {st['reason']}" if st["reason"] else "")
        rows.append(f"<tr><td><code>{html.escape(st['certificate_id'])}</code></td>"
                    f"<td>{html.escape(st['applicant'])}</td><td>{html.escape(', '.join(st['scope']))}</td>"
                    f"<td>{st['level']} {html.escape(st['level_name'])}</td><td>{st['issued']}</td>"
                    f"<td>{st['expires']}</td><td style='color:{colour};font-weight:600'>"
                    f"{html.escape(st['status'])}{html.escape(note)}</td></tr>")
    pub = (reg / ISSUER_PUB).read_bytes() if (reg / ISSUER_PUB).exists() else b""
    head = entries[-1] if entries else None
    (reg / "index.html").write_text(f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>QRbD certificate register</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{{font:15px/1.5 system-ui,sans-serif;max-width:1100px;margin:2rem auto;padding:0 1rem;color:#1f2328}}
table{{border-collapse:collapse;width:100%}}th,td{{text-align:left;padding:.45rem .6rem;border-bottom:1px solid #d0d7de;
vertical-align:top}}th{{font-size:13px;color:#57606a}}code{{font-size:13px}}.muted{{color:#57606a;font-size:13px}}</style>
</head><body>
<h1>QRbD certificate register</h1>
<p>Certificates issued under {html.escape(STANDARD)}. Status as of {on.isoformat()}. A certificate is valid only
while it shows <b>active</b> here (or <b>fix-window</b>, while a newly found weakness is being fixed).</p>
<table><thead><tr><th>Certificate</th><th>Holder</th><th>Scope</th><th>Level</th><th>Issued</th><th>Expires</th>
<th>Status</th></tr></thead><tbody>
{''.join(rows) or '<tr><td colspan="7">No certificates yet.</td></tr>'}
</tbody></table>
<p class="muted">Check it yourself: <code>qr register verify --register DIR --issuer-pub FILE</code> checks every
entry's ML-DSA-65 signature and the hash chain. Issuer key {html.escape(evidence.key_id(pub)) if pub else "none"};
{len(entries)} entries; head hash {doc_hash(head)[:24] if head else "none"}.
Prototype register: not an accredited certification scheme.</p>
</body></html>
""", encoding="utf-8")
