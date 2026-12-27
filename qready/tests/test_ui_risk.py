"""The Q-Platform app scores risk in the browser with a port of qready/risk.py (platform-ui/src/risk.ts).
These checks fail if the engine's model changes and the port does not follow."""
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

