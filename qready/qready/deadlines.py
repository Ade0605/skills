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
        "status": "guidance; the federal deadline is OMB's, as the report states",
        "applies_to": "Federal agencies, industry and standards organizations (NIST: \"timelines that apply broadly\"); "
                      "the 2030 key-establishment deadline applies to federal agencies under OMB Memorandum M-26-15",
        "url": "https://csrc.nist.gov/pubs/ir/8547/final",
        "milestones": [
            {"when": "December 31, 2030", "deadline": "2030-12-31", "kind": "priority",
             "scope": "US federal agencies only, and only quantum-resistant key establishment for the systems named",
             "text": "Federal agencies must also comply with OMB Memorandum M-26-15 [OMB2615], which requires high "
                     "value assets, high impact systems, and other systems with highly sensitive data to transition "
                     "to quantum-resistant key establishment by December 31, 2030."},
            {"when": "after 2030", "deadline": "2030-12-31", "kind": "deprecate",
             "text": "NIST will deprecate all quantum-vulnerable cryptography after 2030"},
            {"when": "after 2035", "deadline": "2035-12-31", "kind": "complete",
             "text": "disallow its use under NIST standards and guidelines after 2035"},
        ],
        "deadline_note": "Quoted from the final report (https://doi.org/10.6028/NIST.IR.8547), section 4.1. Its "
                         "Tables 2 and 4 give \"Deprecated after 2030\" and \"Disallowed after 2035\" for ECDSA, EdDSA "
                         "and RSA signatures and for finite-field and elliptic-curve DH and MQV and RSA key "
                         "establishment, at every strength from 112 bits up. This replaces the November 2024 draft. "
                         "\"after 2030\" is projected to its last day, 31 December 2030.",
    },
    {
        "id": "eu",
        "authority": "EU Member States (NIS Cooperation Group), supported by the European Commission",
        "country": "European Union",
        "title": "A Coordinated Implementation Roadmap for the Transition to Post-Quantum Cryptography",
        "published": "2025-06-23",
        "status": "coordinated roadmap (Part 1, version 1.1, dated 11 June 2025)",
        "applies_to": "EU Member States",
        "url": "https://digital-strategy.ec.europa.eu/en/library/coordinated-implementation-roadmap-transition-post-quantum-cryptography",
        "milestones": [
            {"when": "By 31.12.2026", "deadline": "2026-12-31", "kind": "plan",
             "text": "At least the First Steps have been implemented by all Member States. Initial national PQC "
                     "transition roadmaps have been established by all Member States. PQC transition planning and "
                     "pilots for high- and medium-risk use cases have been initiated."},
            {"when": "By 31.12.2030", "deadline": "2030-12-31", "kind": "priority",
             "text": "The Next Steps have been implemented by all Member States. The PQC transition for high-risk "
                     "use cases has been completed. PQC transition planning and pilots for medium-risk use cases "
                     "have been completed. Quantum-safe software and firmware upgrades are enabled by default."},
            {"when": "By 31.12.2035", "deadline": "2035-12-31", "kind": "complete",
             "text": "The PQC transition for medium-risk use cases has been completed. The PQC transition for "
                     "low-risk use cases has been completed as much as feasible."},
        ],
        "deadline_note": "Quoted from the roadmap PDF, section 4 \"Timeline\". The dates are the roadmap's own.",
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
