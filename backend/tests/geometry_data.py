"""Detecție de test pentru modul geometrie (construită din mock-ul stage-geometry) + piese „rele”."""
import copy
import io
import json
from pathlib import Path

from PIL import Image

MOCK = Path(__file__).resolve().parents[2] / "shared" / "mocks" / "stage-geometry.example.json"
GEO = json.loads(MOCK.read_text(encoding="utf-8"))

ROW_BEAM = {"from": [-6, 8.3, 0.6], "to": [6, 8.3, 0.6], "count": 8, "type": "beam", "group": "front"}
ROW_WASH = {"from": [-6, 7.3, 8.5], "to": [6, 7.3, 8.5], "count": 4, "type": "wash", "group": "back"}
DET = {
    "camera": GEO["camera"], "pieces": GEO["pieces"],
    "fixtureRows": [ROW_BEAM, {**ROW_BEAM, "from": [-6, 7.3, 8.5], "to": [6, 7.3, 8.5], "group": "back"}],
    "screens": {"layout": "single-center",
                "items": [{"id": "scr-center", "role": "center", "position": [0, 4.5, 9.5], "size": [8, 4.5]}]},
    "palette": {"primary": "#ff2a6d", "secondary": "#05d9e8", "accent": "#ffffff"},
    "stageType": "stage-medium",
}
RISER_AT_Y_1 = {"id": "pc-50", "kind": "deck", "position": [0, 1, 5], "size": [4, 0.5, 3]}
TOWER_AT_Y_MINUS_1 = {"id": "pc-51", "kind": "tower", "position": [0, -1, 3], "size": [0.4, 5, 0.4]}
TOWER_AT_X_100 = {"id": "pc-52", "kind": "tower", "position": [100, 0, 3], "size": [0.4, 5, 0.4]}
TRUSS_THROUGH_CENTER_SCREEN = {"id": "pc-53", "kind": "truss", "from": [0, 4.5, 8], "to": [0, 4.5, 11]}


def with_piece(det: dict, piece: dict) -> dict:
    out = copy.deepcopy(det)
    out["pieces"].append(piece)
    return out


def png(w=64, h=48) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (200, 30, 30)).save(buf, "PNG")
    return buf.getvalue()
