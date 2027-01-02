"""PDF report for one scan."""

from __future__ import annotations

from collections import Counter
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.platypus import CondPageBreak, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from . import __version__
from . import plan as migration_plan
from .models import AssetProfile, Finding
from .risk import BASE, CONFIDENCE, EXPOSURE, MODEL_VERSION, SCENARIO_YEAR
from .scanners import unread_files

BANDS = ("Critical", "High", "Medium", "Low")
BAND_COLOUR = {
    "Critical": colors.HexColor("#b42318"), "High": colors.HexColor("#c4320a"),
    "Medium": colors.HexColor("#a15c07"), "Low": colors.HexColor("#3f6212"),
}
INK = colors.HexColor("#1f2933")
RULE = colors.HexColor("#d0d5dd")
TOP_N = 25

_ss = getSampleStyleSheet()
H1 = ParagraphStyle("h1", parent=_ss["Title"], alignment=TA_LEFT, fontSize=20, leading=24, textColor=INK)
H2 = ParagraphStyle("h2", parent=_ss["Heading2"], fontSize=13, leading=16, textColor=INK, spaceBefore=10)
BODY = ParagraphStyle("body", parent=_ss["BodyText"], fontSize=9.5, leading=13, textColor=INK)
SMALL = ParagraphStyle("small", parent=BODY, fontSize=8, leading=10)
NOTE = ParagraphStyle("note", parent=BODY, fontSize=8.5, leading=11, textColor=colors.HexColor("#475467"))


def _p(text: str, style=BODY) -> Paragraph:
    return Paragraph(text, style)


def _table(rows, widths, header=True) -> Table:
    t = Table(rows, colWidths=widths, repeatRows=1 if header else 0)
    style = [
        ("FONT", (0, 0), (-1, -1), "Helvetica", 8.5),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, RULE),
        ("TOPPADDING", (0, 0), (-1, -1), 3), ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]
    if header:
        style += [("FONT", (0, 0), (-1, 0), "Helvetica-Bold", 8.5), ("LINEBELOW", (0, 0), (-1, 0), 0.8, INK)]
    t.setStyle(TableStyle(style))
    return t


def _location(f: Finding) -> str:
    return f"{f.path}:{f.line}" if f.line else f.path


def _review_note(f: Finding) -> str:
    bits = []
    if f.review:
        word = {"confirm": "confirmed", "accept-risk": "risk accepted"}.get(f.review["decision"], f.review["decision"])
        who = f" by {escape(f.review['reviewer'])}" if f.review.get("reviewer") else ""
        bits.append(f"<b>{word}</b>{who}")
    if f.exposure:
        bits.append(f"exposure set to {f.exposure}")
    return "<br/>".join(bits)


def _review_summary(all_findings: list[Finding], signed: dict | None = None) -> tuple[str, str]:
    """Return (paragraph for the top of the report, footer text)."""
    reviewed = [f for f in all_findings if f.review]
    if not reviewed:
        return ("<b>Prototype output, not yet reviewed by an assessor.</b> Findings come from automated pattern "
                "matching and may include false positives; a human review is required before this is shared "
                "with a customer or used for certification.", "not assessor reviewed")
    d = Counter(f.review["decision"] for f in reviewed)
    people = sorted({f.review["reviewer"] for f in reviewed if f.review.get("reviewer")})
    overrides = sum(1 for f in all_findings if f.exposure)
    text = (f"<b>Assessor review: {len(reviewed)} of {len(all_findings)} findings reviewed</b>"
            + (f" by {escape(', '.join(people))}" if people else "")
            + f": {d['confirm']} confirmed, {d['false-positive']} dismissed as false positives (listed at the end, "
            f"scored 0), {d['accept-risk']} risk accepted"
            + (f", {overrides} exposure overrides" if overrides else "") + ". "
            + ("Findings without a decision are still automated output." if len(reviewed) < len(all_findings)
               else "Every finding has an assessor decision."))
    if signed:
        tp = signed["two_person"]
        text += (" Signed with their own ML-DSA-65 keys by "
                 + escape(", ".join(f"{s['name']} ({s['role']})" for s in signed["signers"]))
                 + (f"; {tp['met']} risk-lowering decision{'s' if tp['met'] != 1 else ''} on Critical or High "
                    "findings checked by a second person" if tp["required"] else "")
                 + ". The sign-offs are in signoffs.json.")
        return text, f"assessor reviewed {len(reviewed)}/{len(all_findings)}, signed"
    text += " The decisions are not signed by the reviewers."
    return text, f"assessor reviewed {len(reviewed)}/{len(all_findings)}"


