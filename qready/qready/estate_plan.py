"""An initial post-quantum migration plan for an estate, against one source's official milestones.

The UK NCSC asks organisations to "Build an initial plan for migration" by 2028, identifying
"highest-priority, earliest migration activities", "dependencies on your suppliers and physical
infrastructure" and any "requirement to migrate any long-lived hardware roots of trust"
(deadlines.py, uk-ncsc). This builds such a plan from what the engine holds, and nothing else:

* the work items plan.py makes from the open findings in the latest signed scan of each asset (one per
  algorithm and workstream, with prerequisites pulled forward), keeping those whose status is broken or
  unknown. Each says whether it is a quantum-vulnerable public-key algorithm (timeline.py's families:
  RSA, elliptic-curve, finite-field) or something else: broken today whatever quantum computers do (MD5,
  SHA-1, an old TLS version), or of unknown status;
* the source's priority milestone and completion milestone, as quoted in deadlines.py;
* where a supply programme is loaded, each supplier that does not yet meet its requirement.

Which work counts as "highest priority" is not defined by any of the sources. The plan's own rule,
stated in every plan it makes: plan.py's Phase 1 (Critical or High, and the prerequisites they need)
and every item in firmware (a long-lived component) are due by the priority milestone; Phase 2 and
monitoring items by the completion milestone. The pace each phase needs is the count divided by the days left, per 90 days. It
is arithmetic, not a forecast.
"""

from __future__ import annotations

from datetime import date

from . import deadlines, timeline
from . import plan as work

PRIORITY_RULE = ("Engine's rule, not the source's: Phase 1 work (Critical or High, with the prerequisites they need) "
                 "and all firmware work are due by the priority milestone; the rest by the completion milestone.")
LIMITS = [
    "Covers only the assets scanned on this server, as their latest signed scans show them.",
    "Work items keep the order the engine's planner gives within each asset: prerequisites first, then the highest score.",
    "Items with findings an assessor accepted as a risk are still listed, with the count accepted.",
    "Supplier dependencies come from the supply programme's register, as of the programme's sample date.",
    "The pace needed is arithmetic over the days left, not a forecast.",
]


def _milestone(src: dict, kind: str, on: date) -> dict | None:
    for m in src["milestones"]:
        if m["kind"] == kind and m["deadline"] and date.fromisoformat(m["deadline"]) >= on:
            return m
    return None


def _pace(n: int, by: str | None, on: date) -> dict:
    if not by:
        return {"days_left": None, "needed_per_90_days": None}
    days = (date.fromisoformat(by) - on).days
    return {"days_left": days, "needed_per_90_days": round(n / days * 90, 2) if days > 0 and n else 0.0}


def build(source_id: str, scans: list[tuple[dict, list]], suppliers: list[dict] | None, on: date) -> dict:
    """scans: (scan summary, live findings) for the latest estate scan of each asset."""
    src = next((s for s in deadlines.SOURCES if s["id"] == source_id), None)
    if src is None:
        raise ValueError("source: one of " + ", ".join(s["id"] for s in deadlines.SOURCES))
    prio, done = _milestone(src, "priority", on), _milestone(src, "complete", on)
    if done is None:
        raise ValueError(f"{src['country']}: no completion milestone on or after {on}")
    phases = {"priority": [], "complete": []}
    for scan, findings in scans:
        firmware = (scan.get("asset_profile") or {}).get("component_kind") == "firmware"
        live = [f for f in findings if not f.dismissed]
        for it in work.build(live):
            if it["status"] not in ("broken", "unknown"):
                continue
            early = prio is not None and (it["phase"] == "Phase 1" or firmware)
            why = (it["moved_up"] and f"prerequisite: {it['moved_up']}") or ("firmware: long-lived" if firmware and it["phase"] != "Phase 1"
                                                                          else f"{it['phase']}, {it['band']}")
            phases["priority" if early else "complete"].append({
                "asset": scan["asset"], "scan": scan["id"], "label": it["label"], "stream": it["stream"],
                "workstream": work.WORKSTREAMS[it["stream"]], "band": it["band"], "engine_phase": it["phase"],
                "score_central": round(it["top"], 2), "findings": it["count"], "files": it["files"],
                "accepted": it["accepted"], "needs": it["needs"], "fix": it["fix"], "firmware": firmware, "why": why,
                "kind": "quantum-vulnerable public key" if timeline.family(it["label"]) else
                        "not public-key, broken today, quantum or not" if it["status"] == "broken" else
                        "not public-key, status unknown: find out what it is"})
    deps = [{"id": s["id"], "name": s["name"], "supplies": s["supplies"], "standing": s["standing"],
             "status": s["status"], "action": s["action"], "urgency": s["urgency"]}
            for s in (suppliers or [])
            if s["standing"] not in ("meets", "exempt") or (s.get("exemption") or {}).get("problem")]
    deps.sort(key=lambda d: (-d["urgency"], d["name"]))
    out_phases = []
    for key, m in (("priority", prio), ("complete", done)):
        items = phases[key]
        out_phases.append({"phase": key, "milestone": m, "items": items, "count": len(items),
                           "findings": sum(i["findings"] for i in items),
                           "assets": sorted({i["asset"] for i in items}), **_pace(len(items), m["deadline"] if m else None, on)})
    return {"type": "qready-initial-migration-plan", "as_of": on.isoformat(),
            "source": {k: src[k] for k in ("id", "authority", "country", "title", "published", "applies_to", "url", "deadline_note")},
            "rule": PRIORITY_RULE if prio else "This source names no priority milestone ahead: every finding is due by completion.",
            "phases": out_phases, "suppliers": deps, "suppliers_loaded": suppliers is not None,
            "scans": [{"id": s["id"], "asset": s["asset"], "as_of": s["as_of"]} for s, _ in scans],
            "limitations": LIMITS}
