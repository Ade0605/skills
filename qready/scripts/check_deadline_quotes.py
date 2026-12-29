"""Check every quotation in qready/deadlines.py, qready/timeline.py and the statement of intent against the official sources.

Downloads each source fresh (HTML pages and PDFs; PDFs need `pdftotext` from poppler) and reports any
quoted text that is not in it, word for word. Needs network access to the sources' hosts, so it is not
part of the test suite. Run it before changing either file, and from time to time, since sources change:

    python scripts/check_deadline_quotes.py

Exit status 0 when every quote is found, 1 otherwise.
"""

from __future__ import annotations

import html
import re
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from qready import deadlines, timeline  # noqa: E402

NIST_PDF = "https://nvlpubs.nist.gov/nistpubs/ir/2026/NIST.IR.8547.pdf"
SOURCES = {
    "uk-ncsc": ["https://www.ncsc.gov.uk/guidance/pqc-migration-timelines"],
    "ca-gc": ["https://www.cyber.gc.ca/en/guidance/roadmap-migration-post-quantum-cryptography-government-canada-itsm40001"],
    "us-nist": [NIST_PDF, "https://csrc.nist.gov/pubs/ir/8547/final",
                "https://csrc.nist.gov/News/2026/transition-to-pqc-standards-nist-ir-8547"],
    "eu": ["https://ec.europa.eu/newsroom/dae/redirection/document/117507",
           "https://digital-strategy.ec.europa.eu/en/library/coordinated-implementation-roadmap-transition-post-quantum-cryptography"],
}


def fetch(url: str, tmp: Path) -> str:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (qready quote check)"})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
    if data[:5] == b"%PDF-":
        pdf = tmp / "doc.pdf"
        pdf.write_bytes(data)
        return subprocess.run(["pdftotext", "-layout", str(pdf), "-"], check=True, capture_output=True, text=True).stdout
    s = data.decode("utf-8", "replace")
    s = re.sub(r"(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", s)
    s = re.sub(r"(?i)<br\s*/?>|</(p|li|h\d|tr|div|dt|dd)>", "\n", s)
    return html.unescape(re.sub(r"<[^>]+>", " ", s))


def _base(t: str) -> str:
    t = t.replace("\ufb01", "fi").replace("\ufb02", "fl").replace("\u2019", "'").replace("\u201c", '"').replace("\u201d", '"')
    return re.sub("[\u2022\u00f2]", " ", t)


def norm(t: str) -> str:
    return re.sub(r"\s+", " ", _base(t)).strip()


def variants(t: str) -> list[str]:
    """A hyphen at a line break is either a word split across lines or a real hyphen: try both."""
    t = _base(t)
    return [re.sub(r"\s+", " ", re.sub(r"(\w)-\s*\n\s*(\w)", rep, t)).strip() for rep in (r"\1\2", r"\1-\2")]


def quotes(src: dict) -> list[str]:
    out = [m["when"] for m in src["milestones"]]
    out += [p for m in src["milestones"] for p in re.split(r"(?<=\.) (?=[A-Z])", m["text"])]
    out += re.findall(r'"([^"]+)"', src["applies_to"]) + re.findall(r'"([^"]+)"', src["deadline_note"])
    return out + [src["title"].replace(", final", "")]


def main() -> int:
    missing = 0
    with tempfile.TemporaryDirectory() as d:
        tmp = Path(d)
        texts = {sid: variants("\n".join(fetch(u, tmp) for u in urls)) for sid, urls in SOURCES.items()}
        for src in deadlines.SOURCES:
            qs = quotes(src)
            for q in qs:
                q = norm(q).rstrip(".")
                if not any(q in t for t in texts[src["id"]]):
                    missing += 1
                    print(f"MISSING {src['id']}: {q}")
            print(f"{src['id']}: {len(qs)} quotes checked")
        nist = texts["us-nist"]
        tq = re.findall(r'"([^"]+)"', timeline.__doc__.replace("\n", " "))
        for q in tq:
            if not any(norm(q) in t for t in nist):
                missing += 1
                print(f"MISSING timeline.py: {q}")
        print(f"timeline.py: {len(tq)} quotes checked")
        from qready.server import Workspace  # the statement of intent quotes the NCSC's guidance
        g = Workspace.STATEMENT_GUIDANCE
        if not any(norm(g["text"]) in t for t in texts["uk-ncsc"]):
            missing += 1
            print(f"MISSING server.py statement guidance: {g['text']}")
        print("server.py: statement guidance checked")
    print("OK: every quote found" if not missing else f"{missing} quote(s) not found")
    return 1 if missing else 0


if __name__ == "__main__":
    sys.exit(main())
