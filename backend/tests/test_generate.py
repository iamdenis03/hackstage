"""D4: prompt → ShowPlan → ShowCues + /api/generate-show. Fără rețea: clientul Anthropic e fals."""
import copy
import json

import pytest
from fastapi.testclient import TestClient

from app import contracts, llm, main
from app.show_plan import DEFAULT_PALETTE, rules_plan
from test_scene import FakeClient

PAL = {"primary": "#ff0000", "secondary": "#000000", "accent": "#ffffff"}


def good_plan(analysis):
    plan = rules_plan(analysis, PAL, title="Techno roșu")
    for s in plan["sections"]:
        for c in s["cues"]:
            c.pop("params")  # params lipsă → valorile implicite în expand
    return plan


@pytest.fixture
def fake(monkeypatch):
    def install(*texts):
        client = FakeClient(texts)
        monkeypatch.setattr(llm, "_client", lambda: client)
        monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
        return client
    return install


@pytest.fixture
def no_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr(llm, "_client", lambda: pytest.fail("a apelat API-ul fără cheie"))


@pytest.fixture
def api(analyzed_cache):
    return TestClient(main.app)


def body(prompt="techno întunecat, strobe pe drop", **kw):
    return {"trackId": "test-124", "sceneId": "halo", "prompt": prompt, **kw}


def test_no_key_rules(synthetic_analysis, no_key):
    plan, show, meta = llm.generate_show(synthetic_analysis, "techno")
    assert meta == {**meta, "generator": "rules", "attempts": 0, "fallbackReason": "no_api_key"}
    assert contracts.errors("show-plan", plan) == [] and contracts.errors("show-cues", show) == []
    assert show["generator"] == {"kind": "rules", "prompt": "techno"}


def test_valid_first_try(synthetic_analysis, fake):
    client = fake(json.dumps(good_plan(synthetic_analysis)))
    plan, show, meta = llm.generate_show(synthetic_analysis, "techno", PAL)
    assert meta["generator"] == "llm" and meta["attempts"] == 1 and "fallbackReason" not in meta
    assert contracts.errors("show-cues", show) == [] and show["generator"]["kind"] == "llm"
    sent = json.loads(client.calls[0]["messages"][0]["content"])
    assert sent["brief"] == "techno" and "beats" not in sent
    assert [s["id"] for s in sent["sections"]] == [s["id"] for s in synthetic_analysis["sections"]]
    assert all(0 <= s["meanEnergy"] <= 1 for s in sent["sections"])
    assert client.calls[0]["system"] == llm.PLAN_SYSTEM


def test_invalid_then_valid(synthetic_analysis, fake):
    bad = good_plan(synthetic_analysis)
    bad["sections"][0]["cues"][0]["effect"] = "laser"
    client = fake(json.dumps(bad), "```json\n" + json.dumps(good_plan(synthetic_analysis)) + "\n```")
    _, show, meta = llm.generate_show(synthetic_analysis, "techno", PAL)
    assert meta["generator"] == "llm" and meta["attempts"] == 2
    assert "laser" in client.calls[1]["messages"][-1]["content"]  # erorile ajung în retry


@pytest.mark.parametrize("mutate", [lambda secs: secs.reverse(), lambda secs: secs.pop(1)],
                         ids=["reordered", "missing"])
def test_wrong_sections_retry_then_fallback(synthetic_analysis, fake, mutate):
    bad = good_plan(synthetic_analysis)
    mutate(bad["sections"])
    client = fake(json.dumps(bad), json.dumps(bad))
    plan, show, meta = llm.generate_show(synthetic_analysis, "techno", PAL)
    assert len(client.calls) == 2 and "sectionIds" in client.calls[1]["messages"][-1]["content"]
    assert meta["generator"] == "rules" and meta["attempts"] == 2 and meta["fallbackReason"] == "schema_invalid"
    assert plan == rules_plan(synthetic_analysis, PAL) and contracts.errors("show-cues", show) == []


def test_wrong_sections_then_fixed(synthetic_analysis, fake):
    bad = good_plan(synthetic_analysis)
    bad["sections"].reverse()
    fake(json.dumps(bad), json.dumps(good_plan(synthetic_analysis)))
    _, _, meta = llm.generate_show(synthetic_analysis, "techno", PAL)
    assert meta["generator"] == "llm" and meta["attempts"] == 2


def test_two_invalid_fallback(synthetic_analysis, fake):
    fake("nu e json", '{"title": "x"}')
    _, show, meta = llm.generate_show(synthetic_analysis, "techno")
    assert meta["generator"] == "rules" and meta["attempts"] == 2 and meta["fallbackReason"] == "schema_invalid"
    assert contracts.errors("show-cues", show) == []


def test_endpoint_no_key(api, no_key):
    r = api.post("/api/generate-show", json=body())
    assert r.status_code == 200 and contracts.errors("generate-show.response", r.json()) == []
    assert r.json()["meta"]["fallbackReason"] == "no_api_key"
    assert not list((main.CACHE / "test-124").glob("generate-show.response.*"))  # fallback-ul nu intră în cache


