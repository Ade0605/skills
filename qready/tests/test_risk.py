"""Fixed test vectors from the engineering spec (section 6). Changing any of these needs a new MODEL_VERSION."""

from datetime import date

import pytest

from qready.models import AssetProfile, Finding, band_for
from qready.risk import score, score_values, urgency, years_to

AS_OF = date(2027, 1, 1)  # so z = 3, 6 and 10 years


@pytest.mark.parametrize("i, v, x, y, expected", [
    (5, 1.0, 25, 3, {"early": 10.0, "central": 10.0, "late": 10.0}),   # RSA-2048 key exchange, external, design data
    (3, 0.7, 2, 1, {"early": 2.1, "central": 0.84, "late": 0.0}),       # ECDSA signing, internal, short-lived data
    (4, 0.4, 10, 2, {"early": 3.2, "central": 3.2, "late": 2.24}),      # AES-128 at rest, external backups
    (5, 0.05, 25, 3, {"early": 0.5, "central": 0.5, "late": 0.5}),      # ML-KEM-768, external, design data
])
def test_spec_vectors(i, v, x, y, expected):
    assert score_values(i, v, x, y, AS_OF) == expected


def test_years_to_never_negative():
    assert years_to(2030, date(2031, 6, 1)) == 0.0
    assert years_to(2033, AS_OF) == pytest.approx(6.0)


@pytest.mark.parametrize("x", range(0, 76, 5))
def test_urgency_bounded_and_monotonic(x):
    u = [urgency(x, y, 6.0) for y in (0.5, 1, 2, 5, 10, 15)]
    assert all(0.0 <= v <= 2.0 for v in u)
    assert u == sorted(u)
    assert urgency(x, 1, 6.0) <= urgency(x + 1, 1, 6.0)


def test_score_uses_asset_profile():
    f = Finding(rule_id="r", module="code", algorithm="RSA", primitive="pke", quantum_status="broken",
                params="2048", path="a.py", line=1, confidence="high", fix_hint="", file_sha384="0")
    asset = AssetProfile(name="radio", impact=5, secrecy_years=25, exposure="external", component_kind="pki")
    assert score(f, asset, AS_OF) == {"early": 10.0, "central": 10.0, "late": 10.0}
    offline = AssetProfile(name="radio", impact=5, secrecy_years=25, exposure="offline", component_kind="pki")
    assert score(f, offline, AS_OF)["central"] == 4.0


def test_low_confidence_counts_for_less():
    def finding(confidence):
        return Finding(rule_id="r", module="code", algorithm="EdDSA", primitive="sign", quantum_status="broken",
                       params=None, path="a.py", line=1, confidence=confidence, fix_hint="", file_sha384="0")
    asset = AssetProfile(name="lib", impact=4, secrecy_years=15, exposure="external", component_kind="library")
    high, medium, low = (score(finding(c), asset, AS_OF)["central"] for c in ("high", "medium", "low"))
    assert high == medium == 8.0
    assert low == 3.2 and band_for(low) == "High"


@pytest.mark.parametrize("p, band", [(10, "Critical"), (4.0, "Critical"), (3.99, "High"), (2.0, "High"),
                                     (1.99, "Medium"), (1.0, "Medium"), (0.99, "Low"), (0, "Low")])
def test_bands(p, band):
    assert band_for(p) == band


def test_asset_profile_validation():
    with pytest.raises(ValueError):
        AssetProfile(name="x", impact=6)
    with pytest.raises(ValueError):
        AssetProfile(name="x", exposure="public")
