"""Protecții de cost: limita zilnică de apeluri LLM, track prea lung pentru LLM, upload prea lung. Fără rețea."""
import json

import pytest
from fastapi.testclient import TestClient

from app import contracts, llm, main
from test_analysis import synth_track
from test_generate import PAL, fake, good_plan  # noqa: F401  (fake = fixture)


def test_daily_limit_falls_back_without_call(synthetic_analysis, fake, monkeypatch):
    monkeypatch.setattr(llm, "DAILY_CALLS", 1)
    plan_text = json.dumps(good_plan(synthetic_analysis))
    client = fake(plan_text, plan_text)
    assert llm.generate_show(synthetic_analysis, "a", PAL)[2]["generator"] == "llm"
    _, show, meta = llm.generate_show(synthetic_analysis, "b", PAL)
    assert meta["generator"] == "rules" and meta["fallbackReason"] == "llm_error"
    assert len(client.calls) == 1 and contracts.errors("show-cues", show) == []
    assert json.loads(llm.BUDGET_PATH.read_text())["calls"] == 1


def test_daily_limit_resets_next_day(synthetic_analysis, fake, monkeypatch):
    monkeypatch.setattr(llm, "DAILY_CALLS", 1)
    llm.BUDGET_PATH.write_text(json.dumps({"date": "2000-01-01", "calls": 999}))
    client = fake(json.dumps(good_plan(synthetic_analysis)))
    assert llm.generate_show(synthetic_analysis, "a", PAL)[2]["generator"] == "llm"
    assert len(client.calls) == 1


@pytest.mark.parametrize("attr,value", [("MAX_LLM_SECTIONS", 2), ("MAX_TRACK_SEC", 30.0)])
def test_long_track_skips_llm(synthetic_analysis, fake, monkeypatch, attr, value):
    monkeypatch.setattr(llm, attr, value)  # track-ul sintetic: 4 secțiuni, 64 s
    client = fake(json.dumps(good_plan(synthetic_analysis)))
    _, show, meta = llm.generate_show(synthetic_analysis, "techno", PAL)
    assert meta["generator"] == "rules" and meta["attempts"] == 0 and client.calls == []
    assert contracts.errors("show-cues", show) == []


def test_upload_too_long_413(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "CACHE", tmp_path / "cache")
    monkeypatch.setattr(llm, "MAX_TRACK_SEC", 30.0)
    path = synth_track(tmp_path / "limit-test-long.wav")  # 64 s
    with open(path, "rb") as f:
        r = TestClient(main.app).post("/api/analyze-track", files={"file": ("limit-test-long.wav", f, "audio/wav")})
    assert r.status_code == 413 and "maxim" in r.json()["detail"]
    assert not (main.MEDIA / "limit-test-long.wav").exists()
    assert not (tmp_path / "cache" / "limit-test-long").exists()
