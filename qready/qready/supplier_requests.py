"""Requests to suppliers: one per supplier the programme says needs action, drafted from the supply register.

The UK NCSC suggests a statement of intent partly "to signal the demand to your suppliers" (see the
statement of intent in server.py). This turns that demand into a request each supplier can act on:

* what the programme requires (its QRbD levels and dates, as the programme file sets them);
* what the register shows for that supplier on the programme's date (standing, certificate, scope,
  the sub-supplier that holds it back), in the supply engine's own words;
* the specific asks, addressed to the supplier. The supply engine's action is written for the prime
  ("treat as uncertified", "follow up"), so it is kept beside each request for the sender and the
  letter carries the same points in the supplier's terms, rule for rule (asks());
* questions any migration needs answered, the same for every supplier.

Suppliers that meet the requirement with nothing pending, and those with a sound no-cryptography
exemption, get no request. A sub-supplier (one with a parent in the programme) is addressed through its
parent, since the prime usually has no contract with it. These are drafts for a person to review and
send: nothing is sent, and the reply-by date is the sender's choice, not the engine's.
"""

from __future__ import annotations

from datetime import date

QUESTIONS = [
    "An inventory of the cryptography in the products named above: each algorithm, its key size or "
    "parameters, and what it protects.",
    "Your plan and dates for replacing each quantum-vulnerable public-key use: RSA, elliptic-curve "
    "cryptography and finite-field Diffie-Hellman.",
    "Which post-quantum algorithms the products support now or will support, and from which version: for "
    "example ML-KEM (FIPS 203), ML-DSA (FIPS 204) and SLH-DSA (FIPS 205).",
    "Whether algorithms and keys can be changed by configuration or software update, or need new hardware.",
    "Any long-lived keys or roots of trust built into hardware or firmware, and how they would be replaced.",
]
STATUS_TEXT = {
    "active": "certified", "fix-window": "certified, fixing a new critical weakness",
    "suspended": "suspended", "overdue": "overdue", "expired": "expired", "withdrawn": "withdrawn",
    "uncertified": "no QRbD certificate", "not on register": "a claimed certificate that is not on the register",
}


def needs_request(row: dict) -> bool:
    if row["exemption"]["applies"] and not row["exemption"]["problem"]:
        return False
    return row["action"] != "No action."


def asks(row: dict, rows: dict, view: dict) -> list[str]:
    """The supply engine's action for this supplier (supply._action), rule for rule, addressed to the supplier."""
    now, nxt = view.get("requirement_now"), view.get("requirement_next")
    target = max(r["level"] if r else 0 for r in (now, nxt))
    by = f" by {nxt['by']}" if nxt else ""
    out = []
    if row["exemption"]["problem"]:
        out.append(f"We cannot accept your no-cryptography exemption at present ({row['exemption']['problem']}). "
                   "Please send evidence for it to be reviewed again; until then your products count in full.")
    if row["status"] == "suspended" and row["reason"]:
        out.append(f"Your QRbD certificate is suspended ({row['reason']}). Please provide fresh evidence to "
                   "your certification body and tell us when.")
    elif row["status"] in ("suspended", "overdue"):
        out.append(f"Your QRbD certificate is {row['status']}. Please send us your plan to fix the open critical "
                   "finding(s).")
    elif row["status"] in ("uncertified", "not on register", "expired", "withdrawn"):
        what = {"uncertified": "We hold no QRbD certificate for you",
                "not on register": "The certificate you named is not on the QRbD register",
                "expired": "Your QRbD certificate has expired", "withdrawn": "Your QRbD certificate has been withdrawn"}[row["status"]]
        out.append(f"{what}. Please arrange a level {target} assessment{by}." if target else f"{what}.")
    elif row["uncovered"]:
        out.append(f"Your certificate's scope does not cover {', '.join(row['uncovered'])}. Please have the scope "
                   "extended to cover it.")
    elif row["own_level"] < target:
        out.append(f"Your certificate is at level {row['own_level']}; we need level {target}{by}. Please send "
                   "your plan to reach it.")
    if row["limited_by"]:
        out.append(f"Your effective level is held at {row['effective_level']} by your supplier "
                   f"{rows[row['limited_by']]['name']}. Please tell us how you will bring them up to the "
                   "requirement.")
    if row["status"] == "fix-window":
        out.append(f"Please confirm that the new critical weakness will be fixed by {row['fix_by']}.")
    if row["expiring"]:
        out.append(f"Your certificate expires {row['expires']}. Please tell us when re-certification is planned.")
    return out


