"""FastAPI. D2: /api/analyze-track real. D3: /api/scene-from-photo real. D4: /api/generate-show real + cache."""
from __future__ import annotations

import hashlib
import json
import logging
import os
import re
import shutil
import time
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from starlette.concurrency import run_in_threadpool

from app import audio_analysis, contracts, geometry, llm
from app.show_plan import DEFAULT_PALETTE, expand, rules_plan, usitt_ascii

ROOT = Path(__file__).resolve().parents[2]
# HS_MOCKS_DIR doar pentru teste înainte ca mock-urile să ajungă în shared/mocks.
MOCKS = Path(os.environ.get("HS_MOCKS_DIR", ROOT / "shared" / "mocks"))
MEDIA = ROOT / "backend" / "media"
# HS_CACHE_DIR doar pentru teste (să nu atingă cache-ul de demo).
CACHE = Path(os.environ.get("HS_CACHE_DIR", ROOT / "backend" / "cache"))
AUDIO_EXT = (".mp3", ".wav", ".ogg", ".flac")
log = logging.getLogger("uvicorn.error")


def mock(name: str) -> dict:
    path = MOCKS / f"{name}.example.json"
    if not path.exists():
        raise HTTPException(503, f"lipsește mock-ul {path}")
    return json.loads(path.read_text(encoding="utf-8"))


app = FastAPI(title="Hackstage API")
# Local: Vite pe 5173. Deploy: orice *.vercel.app (front-end-ul de pe Vercel) + domenii extra din HS_CORS_ORIGINS
# (separate prin virgulă), ex. un domeniu propriu.
_origins = ["http://localhost:5173"] + [o.strip() for o in os.environ.get("HS_CORS_ORIGINS", "").split(",") if o.strip()]
app.add_middleware(CORSMiddleware, allow_origins=_origins, allow_origin_regex=r"https://[a-z0-9-]+\.vercel\.app",
                   allow_methods=["*"], allow_headers=["*"])
MEDIA.mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=MEDIA), name="media")


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "mode": "mock"}


def track_slug(filename: str | None) -> str:
    stem = Path(filename or "").stem.lower()
    return re.sub(r"[^a-z0-9]+", "-", stem).strip("-")[:64].strip("-") or "track"


def rules_show(analysis: dict) -> dict:
    return expand(analysis, rules_plan(analysis), {"kind": "rules"})


@app.post("/api/analyze-track")
def analyze_track(file: UploadFile = File(...), bpm_hint: float | None = Form(None)) -> dict:
    # def (nu async): analiza e CPU-bound, FastAPI o rulează în threadpool.
    ext = Path(file.filename or "").suffix.lower()
    if ext not in AUDIO_EXT:
        raise HTTPException(415, f"format nesuportat {ext!r}; folosește {', '.join(AUDIO_EXT)}")
    track_id = track_slug(file.filename)
    cached = CACHE / track_id / "analysis.json"
    audio_path = MEDIA / f"{track_id}{ext}"
    if cached.exists():
        # Analiza e în cache (și în git), dar media/ nu: pe un server nou (Render) fișierul lipsește → 404 la /media.
        if not audio_path.exists():
            with audio_path.open("wb") as out:
                shutil.copyfileobj(file.file, out)
        return rules_show(json.loads(cached.read_text(encoding="utf-8")))

    with audio_path.open("wb") as out:
        shutil.copyfileobj(file.file, out)
    try:  # durata din header, fără decodare; dacă nu o poate citi, decide analyze() mai jos
        duration = float(audio_analysis.librosa.get_duration(path=str(audio_path)))
    except Exception:
        duration = 0.0
    if duration > llm.MAX_TRACK_SEC:
        audio_path.unlink(missing_ok=True)
        raise HTTPException(413, f"melodia are {duration / 60:.0f} min; maxim {llm.MAX_TRACK_SEC / 60:.0f} min "
                                 "(HS_MAX_TRACK_SEC)")
    t0 = time.perf_counter()
    try:
        analysis = audio_analysis.analyze(str(audio_path), track_id, bpm_hint)
    except Exception as e:  # librosa/soundfile nu citește fișierul
        audio_path.unlink(missing_ok=True)
        raise HTTPException(422, f"nu pot citi audio-ul ({type(e).__name__}); convertește-l în wav") from e
    log.info("analyze %s: %.1fs, bpm=%s\n%s", track_id, time.perf_counter() - t0, analysis["bpm"],
             audio_analysis.sections_table(analysis))
    cached.parent.mkdir(parents=True, exist_ok=True)
    cached.write_text(json.dumps(analysis), encoding="utf-8")
    return rules_show(analysis)


SCENE_MODES = ("preset", "geometry")


def geometry_paths(scene_id: str) -> tuple[Path, Path]:
    """(scene-geometry.{id}.json, folderul cu suprapunerile overlay-{n}.png)."""
    return CACHE / "scenes" / f"scene-geometry.{scene_id}.json", CACHE / "scenes" / scene_id


def overlay_urls(scene_id: str, n: int) -> list[str]:
    return [f"/api/scenes/{scene_id}/overlay/{i}.png" for i in range(n)]


