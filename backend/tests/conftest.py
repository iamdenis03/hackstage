"""Analiza track-ului sintetic (124 BPM, intro/build/drop/outro), calculată o dată pe sesiune."""
import pytest

from app import audio_analysis
from test_analysis import synth_track


@pytest.fixture(autouse=True)
def llm_budget_tmp(tmp_path, monkeypatch):
    """Contorul zilnic de apeluri LLM → tmp, ca testele să nu numere în backend/cache/llm-budget.json."""
    from app import llm
    monkeypatch.setattr(llm, "BUDGET_PATH", tmp_path / "llm-budget.json")


@pytest.fixture(scope="session")
def synthetic_analysis(tmp_path_factory):
    path = synth_track(tmp_path_factory.mktemp("synth") / "test-124.wav")
    return audio_analysis.analyze(str(path), "test-124")


@pytest.fixture
def analyzed_cache(tmp_path, monkeypatch, synthetic_analysis):
    """main.CACHE → tmp, cu backend/cache/test-124/analysis.json scris din analiza sintetică."""
    import json
    from app import main
    cache = tmp_path / "cache"
    (cache / "test-124").mkdir(parents=True)
    (cache / "test-124" / "analysis.json").write_text(json.dumps(synthetic_analysis), encoding="utf-8")
    monkeypatch.setattr(main, "CACHE", cache)
    return cache
