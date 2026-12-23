"""A prime's supply-chain view: every supplier's QRbD standing on a programme, rolled up.

The business plan's flywheel needs primes to gain from running a QRbD programme: "aggregated
supply-chain risk views no single supplier report gives them". This module builds that view from
three inputs:

- a programme file (JSON): the prime, its dated level requirements, and its supplier tree, each
  supplier with what it supplies, how critical that is (1 to 5) and the certificate it claims;
- the public QRbD register, verified before use (pin the issuer key with --issuer-pub);
- optionally, signed Q-Ready bundles that suppliers chose to share, for the cryptography behind
  the certificates.

What it works out:
- each supplier's certificate status on the register, and whether its scope covers what it supplies;
- its effective level: its own level, capped by the weakest supplier beneath it
  (QRbD principle 6: the supply chain inherits the requirement);
- where it stands against the current and next requirement, and one action for the prime;
- a criticality-weighted readiness figure for the whole programme;
- from shared bundles: which quantum-broken algorithms recur across suppliers.

The view is computed, not asserted: it names the register head it was built from, so anyone with
the same register and programme file gets the same answer.
"""

from __future__ import annotations

import csv
import io
import json
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

from . import certify

VALID = ("active", "fix-window")
EXPIRY_WARNING_DAYS = 180


def _d(value, what) -> date:
    return certify._date(value, what)


def load_programme(path: Path) -> dict:
    prog = certify.load_json(path)
    for f in ("prime", "programme", "requirements", "suppliers"):
        if not prog.get(f):
            raise ValueError(f"programme file is missing {f!r}")
    ids = [s.get("id") for s in prog["suppliers"]]
    if not all(ids) or len(set(ids)) != len(ids):
        raise ValueError("every supplier needs a unique id")
    for s in prog["suppliers"]:
        if s.get("parent") and s["parent"] not in ids:
            raise ValueError(f"supplier {s['id']}: parent {s['parent']!r} is not in the programme")
        if not 1 <= s.get("criticality", 3) <= 5:
            raise ValueError(f"supplier {s['id']}: criticality must be 1 to 5")
        ex = s.get("no_crypto")
        if ex is not None:
            if not isinstance(ex, dict) or not all(str(ex.get(k) or "").strip()
                                                   for k in ("reason", "approved_by", "review_by")):
                raise ValueError(f"supplier {s['id']}: no_crypto needs a reason, approved_by and review_by")
            _d(ex["review_by"], f"supplier {s['id']} no_crypto review_by")
    for r in prog["requirements"]:
        if r.get("level") not in certify.LEVELS:
            raise ValueError("each requirement needs a level 1 to 5 and a 'by' date")
        _d(r.get("by"), "requirement by")
    return prog


def requirements_on(prog: dict, on: date) -> tuple[dict | None, dict | None]:
    """(current, next): the strictest requirement already in force, and the next one coming."""
    reqs = sorted(prog["requirements"], key=lambda r: (_d(r["by"], "by"), r["level"]))
    current = None
    for r in reqs:
        if _d(r["by"], "by") <= on and (current is None or r["level"] >= current["level"]):
            current = r
    floor = current["level"] if current else 0
    nxt = next((r for r in reqs if _d(r["by"], "by") > on and r["level"] > floor), None)
    return current, nxt


def _children(prog: dict) -> dict[str, list[str]]:
    kids = defaultdict(list)
    for s in prog["suppliers"]:
        if s.get("parent"):
            kids[s["parent"]].append(s["id"])
    return kids


