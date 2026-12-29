"""Official post-quantum migration deadlines, by country or body, each quoted from its source.

Every milestone below was read from the official page named with it, on the date in RETRIEVED; the
`text` of each is that page's own wording. Nothing is added from memory. Where a source's dated
milestones could not be read, it is listed with no milestones and says why, rather than guessed.

A milestone's `deadline` is the last day the wording allows, for projections: "End of 2031" is
2031-12-31. Where a source says only "by 2031", the same date is used and `deadline_note` says that
the source names a year, not a day.
"""

from __future__ import annotations

from datetime import date

RETRIEVED = "2026-12-29"

SOURCES = [
    {
        "id": "uk-ncsc",
        "authority": "National Cyber Security Centre (NCSC)",
        "country": "United Kingdom",
        "title": "Timelines for migration to post-quantum cryptography",
        "published": "2025-03-20",
        "status": "guidance",
        "applies_to": "\"UK industry, government and regulators\"; the guidance is \"primarily aimed at technical decision-makers and risk owners of large "
                      "organisations, operators of critical national infrastructure systems including industrial "
                      "control systems, and companies that have bespoke IT\"",
        "url": "https://www.ncsc.gov.uk/guidance/pqc-migration-timelines",
        "milestones": [
            {"when": "By 2028", "deadline": "2028-12-31", "kind": "plan",
             "text": "Define your migration goals. Carry out a full discovery exercise (assessing your estate to "
                     "understand which services and infrastructure that depend on cryptography need to be upgraded "
                     "to PQC). Build an initial plan for migration."},
            {"when": "By 2031", "deadline": "2031-12-31", "kind": "priority",
             "text": "Carry out your early, highest-priority PQC migration activities. Refine your plan so that you "
                     "have a thorough roadmap for completing migration."},
            {"when": "By 2035", "deadline": "2035-12-31", "kind": "complete",
             "text": "Complete migration to PQC of all your systems, services and products."},
        ],
        "deadline_note": "The NCSC names years (\"By 2028\"), not days; projections here use 31 December of that year.",
    },
    {
        "id": "ca-gc",
        "authority": "Canadian Centre for Cyber Security",
        "country": "Canada",
        "title": "Roadmap for the migration to post-quantum cryptography for the Government of Canada (ITSM.40.001)",
        "published": "2025-06-23",
        "status": "government roadmap",
        "applies_to": "Government of Canada federal departments and agencies, for non-classified IT systems",
        "url": "https://www.cyber.gc.ca/en/guidance/roadmap-migration-post-quantum-cryptography-government-canada-itsm40001",
        "milestones": [
            {"when": "April 2026", "deadline": "2026-04-30", "kind": "plan",
             "text": "Develop an initial departmental PQC migration plan"},
            {"when": "Beginning April 2026 and annually after", "deadline": None, "kind": "report",
             "text": "Report on PQC migration progress"},
            {"when": "End of 2031", "deadline": "2031-12-31", "kind": "priority",
             "text": "Completion of PQC migration of high priority systems"},
            {"when": "End of 2035", "deadline": "2035-12-31", "kind": "complete",
             "text": "Completion of PQC migration of remaining systems"},
        ],
        "deadline_note": "\"April 2026\" is taken as 30 April 2026; the others are the source's own \"End of\" dates.",
    },
    {
        "id": "us-nist",
        "authority": "National Institute of Standards and Technology (NIST)",
        "country": "United States",
        "title": "Transition to Post-Quantum Cryptography Standards (NIST IR 8547), final",
        "published": "2026-10-27",
        "status": "guidance",
        "applies_to": "Federal agencies, industry and standards organizations (NIST: \"timelines that apply broadly\")",
        "url": "https://csrc.nist.gov/pubs/ir/8547/final",
        "milestones": [
            {"when": "by 2035", "deadline": "2035-12-31", "kind": "complete",
             "text": "NIST will deprecate and ultimately remove quantum-vulnerable algorithms from its standards by "
                     "2035, with high-risk systems transitioning much earlier."},
        ],
        "deadline_note": "Quoted from NIST's post-quantum cryptography project page "
                         "(https://csrc.nist.gov/projects/post-quantum-cryptography). The final report's own "
                         "transition tables were not read for this list; the 2030 and 2035 per-algorithm dates "
                         "in Q-Sentinel come from the November 2024 draft, which this final replaced.",
    },
    {
        "id": "eu",
        "authority": "EU Member States (NIS Cooperation Group), supported by the European Commission",
        "country": "European Union",
        "title": "A Coordinated Implementation Roadmap for the Transition to Post-Quantum Cryptography",
        "published": "2025-06-23",
        "status": "coordinated roadmap",
        "applies_to": "EU Member States",
        "url": "https://digital-strategy.ec.europa.eu/en/library/coordinated-implementation-roadmap-transition-post-quantum-cryptography",
        "milestones": [],
        "deadline_note": "The roadmap's dated milestones are in its PDF, which was not read for this list, so none "
                         "are shown. Read them at the source.",
    },
]

NOT_LISTED = ("Other countries and bodies are not listed yet. Each is added only once its milestones have been "
              "read from the official source. Australia's cyber.gov.au guidance could not be fetched when this "
              "list was compiled.")


def public(on: date) -> dict:
    """The list, with each milestone marked past or not as of `on`."""
    out = []
    for s in SOURCES:
        ms = [dict(m, passed=bool(m["deadline"]) and date.fromisoformat(m["deadline"]) < on) for m in s["milestones"]]
        out.append(dict(s, milestones=ms))
    return {"retrieved": RETRIEVED, "as_of": on.isoformat(), "sources": out, "not_listed": NOT_LISTED}
