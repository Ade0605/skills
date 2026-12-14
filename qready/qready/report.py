"""PDF report for one scan."""

from __future__ import annotations

from collections import Counter, OrderedDict
from datetime import date
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from . import __version__
from .models import AssetProfile, Finding, band_for
from .risk import BASE, CONFIDENCE, EXPOSURE, MODEL_VERSION, SCENARIO_YEAR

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


def _plan(findings: list[Finding]) -> list[dict]:
    """Group by algorithm, order by highest central score: a first-cut migration plan."""
    groups: "OrderedDict[tuple[str, bool], list[Finding]]" = OrderedDict()
    for f in findings:  # already sorted by score
        groups.setdefault((f.label, f.rule_id.startswith("qr.any.")), []).append(f)
    plan = []
    for (label, key_in_source), items in groups.items():
        if key_in_source:
            label += " private key in source"
        top = max(i.scores["central"] for i in items)
        band = band_for(top)
        phase = {"Critical": "Phase 1", "High": "Phase 1", "Medium": "Phase 2"}.get(band, "Phase 3: monitor")
        plan.append({"label": label, "count": len(items), "files": len({i.path for i in items}),
                     "tests": sum(i.in_tests for i in items),
                     "accepted": sum(1 for i in items if i.review and i.review["decision"] == "accept-risk"),
                     "top": top, "band": band, "phase": phase, "fix": items[0].fix_hint,
                     "status": items[0].quantum_status})
    plan.sort(key=lambda r: (-r["top"], r["label"]))
    return plan


def _review_note(f: Finding) -> str:
    bits = []
    if f.review:
        word = {"confirm": "confirmed", "accept-risk": "risk accepted"}.get(f.review["decision"], f.review["decision"])
        who = f" by {escape(f.review['reviewer'])}" if f.review.get("reviewer") else ""
        bits.append(f"<b>{word}</b>{who}")
    if f.exposure:
        bits.append(f"exposure set to {f.exposure}")
    return "<br/>".join(bits)


def _review_summary(all_findings: list[Finding]) -> tuple[str, str]:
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
    return text, f"assessor reviewed {len(reviewed)}/{len(all_findings)}"


