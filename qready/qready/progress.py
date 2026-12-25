"""Migration progress: what changed between signed scans of one product, and where it is heading.

Input: two or more signed Q-Ready bundles of the same asset, in any order. Each is verified before
use (against a pinned collector key if one is given). They are sorted by their as-of date.

Between each pair of consecutive scans, findings are matched by their stable ID:
- fixed: a quantum-vulnerable use in the earlier scan, not the later one;
- new: a quantum-vulnerable use in the later scan, not the earlier one (a regression);
- post-quantum added, or removed: the same for resistant uses (a removal is worth asking about);
- changed: an ID gone and another arrived with the same rule, file and algorithm. The line was
  edited but the use is still there, so it counts as neither fixed nor new.

For each scan it records the findings by band and status, and the migration plan's open work items
(see plan.py). An item is done once no finding of it is left.

With a target date, it projects when the Critical and High findings will reach zero at the pace
between the first and last scan: a straight line, stated as such, not a forecast. It says whether
that is before the target, and what pace the target needs.

The result names every bundle it used (bundle ID and manifest hash), so anyone with the same
bundles gets the same answer.
"""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from datetime import date, timedelta
from pathlib import Path

from . import certify
from . import plan as migration_plan

BANDS = ("Critical", "High", "Medium", "Low")
URGENT = ("Critical", "High")


def _key(f) -> tuple:
    return (f.rule_id, f.path, f.label)


def _diff(old: list, new: list) -> dict:
    a, b = {f.id: f for f in old}, {f.id: f for f in new}
    gone = [a[i] for i in a.keys() - b.keys()]
    came = [b[i] for i in b.keys() - a.keys()]
    pool = Counter(_key(f) for f in came)
    changed, fixed = [], []
    for f in sorted(gone, key=lambda f: (f.path, f.rule_id, f.id)):
        if pool[_key(f)] > 0:
            pool[_key(f)] -= 1
            changed.append(f)
        else:
            fixed.append(f)
    matched = Counter(_key(f) for f in changed)
    new_f = []
    for f in sorted(came, key=lambda f: (f.path, f.rule_id, f.id)):
        if matched[_key(f)] > 0:
            matched[_key(f)] -= 1
        else:
            new_f.append(f)
    return {"fixed": fixed, "new": new_f, "changed": changed}


def _row(f) -> dict:
    return {"id": f.id, "band": f.band, "status": f.quantum_status, "algorithm": f.label, "path": f.path,
            "rule_id": f.rule_id}


def _open_items(findings) -> dict[tuple[str, str], dict]:
    return {(i["label"], i["stream"]): i for i in migration_plan.build(findings) if i["status"] != "resistant"}


def build(bundles: list[certify.Bundle], target: date | None = None) -> dict:
    if len(bundles) < 2:
        raise ValueError("progress needs at least two scans of the same product")
    assets = {b.asset for b in bundles}
    if len(assets) > 1:
        raise ValueError("the scans are of different assets: " + ", ".join(sorted(assets)))
    bundles = sorted(bundles, key=lambda b: (b.as_of, b.manifest.get("created_at", "")))
    dates = [b.as_of for b in bundles]
    if len(set(dates)) != len(dates):
        raise ValueError("two scans have the same as-of date: give each scan its own date")
    if target and target <= dates[0]:
        raise ValueError("the target date must be after the first scan")

    scans, steps = [], []
    for b in bundles:
        live = b.live
        items = _open_items(live)
        scans.append({
            "as_of": b.as_of.isoformat(), "bundle_id": b.manifest["bundle_id"],
            "manifest_sha384": b.manifest_sha384, "findings": len(live),
            "bands": {k: sum(1 for f in live if f.band == k) for k in BANDS},
            "status": dict(Counter(f.quantum_status for f in live)),
            "urgent": sum(1 for f in live if f.band in URGENT and f.quantum_status != "resistant"),
            "open_items": len(items), "reviewed": b.review.get("reviewed", 0),
        })
    for prev, cur in zip(bundles, bundles[1:]):
        d = _diff(prev.live, cur.live)
        before, after = _open_items(prev.live), _open_items(cur.live)
        pq = lambda f: f.quantum_status == "resistant"  # noqa: E731
        steps.append({
            "from": prev.as_of.isoformat(), "to": cur.as_of.isoformat(),
            "fixed": [_row(f) for f in d["fixed"] if not pq(f)], "new": [_row(f) for f in d["new"] if not pq(f)],
            "pq_added": [_row(f) for f in d["new"] if pq(f)], "pq_removed": [_row(f) for f in d["fixed"] if pq(f)],
            "changed": len(d["changed"]),
            "items_done": sorted(f"{lab} ({migration_plan.WORKSTREAMS[s].lower()})" for lab, s in before.keys() - after.keys()),
            "items_opened": sorted(f"{lab} ({migration_plan.WORKSTREAMS[s].lower()})" for lab, s in after.keys() - before.keys()),
        })

    first, last = scans[0], scans[-1]
    days = (dates[-1] - dates[0]).days
    burned = first["urgent"] - last["urgent"]
    projection = {"from": first["as_of"], "to": last["as_of"], "urgent_start": first["urgent"],
                  "urgent_now": last["urgent"], "per_90_days": round(burned / days * 90, 2) if days else 0.0,
                  "zero_on": None, "target": target.isoformat() if target else None, "on_track": None,
                  "needed_per_90_days": None, "note": ""}
    if last["urgent"] == 0:
        projection.update(zero_on=last["as_of"], note="No Critical or High findings left.")
        projection["on_track"] = True if target else None
    elif burned <= 0:
        projection["note"] = ("No net reduction in Critical and High findings between the first and last scan: "
                              "at this pace they never reach zero.")
        projection["on_track"] = False if target else None
    else:
        zero = dates[-1] + timedelta(days=round(last["urgent"] * days / burned))
        projection["zero_on"] = zero.isoformat()
        projection["note"] = (f"At the pace from {first['as_of']} to {last['as_of']} (a straight line, not a "
                              f"forecast), the last Critical or High finding would go by {zero.isoformat()}.")
        if target:
            projection["on_track"] = zero <= target
    if target and last["urgent"] and target > dates[-1]:
        projection["needed_per_90_days"] = round(last["urgent"] / (target - dates[-1]).days * 90, 2)

    head = hashlib.sha384(json.dumps([s["manifest_sha384"] for s in scans]).encode()).hexdigest()
    return {"type": "qready-progress", "asset": bundles[0].asset, "scans": scans, "steps": steps,
            "projection": projection, "inputs_sha384": head}


