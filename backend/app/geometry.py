"""Modul geometrie: poză → camera + piesele scenei + rânduri de corpuri → SceneConfig derivat + StageGeometry.

Detecția (formatul intern, DETECTION_SCHEMA) = {camera, pieces, fixtureRows, screens, palette, stageType}.
camera și pieces sunt exact ca în stage-geometry.schema.json; restul se transformă în SceneConfig (derive_scene).
Coordonate ca în scene-config: metri, y în sus, origine = centrul marginii din față la podea, publicul la -Z.
"""
from __future__ import annotations

import math
from functools import lru_cache

from jsonschema import Draft202012Validator

from app import contracts
from app.scene_templates import MAX_BEAMS, TEMPLATES

SG = "https://hackstage.local/schemas/stage-geometry.schema.json"
SC = "https://hackstage.local/schemas/scene-config.schema.json"
MAX_FIXTURES = 32
VEC3 = {"$ref": f"{SC}#/$defs/vec3"}

DETECTION_SCHEMA = {
    "type": "object", "additionalProperties": False,
    "required": ["camera", "pieces", "fixtureRows", "screens", "palette", "stageType"],
    "properties": {
        "camera": {"$ref": f"{SG}#/properties/camera"},
        "pieces": {"$ref": f"{SG}#/properties/pieces"},
        "fixtureRows": {"type": "array", "minItems": 1, "maxItems": 12, "items": {
            "type": "object", "additionalProperties": False,
            "required": ["from", "to", "count", "type", "group"],
            "properties": {"from": VEC3, "to": VEC3, "count": {"type": "integer", "minimum": 1, "maximum": 12},
                           "type": {"enum": ["beam", "wash", "strobe"]},
                           "group": {"enum": ["front", "back", "floor", "sides"]}}}},
        "screens": {"$ref": f"{SC}#/properties/screens"},
        "palette": {"$ref": f"{SC}#/$defs/palette"},
        "stageType": {"$ref": f"{SC}#/properties/stageType"},
    },
}


@lru_cache
def _validator() -> Draft202012Validator:
    return Draft202012Validator(DETECTION_SCHEMA, registry=contracts._registry())


def _r(x: float) -> float:
    return round(x, 2)


def _clamp(x: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, x))


def _decks(doc: dict) -> list[dict]:
    return [p for p in doc["pieces"] if p["kind"] == "deck"]


def _points(doc: dict) -> list[tuple[str, list[float]]]:
    """Toate punctele de referință, cu eticheta lor (pentru mesajele de eroare)."""
    pts = []
    for p in doc["pieces"]:
        for key in ("position", "from", "to"):
            if key in p:
                pts.append((f"{p['id']}.{key}", p[key]))
    for i, row in enumerate(doc["fixtureRows"]):
        pts += [(f"fixtureRows/{i}.from", row["from"]), (f"fixtureRows/{i}.to", row["to"])]
    for s in doc["screens"]["items"]:
        pts.append((s["id"], s["position"]))
    return pts


def _deck_extent(doc: dict) -> tuple[float, float]:
    """(W, D) nelimitate: cutia deck-urilor (raza = max(lățime, adâncime)/2, ca rotația să nu conteze)."""
    decks = _decks(doc) or [{"position": [0, 0, 0], "size": [4, 1, 3]}]
    w = 2 * max(abs(d["position"][0]) + max(d["size"][0], d["size"][2]) / 2 for d in decks)
    dep = max(d["position"][2] + max(d["size"][0], d["size"][2]) / 2 for d in decks)
    return w, dep


def dimensions(doc: dict) -> dict:
    w, dep = _deck_extent(doc)
    top = max(p[1] for _, p in _points(doc))
    tops = [p["position"][1] + p["size"][1] for p in doc["pieces"] if "size" in p]
    h = max([top, *tops]) + 1
    return {"width": _r(_clamp(w, 4, 80)), "depth": _r(_clamp(dep, 3, 40)), "height": _r(_clamp(h, 3, 30))}


def _crosses_screen(a: list[float], b: list[float], s: dict) -> bool:
    """Segmentul a→b trece prin dreptunghiul ecranului (în planul z al ecranului)?"""
    (sx, sy, sz), (sw, sh) = s["position"], s["size"]
    if (a[2] - sz) * (b[2] - sz) > 0 or a[2] == b[2]:
        return False
    t = (sz - a[2]) / (b[2] - a[2])
    x, y = a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])
    return abs(x - sx) <= sw / 2 and abs(y - sy) <= sh / 2


