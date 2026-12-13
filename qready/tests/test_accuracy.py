"""Detection accuracy on a labelled corpus.

Each file in fixtures/bench tags the lines that must be found with a comment
`expect: <rule id> [<params>] [low]`. Every finding without a tag is a false positive and
every tag without a finding is a miss. The corpus mixes real calls with decoys: the same
calls in comments, docstrings, prose strings, imports and look-alike names.
"""

import re
from pathlib import Path

from qready.scanners import code

BENCH = Path(__file__).parent / "fixtures" / "bench"
_TAG = re.compile(r"expect:\s*(?P<rule>qr\.[\w.\-]+)(?P<rest>[^*\n]*)")


def _labels():
    labels = {}
    for path in sorted(BENCH.iterdir()):
        for no, line in enumerate(path.read_text().splitlines(), 1):
            m = _TAG.search(line)
            if m:
                rest = m.group("rest").split()
                params = next((w for w in rest if w != "low"), None)
                labels[(path.name, no, m.group("rule"))] = (params, "low" in rest)
    return labels


def test_precision_and_recall_on_labelled_corpus():
    labels = _labels()
    assert len(labels) >= 18
    findings = {(f.path, f.line, f.rule_id): f for f in code.scan(BENCH)}
    false_pos = sorted(set(findings) - set(labels))
    missed = sorted(set(labels) - set(findings))
    tp = len(set(findings) & set(labels))
    precision = tp / max(1, tp + len(false_pos))
    recall = tp / max(1, tp + len(missed))
    assert (precision, recall) == (1.0, 1.0), f"false positives: {false_pos}\nmissed: {missed}"


def test_parameters_and_confidence_on_labelled_corpus():
    findings = {(f.path, f.line, f.rule_id): f for f in code.scan(BENCH)}
    for key, (params, low) in _labels().items():
        f = findings[key]
        if params:
            assert f.params == params, (key, f.params)
        assert (f.confidence == "low") == low, (key, f.confidence)


def test_weak_key_sizes_get_an_urgent_hint():
    findings = {(f.path, f.rule_id, f.params): f for f in code.scan(BENCH)}
    weak = findings[("bench_keys.py", "qr.py.rsa-keygen", "1024")]
    strong = findings[("bench_keys.py", "qr.py.rsa-keygen", "3072")]
    assert "already weak today" in weak.fix_hint
    assert "already weak today" not in strong.fix_hint
    assert "already weak today" in findings[("BenchSigner.java", "qr.java.rsa-keygen", "1024")].fix_hint