def summary_lines(view: dict) -> list[str]:
    first, last, p = view["scans"][0], view["scans"][-1], view["projection"]
    fixed = sum(len(s["fixed"]) for s in view["steps"])
    new = sum(len(s["new"]) for s in view["steps"])
    done = sum(len(s["items_done"]) for s in view["steps"])
    lines = [f"{view['asset']}: {len(view['scans'])} scans from {first['as_of']} to {last['as_of']}; "
             f"{fixed} fixed, {new} new; Critical and High {first['urgent']} -> {last['urgent']}; "
             f"open work items {first['open_items']} -> {last['open_items']} ({done} completed)"]
    for s in view["steps"]:
        lines.append(f"  {s['from']} -> {s['to']}: {len(s['fixed'])} fixed, {len(s['new'])} new"
                     + (f", {s['changed']} edited but still there" if s["changed"] else "")
                     + (f", {len(s['pq_added'])} post-quantum added" if s["pq_added"] else "")
                     + (f", {len(s['pq_removed'])} POST-QUANTUM REMOVED" if s["pq_removed"] else "")
                     + (f"; done: {', '.join(s['items_done'])}" if s["items_done"] else ""))
    lines.append("  " + p["note"])
    if p["target"]:
        verdict = {True: "on track", False: "not on track", None: "unknown"}[p["on_track"]]
        lines.append(f"  Target {p['target']}: {verdict}"
                     + (f"; needs {p['needed_per_90_days']} Critical or High fixed every 90 days "
                        f"(pace so far {p['per_90_days']})" if p["needed_per_90_days"] is not None else ""))
    return lines


