"""Checks that the Q-Platform app shows what the engine computes: the risk model port and the Q-Supply snapshot.
These fail if the engine changes and the app does not follow."""
import re
from pathlib import Path

from qready import risk

TS = (Path(__file__).resolve().parents[1] / "platform-ui" / "src" / "risk.ts").read_text()


def _table(name: str) -> dict:
    body = re.search(rf"export const {name} = \{{([^}}]*)\}}", TS).group(1)
    return {k: float(v) for k, v in re.findall(r"(\w+): ([\d.]+)", body)}


def test_port_matches_engine_model():
    assert re.search(r"MODEL_VERSION = '([^']+)'", TS).group(1) == risk.MODEL_VERSION
    assert _table("BASE") == risk.BASE
    assert _table("EXPOSURE") == risk.EXPOSURE
    assert {k: int(v) for k, v in _table("SCENARIO_YEAR").items()} == risk.SCENARIO_YEAR
    # urgency and bands, as written in the port
    assert "Math.min(2, Math.max(0, 1 + ((x + y) - z) / 5))" in TS
    assert "p >= 4 ? 'Critical' : p >= 2 ? 'High' : p >= 1 ? 'Medium' : 'Low'" in TS



def test_supply_snapshot_is_the_engine_output():
    """The app's static Q-Supply view is the engine's saved output, not a hand-made copy."""
    import json
    root = Path(__file__).resolve().parents[1]
    snap = json.loads((root / "platform-ui" / "src" / "supply-view.json").read_text())
    saved = json.loads((root / "examples" / "qrbd" / "albion" / "view" / "supply-chain.json").read_text())
    meta = json.loads((root / "examples" / "qrbd" / "albion" / "supply.json").read_text())
    assert {k: snap[k] for k in saved} == saved
    assert snap["sample_as_of"] == meta["as_of"] == saved["as_of"]
    assert snap["shared_bundles"] == sorted(p.name for p in (root / "examples" / "qrbd" / "albion" / "bundles").iterdir())
