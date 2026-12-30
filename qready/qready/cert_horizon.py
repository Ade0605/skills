"""Certificates that stay valid past a migration milestone.

A certificate's validity is fixed when it is issued. One with a quantum-vulnerable key (RSA, ECDSA,
EdDSA, DSA: the scanners' status "broken") whose last valid day falls after a milestone will still be
in use after that milestone unless it is replaced early. This lists them, from the latest signed scan of
each asset, against one source's milestones (deadlines.py):

* every milestone of kind "complete" or "deprecate", and "priority" (which applies only to the systems
  the source calls high priority, and the list says so);
* not a milestone with a stated scope (OMB M-26-15 covers key establishment, not certificates).

"Past a milestone" means the certificate's last valid day is later than the milestone's deadline date,
the last day by which the source expects the change (deadlines.py explains each date). The dates come
from the certificate itself: findings made before the scanners recorded `not_after` fall back to the
expiry date in the finding's evidence text, which the same scanners wrote; a finding with neither is
listed as unknown, never guessed.
"""

from __future__ import annotations

import re
from datetime import date

from . import deadlines

CERT_RULES = ("qr.pki.certificate", "qr.bin.certificate", "qr.sign.authenticode", "qr.sign.jar")  # a signature: its signer's certificate
_EXPIRES = re.compile(r"; expires (\d{4}-\d{2}-\d{2})")
_SIGNER = re.compile(r" signature \d+(?: \(nested\))? by (.*?); ")


def not_after(f) -> tuple[str | None, str]:
    if f.not_after:
        return f.not_after[:10], "certificate"  # notAfter is inclusive (RFC 5280): its day is the last valid day
    m = _EXPIRES.search(f.snippet or "")
    return (m.group(1), "evidence text") if m else (None, "not recorded")


def _subject(f) -> str | None:
    """The certificate's subject, from the evidence text: "... certificate at offset 0x..: SUBJECT; expires ..."
    for certificates, "... signature N by SUBJECT; ..." for code signatures."""
    if not f.snippet:
        return None
    if f.rule_id.startswith("qr.sign."):
        m = _SIGNER.search(f.snippet)
        return m.group(1) if m else None
    return f.snippet.split(": ", 1)[-1].split("; ")[0]


def build(source_id: str, scans: list[tuple[dict, list]], on: date) -> dict:
    src = next((s for s in deadlines.SOURCES if s["id"] == source_id), None)
    if src is None:
        raise ValueError("source: one of " + ", ".join(s["id"] for s in deadlines.SOURCES))
    marks = [m for m in src["milestones"] if m["deadline"] and not m.get("scope")
             and m["kind"] in ("priority", "deprecate", "complete")]
    certs = []
    for scan, findings in scans:
        for f in findings:
            if f.rule_id not in CERT_RULES or f.dismissed:
                continue
            day, how = not_after(f)
            vulnerable = f.quantum_status == "broken"
            past = [m["when"] for m in marks if day and day > m["deadline"]] if vulnerable else []
            certs.append({"asset": scan["asset"], "scan": scan["id"], "id": f.id, "algorithm": f.label,
                          "quantum_vulnerable": vulnerable, "path": f.path, "not_after": day, "date_from": how,
                          "expired": bool(day and day < on.isoformat()),
                          "subject": _subject(f),
                          "valid_past": past})
    certs.sort(key=lambda c: (not c["valid_past"], -(len(c["valid_past"])), c["not_after"] or "9999", c["asset"], c["path"]))
    vul = [c for c in certs if c["quantum_vulnerable"]]
    return {"type": "qready-certificate-horizon", "as_of": on.isoformat(),
            "source": {k: src[k] for k in ("id", "authority", "country", "title", "url", "deadline_note")},
            "milestones": [{"when": m["when"], "deadline": m["deadline"], "kind": m["kind"], "text": m["text"],
                            "certificates_valid_past": sum(1 for c in vul if m["when"] in c["valid_past"])} for m in marks],
            "totals": {"certificates": len(certs), "quantum_vulnerable": len(vul),
                       "valid_past_any": sum(1 for c in vul if c["valid_past"]),
                       "expired": sum(1 for c in certs if c["expired"]),
                       "date_unknown": sum(1 for c in certs if not c["not_after"])},
            "certificates": certs,
            "notes": ["A priority milestone applies only to the systems the source calls high priority.",
                      "Milestones with a stated scope (OMB M-26-15: key establishment) are left out; a certificate is "
                      "not key establishment.",
                      "Dates are each certificate's own last valid day. Replacing a certificate early, before it "
                      "expires, removes it from this list at the next scan."]}
