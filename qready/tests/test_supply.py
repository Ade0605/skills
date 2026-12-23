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
    csv_text = (out / "view" / "suppliers.csv").read_text()
    assert csv_text.count("\n") == 8 and ",exempt,yes," in csv_text
    s = view["summary"]
    assert s["suppliers"] == 7 and s["exempt"] == 1 and s["counted"] == 6 and s["meets_next"] == 4
    assert s["weighted_readiness"] == round(18 / 22, 3)  # the exempt supplier is left out of both sides
    assert view["requirement_now"]["level"] == 1 and view["requirement_next"]["level"] == 2


def test_inheritance_caps_effective_level(demo):
    _, _, rows = demo
    assert rows["S1"]["own_level"] == 4 and rows["S1"]["effective_level"] == 2 and rows["S1"]["limited_by"] == "S1a"
    # Tor Logistics is agreed to hold no cryptography: it does not cap Kestrel Comms
    assert rows["S4a"]["standing"] == "exempt" and rows["S4a"]["exemption"]["applies"]
    assert rows["S4"]["effective_level"] == 3 and rows["S4"]["limited_by"] is None


def test_status_scope_and_claims(demo):
    _, view, rows = demo
    assert rows["S4"]["status"] == "fix-window" and "2027-03-15" in rows["S4"]["action"]
    assert rows["S3"]["uncovered"] == ["MissionPlanner"] and rows["S3"]["own_level"] == 0
    assert rows["S5"]["status"] == "not on register"
    assert rows["S4a"]["status"] == "uncertified" and rows["S4a"]["action"].startswith("Exempt")
    assert rows["S2"]["expiring"] and "re-certification" in rows["S2"]["action"]
    assert [a["id"] for a in view["actions"]][:2] == ["S3", "S5"]  # non-compliant first
    assert "S4a" not in {a["id"] for a in view["actions"]}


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


def _prog(tmp_path, exemption):
    prog = {"prime": "P", "programme": "X", "requirements": [{"level": 1, "by": "2026-01-01"}],
            "suppliers": [{"id": "A", "name": "A", "supplies": ["Box"], "criticality": 4},
                          {"id": "B", "name": "B", "parent": "A", "supplies": ["Paper"], "criticality": 2,
                           "no_crypto": exemption}]}
    path = tmp_path / "p.json"
    path.write_text(json.dumps(prog))
    return supply.load_programme(path)


def test_exemption_validation(tmp_path):
    for bad in ({"reason": "x"}, {"reason": "x", "approved_by": "y", "review_by": "soon"}, "yes"):
        with pytest.raises(ValueError):
            _prog(tmp_path, bad)


def test_exemption_lapses_at_review_date(demo, tmp_path):
    out, _, _ = demo
    prog = supply.load_programme(out / "programme.json")
    rows = {r["id"]: r for r in supply.build_view(prog, out / "register", date(2027, 7, 1))["suppliers"]}
    assert not rows["S4a"]["exemption"]["applies"] and "review by 2027-06-30" in rows["S4a"]["exemption"]["problem"]
    assert rows["S4a"]["standing"] == "non-compliant"  # counted again, and uncertified
    # by then no one has sent fresh evidence since December: QRbD v0.9 7.4 counts them as suspended
    assert rows["S1"]["status"] == "suspended" and "no fresh evidence since 2026-12-01" in rows["S1"]["reason"]
    assert "ask for fresh evidence" in rows["S1"]["action"]
    assert rows["S4a"]["action"].startswith("No-cryptography exemption does not apply")


def test_exemption_void_when_shared_evidence_shows_crypto(demo, tmp_path):
    out, _, _ = demo
    prog = supply.load_programme(out / "programme.json")
    bundle = certify.Bundle(out / "work" / "linkbox-rev", None)  # any bundle that holds cryptography
    rows = {r["id"]: r for r in supply.build_view(prog, out / "register", date(2026, 12, 20),
                                                  {"S4a": bundle})["suppliers"]}
    assert not rows["S4a"]["exemption"]["applies"]
    assert "shows" in rows["S4a"]["exemption"]["problem"] and rows["S4a"]["standing"] == "non-compliant"
