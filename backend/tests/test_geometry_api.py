"""API-ul modului geometrie: mode la upload, cache separat, suprapuneri servite, paleta pentru show."""
import json

import pytest
from fastapi.testclient import TestClient

from app import contracts, main
from geometry_data import DET, png
from test_scene import fake  # noqa: F401  (fixture)


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setattr(main, "CACHE", tmp_path / "cache")
    return TestClient(main.app)


def up(api, name="s.png", mode=None):
    data = {"mode": mode} if mode else None
    return api.post("/api/scene-from-photo", files={"file": (name, png(), "image/png")}, data=data)


def test_preset_unchanged(api, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    a, b = up(api).json(), up(api, mode="preset").json()
    assert "geometry" not in a and a["sceneConfig"] == b["sceneConfig"]


def test_bad_mode(api):
    assert up(api, mode="x").status_code == 422


def test_geometry_roundtrip_and_cache(api, fake):
    fake(json.dumps(DET), json.dumps({**DET, "status": "ok"}))
    r = up(api, "Halo.png", "geometry").json()
    assert contracts.errors("stage-geometry", r["geometry"]) == [] and len(r["meta"]["overlays"]) == 2
    assert api.get(r["meta"]["overlays"][1]).headers["content-type"] == "image/png"
    again = api.get("/api/scenes/halo?mode=geometry").json()
    assert again["geometry"] == r["geometry"] and again["meta"]["generator"] == "cache"
    assert again["meta"]["overlays"] == r["meta"]["overlays"]
    assert up(api, "Halo.png", "geometry").json()["meta"]["generator"] == "cache"  # fără alt apel


def test_geometry_fallback_not_cached(api, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    r = up(api, mode="geometry").json()
    assert "geometry" not in r and r["meta"]["fallbackReason"] == "no_api_key"
    assert api.get("/api/scenes/s?mode=geometry").status_code == 404


def test_palette_from_geometry_scene(api, fake):  # Review Focus 5
    fake(json.dumps(DET), json.dumps({**DET, "status": "ok"}))
    up(api, "geo.png", "geometry")
    assert main.scene_palette("geo") == DET["palette"]


def test_overlay_404(api):
    assert api.get("/api/scenes/nimic/overlay/0.png").status_code == 404
    assert api.get("/api/scenes/nimic/overlay/99.png").status_code in (404, 422)
