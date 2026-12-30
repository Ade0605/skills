"""Canonical records shared by scanners, the risk engine and the exporters."""

from __future__ import annotations

from dataclasses import asdict, dataclass, field, fields

EXPOSURES = ("external", "internal", "offline")

# Default years to migrate one use, by kind of component (spec section 6).
DEFAULT_MIGRATION_YEARS = {
    "application": 1.0,
    "library": 2.0,
    "pki": 3.0,
    "firmware": 5.0,
    "hardware": 10.0,
}


@dataclass(frozen=True)
class AssetProfile:
    """What the client tells us about the asset being scanned."""

    name: str
    impact: float = 3.0  # I, 1 to 5
    secrecy_years: int = 10  # x, years the protected data must stay secret
    exposure: str = "internal"  # external | internal | offline
    component_kind: str = "application"  # drives default migration years (y)

    def __post_init__(self) -> None:
        if not 1 <= self.impact <= 5:
            raise ValueError("impact must be between 1 and 5")
        if not 0 <= self.secrecy_years <= 75:
            raise ValueError("secrecy_years must be between 0 and 75")
        if self.exposure not in EXPOSURES:
            raise ValueError(f"exposure must be one of {EXPOSURES}")
        if self.component_kind not in DEFAULT_MIGRATION_YEARS:
            raise ValueError(f"component_kind must be one of {tuple(DEFAULT_MIGRATION_YEARS)}")

    @property
    def migration_years(self) -> float:
        return DEFAULT_MIGRATION_YEARS[self.component_kind]


@dataclass
class Finding:
    """One sighting of one crypto use, linked to the evidence that proves it."""

    rule_id: str
    module: str  # code | pki | config | deps | binary | endpoint
    algorithm: str
    primitive: str
    quantum_status: str
    params: str | None
    path: str  # relative to the scan root, forward slashes
    line: int | None
    confidence: str
    fix_hint: str
    file_sha384: str
    snippet: str | None = None
    in_tests: bool = False
    scores: dict[str, float] = field(default_factory=dict)
    id: str = ""  # stable fingerprint, see review.assign_ids
    exposure: str | None = None  # per-finding override of the asset's exposure, set by an assessor
    review: dict | None = None  # {"decision", "reviewer", "note"} once an assessor has looked at it
    not_after: str | None = None  # a certificate's notAfter or an OpenPGP key's expiry (UTC, YYYY-MM-DDTHH:MM:SSZ), from the key itself
    key_id: str | None = None  # "sha256:" + SHA-256 of the key's SubjectPublicKeyInfo DER (scanners/keyid.py)

    @property
    def dismissed(self) -> bool:
        return bool(self.review) and self.review.get("decision") == "false-positive"

    @classmethod
    def from_dict(cls, d: dict) -> "Finding":
        names = {f.name for f in fields(cls)}
        return cls(**{k: v for k, v in d.items() if k in names})

    @property
    def label(self) -> str:
        if self.params and (self.module == "deps" or self.primitive == "library"):
            return f"{self.algorithm} {self.params}"  # a library and its version
        return f"{self.algorithm}-{self.params}" if self.params else self.algorithm

    @property
    def dedup_key(self) -> str:
        return f"{self.algorithm}|{self.params or ''}|{self.path}|{self.line or 0}"

    @property
    def band(self) -> str:
        return band_for(self.scores.get("central", 0.0))

    def to_dict(self) -> dict:
        d = asdict(self)
        d["label"] = self.label
        d["band"] = self.band
        return d


def band_for(p: float) -> str:
    if p >= 4.0:
        return "Critical"
    if p >= 2.0:
        return "High"
    if p >= 1.0:
        return "Medium"
    return "Low"