def build_view(prog: dict, register: Path, on: date, bundles: dict[str, "certify.Bundle"] | None = None) -> dict:
    statuses = certify.all_status(register, on)
    current, nxt = requirements_on(prog, on)
    need_now = current["level"] if current else 0
    need_next = nxt["level"] if nxt else need_now
    by_id = {s["id"]: s for s in prog["suppliers"]}
    kids = _children(prog)

    rows: dict[str, dict] = {}
    for s in prog["suppliers"]:
        cert_id = s.get("certificate")
        st = statuses.get(cert_id) if cert_id else None
        supplies = s.get("supplies", [])
        row = {"id": s["id"], "name": s["name"], "tier": s.get("tier"), "parent": s.get("parent"),
               "supplies": supplies, "criticality": s.get("criticality", 3), "certificate": cert_id,
               "status": st["status"] if st else ("not on register" if cert_id else "uncertified"),
               "certified_level": st["level"] if st else 0, "expires": st["expires"] if st else None,
               "fix_by": st["fix_by"] if st else None, "reason": st["reason"] if st else None,
               "uncovered": [], "notes": []}
        own = row["certified_level"] if row["status"] in VALID else 0
        if st:
            row["uncovered"] = [p for p in supplies if p not in st["scope"]]
            if row["uncovered"]:
                own = 0
        row["own_level"] = own
        row["exemption"] = _exemption(s, (bundles or {}).get(s["id"]), on)
        rows[s["id"]] = row

    # effective level: own level capped by the weakest sub-supplier, depth first; refuse cycles
    def effective(sid: str, path: tuple) -> tuple[int, str | None]:
        if sid in path:
            raise ValueError("supplier tree has a cycle: " + " -> ".join(path + (sid,)))
        row = rows[sid]
        if "effective_level" in row:
            return row["effective_level"], row["limited_by"]
        level, limiter = row["own_level"], None
        for kid in kids.get(sid, []):
            k_level, k_limiter = effective(kid, path + (sid,))
            if rows[kid]["exemption"]["applies"]:
                continue  # agreed to hold no cryptography: it does not cap the supplier above it
            if k_level < level:
                level, limiter = k_level, k_limiter or kid
        row["effective_level"], row["limited_by"] = level, limiter
        return level, limiter

    for sid in rows:
        effective(sid, ())

    next_by = _d(nxt["by"], "by") if nxt else None
    for row in rows.values():
        row["depth"] = 0
        p = row["parent"]
        while p:
            row["depth"] += 1
            p = by_id[p].get("parent")
        eff = row["effective_level"]
        if row["exemption"]["applies"]:
            row["standing"] = "exempt"
        elif eff < need_now:
            row["standing"] = "non-compliant"
        elif eff < need_next and next_by and (next_by - on).days <= 365:
            row["standing"] = "at risk"
        elif eff < need_next:
            row["standing"] = "behind plan"
        else:
            row["standing"] = "meets"
        exp = _d(row["expires"], "expires") if row["expires"] else None
        row["expiring"] = bool(row["status"] in VALID and exp and
                               ((exp - on).days <= EXPIRY_WARNING_DAYS or (next_by and exp < next_by)))
        row["action"] = _action(row, rows, need_now, need_next, nxt)
        row["urgency"] = {"non-compliant": 3, "at risk": 2, "behind plan": 1, "meets": 0,
                          "exempt": 0}[row["standing"]] + (1 if row["exemption"]["problem"] else 0) \
            + (1 if row["status"] in ("suspended", "overdue") else 0) \
            + (0.5 if row["expiring"] or row["status"] == "fix-window" or row["limited_by"] else 0)

    ordered = _tree_order(prog, rows)
    counted = [r for r in rows.values() if not r["exemption"]["applies"]]
    weight = sum(r["criticality"] for r in counted) or 1
    met_next = [r for r in counted if r["effective_level"] >= need_next]
    view = {
        "type": "qrbd-supply-chain-view", "prime": prog["prime"], "programme": prog["programme"],
        "as_of": on.isoformat(), "requirement_now": current, "requirement_next": nxt,
        "register": {"entries": len(certify.read_register(register)), "head_sha384": _head(register),
                     "issuer_key": _issuer(register)},
        "summary": {
            "suppliers": len(rows),
            "counted": len(counted),
            "exempt": len(rows) - len(counted),
            "meets_next": len(met_next),
            "weighted_readiness": round(sum(r["criticality"] for r in met_next) / weight, 3),
            "standing": dict(Counter(r["standing"] for r in rows.values())),
            "status": dict(Counter(r["status"] for r in rows.values())),
            "expiring": sum(1 for r in rows.values() if r["expiring"]),
            "limited_by_subsupplier": sum(1 for r in rows.values() if r["limited_by"]),
        },
        "suppliers": [rows[i] for i in ordered],
        "actions": [{"supplier": r["name"], "id": r["id"], "criticality": r["criticality"], "action": r["action"]}
                    for r in sorted(rows.values(), key=lambda r: (-r["urgency"], -r["criticality"], r["id"]))
                    if r["urgency"] > 0],
        "shared_crypto": _shared_crypto(prog, bundles or {}),
    }
    return view


