"""Exportul USITT ASCII: reguli de format (Strand Fact Sheet 8) și nivelurile/timpii pe un show mic."""
import json
import re

import pytest
from fastapi.testclient import TestClient

from app.main import MOCKS, app
from app.show_plan import usitt_ascii


def _cue(i, start, end, group, effect, intensity):
    return {"id": f"cue-{i}", "sectionId": "s1", "start": start, "end": end, "group": group, "effect": effect,
            "sync": "beat", "intensity": intensity, "color": "#ff0000", "params": {}}


SHOW = {"trackId": "t", "bpm": 120, "durationSec": 10.0,
        "sections": [{"id": "s1", "type": "drop", "start": 0, "end": 10}],
        "cues": [_cue(0, 1.0, 4.0, "front", "pulse", 0.5),
                 _cue(1, 2.0, 6.0, "back", "sweep", 1.0),
                 _cue(2, 3.0, 4.0, "all", "blackout", 1.0)]}


def _cues(text):
    """[(număr, linii)] pentru fiecare Cue."""
    blocks = re.split(r"\r\n(?=Cue \d+\r\n)", text.split("\r\nEndData")[0])
    return [b.split("\r\n") for b in blocks[1:]]


def test_format():
    text = usitt_ascii(SHOW)
    lines = text.split("\r\n")
    assert lines[0] == "Ident 3:0" and lines[-2] == "EndData" and text.endswith("\r\n")
    assert all(len(line) <= 80 for line in lines)
    text.encode("ascii")  # Eos: doar ASCII


def test_levels_and_followon():
    cues = _cues(usitt_ascii(SHOW))
    chans = [next((l for l in c if l.startswith("Chan")), None) for c in cues]
    # 0: întuneric, 1: front 50, 2: + back 100, 3: blackout, 4: back 100, 6: final
    assert chans == [None, "Chan 1 50", "Chan 1 50 2 100", None, "Chan 2 100", None]
    follow = [float(l.split()[1]) for c in cues for l in c if l.startswith("Followon")]
    assert follow == [1.0, 1.0, 1.0, 1.0, 2.0]  # ultimul cue (6 s, întuneric) ține până la final, fără Followon


@pytest.mark.skipif(not (MOCKS / "show-cues.example.json").exists(), reason="lipsesc mock-urile")
def test_mock_and_endpoint():
    show = json.loads((MOCKS / "show-cues.example.json").read_text(encoding="utf-8"))
    cues = _cues(usitt_ascii(show))
    assert 1 < len(cues) <= 9999
    r = TestClient(app).get("/api/tracks/test-124/cues.asc")
    assert r.status_code == 200 and r.text.startswith("Ident 3:0")
