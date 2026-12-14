"""A prime's supply-chain view, built from a demo register made with the real QRbD flow."""

import json
from datetime import date
from pathlib import Path

import pytest

from qready import certify, supply
from qready.cli import main

DEMO = Path(__file__).resolve().parents[1] / "examples" / "qrbd" / "supply_chain_demo.py"


@pytest.fixture(scope="module")
def demo(tmp_path_factory):
    import importlib.util
    spec = importlib.util.spec_from_file_location("supply_chain_demo", DEMO)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    out = tmp_path_factory.mktemp("demo") / "out"
    mod.build(out)
    view = json.loads((out / "view" / "supply-chain.json").read_text())
    return out, view, {r["id"]: r for r in view["suppliers"]}


def test_outputs_and_summary(demo):
    out, view, _ = demo
    assert (out / "view" / "supply-chain.pdf").read_bytes().startswith(b"%PDF")
    assert (out / "view" / "suppliers.csv").read_text().count("\n") == 8
    s = view["summary"]
    assert s["suppliers"] == 7 and s["meets_next"] == 3
    assert s["weighted_readiness"] == round(13 / 24, 3)
    assert view["requirement_now"]["level"] == 1 and view["requirement_next"]["level"] == 2


def test_inheritance_caps_effective_level(demo):
    _, _, rows = demo
    assert rows["S1"]["own_level"] == 4 and rows["S1"]["effective_level"] == 2 and rows["S1"]["limited_by"] == "S1a"
    assert rows["S4"]["effective_level"] == 0 and rows["S4"]["limited_by"] == "S4a"
    assert rows["S4"]["standing"] == "non-compliant"


def test_status_scope_and_claims(demo):
    _, view, rows = demo
    assert rows["S4"]["status"] == "fix-window" and "2027-03-15" in rows["S4"]["action"]
    assert rows["S3"]["uncovered"] == ["MissionPlanner"] and rows["S3"]["own_level"] == 0
    assert rows["S5"]["status"] == "not on register"
    assert rows["S4a"]["status"] == "uncertified"
    assert rows["S2"]["expiring"] and "re-certification" in rows["S2"]["action"]
    assert view["actions"][0]["id"] == "S4"  # most critical, non-compliant, fix window open


def test_shared_crypto_from_bundles(demo):
    _, view, _ = demo
    rsa = next(u for u in view["shared_crypto"] if u["algorithm"] == "RSA")
    assert len(rsa["suppliers"]) == 3


def test_view_is_deterministic_and_refuses_tampered_register(demo, tmp_path):
    out, view, _ = demo
    reg = out / "register"
    prog = supply.load_programme(out / "programme.json")
    again = json.loads(supply.write_json(supply.build_view(prog, reg, date(2026, 12, 20))))
    assert again["suppliers"] == view["suppliers"]
    bad = tmp_path / "reg"
    bad.mkdir()
    (bad / certify.ISSUER_PUB).write_bytes((reg / certify.ISSUER_PUB).read_bytes())
    lines = (reg / certify.REGISTER_FILE).read_text().splitlines()
    (bad / certify.REGISTER_FILE).write_text("\n".join(lines[1:]) + "\n")  # drop the first entry
    assert main(["supply-chain", str(out / "programme.json"), "--register", str(bad), "--as-of", "2026-12-20",
                 "--out", str(tmp_path / "v")]) == 2


def test_programme_validation(tmp_path):
    base = {"prime": "P", "programme": "X", "requirements": [{"level": 2, "by": "2028-01-01"}],
            "suppliers": [{"id": "A", "name": "A"}, {"id": "B", "name": "B", "parent": "A"}]}
    path = tmp_path / "p.json"
    for broken in ({"suppliers": [{"id": "A", "name": "A"}, {"id": "A", "name": "A2"}]},
                   {"suppliers": [{"id": "A", "name": "A", "parent": "Z"}]},
                   {"requirements": [{"level": 7, "by": "2028-01-01"}]}):
        path.write_text(json.dumps(dict(base, **broken)))
        with pytest.raises(ValueError):
            supply.load_programme(path)
    cyc = dict(base, suppliers=[{"id": "A", "name": "A", "parent": "B"}, {"id": "B", "name": "B", "parent": "A"}])
    path.write_text(json.dumps(cyc))
    with pytest.raises(ValueError, match="cycle"):
        supply.build_view(supply.load_programme(path), tmp_path, date(2027, 1, 1))


def test_requirements_on():
    prog = {"requirements": [{"level": 2, "by": "2027-12-31"}, {"level": 1, "by": "2026-06-30"},
                             {"level": 4, "by": "2031-12-31"}]}
    now, nxt = supply.requirements_on(prog, date(2026, 12, 20))
    assert now["level"] == 1 and nxt["level"] == 2
    now, nxt = supply.requirements_on(prog, date(2032, 1, 1))
    assert now["level"] == 4 and nxt is None
