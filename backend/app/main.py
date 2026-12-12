"""FastAPI — D1: endpoint-uri pe mock-urile din shared/mocks (fără logică reală încă)."""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles

from app import contracts
from app.show_plan import cue_sheet_csv

ROOT = Path(__file__).resolve().parents[2]
# HS_MOCKS_DIR doar pentru teste înainte ca mock-urile să ajungă în shared/mocks.
MOCKS = Path(os.environ.get("HS_MOCKS_DIR", ROOT / "shared" / "mocks"))
MEDIA = ROOT / "backend" / "media"


def mock(name: str) -> dict:
    path = MOCKS / f"{name}.example.json"
    if not path.exists():
        raise HTTPException(503, f"lipsește mock-ul {path}")
    return json.loads(path.read_text(encoding="utf-8"))


app = FastAPI(title="Hackstage API")
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173"],
                   allow_methods=["*"], allow_headers=["*"])
MEDIA.mkdir(parents=True, exist_ok=True)
app.mount("/media", StaticFiles(directory=MEDIA), name="media")


@app.get("/api/health")
def health() -> dict:
    return {"status": "ok", "mode": "mock"}


@app.post("/api/analyze-track")
async def analyze_track(file: UploadFile | None = File(None), bpm_hint: float | None = Form(None)) -> dict:
    # D2: salvare în media/, analyze, cache, rules_plan.
    return mock("show-cues")


@app.post("/api/scene-from-photo")
async def scene_from_photo(file: UploadFile | None = File(None)) -> dict:
    # D3: scene_from_photo. Forma răspunsului rămâne {sceneConfig, meta}.
    return {"sceneConfig": mock("scene-config"), "meta": {"generator": "rules", "attempts": 0, "latencyMs": 0}}


@app.post("/api/generate-show")
async def generate_show(request: Request):
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse(status_code=422, content={"errors": ["<root>: body is not valid JSON"]})
    errs = contracts.errors("generate-show.request", body)
    if errs:
        return JSONResponse(status_code=422, content={"errors": errs})
    # D4: generate_show + cache.
    return mock("generate-show.response")


@app.get("/api/tracks/{track_id}/cuesheet.csv")
def cuesheet(track_id: str) -> Response:
    if not re.fullmatch(r"[a-z0-9-]{1,64}", track_id):
        raise HTTPException(404, "trackId invalid")
    # D2/D4: show-ul real al track-ului.
    return Response(cue_sheet_csv(mock("show-cues")), media_type="text/csv",
                    headers={"Content-Disposition": f'attachment; filename="{track_id}-cuesheet.csv"'})
