"""D2: analiza pe un track sintetic + rules_plan/expand + /api/analyze-track."""
import numpy as np
import pytest
import soundfile as sf

from app import audio_analysis, contracts
from app.show_plan import expand, rules_plan

SR = 22050
BPM = 124.0
FIRST = 0.5          # primul beat (accentuat = downbeat)
# (start, end, nivel) — intro low, build mid, drop high, outro low; ~16 s fiecare
PARTS = [(0, 16, 0.08), (16, 32, 0.5), (32, 48, 1.0), (48, 64, 0.08)]


def synth_track(path):
    n = 64 * SR
    y = np.zeros(n, dtype=np.float32)
    rng = np.random.default_rng(0)
    level = np.zeros(n, dtype=np.float32)
    for a, b, lvl in PARTS:
        level[a * SR:b * SR] = lvl
    # pad de zgomot care urmează nivelul secțiunii → RMS diferit pe secțiuni
    y += 0.15 * level * rng.standard_normal(n).astype(np.float32)
    kick_t = np.arange(int(0.12 * SR)) / SR
    kick = np.sin(2 * np.pi * 60 * kick_t) * np.exp(-kick_t * 30)
    period = 60.0 / BPM
    for i, t in enumerate(np.arange(FIRST, 64 - 0.2, period)):
        s = int(t * SR)
        amp = (1.0 if i % 4 == 0 else 0.45) * (0.4 + 0.6 * level[s])
        y[s:s + len(kick)] += (amp * kick[: n - s]).astype(np.float32)
    sf.write(path, y / np.abs(y).max() * 0.9, SR)
    return path


@pytest.fixture(scope="module")
def track(tmp_path_factory):
    return synth_track(tmp_path_factory.mktemp("audio") / "test-124.wav")


@pytest.fixture(scope="module")
def analysis(track):
    return audio_analysis.analyze(str(track), "test-124")


def test_bpm(analysis):
    assert abs(analysis["bpm"] - BPM) < 2


def test_bpm_hint_halves(track):
    a = audio_analysis.analyze(str(track), "test-124", bpm_hint=62)
    assert abs(a["bpm"] - BPM / 2) < 1.5


def test_coherence(analysis):
    secs = analysis["sections"]
    assert secs[0]["start"] == 0 and secs[-1]["end"] == analysis["durationSec"]
    assert all(a["end"] == b["start"] for a, b in zip(secs, secs[1:]))
    assert set(analysis["downbeats"]) <= set(analysis["beats"])
    assert len(analysis["energy"]["values"]) == round(analysis["durationSec"] * 10)


def test_downbeat_phase(analysis):
    expected = np.arange(FIRST, 64, 4 * 60 / BPM)
    for d in analysis["downbeats"][1:-1]:
        assert np.min(np.abs(expected - d)) < 0.1, d


def test_sections_order(analysis):
    types = [s["type"] for s in analysis["sections"]]
    assert types == ["intro", "build", "drop", "outro"], types
    drop = next(s for s in analysis["sections"] if s["type"] == "drop")
    assert abs(drop["start"] - 32) < 2.5 and abs(drop["end"] - 48) < 2.5


def test_rules_show_valid(analysis):
    plan = rules_plan(analysis)
    assert contracts.errors("show-plan", plan) == []
    show = expand(analysis, plan, {"kind": "rules"})
    assert contracts.errors("show-cues", show) == []


def test_expand_clamps_and_fills(analysis):
    plan = rules_plan(analysis)
    plan["sections"][0]["cues"][0] = {"group": "all", "effect": "strobe", "sync": "free", "intensity": 3,
                                      "colorRef": "accent", "params": {"rateHz": 99, "junk": 1}}
    del plan["sections"][1]                                   # lipsă → reguli
    plan["sections"].append({"sectionId": "sec-99", "palette": plan["sections"][0]["palette"],
                             "cues": plan["sections"][0]["cues"]})   # inventată → ignorată
    show = expand(analysis, plan, {"kind": "llm"})
    assert contracts.errors("show-cues", show) == []
    c = show["cues"][0]
    assert c["intensity"] == 1.0 and c["params"] == {"rateHz": 15.0}  # plafonul = maximul din contract (strobe real)
    assert c["group"] == "floor"  # strobe pe "all" → mutat pe corpurile strobe
    assert {c["sectionId"] for c in show["cues"]} == {s["id"] for s in analysis["sections"]}


def test_endpoint(track, tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from app import main
    monkeypatch.setattr(main, "CACHE", tmp_path / "cache")
    monkeypatch.setattr(main, "MEDIA", tmp_path / "media")
    (tmp_path / "media").mkdir()
    client = TestClient(main.app)
    data = track.read_bytes()
    r = client.post("/api/analyze-track", files={"file": ("Test 124!.wav", data, "audio/wav")})
    assert r.status_code == 200, r.text
    show = r.json()
    assert contracts.errors("show-cues", show) == [] and show["trackId"] == "test-124"
    assert show["generator"] == {"kind": "rules"}
    assert (tmp_path / "cache" / "test-124" / "analysis.json").exists()
    assert (tmp_path / "media" / "test-124.wav").exists()
    # a doua oară: din cache, fără să recitească fișierul
    monkeypatch.setattr(main.audio_analysis, "analyze", lambda *a: pytest.fail("a recalculat"))
    assert client.post("/api/analyze-track", files={"file": ("test-124.wav", b"x", "audio/wav")}).json() == show
    assert client.get("/api/tracks/test-124/cuesheet.csv").text.count("\n") == len(show["cues"]) + 1


def test_endpoint_rejects(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from app import main
    monkeypatch.setattr(main, "CACHE", tmp_path / "cache")
    monkeypatch.setattr(main, "MEDIA", tmp_path)
    client = TestClient(main.app)
    assert client.post("/api/analyze-track", files={"file": ("x.txt", b"x")}).status_code == 415
    r = client.post("/api/analyze-track", files={"file": ("broken.mp3", b"not audio", "audio/mpeg")})
    assert r.status_code == 422 and not (tmp_path / "broken.mp3").exists()


def _bars(levels):
    """Downbeat-uri la 2 s și energie 10 Hz cu nivelul dat pe fiecare bară."""
    downbeats = np.arange(len(levels)) * 2.0
    energy = np.repeat(np.array(levels, dtype=float), 20)
    return downbeats, energy, len(levels) * 2.0


def test_build_is_only_the_end_before_drop():
    # 8 low, 24 mid (o parte calmă lungă), 8 high, 8 low → build doar pe ultimele 8 măsuri din mid
    downbeats, energy, dur = _bars([0.1] * 8 + [0.45] * 24 + [0.9] * 8 + [0.1] * 8)
    secs = audio_analysis.heuristic_sections(downbeats, energy, dur)
    assert [s["type"] for s in secs] == ["intro", "breakdown", "build", "drop", "outro"], secs
    build = secs[2]
    assert build["end"] - build["start"] == audio_analysis.BUILD_BARS * 2.0


def test_adjacent_breakdowns_merge():
    # drop, low (6 bare), mid (14 bare), drop: low + începutul lui mid = un singur breakdown, apoi build
    downbeats, energy, dur = _bars([0.1] * 6 + [0.9] * 8 + [0.1] * 6 + [0.45] * 14 + [0.9] * 8 + [0.1] * 6)
    types = [s["type"] for s in audio_analysis.heuristic_sections(downbeats, energy, dur)]
    assert types == ["intro", "drop", "breakdown", "build", "drop", "outro"], types