def _exemption(s: dict, bundle, on: date) -> dict:
    """Whether a supplier's agreed 'holds no cryptography' exemption applies today, and why not if not."""
    ex = s.get("no_crypto")
    if not ex:
        return {"applies": False, "problem": None}
    info = {"reason": ex["reason"], "approved_by": ex["approved_by"], "review_by": ex["review_by"]}
    if bundle is not None and bundle.live:
        return dict(info, applies=False, problem=f"its shared Q-Ready evidence shows {len(bundle.live)} "
                                                 "cryptographic use(s)")
    if _d(ex["review_by"], "review_by") < on:
        return dict(info, applies=False, problem=f"the exemption was due for review by {ex['review_by']}")
    return dict(info, applies=True, problem=None)


def _action(row, rows, need_now, need_next, nxt) -> str:
    """Everything the prime should chase with this supplier, most serious first."""
    by = f" by {nxt['by']}" if nxt else ""
    target = max(need_now, need_next)
    ex = row["exemption"]
    if ex["applies"]:
        return f"Exempt (no cryptography): {ex['reason']}. Approved by {ex['approved_by']}; review by {ex['review_by']}."
    out = []
    if ex["problem"]:
        out.append(f"No-cryptography exemption does not apply: {ex['problem']}. It counts in full until re-approved.")
    if row["status"] == "suspended" and row["reason"]:
        out.append(f"Certificate suspended ({row['reason']}): treat as uncertified and ask for fresh evidence.")
    elif row["status"] in ("suspended", "overdue"):
        out.append(f"Certificate {row['status']}: treat as uncertified and ask for the fix plan for the open "
                   "critical finding(s).")
    elif row["status"] in ("uncertified", "not on register", "expired", "withdrawn"):
        what = {"uncertified": "No QRbD certificate", "not on register": "Claimed certificate is not on the register",
                "expired": "Certificate expired", "withdrawn": "Certificate withdrawn"}[row["status"]]
        out.append(f"{what}: require a level {target} assessment{by}." if target else f"{what}.")
    elif row["uncovered"]:
        out.append(f"Certificate scope does not cover {', '.join(row['uncovered'])}: ask for the scope to be extended.")
    elif row["own_level"] < target:
        out.append(f"Certified at level {row['own_level']}; needs level {target}{by}: ask for the migration plan.")
    if row["limited_by"]:
        lim = rows[row["limited_by"]]
        out.append(f"Held to level {row['effective_level']} by sub-supplier {lim['name']}: ask {row['name']} to "
                   "manage it.")
    if row["status"] == "fix-window":
        out.append(f"Fixing a new critical weakness by {row['fix_by']}: follow up before then.")
    if row["expiring"]:
        out.append(f"Certificate expires {row['expires']}: schedule re-certification.")
    return " ".join(out) or "No action."


def _tree_order(prog, rows) -> list[str]:
    kids = _children(prog)
    out = []

    def walk(sid):
        out.append(sid)
        for k in sorted(kids.get(sid, []), key=lambda k: (-rows[k]["criticality"], k)):
            walk(k)
    for s in sorted((s for s in prog["suppliers"] if not s.get("parent")),
                    key=lambda s: (-rows[s["id"]]["criticality"], s["id"])):
        walk(s["id"])
    return out


def _head(register: Path) -> str | None:
    entries = certify.read_register(register)
    return certify.doc_hash(entries[-1]) if entries else None


def _issuer(register: Path) -> str | None:
    pub = Path(register) / certify.ISSUER_PUB
    return certify.evidence.key_id(pub.read_bytes()) if pub.exists() else None


def _shared_crypto(prog: dict, bundles: dict[str, "certify.Bundle"]) -> list[dict]:
    """Quantum-broken algorithms in the bundles suppliers shared, with how many suppliers use each."""
    names = {s["id"]: s["name"] for s in prog["suppliers"]}
    users: dict[str, dict] = {}
    for sid, b in bundles.items():
        for f in b.live:
            if f.quantum_status not in ("broken", "unknown"):
                continue
            u = users.setdefault(f.algorithm, {"algorithm": f.algorithm, "suppliers": set(), "uses": 0,
                                               "critical": 0})
            u["suppliers"].add(names[sid])
            u["uses"] += 1
            u["critical"] += f.band == "Critical"
    out = [dict(u, suppliers=sorted(u["suppliers"])) for u in users.values()]
    return sorted(out, key=lambda u: (-len(u["suppliers"]), -u["critical"], u["algorithm"]))