def cached_geometry(scene_id: str, t0: float) -> dict | None:
    path, _ = geometry_paths(scene_id)
    if not path.exists():
        return None
    resp = json.loads(path.read_text(encoding="utf-8"))
    resp["meta"] = {**resp["meta"], "generator": "cache", "attempts": 0,
                    "latencyMs": int((time.perf_counter() - t0) * 1000)}
    return resp


def _scene_geometry(scene_id: str, data: bytes, content_type: str | None, t0: float) -> dict:
    hit = cached_geometry(scene_id, t0)
    if hit:
        return hit
    try:
        scene, geo, meta, overlays = geometry.scene_geometry(scene_id, data, content_type)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    errs = contracts.errors("scene-config", scene) + (contracts.errors("stage-geometry", geo) if geo else [])
    if errs:  # nu ar trebui: geometry valida deja
        raise HTTPException(500, f"scena de geometrie invalidă: {errs}")
    log.info("scene %s (geometry): %s", scene_id, meta)
    if geo is None:  # fallback pe preset: nu se salvează
        return {"sceneConfig": scene, "meta": meta}
    path, folder = geometry_paths(scene_id)
    folder.mkdir(parents=True, exist_ok=True)
    for i, png in enumerate(overlays):
        (folder / f"overlay-{i}.png").write_bytes(png)
    resp = {"sceneConfig": scene, "geometry": geo, "meta": {**meta, "overlays": overlay_urls(scene_id, len(overlays))}}
    path.write_text(json.dumps(resp, indent=1), encoding="utf-8")
    return resp


@app.post("/api/scene-from-photo")
def scene_from_photo(file: UploadFile = File(...), mode: str = Form("preset")) -> dict:
    # def (nu async): apelul LLM e blocant, FastAPI îl rulează în threadpool.
    t0 = time.perf_counter()
    if mode not in SCENE_MODES:
        raise HTTPException(422, f"mode invalid {mode!r}: preset sau geometry")
    scene_id = track_slug(file.filename)
    if mode == "geometry":
        return _scene_geometry(scene_id, file.file.read(), file.content_type, t0)
    cached = CACHE / "scenes" / f"scene-config.{scene_id}.json"
    if cached.exists():
        return {"sceneConfig": json.loads(cached.read_text(encoding="utf-8")),
                "meta": {"generator": "cache", "attempts": 0, "latencyMs": int((time.perf_counter() - t0) * 1000)}}
    try:
        scene, meta = llm.scene_from_photo(scene_id, file.file.read(), file.content_type)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    errs = contracts.errors("scene-config", scene)
    if errs:  # nu ar trebui să se întâmple: template-urile sunt testate
        raise HTTPException(500, f"sceneConfig invalid: {errs}")
    log.info("scene %s: %s, %s", scene_id, scene["stageType"], meta)
    if meta["generator"] == "llm":  # fallback-ul nu se salvează: altfel ar umbri clasificarea reală
        cached.parent.mkdir(parents=True, exist_ok=True)
        cached.write_text(json.dumps(scene, indent=1), encoding="utf-8")
    return {"sceneConfig": scene, "meta": meta}


@app.post("/api/generate-show")
async def generate_show(request: Request):
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse(status_code=422, content={"errors": ["<root>: body is not valid JSON"]})
    errs = contracts.errors("generate-show.request", body)
    if errs:
        return JSONResponse(status_code=422, content={"errors": errs})
    # Apelul LLM e blocant: îl rulăm în threadpool ca să nu blocăm event loop-ul.
    return await run_in_threadpool(_generate_show, body)


def show_cache_path(track_id: str, prompt: str) -> Path:
    key = hashlib.sha1((track_id + prompt.strip().lower()).encode("utf-8")).hexdigest()
    return CACHE / track_id / f"generate-show.response.{key}.json"


def scene_palette(scene_id: str) -> dict:
    path = CACHE / "scenes" / f"scene-config.{scene_id}.json"
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))["palette"]
    geo, _ = geometry_paths(scene_id)
    if geo.exists():  # scenă încărcată doar în modul geometrie
        return json.loads(geo.read_text(encoding="utf-8"))["sceneConfig"]["palette"]
    return DEFAULT_PALETTE  # scenă necunoscută: fără eroare


def _generate_show(body: dict) -> dict:
    t0 = time.perf_counter()
    track_id, prompt = body["trackId"], body["prompt"]
    analysis_path = CACHE / track_id / "analysis.json"
    if not analysis_path.exists():
        raise HTTPException(404, f"track necunoscut {track_id!r}: rulează întâi /api/analyze-track")
    cached = show_cache_path(track_id, prompt)
    if body.get("useCache", True) and cached.exists():
        # showCues.generator.kind rămâne "llm" (cine a scris show-ul); meta.generator = "cache" (cum a fost servit).
        # Latența originală a generării e în /api/generate-show/cached (meta nu are câmp pentru ea).
        resp = json.loads(cached.read_text(encoding="utf-8"))
        resp["meta"] = {**resp["meta"], "generator": "cache", "attempts": 0,
                        "latencyMs": int((time.perf_counter() - t0) * 1000)}
        return resp
    analysis = json.loads(analysis_path.read_text(encoding="utf-8"))
    plan, show, meta = llm.generate_show(analysis, prompt, scene_palette(body["sceneId"]))
    resp = {"showCues": show, "plan": plan, "meta": meta}
    log.info("generate-show %s %r: %s", track_id, prompt, meta)
    if meta["generator"] == "llm":  # fallback-ul nu se salvează (ca la D3)
        cached.parent.mkdir(parents=True, exist_ok=True)
        cached.write_text(json.dumps(resp, ensure_ascii=False), encoding="utf-8")
    return resp


