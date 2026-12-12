"""D3: poză → SceneConfig. Fără rețea: clientul Anthropic e înlocuit cu un fals."""
import base64
import io
import json
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app import contracts, llm, main
from app.scene_templates import MAX_BEAMS, TEMPLATES, build_scene

GOOD = {"stageType": "club-small", "screenLayout": "led-wall", "lightDensity": "high",
        "palette": {"primary": "#ff0000", "secondary": "#000000", "accent": "#00ffff"}}


def png(w=64, h=48) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (200, 30, 30)).save(buf, "PNG")
    return buf.getvalue()


class FakeClient:
    """Întoarce pe rând textele date; reține kwargs-urile fiecărui apel."""
    def __init__(self, texts):
        self.texts, self.calls = list(texts), []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self._create))

    def _create(self, **kw):
        self.calls.append(kw)
        return SimpleNamespace(stop_reason="end_turn",
                               content=[SimpleNamespace(type="text", text=self.texts.pop(0))])


@pytest.fixture
def fake(monkeypatch):
    def install(*texts):
        client = FakeClient(texts)
        monkeypatch.setattr(llm, "_client", lambda: client)
        monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key")
        return client
    return install


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "CACHE", tmp_path / "cache")
    return TestClient(main.app)


@pytest.mark.parametrize("stage", list(TEMPLATES))
@pytest.mark.parametrize("layout", ["single-center", "center-sides", "led-wall"])
@pytest.mark.parametrize("density", ["low", "mid", "high"])
def test_templates_valid(stage, layout, density):
    cls = {**GOOD, "stageType": stage, "screenLayout": layout, "lightDensity": density}
    scene = build_scene("x", cls)
    assert contracts.errors("scene-config", scene) == []
    assert sum(f["type"] == "beam" for f in scene["fixtures"]) <= MAX_BEAMS



@pytest.mark.parametrize("stage,expected", [
    ("club-small", {"low": 6, "mid": 12, "high": 18}),
    ("stage-medium", {"low": 12, "mid": 18, "high": 24}),
    ("festival-main", {"low": 18, "mid": 24, "high": 24}),
])
def test_beam_counts(stage, expected):
    """Show complex: ~50% mai multe beam-uri, plafonat la 24; Simplu/Mediu aprind doar setul de bază (player)."""
    for density, n in expected.items():
        scene = build_scene("x", {**GOOD, "stageType": stage, "lightDensity": density})
        assert sum(f["type"] == "beam" for f in scene["fixtures"]) == n

def test_festival_fan_points_up():
    """festival-main: beam-urile bat în sus, în evantai simetric; față spre exterior, spate încrucișat spre centru."""
    scene = build_scene("x", {**GOOD, "stageType": "festival-main", "lightDensity": "high"})
    beams = {g: sorted((f for f in scene["fixtures"] if f["group"] == g), key=lambda f: f["position"][0])
             for g in ("front", "back")}
    for g, fs in beams.items():
        assert all(f["tilt"] > 30 for f in fs), g                      # spre cer
        assert fs[0]["pan"] == -fs[-1]["pan"] != 0, g                  # simetric
    assert beams["front"][-1]["pan"] > 0   # marginea din dreapta (+X) → spre +X: deschis
    assert beams["back"][-1]["pan"] < 0    # marginea din dreapta → spre centru: încrucișat


@pytest.mark.parametrize("stage", ["club-small", "stage-medium"])
def test_indoor_beams_unchanged(stage):
    scene = build_scene("x", {**GOOD, "stageType": stage})
    assert all(f["pan"] == 0 for f in scene["fixtures"] if f["type"] == "beam")


def test_no_key_fallback(api, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    monkeypatch.setattr(llm, "_client", lambda: pytest.fail("a apelat API-ul fără cheie"))
    r = api.post("/api/scene-from-photo", files={"file": ("Sala Mare.png", png(), "image/png")})
    body = r.json()
    assert r.status_code == 200 and contracts.errors("scene-config", body["sceneConfig"]) == []
    assert body["sceneConfig"]["stageType"] == "stage-medium" and body["sceneConfig"]["sceneId"] == "sala-mare"
    assert body["meta"]["fallbackReason"] == "no_api_key" and body["meta"]["generator"] == "rules"


def test_retry_then_valid(fake):
    client = fake('{"stageType": "arena"}', json.dumps(GOOD))
    scene, meta = llm.scene_from_photo("club", png(), "image/png")
    assert meta["generator"] == "llm" and meta["attempts"] == 2 and "fallbackReason" not in meta
    assert scene["stageType"] == "club-small" and scene["source"]["photoClassification"] == GOOD
    retry_msg = client.calls[1]["messages"][-1]["content"]
    assert "stageType" in retry_msg  # erorile de validare ajung în mesajul de retry


def test_two_invalid_fallback(fake):
    fake("not json at all", '{"stageType": "arena"}')
    scene, meta = llm.scene_from_photo("x", png(), "image/png")
    assert meta["generator"] == "rules" and meta["attempts"] == 2 and meta["fallbackReason"] == "schema_invalid"
    assert scene["stageType"] == "stage-medium" and contracts.errors("scene-config", scene) == []


def test_fenced_json(fake):
    fake("Here you go:\n```json\n" + json.dumps(GOOD) + "\n```")
    scene, meta = llm.scene_from_photo("x", png(), "image/png")
    assert meta["attempts"] == 1 and scene["screens"]["layout"] == "led-wall"


def test_cache_second_time(api, fake):
    fake(json.dumps(GOOD))  # un singur răspuns: al doilea apel la LLM ar da IndexError
    files = {"file": ("halo.jpg", png(), "image/png")}
    first = api.post("/api/scene-from-photo", files=files).json()
    second = api.post("/api/scene-from-photo", files=files).json()
    assert first["meta"]["generator"] == "llm" and second["meta"]["generator"] == "cache"
    assert second["sceneConfig"] == first["sceneConfig"]
    assert (main.CACHE / "scenes" / "scene-config.halo.json").exists()


def test_big_image_resized(fake):
    client = fake(json.dumps(GOOD))
    llm.scene_from_photo("x", png(4000, 3000), "image/png")
    src = client.calls[0]["messages"][0]["content"][0]["source"]
    img = Image.open(io.BytesIO(base64.b64decode(src["data"])))
    assert max(img.size) <= 1568 and img.size == (1568, 1176) and src["media_type"] == "image/jpeg"


def test_not_an_image(api):
    r = api.post("/api/scene-from-photo", files={"file": ("x.jpg", b"fake", "image/jpeg")})
    assert r.status_code == 422