def build(path: Path, findings: list[Finding], asset: AssetProfile, as_of: date, meta: dict) -> None:
    all_findings = findings
    dismissed = [f for f in all_findings if f.dismissed]
    findings = [f for f in all_findings if not f.dismissed]
    review_text, footer_text = _review_summary(all_findings)
    bands = Counter(f.band for f in findings)
    status = Counter(f.quantum_status for f in findings)
    labels = {f.label for f in findings}
    files = {f.path for f in findings}
    vulnerable = status["broken"] + status["unknown"]
    plan = _plan(findings)

    story = [
        _p(f"Quantum readiness report: {escape(asset.name)}", H1),
        _p(f"Scanned {escape(meta['target'])}"
           + (f" at commit <font face='Courier'>{escape(meta['commit'][:12])}</font>" if meta.get("commit") else "")
           + f" · scores as of {as_of.isoformat()} · model {MODEL_VERSION} · qready {__version__}", NOTE),
        Spacer(1, 4),
        _p(review_text, NOTE),

        _p("Summary", H2),
        _p(f"The scan found <b>{len(findings)}</b> uses of cryptography across <b>{len(files)}</b> files, "
           f"covering <b>{len(labels)}</b> distinct algorithms. <b>{vulnerable}</b> are vulnerable to a "
           f"cryptographically relevant quantum computer or of unknown type. Under the central scenario "
           f"(Q-Day in {SCENARIO_YEAR['central']}), <b>{bands['Critical'] + bands['High']}</b> rate Critical or High."),
        Spacer(1, 4),
    ]

    band_rows = [["Band", "Priority P (central)", "Findings", "Action"]]
    actions = {"Critical": "First plan phase; assessor review", "High": "First or second phase; assessor review",
               "Medium": "Planned; assessor review", "Low": "Tracked; reviewed by sampling"}
    ranges = {"Critical": "4.0 and above", "High": "2.0 to 3.99", "Medium": "1.0 to 1.99", "Low": "below 1.0"}
    for b in BANDS:
        band_rows.append([_p(f"<font color='{BAND_COLOUR[b].hexval()}'><b>{b}</b></font>", SMALL),
                          ranges[b], str(bands[b]), actions[b]])
    story.append(_table(band_rows, [28 * mm, 38 * mm, 22 * mm, 82 * mm]))

    status_rows = [["Quantum status", "Meaning", "Findings"]]
    meaning = {"broken": "Broken by a large quantum computer (or already weak)",
               "unknown": "Type or parameters could not be confirmed",
               "weakened": "Reduced strength; usually fixed by larger parameters",
               "resistant": "Post-quantum or adequately strong"}
    for s in ("broken", "unknown", "weakened", "resistant"):
        status_rows.append([s.capitalize(), meaning[s], str(status[s])])
    story += [Spacer(1, 6), _table(status_rows, [32 * mm, 116 * mm, 22 * mm])]

    story += [_p("Asset profile and method", H2),
              _p(f"Impact I = <b>{asset.impact:g}</b> (1–5) · data secrecy life x = <b>{asset.secrecy_years}</b> years · "
                 f"exposure <b>{asset.exposure}</b> (×{EXPOSURE[asset.exposure]}) · component kind "
                 f"<b>{asset.component_kind}</b>, migration time y = <b>{asset.migration_years:g}</b> years."),
              _p("Each use is scored P = I × V × U, where V = base(quantum status) × exposure × confidence "
                 f"(low-confidence findings ×{CONFIDENCE['low']}, such as type checks that are not key operations; "
                 f"base: broken {BASE['broken']}, unknown {BASE['unknown']}, weakened {BASE['weakened']}, "
                 f"resistant {BASE['resistant']}) and U = min(2, max(0, 1 + ((x + y) − z) / 5)), z being the years "
                 f"until Q-Day: early {SCENARIO_YEAR['early']}, central {SCENARIO_YEAR['central']}, late "
                 f"{SCENARIO_YEAR['late']}. P runs from 0 to 10. The weights are a starting calibration, to be tuned "
                 "against assessor decisions.", NOTE)]

    story += [_p("Recommended migration order", H2),
              _p("A first-cut plan: algorithms ordered by their highest central score. Dependencies between "
                 "components (for example PKI before the services that use it) are not yet modelled.", NOTE),
              Spacer(1, 4)]
    plan_rows = [["Phase", "Algorithm", "Uses", "Top P", "What to do"]]
    for r in plan:
        plan_rows.append([r["phase"], _p(f"<b>{escape(r['label'])}</b><br/>{r['status']}", SMALL),
                          _p(f"{r['count']} in {r['files']} file{'s' if r['files'] != 1 else ''}"
                             + (f"<br/>({r['tests']} in test code)" if r['tests'] else "")
                             + (f"<br/>({r['accepted']} risk accepted)" if r['accepted'] else ""), SMALL),
                          f"{r['top']:.2f}", _p(escape(r["fix"]), SMALL)])
    story.append(_table(plan_rows, [24 * mm, 30 * mm, 24 * mm, 14 * mm, 78 * mm]))

    story += [PageBreak(), _p(f"Highest-priority findings (top {min(TOP_N, len(findings))} of {len(findings)})", H2)]
    rows = [["#", "P central\n(early–late)", "Band", "Algorithm", "Location", "Rule"]]
    for n, f in enumerate(findings[:TOP_N], 1):
        s = f.scores
        rows.append([
            str(n), f"{s['central']:.2f}\n({s['early']:.2f}–{s['late']:.2f})",
            _p(f"<font color='{BAND_COLOUR[f.band].hexval()}'><b>{f.band}</b></font>", SMALL),
            _p(escape(f.label) + (" <i>(test code)</i>" if f.in_tests else ""), SMALL),
            _p(f"<font face='Courier'>{escape(_location(f))}</font>", SMALL),
            _p(f"<font face='Courier'>{escape(f.rule_id)}</font><br/>{f.confidence} confidence"
               + (f"<br/>{_review_note(f)}" if _review_note(f) else ""), SMALL),
        ])
    story.append(_table(rows, [8 * mm, 21 * mm, 17 * mm, 26 * mm, 54 * mm, 44 * mm]))
    if len(findings) > TOP_N:
        story.append(_p(f"All {len(findings)} findings, with evidence snippets, are in findings.jsonl and cbom.json.", NOTE))

    if dismissed:
        story += [_p(f"Dismissed by the assessor as false positives ({len(dismissed)})", H2)]
        rows = [["Algorithm", "Location", "Reviewer", "Note"]]
        for f in dismissed:
            rows.append([_p(escape(f.label), SMALL), _p(f"<font face='Courier'>{escape(_location(f))}</font>", SMALL),
                         _p(escape(f.review.get("reviewer", "")), SMALL), _p(escape(f.review.get("note", "")), SMALL)])
        story.append(_table(rows, [30 * mm, 60 * mm, 25 * mm, 55 * mm]))

    parent = meta.get("parent")
    story += [_p("Evidence and integrity", H2),
              _p(f"This report, findings.jsonl and cbom.json are listed with their SHA-384 hashes in manifest.json, "
                 f"which is signed with the collector's post-quantum ML-DSA-65 key <font face='Courier'>"
                 f"{escape(meta['key_id'])}</font>. Run <font face='Courier'>qr verify &lt;folder&gt;</font> to check "
                 "that nothing has changed since the scan."
                 + (f" This bundle applies an assessor review to scan bundle <font face='Courier'>{escape(parent)}"
                    "</font>, which is left unchanged; the review sheet is included as reviews.csv." if parent else "")),
              _p("Limitations of this prototype", H2),
              _p("Pattern matching cannot see crypto chosen at runtime, wrapped in in-house libraries, or inside "
                 "compiled binaries. Configuration files are read as files: installed versions and Include chains "
                 "are not followed. Dependency findings name a library, declared or transitive, not the code "
                 "path that reaches it. Endpoint probes record one server reply at scan time, as seen from where the scan "
                 "ran (a proxy or load balancer in the path can change it). Binary scanning and multi-assessor "
                 "sign-off are planned for later versions (engineering spec v0.1).", NOTE)]

    doc = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm,
                            topMargin=16 * mm, bottomMargin=16 * mm,
                            title=f"Quantum readiness report: {asset.name}", author="Starrdam Q-Ready prototype")

    def footer(canvas, doc_):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.5)
        canvas.setFillColor(colors.HexColor("#667085"))
        canvas.drawString(18 * mm, 9 * mm, f"Starrdam Q-Ready prototype · {asset.name} · {footer_text}")
        canvas.drawRightString(A4[0] - 18 * mm, 9 * mm, f"Page {doc_.page}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
