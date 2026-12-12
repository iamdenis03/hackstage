"""Variația pe fraze din expand: track-ul sintetic are drop-ul de ~12 măsuri → 2 fraze, build de 4 măsuri înainte."""
import pytest

from app import contracts, show_plan
from app.show_plan import DEFAULT_PALETTE, expand, rules_plan


@pytest.fixture
def show(synthetic_analysis):
    return expand(synthetic_analysis, rules_plan(synthetic_analysis), {"kind": "rules"})


def section(analysis, kind):
    return next(s for s in analysis["sections"] if s["type"] == kind)


def test_valid_and_more_cues(synthetic_analysis, show):
    flat = expand(synthetic_analysis, rules_plan(synthetic_analysis), {"kind": "rules"}, phrase_variation=False)
    assert contracts.errors("show-cues", show) == [] and contracts.errors("show-cues", flat) == []
    assert len(show["cues"]) > len(flat["cues"])
    assert [c["id"] for c in show["cues"]] == [f"cue-{i}" for i in range(len(show["cues"]))]


def test_drop_phrases_alternate(synthetic_analysis, monkeypatch):
    monkeypatch.setattr(show_plan, "PHRASE_BARS", 4)  # drop-ul sintetic are ~9 măsuri: 4 + 5 (coada de 1 se lipește)
    show = expand(synthetic_analysis, rules_plan(synthetic_analysis), {"kind": "rules"})
    drop = section(synthetic_analysis, "drop")
    cues = [c for c in show["cues"] if c["sectionId"] == drop["id"]]
    pulses = sorted((c for c in cues if c["effect"] == "pulse" and c["group"] == "front"), key=lambda c: c["start"])
    sweeps = sorted((c for c in cues if c["effect"] == "sweep"), key=lambda c: c["start"])
    strobes = [c for c in cues if c["effect"] == "strobe"]
    assert len(pulses) == 2 and pulses[0]["end"] == pulses[1]["start"]          # 2 fraze, fără gol
    assert pulses[1]["start"] in synthetic_analysis["downbeats"]                 # granița pe downbeat
    assert pulses[0]["start"] == drop["start"] and pulses[1]["end"] == drop["end"]
    assert pulses[0]["color"] == DEFAULT_PALETTE["primary"] and pulses[1]["color"] == DEFAULT_PALETTE["accent"]
    assert [s["group"] for s in sweeps] == ["back", "front"]
    assert [s["params"]["speed"] for s in sweeps] == [2.0, 1.0]
    assert len(strobes) == 1 and strobes[0]["start"] == pulses[1]["start"]      # strobe doar pe fraza a doua


def test_riser_and_blackout_before_drop(synthetic_analysis, show):
    build, drop = section(synthetic_analysis, "build"), section(synthetic_analysis, "drop")
    cues = [c for c in show["cues"] if c["sectionId"] == build["id"]]
    black = [c for c in cues if c["effect"] == "blackout"]
    riser = [c for c in cues if c["group"] == "all" and c["effect"] == "pulse"]
    assert len(black) == 1 and black[0]["end"] == drop["start"] and black[0]["start"] in synthetic_analysis["beats"]
    assert drop["start"] - black[0]["start"] < 0.6                               # un beat la 124 BPM ≈ 0,48 s
    assert len(riser) == 1 and riser[0]["end"] == drop["start"] and riser[0]["start"] in synthetic_analysis["downbeats"]


def test_no_variation_without_drop_after(synthetic_analysis, show):
    outro = section(synthetic_analysis, "outro")
    assert not [c for c in show["cues"] if c["sectionId"] == outro["id"] and c["effect"] == "blackout"]


def test_too_many_cues_falls_back_flat(synthetic_analysis, monkeypatch):
    monkeypatch.setattr(show_plan, "MAX_CUES", 5)
    s = expand(synthetic_analysis, rules_plan(synthetic_analysis), {"kind": "rules"})
    flat = expand(synthetic_analysis, rules_plan(synthetic_analysis), {"kind": "rules"}, phrase_variation=False)
    assert s["cues"] == flat["cues"]
