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


def test_scene_from_photo(tmp_path, monkeypatch):
    # D3: endpoint real; poză validă, fără cheie → template, fără să atingă cache-ul real.
    import io
    from PIL import Image
    from app import main
    monkeypatch.setattr(main, "CACHE", tmp_path)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    buf = io.BytesIO()
    Image.new("RGB", (32, 32)).save(buf, "PNG")
    r = client.post("/api/scene-from-photo", files={"file": ("x.png", buf.getvalue(), "image/png")})
    assert r.status_code == 200 and contracts.errors("scene-config", r.json()["sceneConfig"]) == []


def test_generate_show_ok(analyzed_cache, monkeypatch):
    # D4: endpoint real; track sintetic analizat în cache-ul tmp, fără cheie → show din reguli.
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    r = client.post("/api/generate-show", json={"trackId": "test-124", "sceneId": "halo-demo", "prompt": "techno"})
    assert r.status_code == 200 and contracts.errors("generate-show.response", r.json()) == []


def test_generate_show_422():
    r = client.post("/api/generate-show", json={"trackId": "Bad Id", "prompt": ""})
    assert r.status_code == 422 and len(r.json()["errors"]) >= 2


def test_cues_asc():
    r = client.get("/api/tracks/test-124/cues.asc")
    assert r.status_code == 200 and r.text.startswith("Ident 3:0")
    assert client.get("/api/tracks/test-124/cuesheet.csv").status_code == 404  # CSV-ul a fost scos


def test_cors():
    r = client.options("/api/generate-show", headers={"Origin": "http://localhost:5173",
                                                      "Access-Control-Request-Method": "POST"})
    assert r.headers["access-control-allow-origin"] == "http://localhost:5173"