def detection_errors(doc) -> list[str]:
    """Schemă + reguli de bun-simț + SceneConfig derivat valid. Max 10 mesaje (în engleză: merg în retry)."""
    errs = sorted(_validator().iter_errors(doc), key=lambda e: [str(p) for p in e.absolute_path])
    out = [f"{'/'.join(map(str, e.absolute_path)) or '<root>'}: {e.message[:160]}" for e in errs]
    if out:
        return out[:10]
    if not any(abs(d["position"][1]) <= 0.05 for d in _decks(doc)):
        out.append("pieces: main stage deck at y=0 missing (one 'deck' must have position[1] = 0)")
    w, dep = _deck_extent(doc)
    for name, p in _points(doc):
        if p[1] < -0.05:
            out.append(f"{name}: below the floor (y={p[1]})")
        if abs(p[0]) > 0.6 * w or not (-0.2 * dep <= p[2] <= 1.2 * dep) or p[1] > 36:
            out.append(f"{name}: outside the stage area (x within ±{0.6 * w:.1f}, z within "
                       f"{-0.2 * dep:.1f}..{1.2 * dep:.1f}, y ≤ 36)")
    for p in doc["pieces"]:
        if p["kind"] in ("truss", "truss-arc"):
            for s in doc["screens"]["items"]:
                if _crosses_screen(p["from"], p["to"], s):
                    out.append(f"{p['id']}: truss passes through screen {s['id']}")
    cam = doc["camera"]
    if not cam["position"][2] < 0:
        out.append("camera.position: must be in the audience (z < 0)")
    if not cam["target"][2] > cam["position"][2]:
        out.append("camera.target: must be towards the stage (target z > position z)")
    if not out:
        out = [f"derived scene: {e}" for e in contracts.errors("scene-config", derive_scene("x", doc))]
    return out[:10]


def _row_positions(row: dict, n: int) -> list[list[float]]:
    a, b = row["from"], row["to"]
    ts = [0.5] if n == 1 else [i / (n - 1) for i in range(n)]
    return [[_r(a[k] + t * (b[k] - a[k])) for k in range(3)] for t in ts]


def _beam_counts(rows: list[dict]) -> list[int]:
    """Numărul de corpuri pe rând, cu beam-urile plafonate la MAX_BEAMS (proporțional, apoi din cel mai mare)."""
    counts = [r["count"] for r in rows]
    beams = [i for i, r in enumerate(rows) if r["type"] == "beam"]
    total = sum(counts[i] for i in beams)
    if total > MAX_BEAMS:
        for i in beams:
            counts[i] = max(1, math.floor(counts[i] * MAX_BEAMS / total))
        while sum(counts[i] for i in beams) > MAX_BEAMS:
            i = max(beams, key=lambda j: counts[j])
            counts[i] -= 1
    return counts


def _aim(ftype: str, pos: list[float]) -> tuple[float, float]:
    if ftype == "beam":
        return (0.0, -20.0) if pos[1] >= 2 else (0.0, 30.0)
    if ftype == "wash":
        return (-90.0 * (pos[0] > 0) + 90.0 * (pos[0] < 0), -10.0)
    return 0.0, 10.0


def derive_scene(scene_id: str, doc: dict) -> dict:
    """Detecție validă pe schemă → SceneConfig (fixtures din rânduri, dimensiuni din piese)."""
    dims = dimensions(doc)
    w, d, h = dims["width"], dims["depth"], dims["height"]
    fixtures, per_group = [], {}
    rows = doc["fixtureRows"]
    for row, n in zip(rows, _beam_counts(rows)):
        for pos in _row_positions(row, n):
            k = per_group.get(row["group"], 0)
            per_group[row["group"]] = k + 1
            pan, tilt = _aim(row["type"], pos)
            fixtures.append({"id": f"fx-{row['group']}-{k}", "type": row["type"], "group": row["group"],
                             "position": pos, "pan": pan, "tilt": tilt})
    # Din șablon (scene_templates._fixtures), ca cue-urile de strobe / wash să aibă pe ce să se vadă.
    if "floor" not in per_group:
        fixtures += [{"id": f"fx-floor-{i}", "type": "strobe", "group": "floor",
                      "position": [_r(sx * w * 0.22), 0.2, 2], "pan": 0, "tilt": 10} for i, sx in enumerate((-1, 1))]
    if "sides" not in per_group:
        fixtures += [{"id": f"fx-sides-{i}", "type": "wash", "group": "sides",
                      "position": [_r(sx * (w / 2 - 1)), _r(h / 2), _r(d / 2)], "pan": -90 * sx, "tilt": -10}
                     for i, sx in enumerate((-1, 1))]
    while len(fixtures) > MAX_FIXTURES:  # tai din coada corpurilor non-beam
        i = max(i for i, f in enumerate(fixtures) if f["type"] != "beam")
        fixtures.pop(i)
    stage = doc["stageType"]
    return {
        "version": "1.0", "sceneId": scene_id, "stageType": stage, "dimensions": dims,
        "screens": doc["screens"], "palette": dict(doc["palette"]), "fixtures": fixtures,
        "haze": {"density": TEMPLATES[stage]["haze"]}, "source": {"kind": "photo", "templateId": stage},
    }


def to_geometry(doc: dict) -> dict:
    return {"version": "1.0", "camera": doc["camera"], "pieces": doc["pieces"]}