def build_pdf(path: Path, view: dict) -> None:
    from xml.sax.saxutils import escape

    from reportlab.graphics.shapes import Drawing, Line, Rect, String
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.platypus import CondPageBreak, SimpleDocTemplate, Spacer

    from .report import BAND_COLOUR, H1, H2, LEAD, MUTED, NOTE, SMALL, _p, _table, _tiles

    scans, steps, p = view["scans"], view["steps"], view["projection"]
    first, last = scans[0], scans[-1]
    fixed = sum(len(s["fixed"]) for s in steps)
    new = sum(len(s["new"]) for s in steps)

    # stacked bars: findings by band at each scan
    W, H = 174 * mm, 58 * mm
    d = Drawing(W, H)
    left, bottom, top = 22, 16, H - 8
    peak = max(sum(s["bands"].values()) for s in scans) or 1
    slot = (W - left - 8) / len(scans)
    bar = min(28, slot * 0.6)
    for tick in sorted({0, peak // 2, peak}):  # whole numbers, drawn where they belong
        y = bottom + (top - bottom) * tick / peak
        d.add(Line(left, y, W - 8, y, strokeColor=colors.HexColor("#eaecf0"), strokeWidth=0.6))
        d.add(String(left - 4, y - 2.5, str(tick), fontName="Helvetica", fontSize=6.5,
                     fillColor=MUTED, textAnchor="end"))
    for n, s in enumerate(scans):
        x = left + slot * n + (slot - bar) / 2
        y = bottom
        for band in ("Critical", "High", "Medium", "Low"):
            h = (top - bottom) * s["bands"][band] / peak
            if h:
                d.add(Rect(x, y, bar, h, fillColor=BAND_COLOUR[band], strokeColor=colors.white, strokeWidth=0.5))
            y += h
        d.add(String(x + bar / 2, bottom - 10, s["as_of"], fontName="Helvetica", fontSize=6.5, fillColor=MUTED,
                     textAnchor="middle"))
    lx = left
    for band in ("Critical", "High", "Medium", "Low"):
        d.add(Rect(lx, H - 6, 6, 6, fillColor=BAND_COLOUR[band], strokeColor=None))
        d.add(String(lx + 9, H - 5.5, band, fontName="Helvetica", fontSize=6.5, fillColor=MUTED))
        lx += 44

    if p["on_track"] is True:
        verdict = f"<b>On track.</b> {escape(p['note'])}"
    elif p["on_track"] is False:
        verdict = f"<b>Not on track for {p['target']}.</b> {escape(p['note'])}"
    else:
        verdict = escape(p["note"])
    if p["needed_per_90_days"] is not None:
        verdict += (f" Reaching zero by {p['target']} needs {p['needed_per_90_days']} Critical or High findings "
                    f"fixed every 90 days; the pace so far is {p['per_90_days']}.")

    story = [
        _p(f"Migration progress: {escape(view['asset'])}", H1),
        _p(f"{len(scans)} signed scans from {first['as_of']} to {last['as_of']} · inputs "
           f"<font face='Courier'>{view['inputs_sha384'][:16]}</font>", NOTE),
        Spacer(1, 6), _p(verdict, LEAD), Spacer(1, 8),
        _tiles([(f"{first['urgent']} → {last['urgent']}", "Critical and High", BAND_COLOUR["Critical"]),
                (str(fixed), "Findings fixed", BAND_COLOUR["Low"]),
                (str(new), "New findings", BAND_COLOUR["High"]),
                (f"{first['open_items']} → {last['open_items']}", "Open work items", colors.HexColor("#1f2933"))]),
        _p("Findings by band at each scan", H2), d,
        _p("Fixed means a quantum-vulnerable finding in one scan and not the next; new means one that appeared. "
           "A line that was edited but still holds the same use is counted as unchanged, not fixed. Post-quantum "
           "uses added or removed are counted apart. Dismissed false positives are left out.", NOTE),
    ]
    rows = [["From → to", "Fixed", "New", "PQ added", "Work items completed", "Work items opened"]]
    for s in steps:
        pq_cell = str(len(s["pq_added"])) + (f"<br/><font color='#b42318'>{len(s['pq_removed'])} removed</font>"
                                             if s["pq_removed"] else "")
        rows.append([_p(f"{s['from']}<br/>→ {s['to']}", SMALL), str(len(s["fixed"])), str(len(s["new"])), _p(pq_cell, SMALL),
                     _p(escape(", ".join(s["items_done"])) or "none", SMALL),
                     _p(escape(", ".join(s["items_opened"])) or "none", SMALL)])
    story += [_p("Between scans", H2), _table(rows, [32 * mm, 13 * mm, 13 * mm, 18 * mm, 49 * mm, 49 * mm])]
    removed = [(s["to"], r) for s in steps for r in s["pq_removed"]]
    if removed:
        story.append(_p("<b>Post-quantum uses removed:</b> " + escape("; ".join(
            f"{r['algorithm']} at {r['path']} (gone by {when})" for when, r in removed))
            + ". Check that they were replaced, not rolled back.", NOTE))

    urgent_new = [(s["to"], r) for s in steps for r in s["new"] if r["band"] in URGENT]
    if urgent_new:
        story += [CondPageBreak(40 * mm), _p("New Critical and High findings", H2)]
        rows = [["Seen", "Band", "Algorithm", "Location", "Rule"]]
        for when, r in urgent_new[:30]:
            rows.append([when, _p(f"<font color='{BAND_COLOUR[r['band']].hexval()}'>{r['band']}</font>", SMALL),
                         _p(escape(r["algorithm"]), SMALL), _p(escape(r["path"]), SMALL),
                         _p(f"<font face='Courier'>{escape(r['rule_id'])}</font>", SMALL)])
        story.append(_table(rows, [22 * mm, 18 * mm, 32 * mm, 60 * mm, 42 * mm]))
    rows = [["Scan", "Bundle", "Findings", "Critical", "High", "Reviewed"]]
    for s in scans:
        rows.append([s["as_of"], _p(f"<font face='Courier'>{s['bundle_id'][:18]}</font>", SMALL),
                     str(s["findings"]), str(s["bands"]["Critical"]), str(s["bands"]["High"]), str(s["reviewed"])])
    story += [CondPageBreak(40 * mm), _p("Evidence used", H2),
              _p("Every bundle was verified before use. Anyone with the same bundles gets the same figures.", NOTE),
              _table(rows, [24 * mm, 50 * mm, 22 * mm, 22 * mm, 22 * mm, 34 * mm])]
    SimpleDocTemplate(str(path), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm,
                      bottomMargin=16 * mm, title=f"Migration progress: {view['asset']}").build(story)
