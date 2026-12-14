"""Risk engine: P = I x V x U under three Q-Day scenarios (engineering spec, section 6).

A finding an assessor dismissed as a false positive scores 0; an assessor's exposure override
replaces the asset's exposure for that finding.

V also carries a confidence weight: a low-confidence finding (a type check or annotation,
not a key operation) counts for 0.4 of a high-confidence one. High and medium count in full,
so the spec's test vectors are unchanged.

Deterministic: the same inputs and MODEL_VERSION always give the same scores.
"""

from __future__ import annotations

from datetime import date

from .models import AssetProfile, Finding

MODEL_VERSION = "2026.12.1"
SCENARIO_YEAR = {"early": 2030, "central": 2033, "late": 2037}
BASE = {"broken": 1.0, "unknown": 0.7, "weakened": 0.4, "resistant": 0.05}
EXPOSURE = {"external": 1.0, "internal": 0.7, "offline": 0.4}
CONFIDENCE = {"high": 1.0, "medium": 1.0, "low": 0.4}


def years_to(year: int, today: date) -> float:
    now = today.year + (today.timetuple().tm_yday - 1) / 365
    return max(0.0, year - now)


def urgency(x: float, y: float, z: float) -> float:
    return min(2.0, max(0.0, 1 + ((x + y) - z) / 5))


def score_values(i: float, v: float, x: float, y: float, today: date) -> dict[str, float]:
    return {s: round(i * v * urgency(x, y, years_to(yr, today)), 2) for s, yr in SCENARIO_YEAR.items()}


def score(finding: Finding, asset: AssetProfile, today: date) -> dict[str, float]:
    if finding.dismissed:  # an assessor marked it a false positive
        return {s: 0.0 for s in SCENARIO_YEAR}
    exposure = finding.exposure or asset.exposure
    v = BASE[finding.quantum_status] * EXPOSURE[exposure] * CONFIDENCE[finding.confidence]
    return score_values(asset.impact, v, asset.secrecy_years, asset.migration_years, today)


def score_all(findings: list[Finding], asset: AssetProfile, today: date) -> list[Finding]:
    for f in findings:
        f.scores = score(f, asset, today)
    findings.sort(key=lambda f: (-f.scores["central"], f.in_tests, f.path, f.line or 0, f.rule_id))
    return findings