@app.get("/api/generate-show/cached")
def generate_show_cached(trackId: str) -> dict:
    """Prompturile din cache pentru trackId (butoanele de demo). Promptul original e în
    showCues.generator.prompt din fiecare fișier de cache."""
    if not re.fullmatch(r"[a-z0-9-]{1,64}", trackId):
        raise HTTPException(422, "trackId invalid")
    files = sorted((CACHE / trackId).glob("generate-show.response.*.json"), key=lambda p: p.stat().st_mtime)
    items = []
    for f in files:
        try:
            doc = json.loads(f.read_text(encoding="utf-8"))
            items.append({"prompt": doc["showCues"]["generator"]["prompt"], "latencyMs": doc["meta"]["latencyMs"],
                          "model": doc["meta"].get("model")})
        except (ValueError, KeyError):
            log.warning("cache generate-show ilizibil: %s", f)
    # items: latența și modelul generării AI originale, ca panoul să spună „generat de AI în X s, redat din cache”.
    return {"trackId": trackId, "prompts": [i["prompt"] for i in items], "items": items}


@app.get("/api/tracks/{track_id}/show")
def track_show(track_id: str) -> dict:
    """Melodie deja analizată (în cache), fără upload: show-ul din reguli + URL-ul audio din /media.
    Pentru încărcarea demo-ului din URL (?track=<id>)."""
    if not re.fullmatch(r"[a-z0-9-]{1,64}", track_id):
        raise HTTPException(422, "trackId invalid")
    cached = CACHE / track_id / "analysis.json"
    audio = next((MEDIA / f"{track_id}{ext}" for ext in AUDIO_EXT if (MEDIA / f"{track_id}{ext}").exists()), None)
    if not cached.exists() or audio is None:
        raise HTTPException(404, f"track {track_id!r} lipsește din cache sau din media: urcă-l o dată din panou")
    return {"showCues": rules_show(json.loads(cached.read_text(encoding="utf-8"))), "audioPath": f"/media/{audio.name}"}


@app.get("/api/scenes/{scene_id}")
def scene_get(scene_id: str, mode: str = "preset") -> dict:
    """Scenă clasificată deja (în cache), fără upload. Pentru ?scene=<id> (și ?mode=geometry)."""
    if not re.fullmatch(r"[a-z0-9-]{1,64}", scene_id) or mode not in SCENE_MODES:
        raise HTTPException(422, "sceneId sau mode invalid")
    if mode == "geometry":
        hit = cached_geometry(scene_id, time.perf_counter())
        if hit is None:
            raise HTTPException(404, f"scena {scene_id!r} nu are geometrie în cache: urc-o o dată cu mode=geometry")
        return hit
    cached = CACHE / "scenes" / f"scene-config.{scene_id}.json"
    if not cached.exists():
        raise HTTPException(404, f"scena {scene_id!r} nu e în cache: urc-o o dată din panou")
    return {"sceneConfig": json.loads(cached.read_text(encoding="utf-8")), "meta": {"generator": "cache", "attempts": 0,
                                                                                   "latencyMs": 0}}


@app.get("/api/scenes/{scene_id}/overlay/{n}.png")
def scene_overlay(scene_id: str, n: int) -> Response:
    """Suprapunerea n (0 = detectarea, apoi câte una pe corectură) din cache-ul modului geometrie."""
    if not re.fullmatch(r"[a-z0-9-]{1,64}", scene_id) or not 0 <= n <= 9:
        raise HTTPException(404, "suprapunere inexistentă")
    path = geometry_paths(scene_id)[1] / f"overlay-{n}.png"
    if not path.exists():
        raise HTTPException(404, "suprapunere inexistentă")
    return Response(path.read_bytes(), media_type="image/png")


@app.get("/api/tracks/{track_id}/cues.asc")
def cues_usitt(track_id: str) -> Response:
    """Show-ul din reguli (D2; mock dacă track-ul nu e analizat), în USITT ASCII 3.0 (import pe console, ex. ETC Eos: File > Import)."""
    if not re.fullmatch(r"[a-z0-9-]{1,64}", track_id):
        raise HTTPException(404, "trackId invalid")
    cached = CACHE / track_id / "analysis.json"
    show = rules_show(json.loads(cached.read_text(encoding="utf-8"))) if cached.exists() else mock("show-cues")
    return Response(usitt_ascii(show), media_type="text/plain; charset=us-ascii",
                    headers={"Content-Disposition": f'attachment; filename="{track_id}-cues.asc"'})