SOURCES = (("code", "Source code"), ("pki", "Certificates"), ("config", "Configuration files"),
           ("deps", "Dependencies"), ("binary", "Binaries and firmware"), ("endpoint", "Live endpoints"))
MUTED = colors.HexColor("#667085")
TILE_BG = colors.HexColor("#f2f4f7")
BIG = ParagraphStyle("big", parent=BODY, fontSize=22, leading=26, textColor=INK)
LEAD = ParagraphStyle("lead", parent=BODY, fontSize=11.5, leading=15.5, textColor=INK)


def _tiles(items: list[tuple[str, str, colors.Color]]) -> Table:
    """A row of stat tiles: (number, label, colour)."""
    cells = [[_p(f"<font color='{c.hexval()}'><b>{escape(n)}</b></font>", BIG) for n, _, c in items],
             [_p(escape(label), NOTE) for _, label, _ in items]]
    width = 174 * mm / len(items)
    t = Table(cells, colWidths=[width] * len(items))
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), TILE_BG), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEAFTER", (0, 0), (-2, -1), 3, colors.white),
        ("TOPPADDING", (0, 0), (-1, 0), 8), ("BOTTOMPADDING", (0, -1), (-1, -1), 8),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
    ]))
    return t


def _year(d: date) -> float:
    return d.year + (d.timetuple().tm_yday - 1) / 365


def _qday_timeline(asset: AssetProfile, as_of: date) -> Drawing:
    """Mosca's inequality on a timeline: migration (y), then the data's secrecy life (x), against the
    three Q-Day scenarios. The part of the bar past the central Q-Day is shaded: data encrypted
    before migration ends stays exposed there."""
    now = _year(as_of)
    y, x = asset.migration_years, asset.secrecy_years
    end = now + y + x
    central = SCENARIO_YEAR["central"]
    lo, hi = int(now), max(int(end) + 2, SCENARIO_YEAR["late"] + 2)
    W, H, left, right = 174 * mm, 30 * mm, 4 * mm, 4 * mm
    px = lambda yr: left + (yr - lo) / (hi - lo) * (W - left - right)
    d = Drawing(W, H)
    axis_y, bar_y, bar_h = 10, 24, 14
    d.add(Line(px(lo), axis_y, px(hi), axis_y, strokeColor=RULE, strokeWidth=0.8))
    step = 1 if hi - lo <= 12 else 2 if hi - lo <= 24 else 5
    for yr in range(lo, hi + 1):
        if yr % step == 0:
            d.add(Line(px(yr), axis_y - 2, px(yr), axis_y, strokeColor=MUTED, strokeWidth=0.5))
            d.add(String(px(yr), axis_y - 9, str(yr), fontName="Helvetica", fontSize=6.5, fillColor=MUTED,
                         textAnchor="middle"))
    # Early, central and late are only a few years apart: label the first to the left of its line,
    # the middle one centred and the last to the right, so the labels never overlap.
    anchors = ("end", "middle", "start")
    for n, (name, yr) in enumerate(sorted(SCENARIO_YEAR.items(), key=lambda kv: kv[1])):  # behind the bar
        colour = BAND_COLOUR["Critical"] if end > yr else BAND_COLOUR["Low"]
        d.add(Line(px(yr), axis_y, px(yr), H - 8, strokeColor=colour, strokeWidth=1, strokeDashArray=[3, 2]))
        anchor = anchors[min(n, 2)]
        nudge = {"end": 2, "middle": 0, "start": -2}[anchor]
        d.add(String(px(yr) + nudge, H - 6, f"Q-Day {name} {yr}", fontName="Helvetica-Bold", fontSize=6.5,
                     fillColor=colour, textAnchor=anchor))
    d.add(Rect(px(now), bar_y, px(now + y) - px(now), bar_h, fillColor=colors.HexColor("#98a2b3"), strokeColor=None))
    d.add(Rect(px(now + y), bar_y, px(end) - px(now + y), bar_h, fillColor=colors.HexColor("#344054"), strokeColor=None))
    exposed_from = max(central, now + y)
    if end > exposed_from:
        d.add(Rect(px(exposed_from), bar_y, px(end) - px(exposed_from), bar_h, fillColor=BAND_COLOUR["Critical"],
                   strokeColor=None))
        d.add(String(px(end) - 3, bar_y + 4.5, f"exposed {end - exposed_from:.0f}y after central Q-Day",
                     fontName="Helvetica-Bold", fontSize=6.5, fillColor=colors.white, textAnchor="end"))
    d.add(String(px(now) + 3, bar_y + 4.5, f"migrate {y:g}y", fontName="Helvetica", fontSize=6.5,
                 fillColor=colors.white))
    d.add(String(px(now + y) + 3, bar_y + 4.5, f"secret {x}y", fontName="Helvetica", fontSize=6.5,
                 fillColor=colors.white))
    return d