def _requirement(view: dict) -> str:
    parts = [f"level {r['level']} by {r['by']}" for r in (view.get("requirement_now"), view.get("requirement_next")) if r]
    return " and ".join(parts)


def build(view: dict, reply_by: date | None, today: date) -> dict:
    rows = {r["id"]: r for r in view["suppliers"]}
    out = []
    for r in sorted((r for r in view["suppliers"] if needs_request(r)), key=lambda r: (-r["urgency"], r["name"])):
        parent = rows.get(r["parent"]) if r["parent"] else None
        facts = [f"Standing: {r['standing']}.",
                 f"Certificate: {STATUS_TEXT.get(r['status'], r['status'])}"
                 + (f", level {r['certified_level']}" if r["status"] in ("active", "fix-window") else "")
                 + (f", expires {r['expires']}" if r["expires"] else "") + "."]
        if r["uncovered"]:
            facts.append(f"Not covered by the certificate's scope: {', '.join(r['uncovered'])}.")
        if r["limited_by"]:
            facts.append(f"Effective level {r['effective_level']}, held there by sub-supplier {rows[r['limited_by']]['name']}.")
        if r["exemption"]["problem"]:
            facts.append(f"No-cryptography exemption not accepted: {r['exemption']['problem']}.")
        specific = asks(r, rows, view)
        to = r["name"] + (f" (through {parent['name']})" if parent else "")
        lines = [f"To: {to}", f"From: {view['prime']}, {view['programme']}", f"Date: {today.isoformat()}",
                 "Subject: Post-quantum cryptography: request for information and action", "",
                 f"We are moving our systems to post-quantum cryptography, and we rely on {', '.join(r['supplies'])} from you."
                 + (f" You supply us through {parent['name']}, so this request goes to you through them." if parent else ""),
                 f"Our programme requires suppliers to hold a QRbD certificate at {_requirement(view)}." if _requirement(view) else "",
                 "", f"Our supplier register, as of {view['as_of']}, shows:", *[f"- {f}" for f in facts], "",
                 "What we ask:", *[f"{i}. {q}" for i, q in enumerate(specific + QUESTIONS, 1)], ""]
        if reply_by:
            lines.append(f"Please reply by {reply_by.isoformat()}.")
        out.append({"id": r["id"], "name": r["name"], "via": parent["name"] if parent else None, "supplies": r["supplies"],
                    "standing": r["standing"], "urgency": r["urgency"], "internal_action": r["action"], "asks": specific, "facts": facts,
                    "letter": "\n".join(x for i, x in enumerate(lines) if x or (i and lines[i - 1])).rstrip() + "\n"})
    skipped = [{"id": r["id"], "name": r["name"], "why": "sound no-cryptography exemption" if r["exemption"]["applies"] else "meets the requirement, nothing pending"}
               for r in view["suppliers"] if not needs_request(r)]
    return {"type": "qready-supplier-requests", "date": today.isoformat(), "register_as_of": view["as_of"],
            "prime": view["prime"], "programme": view["programme"], "reply_by": reply_by.isoformat() if reply_by else None,
            "questions": QUESTIONS, "requests": out, "no_request": skipped,
            "note": "Drafts for review: nothing is sent. Each letter's first asks restate the supply engine's action for that "
                    "supplier, addressed to them; the action itself, written for you, is shown beside each draft."}
