"""D1: fiecare endpoint răspunde, iar JSON-ul trece schema din shared/contracts."""
import pytest
from fastapi.testclient import TestClient

from app import contracts
from app.main import MOCKS, app

pytestmark = pytest.mark.skipif(not (MOCKS / "show-cues.example.json").exists(),
                                reason=f"lipsesc mock-urile din {MOCKS}")
client = TestClient(app)


@pytest.mark.parametrize("name", ["show-cues", "show-plan", "scene-config",
                                  "generate-show.request", "generate-show.response"])
def test_mocks_are_valid(name):
    import json
    doc = json.loads((MOCKS / f"{name}.example.json").read_text(encoding="utf-8"))
    assert contracts.errors(name, doc) == []


def test_health():
    assert client.get("/api/health").json()["status"] == "ok"


def test_analyze_track():
    r = client.post("/api/analyze-track", files={"file": ("x.mp3", b"fake", "audio/mpeg")})
    assert r.status_code == 200 and contracts.errors("show-cues", r.json()) == []


def test_scene_from_photo():
    r = client.post("/api/scene-from-photo", files={"file": ("x.jpg", b"fake", "image/jpeg")})
    assert r.status_code == 200 and contracts.errors("scene-config", r.json()["sceneConfig"]) == []


def test_generate_show_ok():
    r = client.post("/api/generate-show", json={"trackId": "test-124", "sceneId": "halo-demo", "prompt": "techno"})
    assert r.status_code == 200 and contracts.errors("generate-show.response", r.json()) == []


def test_generate_show_422():
    r = client.post("/api/generate-show", json={"trackId": "Bad Id", "prompt": ""})
    assert r.status_code == 422 and len(r.json()["errors"]) >= 2


def test_cuesheet():
    r = client.get("/api/tracks/test-124/cuesheet.csv")
    assert r.status_code == 200 and r.text.startswith("timecode_in,")


def test_cors():
    r = client.options("/api/generate-show", headers={"Origin": "http://localhost:5173",
                                                      "Access-Control-Request-Method": "POST"})
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"