def _qday_reading(asset: AssetProfile, as_of: date) -> str:
    now = _year(as_of)
    end = now + asset.migration_years + asset.secrecy_years
    late_by = {n: end - yr for n, yr in SCENARIO_YEAR.items()}
    if late_by["late"] > 0:
        return (f"Data protected by today's cryptography must stay secret until about {int(end)}, past even the late "
                f"Q-Day scenario ({SCENARIO_YEAR['late']}). Anything recorded now can be decrypted later "
                f"(harvest now, decrypt later), so migration is already overdue for long-lived data.")
    if late_by["early"] > 0:
        crossed = [n for n, v in late_by.items() if v > 0]
        return (f"Data must stay secret until about {int(end)}, past the {' and '.join(crossed)} Q-Day scenario"
                f"{'s' if len(crossed) > 1 else ''}. Migration should start now to close that gap.")
    return (f"Migration plus the data's secrecy life ends about {int(end)}, before the early Q-Day scenario "
            f"({SCENARIO_YEAR['early']}): there is time, if migration starts on schedule.")


def _verdict(findings: list[Finding], bands: Counter, to_replace: int) -> str:
    if bands["Critical"]:
        return (f"<b>Not quantum-ready.</b> {bands['Critical']} critical and {bands['High']} high-priority uses of "
                f"quantum-vulnerable cryptography, in {to_replace} algorithm{'s' if to_replace != 1 else ''} "
                f"to replace, need a migration plan now.")
    if bands["High"]:
        return f"<b>Not yet quantum-ready.</b> No critical findings, but {bands['High']} high-priority uses to migrate."
    if findings:
        return "<b>Low quantum risk.</b> No critical or high findings; the remaining items are tracked."
    return "<b>No cryptography found</b> in what was scanned. Check that the scan covered the right code and systems."


