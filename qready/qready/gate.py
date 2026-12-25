"""CI gate: stop new quantum-vulnerable cryptography before it merges.

QRbD's "secure by design" principle needs a check that runs on every change, not one at assessment
time. `qr gate` compares a fresh signed scan with a signed baseline (usually the last scan of the
main branch) and applies a policy:

- fail on new quantum-vulnerable uses in the listed bands (default Critical and High). "New" uses the
  same matching as `qr progress`: an edited line that keeps the same use is not new;
- fail when a post-quantum use disappears (it may be a rollback);
- fail when more than a set number of findings are open in a band (optional ceilings);
- an exception list lets a team accept a named finding for a while. Each exception needs a reason,
  an approver and an expiry date. An expired exception no longer applies, and the gate says so.

With no baseline every open finding counts as new: the gate for a product that starts clean.
Findings in test code are ignored unless the policy says otherwise, and findings an assessor
dismissed as false positives are always ignored.

Output: a verdict with each violation, and a SARIF 2.1.0 file so the findings appear as code
scanning alerts on the pull request.
"""

from __future__ import annotations

import fnmatch
import json
from datetime import date
from pathlib import Path

from . import __version__, certify
from .progress import _diff

DEFAULT_POLICY = {"fail_on_new": ["Critical", "High"], "fail_on_pq_removed": True, "max_open": {},
                  "ignore_tests": True, "allow": []}
BANDS = ("Critical", "High", "Medium", "Low")


def load_policy(path: Path | None) -> dict:
    policy = dict(DEFAULT_POLICY)
    if path is None:
        return policy
    given = certify.load_json(path)
    unknown = set(given) - set(DEFAULT_POLICY)
    if unknown:
        raise ValueError(f"policy has unknown keys: {', '.join(sorted(unknown))}")
    policy.update(given)
    for band in policy["fail_on_new"]:
        if band not in BANDS:
            raise ValueError(f"policy fail_on_new: {band!r} is not a band")
    for band, n in policy["max_open"].items():
        if band not in BANDS or not isinstance(n, int) or n < 0:
            raise ValueError(f"policy max_open: {band}={n!r} must be a band and a whole number")
    for n, ex in enumerate(policy["allow"]):
        missing = [k for k in ("reason", "approved_by", "expires") if not str(ex.get(k) or "").strip()]
        if missing:
            raise ValueError(f"policy allow[{n}] needs {', '.join(missing)}")
        if not (ex.get("id") or ex.get("rule_id")):
            raise ValueError(f"policy allow[{n}] needs an id or a rule_id to match")
        certify._date(ex["expires"], f"policy allow[{n}] expires")
    return policy


def _matches(ex: dict, f) -> bool:
    if ex.get("id") and ex["id"] != f.id:
        return False
    if ex.get("rule_id") and ex["rule_id"] != f.rule_id:
        return False
    return not ex.get("path") or fnmatch.fnmatch(f.path, ex["path"])


def _row(f) -> dict:
    return {"id": f.id, "rule_id": f.rule_id, "band": f.band, "status": f.quantum_status, "algorithm": f.label,
            "path": f.path, "line": f.line, "fix": f.fix_hint}


def evaluate(current: certify.Bundle, baseline: certify.Bundle | None, policy: dict, on: date) -> dict:
    if baseline is not None and baseline.asset != current.asset:
        raise ValueError(f"baseline is for {baseline.asset!r}, the scan is for {current.asset!r}")

    def keep(fs):
        return [f for f in fs if not (policy["ignore_tests"] and f.in_tests)]

    now = keep(current.live)
    before = keep(baseline.live) if baseline is not None else []
    d = _diff(before, now)
    new_ids = {f.id for f in d["new"] if f.quantum_status != "resistant"}
    active = [ex for ex in policy["allow"] if certify._date(ex["expires"], "expires") >= on]
    expired = [ex for ex in policy["allow"] if ex not in active]

    violations, allowed, used = [], [], set()

    def check(f, why):
        ex = next((e for e in active if _matches(e, f)), None)
        if ex:
            used.add(id(ex))
            allowed.append({**_row(f), "why": why, "exception": {k: ex[k] for k in ("reason", "approved_by", "expires")}})
        else:
            violations.append({**_row(f), "why": why})

    for f in d["new"]:
        if f.quantum_status != "resistant" and f.band in policy["fail_on_new"]:
            check(f, "new" if baseline is not None else "open (no baseline)")
    if policy["fail_on_pq_removed"]:
        for f in d["fixed"]:
            if f.quantum_status == "resistant":
                violations.append({**_row(f), "why": "post-quantum use removed"})
    open_by_band = {b: sum(1 for f in now if f.band == b and f.quantum_status != "resistant") for b in BANDS}
    ceilings = []
    for band, limit in policy["max_open"].items():
        if open_by_band[band] > limit:
            ceilings.append({"band": band, "open": open_by_band[band], "max": limit})

    unused = [ex for ex in active if id(ex) not in used]
    passed = not violations and not ceilings
    return {
        "type": "qready-gate", "asset": current.asset, "on": on.isoformat(), "passed": passed,
        "scan": {"bundle_id": current.manifest["bundle_id"], "manifest_sha384": current.manifest_sha384,
                 "as_of": current.as_of.isoformat()},
        "baseline": ({"bundle_id": baseline.manifest["bundle_id"], "manifest_sha384": baseline.manifest_sha384,
                      "as_of": baseline.as_of.isoformat()} if baseline is not None else None),
        "policy": policy, "violations": violations, "ceilings": ceilings, "allowed": allowed,
        "expired_exceptions": expired, "unused_exceptions": unused, "open_by_band": open_by_band,
        "new": sorted(new_ids), "pq_added": sum(1 for f in d["new"] if f.quantum_status == "resistant"),
        "edited": len(d["changed"]),
    }