def test_endpoint_cache_second_time(api, fake, synthetic_analysis):
    fake(json.dumps(good_plan(synthetic_analysis)))  # un singur răspuns: al doilea apel ar da IndexError
    first = api.post("/api/generate-show", json=body("  Techno ROȘU ")).json()
    second = api.post("/api/generate-show", json=body("techno roșu")).json()
    assert first["meta"]["generator"] == "llm" and second["meta"]["generator"] == "cache"
    assert second["meta"]["attempts"] == 0 and second["showCues"]["generator"]["kind"] == "llm"
    assert second["showCues"]["cues"] == first["showCues"]["cues"] and second["plan"] == first["plan"]
    for resp in (first, second):
        assert contracts.errors("generate-show.response", resp) == []
    files = list((main.CACHE / "test-124").glob("generate-show.response.*.json"))
    assert len(files) == 1 and contracts.errors("generate-show.response", json.loads(files[0].read_text("utf-8"))) == []
    # useCache=false → ar chema iar LLM-ul (FakeClient e gol → IndexError)
    with pytest.raises(IndexError):
        api.post("/api/generate-show", json=body("techno roșu", useCache=False))


def test_endpoint_scene_palette(api, no_key):
    scene_pal = {"primary": "#00ff88", "secondary": "#112233", "accent": "#ffee00"}
    (main.CACHE / "scenes").mkdir()
    (main.CACHE / "scenes" / "scene-config.halo.json").write_text(json.dumps({"palette": scene_pal}), "utf-8")
    plan = api.post("/api/generate-show", json=body()).json()["plan"]
    assert plan["sections"][0]["palette"] == scene_pal
    other = api.post("/api/generate-show", json={**body(), "sceneId": "necunoscuta"}).json()["plan"]
    assert other["sections"][0]["palette"] == DEFAULT_PALETTE


def test_endpoint_unknown_track(api, no_key):
    r = api.post("/api/generate-show", json={**body(), "trackId": "neanalizat"})
    assert r.status_code == 404


def test_endpoint_422(api):
    r = api.post("/api/generate-show", json={"trackId": "Bad Id", "prompt": ""})
    assert r.status_code == 422 and len(r.json()["errors"]) >= 2


def test_cached_lists_prompts(api, fake, synthetic_analysis):
    plan = json.dumps(good_plan(synthetic_analysis))
    fake(plan, plan)
    assert api.get("/api/generate-show/cached", params={"trackId": "test-124"}).json()["prompts"] == []
    api.post("/api/generate-show", json=body("Techno întunecat"))
    api.post("/api/generate-show", json=body("pop pastel"))
    r = api.get("/api/generate-show/cached", params={"trackId": "test-124"})
    assert r.status_code == 200 and sorted(r.json()["prompts"]) == ["Techno întunecat", "pop pastel"]
    assert api.get("/api/generate-show/cached", params={"trackId": "altul"}).json()["prompts"] == []
    assert api.get("/api/generate-show/cached", params={"trackId": "Bad Id"}).status_code == 422


def test_no_retry_past_total_budget(synthetic_analysis, fake, monkeypatch):
    monkeypatch.setattr(llm, "TOTAL_S", 0.0)  # bugetul total e consumat după prima încercare
    client = fake("nu e json", json.dumps(good_plan(synthetic_analysis)))
    _, show, meta = llm.generate_show(synthetic_analysis, "techno")
    assert meta["generator"] == "rules" and meta["attempts"] == 1 and meta["fallbackReason"] == "invalid_json"
    assert len(client.calls) == 1 and contracts.errors("show-cues", show) == []


def test_attempt_timeout_capped(synthetic_analysis, fake):
    client = fake(json.dumps(good_plan(synthetic_analysis)))
    llm.generate_show(synthetic_analysis, "techno")
    assert 1.0 <= client.calls[0]["timeout"] <= llm.TIMEOUT_S


def test_cached_items_keep_ai_latency(api, fake, synthetic_analysis):
    fake(json.dumps(good_plan(synthetic_analysis)))
    first = api.post("/api/generate-show", json=body("pop pastel")).json()
    items = api.get("/api/generate-show/cached", params={"trackId": "test-124"}).json()["items"]
    assert items == [{"prompt": "pop pastel", "latencyMs": first["meta"]["latencyMs"], "model": first["meta"]["model"]}]


def test_track_show_and_scene_from_cache(api, monkeypatch, tmp_path):
    media = tmp_path / "media"
    media.mkdir()
    monkeypatch.setattr(main, "MEDIA", media)
    assert api.get("/api/tracks/test-124/show").status_code == 404  # analiză da, audio nu
    (media / "test-124.wav").write_bytes(b"x")
    r = api.get("/api/tracks/test-124/show").json()
    assert r["audioPath"] == "/media/test-124.wav" and contracts.errors("show-cues", r["showCues"]) == []
    assert r["showCues"]["generator"] == {"kind": "rules"}
    assert api.get("/api/tracks/Bad Id/show").status_code == 422
    assert api.get("/api/scenes/halo").status_code == 404
    (main.CACHE / "scenes").mkdir()
    (main.CACHE / "scenes" / "scene-config.halo.json").write_text(json.dumps({"sceneId": "halo"}), "utf-8")
    assert api.get("/api/scenes/halo").json()["sceneConfig"] == {"sceneId": "halo"}