def write_csv(view: dict) -> str:
    buf = io.StringIO()
    cols = ["id", "name", "tier", "parent", "supplies", "criticality", "certificate", "status", "certified_level",
            "own_level", "effective_level", "limited_by", "standing", "no_crypto_exempt", "expires", "action"]
    w = csv.DictWriter(buf, fieldnames=cols, extrasaction="ignore")
    w.writeheader()
    for r in view["suppliers"]:
        w.writerow(dict(r, supplies="; ".join(r["supplies"]),
                        no_crypto_exempt="yes" if r["exemption"]["applies"] else
                        ("void" if r["exemption"]["problem"] else "")))
    return buf.getvalue()


def write_json(view: dict) -> str:
    return json.dumps(view, indent=2, ensure_ascii=False, default=list) + "\n"


# ---------------------------------------------------------------- PDF

STANDING_COLOUR = {"non-compliant": "#b42318", "at risk": "#c4320a", "behind plan": "#b54708", "meets": "#027a48",
                   "exempt": "#667085"}


def build_pdf(path: Path, view: dict) -> None:
    from xml.sax.saxutils import escape

    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.units import mm
    from reportlab.platypus import CondPageBreak, SimpleDocTemplate, Spacer

    from .report import H1, H2, LEAD, MUTED, NOTE, SMALL, _p, _table, _tiles

    s = view["summary"]
    now, nxt = view["requirement_now"], view["requirement_next"]
    red, amber, green, ink = (colors.HexColor(c) for c in ("#b42318", "#b54708", "#027a48", "#101828"))
    story = [_p(f"Supply-chain quantum readiness: {escape(view['programme'])}", H1),
             _p(f"{escape(view['prime'])} · QRbD register as of {view['as_of']} · {s['suppliers']} suppliers", NOTE),
             Spacer(1, 6)]
    if nxt:
        req = f"Next requirement: QRbD level {nxt['level']} ({certify.LEVELS[nxt['level']]}) by {nxt['by']}"
    else:
        req = "No further requirement dated"
    if now:
        req = f"In force: level {now['level']} ({certify.LEVELS[now['level']]}) since {now['by']}. " + req
    nc = s["standing"].get("non-compliant", 0)
    at_risk = s["standing"].get("at risk", 0)
    verdict = (f"<b>{s['meets_next']} of {s['counted']} suppliers</b> already meet the next requirement, "
               f"<b>{round(s['weighted_readiness'] * 100)}%</b> when weighted by how critical each one is.")
    if nc or at_risk:
        verdict += f" {nc} non-compliant now, {at_risk} at risk of missing the next deadline."
    if s["exempt"]:
        verdict += (f" {s['exempt']} supplier{'s are' if s['exempt'] != 1 else ' is'} exempt as holding no "
                    "cryptography and not counted.")
    story += [_p(verdict, LEAD), Spacer(1, 2), _p(escape(req) + ".", NOTE), Spacer(1, 8)]
    story.append(_tiles([
        (f"{round(s['weighted_readiness'] * 100)}%", "Weighted readiness for the next requirement",
         green if s["weighted_readiness"] >= 0.8 else amber if s["weighted_readiness"] >= 0.5 else red),
        (str(nc), "Non-compliant with the requirement in force", red if nc else ink),
        (str(at_risk), "At risk of the next deadline (within 12 months)", amber if at_risk else ink),
        (str(s["limited_by_subsupplier"]), "Held back by a sub-supplier", amber if s["limited_by_subsupplier"] else ink),
    ]))

    if view["actions"]:
        story += [_p("What to do, most urgent first", H2)]
        for n, a in enumerate(view["actions"][:8], 1):
            story.append(_p(f"<b>{n}. {escape(a['supplier'])}</b> (criticality {a['criticality']}): "
                            f"{escape(a['action'])}"))
            story.append(Spacer(1, 2))
        if len(view["actions"]) > 8:
            story.append(_p(f"{len(view['actions']) - 8} more in the supplier table.", NOTE))

    story += [CondPageBreak(60 * mm), _p("Supplier tree", H2),
              _p("Effective level is a supplier's own certified level, capped by the weakest supplier beneath "
                 "it (QRbD principle 6). A certificate counts only while active or in a fix window, and only "
                 "if its scope covers what the supplier provides. A supplier the prime has agreed holds no "
                 "cryptography is shown as exempt: it does not cap the supplier above it and is left out of the "
                 "readiness figure, until its review date or until shared evidence shows cryptography.", NOTE), Spacer(1, 4)]
    by_name = {r["id"]: r["name"] for r in view["suppliers"]}
    rows = [["Supplier", "Crit.", "Certificate", "Own", "Eff.", "Standing"]]
    for r in view["suppliers"]:
        indent = "&nbsp;" * 4 * r["depth"] + ("› " if r["depth"] else "")
        cert = (f"<font face='Courier' size='7'>{escape(r['certificate'])}</font><br/>" if r["certificate"] else "") \
            + escape(r["status"]) + (f", fix by {r['fix_by']}" if r["fix_by"] else "") \
            + (f"<br/>expires {r['expires']}" if r["expires"] and r["status"] in VALID else "")
        if r["expiring"]:
            cert += " <font color='#b54708'>(soon)</font>"
        eff = str(r["effective_level"]) + (f"<br/><font color='#667085'>via {escape(by_name[r['limited_by']])}</font>"
                                           if r["limited_by"] else "")
        ex = r["exemption"]
        ex_note = (f"<br/><i>No crypto: {escape(ex['reason'])}</i>" if ex["applies"] else
                   f"<br/><font color='#b42318'>Exemption void</font>" if ex["problem"] else "")
        rows.append([_p(f"{indent}<b>{escape(r['name'])}</b><br/><font color='#667085'>"
                        f"{escape(', '.join(r['supplies']))}</font>{ex_note}", SMALL),
                     str(r["criticality"]), _p(cert, SMALL), str(r["own_level"]), _p(eff, SMALL),
                     _p(f"<font color='{STANDING_COLOUR[r['standing']]}'><b>{r['standing']}</b></font>", SMALL)])
    story.append(_table(rows, [54 * mm, 11 * mm, 42 * mm, 9 * mm, 30 * mm, 28 * mm]))

    if view["shared_crypto"]:
        story += [CondPageBreak(40 * mm), _p("Quantum-broken cryptography shared across suppliers", H2),
                  _p("From the signed Q-Ready bundles suppliers chose to share. An algorithm used by many suppliers "
                     "is a programme-level migration: one replacement pattern, agreed once, saves each supplier "
                     "the work.", NOTE), Spacer(1, 4)]
        rows = [["Algorithm", "Suppliers", "Uses", "Critical", "Used by"]]
        for u in view["shared_crypto"]:
            rows.append([u["algorithm"], str(len(u["suppliers"])), str(u["uses"]), str(u["critical"]),
                         _p(escape(", ".join(u["suppliers"])), SMALL)])
        story.append(_table(rows, [34 * mm, 18 * mm, 14 * mm, 16 * mm, 92 * mm]))

    reg = view["register"]
    story += [CondPageBreak(30 * mm), _p("How this view was built", H2),
              _p(f"Computed from the QRbD register ({reg['entries']} entries, issuer key "
                 f"<font face='Courier'>{escape(reg['issuer_key'] or 'none')}</font>, head "
                 f"<font face='Courier'>{escape((reg['head_sha384'] or 'none')[:32])}</font>…), whose signatures and "
                 "hash chain were verified first, and the prime's programme file. The same inputs always give the "
                 "same view. Supplier criticality is the prime's own judgement. Prototype: the QRbD scheme is not "
                 "yet accredited.", NOTE)]

    def footer(canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7)
        canvas.setFillColor(MUTED)
        canvas.drawString(18 * mm, 10 * mm, f"Starrdam Q-Ready prototype · {view['programme']} supply chain · "
                                            f"{view['as_of']}")
        canvas.drawRightString(192 * mm, 10 * mm, f"Page {doc.page}")
        canvas.restoreState()

    SimpleDocTemplate(str(path), pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=16 * mm,
                      bottomMargin=18 * mm, title=f"{view['programme']} supply-chain quantum readiness").build(
        story, onFirstPage=footer, onLaterPages=footer)