def _evidence_line(f: Finding) -> str:
    """One line of evidence for the findings table: the matching code line, or the probe's reply."""
    if not f.snippet:
        return ""
    lines = f.snippet.split("\n")
    line = lines[len(lines) // 2] if f.module == "code" and len(lines) > 1 else lines[0]
    line = " ".join(line.split())
    return line if len(line) <= 90 else line[:87] + "..."


def _score_text(s: dict) -> str:
    if round(s["early"], 2) == round(s["late"], 2):
        return f"{s['central']:.2f}"
    return f"{s['central']:.2f}\n({s['early']:.2f}–{s['late']:.2f})"


def build(path: Path, findings: list[Finding], asset: AssetProfile, as_of: date, meta: dict) -> None:
    all_findings = findings
    dismissed = [f for f in all_findings if f.dismissed]
    findings = [f for f in all_findings if not f.dismissed]
    review_text, footer_text = _review_summary(all_findings, meta.get("signoff"))
    bands = Counter(f.band for f in findings)
    status = Counter(f.quantum_status for f in findings)
    plan = migration_plan.build(findings)
    to_replace = len({r["label"] for r in plan if r["band"] in ("Critical", "High") and r["status"] != "resistant"})
    reviewed = sum(1 for f in all_findings if f.review)

    # ---- page 1: the answer
    story = [
        _p(f"Quantum readiness report: {escape(asset.name)}", H1),
        _p(f"Scanned {escape(meta['target'])}"
           + (f" at commit <font face='Courier'>{escape(meta['commit'][:12])}</font>" if meta.get("commit") else "")
           + f" · scores as of {as_of.isoformat()} · model {MODEL_VERSION} · qready {__version__}", NOTE),
        Spacer(1, 6),
        _p(_verdict(findings, bands, to_replace), LEAD),
        Spacer(1, 8),
        _tiles([(str(bands["Critical"]), "Critical findings", BAND_COLOUR["Critical"]),
                (str(bands["High"]), "High findings", BAND_COLOUR["High"]),
                (str(to_replace), "Algorithms to replace (Critical or High)", INK),
                (f"{reviewed}/{len(all_findings)}" if reviewed else "None", "Assessor review", INK)]),
        Spacer(1, 6),
        _p(review_text, NOTE),
        _p("Time to Q-Day", H2),
        _qday_timeline(asset, as_of),
        _p(_qday_reading(asset, as_of), NOTE),
        _p("First actions", H2),
    ]
    first = [r for r in plan if r["phase"] == "Phase 1"][:3]
    if first:
        for n, r in enumerate(first, 1):
            before = (f" <i>First needs: {escape(', '.join(r['needs']))}.</i>" if r["needs"] else "")
            story.append(_p(f"<b>{n}. {escape(r['label'])}</b> ({r['count']} use{'s' if r['count'] != 1 else ''}, "
                            f"top P {r['top']:.2f}"
                            + (f", {escape(r['moved_up'])}" if r["moved_up"] else "") + f"): {escape(r['fix'])}"
                            + before))
            story.append(Spacer(1, 3))
    else:
        story.append(_p("Nothing needs a first-phase migration. Keep the remaining items under review."))

    # ---- where the findings are, and the plan
    story += [_p("Where the findings are", H2)]
    src_rows = [["Source", "Findings", "Critical", "High", "Broken or unknown"]]
    for key, name in SOURCES:
        items = [f for f in findings if f.module == key]
        if items:
            b = Counter(f.band for f in items)
            src_rows.append([name, str(len(items)), str(b["Critical"]), str(b["High"]),
                             str(sum(f.quantum_status in ("broken", "unknown") for f in items))])
    src_rows.append([_p("<b>Total</b>", SMALL), str(len(findings)), str(bands["Critical"]), str(bands["High"]),
                     str(status["broken"] + status["unknown"])])
    story.append(_table(src_rows, [60 * mm, 26 * mm, 26 * mm, 26 * mm, 36 * mm]))

    status_rows = [["Quantum status", "Meaning", "Findings"]]
    meaning = {"broken": "Broken by a large quantum computer (or already weak)",
               "unknown": "Type or parameters could not be confirmed",
               "weakened": "Reduced strength; usually fixed by larger parameters",
               "resistant": "Post-quantum or adequately strong"}
    for st in ("broken", "unknown", "weakened", "resistant"):
        status_rows.append([st.capitalize(), meaning[st], str(status[st])])
    story += [Spacer(1, 6), _table(status_rows, [32 * mm, 116 * mm, 26 * mm])]

    story += [CondPageBreak(70 * mm), _p("Recommended migration order", H2),
              _p("One work item per algorithm and kind of change. Phase 1 holds Critical and High, Phase 2 "
                 "Medium, Phase 3 is monitoring. Within a phase, items come in the order to do them: a library "
                 "without post-quantum algorithms before the code, settings, certificates and firmware that "
                 "need it; certificates before the services that present or check them; a firmware "
                 "update-signing key before other firmware changes. A prerequisite moves up to the phase of "
                 "the most urgent item that needs it.", NOTE),
              Spacer(1, 4)]
    plan_rows = [["Algorithm", "Uses", "Top P", "What to do"]]
    group_rows = []
    for phase in ("Phase 1", "Phase 2", "Phase 3: monitor"):
        rows_in = [r for r in plan if r["phase"] == phase]
        if not rows_in:
            continue
        group_rows.append(len(plan_rows))
        plan_rows.append([_p(f"<b>{phase}</b> · {len(rows_in)} algorithm{'s' if len(rows_in) != 1 else ''}", SMALL),
                          "", "", ""])
        for r in rows_in:
            colour = BAND_COLOUR[r["band"]].hexval()
            order = ((f"<br/><i>Needs first: {escape(', '.join(r['needs']))}</i>" if r["needs"] else "")
                     + (f"<br/><i>Moved up: {escape(r['moved_up'])}</i>" if r["moved_up"] else ""))
            plan_rows.append([_p(f"<b>{escape(r['label'])}</b><br/>{migration_plan.WORKSTREAMS[r['stream']]}"
                                 f"<br/><font color='{colour}'>{r['band']}</font> · {r['status']}", SMALL),
                              _p(f"{r['count']} in {r['files']} file{'s' if r['files'] != 1 else ''}"
                                 + (f"<br/>({r['tests']} in test code)" if r['tests'] else "")
                                 + (f"<br/>({r['accepted']} risk accepted)" if r['accepted'] else ""), SMALL),
                              f"{r['top']:.2f}", _p(escape(r["fix"]) + order, SMALL)])
    if plan:
        plan_table = _table(plan_rows, [42 * mm, 26 * mm, 14 * mm, 92 * mm])
        plan_table.setStyle(TableStyle([("SPAN", (0, i), (-1, i)) for i in group_rows]
                                       + [("BACKGROUND", (0, i), (-1, i), TILE_BG) for i in group_rows]))
        story.append(plan_table)
    else:
        story.append(_p("Nothing to migrate in what was scanned."))

    # ---- findings
    story += [PageBreak(), _p(f"Highest-priority findings (top {min(TOP_N, len(findings))} of {len(findings)})", H2),
              _p("P is the central-scenario score, with the early to late range where it differs. The evidence "
                 "line is the matching code, or what the server or file said.", NOTE), Spacer(1, 4)]
    rows = [["#", "P", "Band", "Algorithm", "Location and evidence", "Rule and review"]]
    for n, f in enumerate(findings[:TOP_N], 1):
        ev = _evidence_line(f)
        rows.append([
            str(n), _score_text(f.scores),
            _p(f"<font color='{BAND_COLOUR[f.band].hexval()}'><b>{f.band}</b></font>", SMALL),
            _p(escape(f.label) + (" <i>(test code)</i>" if f.in_tests else ""), SMALL),
            _p(f"<font face='Courier'>{escape(_location(f))}</font>"
               + (f"<br/><font face='Courier' size='6.5' color='{MUTED.hexval()}'>{escape(ev)}</font>" if ev else ""),
               SMALL),
            _p(f"<font face='Courier' size='6.5'>{escape(f.rule_id)}</font><br/>{f.confidence} confidence"
               + (f"<br/>{_review_note(f)}" if _review_note(f) else ""), SMALL),
        ])
    story.append(_table(rows, [7 * mm, 15 * mm, 17 * mm, 24 * mm, 66 * mm, 45 * mm]))
    if len(findings) > TOP_N:
        story.append(_p(f"All {len(findings)} findings, with evidence, are in findings.jsonl and cbom.json.", NOTE))

    if dismissed:
        story += [CondPageBreak(40 * mm), _p(f"Dismissed by the assessor as false positives ({len(dismissed)})", H2)]
        rows = [["Algorithm", "Location", "Reviewer", "Note"]]
        for f in dismissed:
            rows.append([_p(escape(f.label), SMALL), _p(f"<font face='Courier'>{escape(_location(f))}</font>", SMALL),
                         _p(escape(f.review.get("reviewer", "")), SMALL), _p(escape(f.review.get("note", "")), SMALL)])
        story.append(_table(rows, [30 * mm, 64 * mm, 25 * mm, 55 * mm]))

    # ---- appendix: method, evidence, limits
    parent = meta.get("parent")
    story += [CondPageBreak(50 * mm), _p("Appendix: asset profile and method", H2),
              _p(f"Impact I = <b>{asset.impact:g}</b> (1–5) · data secrecy life x = <b>{asset.secrecy_years}</b> years · "
                 f"exposure <b>{asset.exposure}</b> (×{EXPOSURE[asset.exposure]}) · component kind "
                 f"<b>{asset.component_kind}</b>, migration time y = <b>{asset.migration_years:g}</b> years."),
              _p("Each use is scored P = I × V × U, where V = base(quantum status) × exposure × confidence "
                 f"(low-confidence findings ×{CONFIDENCE['low']}, such as type checks that are not key operations; "
                 f"base: broken {BASE['broken']}, unknown {BASE['unknown']}, weakened {BASE['weakened']}, "
                 f"resistant {BASE['resistant']}) and U = min(2, max(0, 1 + ((x + y) − z) / 5)), z being the years "
                 f"until Q-Day: early {SCENARIO_YEAR['early']}, central {SCENARIO_YEAR['central']}, late "
                 f"{SCENARIO_YEAR['late']}. P runs from 0 to 10. Bands: Critical 4 and above, High 2 to 3.99, "
                 "Medium 1 to 1.99, Low below 1. An assessor's exposure override replaces the asset's exposure for "
                 "that finding; a dismissed finding scores 0. The weights are a starting calibration, to be tuned "
                 "against assessor decisions.", NOTE),
              _p("Evidence and integrity", H2),
              _p(f"This report, findings.jsonl and cbom.json are listed with their SHA-384 hashes in manifest.json, "
                 f"which is signed with the collector's post-quantum ML-DSA-65 key <font face='Courier'>"
                 f"{escape(meta['key_id'])}</font>. Run <font face='Courier'>qr verify &lt;folder&gt;</font> to check "
                 "that nothing has changed since the scan."
                 + (f" This bundle applies an assessor review to scan bundle <font face='Courier'>{escape(parent)}"
                    "</font>, which is left unchanged; the review sheet is included as reviews.csv." if parent else "")),
              CondPageBreak(30 * mm), _p("Limitations of this prototype", H2),
              _p("Pattern matching cannot see crypto chosen at runtime or wrapped in in-house libraries. "
                 "Configuration files are read as files: installed versions and Include chains are not "
                 "followed. Dependency findings name a library, declared or transitive, not the code path that "
                 "reaches it. Binary findings show that an algorithm is implemented or a key is present in a "
                 "file, not that the product calls it; a binary written without standard tables or symbols can "
                 "hide its cryptography, and anything listed as unchecked content was not read. Endpoint probes "
                 "record one server reply at scan time, as seen from where the scan ran (a proxy or load "
                 "balancer in the path can change it). Signed reviewer sign-off is advisory in QRbD v0.9.",
                 NOTE)]
    skipped = meta.get("skipped") or []
    if skipped:
        shown = "; ".join(f"<font face='Courier'>{escape(x['path'])}</font> ({escape(x['reason'])})"
                          for x in skipped[:20])
        more = f"; and {len(skipped) - 20} more, listed in the manifest" if len(skipped) > 20 else ""
        unread = unread_files(skipped)
        count = f"{unread} file(s) could not be read" + ("; " if len(skipped) > unread else "")
        count += f"{len(skipped) - unread} folder(s) left out" if len(skipped) > unread else ""
        story.append(_p(f"<b>Not scanned</b> ({count}): {shown}{more}. Third-party code is covered by the "
                        "dependency findings; build output is skipped only when the source it was made from "
                        "sits beside it and was scanned; a file or folder the scanning user may not read was "
                        "left out, and anything in it is not in this report.", NOTE))

    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                            topMargin=16 * mm, bottomMargin=16 * mm,
                            title=f"Quantum readiness report: {asset.name}", author="Starrdam Q-Ready prototype")

    def footer(canvas, doc_):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(MUTED)
        canvas.drawString(18 * mm, 9 * mm, f"Starrdam Q-Ready prototype · {asset.name} · {footer_text}")
        canvas.drawRightString(A4[0] - 18 * mm, 9 * mm, f"Page {doc_.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
