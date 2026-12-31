"""Migration plan: what to change, in what order, and what has to come first.

Findings are grouped into work items: one per algorithm and workstream. The workstream says what
kind of change it is:

    rotate-key     a private key in source or firmware: rotate it now, whatever else happens
    library        a crypto library (declared dependency or linked into a binary)
    trust-anchor   certificates and embedded public keys: the PKI, and firmware update-signing keys
    protocol       TLS and SSH settings, in configuration files or seen on a live endpoint
    code           application code that calls a crypto API
    firmware       an algorithm implemented inside a binary
    investigate    content the scan could not read: find out what is in it

Each item's phase comes from its score: Phase 1 for Critical and High, Phase 2 for Medium,
Phase 3 for monitoring. The dependency rules then pull prerequisites forward:

1. A library without post-quantum algorithms comes before the code, protocol settings,
   certificates and firmware that would use them: nothing can call ML-KEM until the library has it.
2. Trust anchors come before the protocol settings and the signature code that rely on them: a
   service cannot present or check a post-quantum certificate that does not exist yet.
3. In firmware, the update-signing key comes first: devices must trust a post-quantum update key
   (delivered by an update still signed the old way) before later firmware can be delivered safely.

A prerequisite takes the earliest phase of anything that needs it, so a low-scoring library upgrade
that a Critical fix depends on moves into Phase 1, with the reason recorded. Rotating an exposed key
and investigating unread content need nothing first, and nor does replacing a hash or TLS version
that is already broken, except in firmware, where every change travels through the update channel.

Only work items that still need changing take part: resistant items need nothing and block nothing.
"""

from __future__ import annotations

from collections import OrderedDict

from .models import Finding, band_for

PHASES = ("Phase 1", "Phase 2", "Phase 3: monitor")
WORKSTREAMS = {
    "rotate-key": "Rotate exposed key",
    "library": "Library",
    "trust-anchor": "Trust anchor",
    "protocol": "Protocol setting",
    "code": "Application code",
    "firmware": "Firmware",
    "investigate": "Investigate",
}
PUBLIC_KEY = ("pke", "signature", "key-agree", "kem")


def workstream(f: Finding) -> str:
    if f.rule_id in ("qr.bin.unopened", "qr.pki.keystore-locked"):
        return "investigate"
    if f.rule_id.startswith("qr.any.") or f.rule_id in ("qr.bin.private-key", "qr.jwk.private-key", "qr.pgp.private-key", "qr.pki.private-key", "qr.dnssec.private-key",
                                                                   "qr.cfg.wireguard-private-key"):
        return "rotate-key"
    if f.module == "deps" or f.rule_id.startswith("qr.bin.lib-"):
        return "library"
    if f.module == "pki" or f.rule_id in ("qr.bin.certificate", "qr.bin.public-key") or f.rule_id.startswith("qr.sign."):
        return "trust-anchor"
    if f.module in ("config", "endpoint"):
        return "protocol"
    if f.module == "binary":
        return "firmware"
    return "code"


def _phase(band: str) -> str:
    return {"Critical": "Phase 1", "High": "Phase 1", "Medium": "Phase 2"}.get(band, "Phase 3: monitor")


def _needs_change(item: dict) -> bool:
    return item["status"] != "resistant"


def _prerequisites(item: dict, items: list[dict]) -> list[dict]:
    """The work items that must be done before this one (rules 1 to 3 in the module docstring)."""
    if not _needs_change(item) or item["stream"] in ("rotate-key", "investigate"):
        return []
    out = []
    uses_public_key = item["primitive"] in PUBLIC_KEY
    for other in items:
        if other is item or not _needs_change(other):
            continue
        s = other["stream"]
        if s == "library" and item["stream"] in ("code", "protocol", "trust-anchor", "firmware") and uses_public_key:
            out.append(other)  # rule 1
        elif s == "trust-anchor" and other["update_key"] is False and (
                item["stream"] == "protocol" or (item["stream"] == "code" and item["primitive"] == "signature")):
            out.append(other)  # rule 2
        elif other["update_key"] and item["stream"] == "firmware":
            out.append(other)  # rule 3
    return out


def _name(item: dict) -> str:
    return f"{item['label']} ({WORKSTREAMS[item['stream']].lower()})"


def build(findings: list[Finding]) -> list[dict]:
    """Work items in the order to do them. Each: label, stream, count, files, tests, accepted, top,
    band, phase, fix, status, needs (labels of prerequisites), needed_by, moved_up (reason or None)."""
    groups: "OrderedDict[tuple[str, str], list[Finding]]" = OrderedDict()
    for f in sorted(findings, key=lambda f: -f.scores.get("central", 0.0)):
        groups.setdefault((f.label, workstream(f)), []).append(f)
    items = []
    for (label, stream), group in groups.items():
        top = max(i.scores.get("central", 0.0) for i in group)
        band = band_for(top)
        statuses = {i.quantum_status for i in group}
        status = next((s for s in ("broken", "unknown", "weakened", "resistant") if s in statuses), "unknown")
        items.append({
            "label": label + (" private key" if stream == "rotate-key" and "key" not in label.lower() else ""),
            "stream": stream, "count": len(group), "files": len({i.path for i in group}),
            "tests": sum(i.in_tests for i in group),
            "accepted": sum(1 for i in group if i.review and i.review["decision"] == "accept-risk"),
            "top": top, "band": band, "phase": _phase(band), "fix": group[0].fix_hint, "status": status,
            "primitive": group[0].primitive,
            "update_key": stream == "trust-anchor" and any(i.rule_id == "qr.bin.public-key" for i in group),
            "needs": [], "needed_by": [], "moved_up": None,
        })

    edges = {id(i): _prerequisites(i, items) for i in items}
    for item in items:
        item["needs"] = [_name(p) for p in edges[id(item)]]
        for p in edges[id(item)]:
            p["needed_by"].append(_name(item))

    # Pull prerequisites forward to the earliest phase that needs them, until nothing changes.
    changed = True
    while changed:
        changed = False
        for item in items:
            for p in edges[id(item)]:
                if PHASES.index(p["phase"]) > PHASES.index(item["phase"]):
                    p["phase"] = item["phase"]
                    p["moved_up"] = f"needed first by {_name(item)}, {item['band']}"
                    changed = True

    # Within a phase: prerequisites before what needs them, otherwise highest score first.
    ordered: list[dict] = []
    for phase in PHASES:
        pending = sorted((i for i in items if i["phase"] == phase), key=lambda i: (-i["top"], i["label"]))
        while pending:
            ready = next(i for i in pending
                         if not any(p in pending for p in edges[id(i)]))  # a DAG: there is always one ready
            ordered.append(ready)
            pending.remove(ready)
    for item in ordered:
        del item["update_key"], item["primitive"]
    return ordered