def summary_lines(result: dict) -> list[str]:
    base = f"baseline {result['baseline']['as_of']}" if result["baseline"] else "no baseline"
    lines = [f"{'PASS' if result['passed'] else 'FAIL'}: {result['asset']} scan {result['scan']['as_of']} against "
             f"{base}; {len(result['new'])} new quantum-vulnerable finding(s), {len(result['violations'])} violation(s)"]
    for v in result["violations"]:
        where = f"{v['path']}:{v['line']}" if v["line"] else v["path"]
        lines.append(f"  {v['band']:<8} {v['why']}: {v['algorithm']} at {where} ({v['rule_id']})")
    for c in result["ceilings"]:
        lines.append(f"  {c['band']:<8} {c['open']} open, the policy allows {c['max']}")
    for a in result["allowed"]:
        lines.append(f"  allowed  {a['algorithm']} at {a['path']}: {a['exception']['reason']} "
                     f"({a['exception']['approved_by']}, until {a['exception']['expires']})")
    for ex in result["expired_exceptions"]:
        lines.append(f"  note     exception expired {ex['expires']}: {ex['reason']} ({ex['approved_by']})")
    for ex in result["unused_exceptions"]:
        lines.append(f"  note     exception matched nothing, remove it: {ex['reason']}")
    return lines


# "error" is kept for what blocks the merge; existing findings are at most warnings.
LEVEL = {"Critical": "warning", "High": "warning", "Medium": "note", "Low": "note"}


def sarif(current: certify.Bundle, result: dict) -> dict:
    """SARIF 2.1.0: gate violations as errors, other open findings as warnings or notes by band."""
    flagged = {v["id"]: v["why"] for v in result["violations"]}
    allowed = {a["id"]: a for a in result["allowed"]}
    findings = [f for f in current.live if f.quantum_status != "resistant"]
    rules, index = [], {}
    for f in sorted(findings, key=lambda f: f.rule_id):
        if f.rule_id not in index:
            index[f.rule_id] = len(rules)
            rules.append({"id": f.rule_id, "name": f.rule_id.replace(".", "_"),
                          "shortDescription": {"text": f"{f.algorithm}: quantum {f.quantum_status}"},
                          "fullDescription": {"text": f.fix_hint},
                          "help": {"text": f.fix_hint},
                          "properties": {"tags": ["security", "cryptography", "post-quantum"]}})
    results = []
    for f in findings:
        why = flagged.get(f.id)
        text = f"{f.label} ({f.band}, quantum {f.quantum_status})"
        if why:
            text = f"Q-Ready gate: {why}. " + text
        elif f.id in allowed:
            text += f". Allowed until {allowed[f.id]['exception']['expires']}: {allowed[f.id]['exception']['reason']}"
        loc = {"physicalLocation": {"artifactLocation": {"uri": f.path}}}
        if f.line:
            loc["physicalLocation"]["region"] = {"startLine": f.line}
        r = {"ruleId": f.rule_id, "ruleIndex": index[f.rule_id],
             "level": "error" if why else ("note" if f.id in allowed else LEVEL[f.band]),
             "message": {"text": text + ". " + f.fix_hint}, "locations": [loc],
             "partialFingerprints": {"qreadyFindingId/v1": f.id},
             "properties": {"band": f.band, "score": f.scores.get("central"), "new": f.id in result["new"]}}
        if f.id in allowed:
            r["suppressions"] = [{"kind": "external", "justification": allowed[f.id]["exception"]["reason"]}]
        results.append(r)
    return {"$schema": "https://json.schemastore.org/sarif-2.1.0.json", "version": "2.1.0",
            "runs": [{"tool": {"driver": {"name": "Q-Ready", "version": __version__, "rules": rules}},
                      "results": results,
                      "properties": {"bundle_id": result["scan"]["bundle_id"], "passed": result["passed"]}}]}


def write(out: Path, current: certify.Bundle, result: dict) -> None:
    out.mkdir(parents=True, exist_ok=True)
    (out / "gate.json").write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    (out / "gate.sarif").write_text(json.dumps(sarif(current, result), indent=2, ensure_ascii=False) + "\n",
                                    encoding="utf-8")
