"""Assessor review: stable finding IDs, a review sheet, and applying decisions.

The flow:
1. `qr scan` gives every finding a stable ID (assign_ids).
2. `qr review-sheet SCAN` writes a CSV the assessor fills in, in any spreadsheet.
3. `qr apply-review SCAN SHEET --out NEW` writes a new signed bundle with the decisions applied.
   The original bundle is never changed; the new manifest names it as its parent.
4. `qr scan ... --reviews SHEET` carries earlier decisions forward to a fresh scan, by ID.

Decisions:
- confirm: the finding is real. Its confidence becomes high.
- false-positive: not a real use. It scores 0 and moves to the report's dismissed list.
- accept-risk: real, but the owner accepts the risk for now. Scored as usual and marked.
An exposure override (external, internal, offline) replaces the asset's exposure for that finding.
"""

from __future__ import annotations

import csv
import hashlib
import io
from collections import Counter
from pathlib import Path

from .models import EXPOSURES, Finding

DECISIONS = ("confirm", "false-positive", "accept-risk")
BANDS = ("Critical", "High", "Medium", "Low")
COLUMNS = ("id", "band", "p_central", "status", "confidence", "algorithm", "location", "rule_id",
           "code_or_evidence", "decision", "exposure", "note", "reviewer")
EDITABLE = ("decision", "exposure", "note", "reviewer")


def _line_text(root: Path | None, f: Finding) -> str:
    if root is None or not f.line:
        return ""
    path = root if root.is_file() else root / f.path
    try:
        lines = path.read_text(encoding="utf-8", errors="replace").split("\n")
    except OSError:
        return ""
    return " ".join(lines[f.line - 1].split()) if f.line <= len(lines) else ""


def assign_ids(findings: list[Finding], root: Path | None) -> None:
    """Give each finding an ID from what it is and where, using the text of its line rather than
    the line number, so the ID survives code moving up or down a file. Repeats of the same text in
    one file are told apart by their order."""
    seen: Counter[str] = Counter()
    for f in sorted(findings, key=lambda f: (f.path, f.line or 0, f.rule_id)):
        text = _line_text(root, f) or f"{f.algorithm}|{f.params or ''}|{f.line or ''}"
        base = f"{f.rule_id}|{f.path}|{text}"
        seen[base] += 1
        f.id = hashlib.sha256(f"{base}|{seen[base]}".encode()).hexdigest()[:12]


def write_sheet(findings: list[Finding]) -> str:
    out = io.StringIO()
    w = csv.DictWriter(out, fieldnames=COLUMNS, lineterminator="\n")
    w.writeheader()
    for f in findings:
        evidence = (f.snippet or "").split("\n")
        mid = evidence[len(evidence) // 2].strip() if f.module == "code" and len(evidence) > 1 else (f.snippet or "")
        r = f.review or {}
        w.writerow({
            "id": f.id, "band": f.band, "p_central": f.scores.get("central", ""), "status": f.quantum_status,
            "confidence": f.confidence, "algorithm": f.label,
            "location": f"{f.path}:{f.line}" if f.line else f.path, "rule_id": f.rule_id,
            "code_or_evidence": mid[:200], "decision": r.get("decision", ""), "exposure": f.exposure or "",
            "note": r.get("note", ""), "reviewer": r.get("reviewer", ""),
        })
    return out.getvalue()


def read_sheet(text: str) -> dict[str, dict]:
    """Return {finding id: {decision, exposure, note, reviewer}} for rows with a decision or an
    exposure. Raises ValueError naming the row for anything malformed."""
    rows = csv.DictReader(io.StringIO(text.lstrip("﻿")))  # spreadsheets often add a BOM
    missing = {"id", "decision"} - set(rows.fieldnames or ())
    if missing:
        raise ValueError(f"review sheet is missing columns: {', '.join(sorted(missing))}")
    out: dict[str, dict] = {}
    for n, row in enumerate(rows, start=2):
        fid = (row.get("id") or "").strip()
        decision = (row.get("decision") or "").strip().lower()
        exposure = (row.get("exposure") or "").strip().lower()
        if not fid or not (decision or exposure):
            continue
        if decision and decision not in DECISIONS:
            raise ValueError(f"row {n}: decision {decision!r} is not one of {', '.join(DECISIONS)}")
        if exposure and exposure not in EXPOSURES:
            raise ValueError(f"row {n}: exposure {exposure!r} is not one of {', '.join(EXPOSURES)}")
        if fid in out:
            raise ValueError(f"row {n}: finding {fid} appears twice")
        out[fid] = {"decision": decision or None, "exposure": exposure or None,
                    "note": (row.get("note") or "").strip(), "reviewer": (row.get("reviewer") or "").strip()}
        band = (row.get("band") or "").strip()
        if band in BANDS:  # the band the reviewer saw (write_sheet fills it in)
            out[fid]["band"] = band
    return out


def band_at_review(f: Finding, decision: str, fallback: str | None = None) -> str | None:
    """The band a decision was made on. A false-positive scores 0, so once applied the finding's own band
    no longer shows what was decided on: the decision records it as band_at_review. A decision carried
    over unchanged from an earlier review keeps the band it was first made on. fallback: use this rather
    than the finding's band (a new scan's findings are not scored yet when its sheet is applied)."""
    prior = f.review or {}
    if prior.get("decision") == decision and prior.get("band_at_review"):
        return prior["band_at_review"]
    return fallback if fallback is not None else f.band


def apply(findings: list[Finding], reviews: dict[str, dict], scored: bool = True) -> dict:
    """Apply decisions by ID. Returns counts, including IDs that matched nothing (fixed or moved).
    scored=False: the findings have no bands yet (a new scan carrying a sheet forward), so the band each
    decision was made on is taken from the sheet's band column."""
    by_id = {f.id: f for f in findings}
    applied = Counter()
    for fid, r in reviews.items():
        f = by_id.get(fid)
        if f is None:
            applied["unmatched"] += 1
            continue
        if r.get("exposure"):
            f.exposure = r["exposure"]
            applied["exposure"] += 1
        if r.get("decision"):
            f.review = {"decision": r["decision"], "reviewer": r.get("reviewer", ""), "note": r.get("note", ""),
                        "scanner_confidence": (f.review or {}).get("scanner_confidence", f.confidence),
                        "band_at_review": band_at_review(f, r["decision"], None if scored else r.get("band", ""))}
            if not f.review["band_at_review"]:
                del f.review["band_at_review"]
            applied[r["decision"]] += 1
            if r["decision"] == "confirm":
                f.confidence = "high"
    applied["reviewed"] = sum(1 for f in findings if f.review)
    applied["total"] = len(findings)
    return dict(applied)
