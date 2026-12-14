"""CycloneDX 1.6 cryptography bill of materials (CBOM)."""

from __future__ import annotations

import uuid
from collections import OrderedDict
from datetime import datetime, timezone

from . import __version__
from .models import Finding

_PQ_LEVEL = {
    ("ML-KEM", "512"): 1, ("ML-KEM", "768"): 3, ("ML-KEM", "1024"): 5,
    ("ML-DSA", "44"): 2, ("ML-DSA", "65"): 3, ("ML-DSA", "87"): 5,
    ("AES-256", None): 5, ("AES-128", None): 1, ("AES", None): 1,
    ("SHA-256", None): 2, ("X25519MLKEM768", None): 3,
}


def nist_quantum_level(f: Finding) -> int | None:
    """NIST post-quantum security category (0 = broken by a quantum computer); None if it
    depends on a partner algorithm we have not identified (the classical half of a hybrid)."""
    if "hybrid" in (f.params or ""):
        return None
    if f.quantum_status == "broken":
        return 0
    return _PQ_LEVEL.get((f.algorithm, f.params), _PQ_LEVEL.get((f.algorithm, None), 0))


def _ref(label: str) -> str:
    return "crypto/" + "".join(c if c.isalnum() or c in "-." else "-" for c in label.lower())


def build(findings: list[Finding], asset: str, as_of: datetime | None = None) -> dict:
    """One component per distinct algorithm and parameter set, with every occurrence. Findings an
    assessor dismissed as false positives are left out of the inventory."""
    groups: "OrderedDict[str, list[Finding]]" = OrderedDict()
    for f in sorted((f for f in findings if not f.dismissed), key=lambda f: (f.label, f.path, f.line or 0)):
        groups.setdefault(f.label, []).append(f)

    components = []
    for label, items in groups.items():
        first = items[0]
        algo_props = {"primitive": first.primitive}
        level = nist_quantum_level(first)
        if level is not None:
            algo_props["nistQuantumSecurityLevel"] = level
        if first.params:
            algo_props["parameterSetIdentifier"] = first.params
        components.append({
            "type": "cryptographic-asset",
            "bom-ref": _ref(label),
            "name": label,
            "cryptoProperties": {"assetType": "algorithm", "algorithmProperties": algo_props},
            "evidence": {"occurrences": [
                {k: v for k, v in {"location": f.path, "line": f.line,
                                    "additionalContext": f.rule_id}.items() if v is not None}
                for f in items
            ]},
            "properties": [
                {"name": "qready:quantumStatus", "value": first.quantum_status},
                {"name": "qready:maxPriorityCentral", "value": f"{max(i.scores.get('central', 0) for i in items):.2f}"},
            ],
        })

    stamp = (as_of or datetime.now(timezone.utc)).isoformat(timespec="seconds")
    return {
        "bomFormat": "CycloneDX",
        "specVersion": "1.6",
        "serialNumber": f"urn:uuid:{uuid.uuid4()}",
        "version": 1,
        "metadata": {
            "timestamp": stamp,
            "tools": {"components": [{"type": "application", "name": "qready-prototype", "version": __version__}]},
            "component": {"type": "application", "bom-ref": "asset", "name": asset},
        },
        "components": components,
    }
