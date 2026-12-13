"""Modul geometrie: poză → camera + piesele scenei + rânduri de corpuri → SceneConfig derivat + StageGeometry.

Detecția (formatul intern, DETECTION_SCHEMA) = {camera, pieces, fixtureRows, screens, palette, stageType}.
camera și pieces sunt exact ca în stage-geometry.schema.json; restul se transformă în SceneConfig (derive_scene).
Coordonate ca în scene-config: metri, y în sus, origine = centrul marginii din față la podea, publicul la -Z.
"""
from __future__ import annotations

import json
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
        # Repere: puncte clar vizibile, cu coordonatele 3D din reconstrucție și pixelul din poză.
        # Camera o calculează codul din ele (solve_camera), nu o ghicește modelul.
        "anchors": {"type": "array", "minItems": 4, "maxItems": 16, "items": {
            "type": "object", "additionalProperties": False, "required": ["world", "pixel"],
            "properties": {"world": VEC3, "pixel": {"type": "array", "items": {"type": "number"},
                                                    "minItems": 2, "maxItems": 2}}}},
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
    tops = [p["position"][1] + p["size"][1] for p in doc["pieces"] if "size" in p and "position" in p]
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
    """Schemă + reguli de bun-simț + SceneConfig derivat valid. Max 10 mesaje (în engleză: merg în retry).
    Nu aruncă niciodată: un caz neprevăzut devine o eroare de retry, nu un 500."""
    try:
        return _detection_errors(doc)
    except Exception as e:  # noqa: BLE001
        return [f"<root>: unusable reconstruction ({type(e).__name__}: {e})"]


def _detection_errors(doc) -> list[str]:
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
    for i, sx in enumerate((-1, 1, -0.5, 0.5)):  # contractul cere minim 4 corpuri
        if len(fixtures) >= 4:
            break
        fixtures.append({"id": f"fx-floor-pad-{i}", "type": "strobe", "group": "floor",
                         "position": [_r(sx * w * 0.22), 0.2, 2], "pan": 0, "tilt": 10})
    while len(fixtures) > MAX_FIXTURES:  # tai din coada corpurilor non-beam
        i = max(i for i, f in enumerate(fixtures) if f["type"] != "beam")
        fixtures.pop(i)
    stage = doc["stageType"]
    return {
        "version": "1.0", "sceneId": scene_id, "stageType": stage, "dimensions": dims,
        "screens": doc["screens"], "palette": dict(doc["palette"]), "fixtures": fixtures,
        "haze": {"density": TEMPLATES[stage]["haze"]}, "source": {"kind": "photo", "templateId": stage},
    }


def _cam_from(params, dist: float, digits: int | None = None) -> dict:
    """Parametrii [x, y, z, yaw, pitch, fov] → camera. Fără rotunjire în optimizare (diferențele finite ar fi 0)."""
    x, y, z, yaw, pitch, fov = (float(v) for v in params)
    d = [math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)]
    r = (lambda v: round(v, digits)) if digits is not None else (lambda v: v)
    return {"position": [r(x), r(y), r(z)], "target": [r(x + d[0] * dist), r(y + d[1] * dist), r(z + d[2] * dist)],
            "fovDeg": r(fov)}


def _reproj(cam: dict, anchors: list[dict], w: int, h: int) -> list[float]:
    from app.overlay import project
    res = []
    for a in anchors:
        q = project(a["world"], cam, w, h)
        res += [1e3, 1e3] if q is None else [q[0] - a["pixel"][0], q[1] - a["pixel"][1]]
    return res


def _rms(res: list[float]) -> float:
    return math.sqrt(sum(r * r for r in res) / len(res)) if res else math.inf


def solve_camera(anchors: list[dict], w: int, h: int, guess: dict) -> tuple[dict, float]:
    """Camera care proiectează reperele cât mai aproape de pixelii lor (scipy.optimize.least_squares).
    → (camera, eroarea RMS în pixeli). Sub 4 repere sau rezultat nevalid → (guess, eroarea lui guess)."""
    from scipy.optimize import least_squares
    base = _rms(_reproj(guess, anchors, w, h)) if anchors else math.inf
    if len(anchors) < 4:
        return guess, base
    span = max(math.dist(a["world"], b["world"]) for a in anchors for b in anchors)
    if span < 2.0:  # repere (aproape) în același punct: orice cameră „le vede”, deci nu spun nimic
        return guess, base
    cx = sum(a["world"][0] for a in anchors) / len(anchors)
    cy = sum(a["world"][1] for a in anchors) / len(anchors)
    cz = sum(a["world"][2] for a in anchors) / len(anchors)
    gp, gt = guess["position"], guess["target"]
    gd = [gt[i] - gp[i] for i in range(3)]
    n = math.sqrt(sum(v * v for v in gd)) or 1.0
    starts = [[*gp, math.atan2(gd[0], gd[2]), math.asin(max(-1, min(1, gd[1] / n))), guess["fovDeg"]]]
    for dz in (20, 40, 80):  # pornire și din public, spre centrul reperelor
        y = cy + 2
        starts.append([cx, y, cz - dz, 0.0, math.atan2(cy - y, dz), 50.0])
    lo = [-200, -5, -400, -math.pi, math.radians(-80), 20]
    hi = [200, 200, 0, math.pi, math.radians(80), 110]

    def resid(p):
        return _reproj(_cam_from(p, 10.0), anchors, w, h)

    best = None
    for x0 in starts:
        x0 = [min(hi[i], max(lo[i], x0[i])) for i in range(6)]
        r = least_squares(resid, x0, bounds=(lo, hi), method="trf")
        if best is None or r.cost < best.cost:
            best = r
    dist = math.dist(best.x[:3], [cx, cy, cz])
    cam = _cam_from(best.x, max(dist, 1.0), digits=3)
    err = _rms(_reproj(cam, anchors, w, h))
    if not (cam["position"][2] < 0 and cam["target"][2] > cam["position"][2]) or err >= base:
        return guess, base
    return cam, err


def to_geometry(doc: dict) -> dict:
    return {"version": "1.0", "camera": doc["camera"], "pieces": doc["pieces"]}


# ---------------------------------------------------------------- bucla: detectare → suprapunere → corectură
import base64  # noqa: E402
import io  # noqa: E402
import logging  # noqa: E402
import os  # noqa: E402
import time  # noqa: E402

from PIL import Image  # noqa: E402

from app import llm, overlay  # noqa: E402
from app.scene_templates import build_scene  # noqa: E402

log = logging.getLogger("hackstage.geometry")
GEOM_ITER = int(os.environ.get("HS_GEOM_ITER", "2"))
GEOM_TOTAL_S = float(os.environ.get("HS_GEOM_TOTAL_S", "75"))
GEOM_CALL_S = 40.0
MIN_LEFT_S = 6.0
MAX_TOKENS = 8192

_FORMAT = """Reply with exactly one JSON object and nothing else:
{"camera": {"position": [x,y,z], "target": [x,y,z], "fovDeg": number},
 "pieces": [{"id": "pc-1", "kind": ..., ...}, ...],
 "fixtureRows": [{"from": [x,y,z], "to": [x,y,z], "count": 1-12, "type": "beam"|"wash"|"strobe", "group": "front"|"back"|"floor"|"sides"}],
 "screens": {"layout": "single-center"|"center-sides"|"led-wall", "items": [{"id": "scr-center", "role": "center"|"side-left"|"side-right"|"wall", "position": [x,y,z], "size": [width, height]}]},
 "palette": {"primary": "#rrggbb", "secondary": "#rrggbb", "accent": "#rrggbb"},
 "stageType": "club-small"|"stage-medium"|"festival-main",
 "anchors": [{"world": [x,y,z], "pixel": [u,v]}, ...]}

Coordinates: meters, y up, origin = center of the FRONT EDGE of the main stage at floor level; the audience is at -Z, the stage extends to +Z. Seen from the audience, +X is on the LEFT of the photo.

Piece kinds (ids "pc-1", "pc-2", ...; at most 60 pieces):
- "deck": solid box (main stage, riser, level, catwalk, DJ riser). position = center of its BOTTOM face, size = [width X, height Y, depth Z], optional rotY (degrees around Y). The main stage is a deck with position y = 0.
- "ramp": box whose top slopes up from local -Z (low) to local +Z (high). Same position/size/rotY as deck.
- "stairs": like ramp but in 0.2 m steps.
- "truss": straight box truss (~0.4 m) between "from" and "to".
- "truss-arc": truss arc between "from" and "to", its middle raised by "rise" meters.
- "tower": ground-support tower, position = bottom center, size = [side, height, side].
- "roof": flat roof, position = center of its TOP face, size = [width, thickness, depth].
- "line-array": hanging speaker column, position = bottom center, size = [width, height, depth].
fixtureRows: rows of moving heads / washes / strobes as seen in the photo; hung rows are above y = 2. Beams: at most 24 in total.
screens: LED screens (1-5 items). palette: colors of the stage LIGHTING (bright, saturated primary).

Reference sizes: a person is 1.75 m tall; a moving head is ~0.6 m; truss is 0.3-0.5 m wide; a standard stage deck is 1 x 2 m; a step is 0.2 m.
Every piece must rest on something: the floor, a deck, a tower or a truss. Nothing below y = 0.
anchors (6-12): points that are CLEARLY visible in the photo and belong to your reconstruction, e.g. the front-left and front-right corners of the main stage at its top surface, the tops of the outer towers or LED walls, the corners of the screens, the ends of a truss. "world" = that point in your 3D coordinates (consistent with your pieces), "pixel" = where it is in the photo, [u from the left, v from the top], in the pixel size given in the message. Spread them over the whole stage (left, right, top, bottom). The code computes the camera from the anchors, so they matter more than "camera".
camera = where the photo was taken from (usually in the audience, z < 0), target = the point it looks at, fovDeg = vertical field of view."""

GEOMETRY_SYSTEM = ("You reconstruct the 3D geometry of a concert stage from one photo, for a 3D light-show generator. "
                   "Estimate positions and sizes as well as you can; they will be drawn over the photo and corrected.\n\n"
                   + _FORMAT)
REFINE_SYSTEM = ("You correct a 3D reconstruction of a concert stage. You get the original photo, then the same photo "
                 "darkened with the current reconstruction drawn over it from the estimated camera: decks/ramps/stairs "
                 "white, truss yellow, towers/roof/line arrays orange, screens cyan, fixture rows magenta (dots = "
                 "fixtures), each labeled with its id. Then the current JSON.\n"
                 "Compare piece by piece and fix positions, sizes, the camera and missing or extra pieces so the "
                 "drawing lines up with the photo. Add \"status\": \"ok\" if the drawing already lines up well "
                 "(then return the JSON unchanged), otherwise \"status\": \"adjusted\".\n\n" + _FORMAT)


def _img(data: bytes, media_type: str) -> dict:
    return {"type": "image", "source": {"type": "base64", "media_type": media_type,
                                        "data": base64.standard_b64encode(data).decode("ascii")}}


def _detect(client, model: str, img: bytes, media_type: str, t0: float, size: tuple[int, int]) -> tuple[dict, int]:
    messages = [{"role": "user", "content": [_img(img, media_type), {"type": "text", "text": f"Reconstruct this stage. The photo is {size[0]}x{size[1]} pixels."}]}]
    failure = None
    for attempt in (1, 2):
        try:
            left = GEOM_TOTAL_S - (time.perf_counter() - t0)  # și detectarea intră în plafonul total
            text = llm._call(client, model, messages, system=GEOMETRY_SYSTEM, max_tokens=MAX_TOKENS,
                             timeout=max(1.0, min(GEOM_CALL_S, left)))
        except llm.LLMFailure as f:
            f.attempts = attempt
            raise
        try:
            doc = llm.parse_json(text)
        except ValueError as e:
            failure, errs = llm.LLMFailure("invalid_json", str(e)), [f"<root>: invalid JSON ({e})"]
        else:
            if isinstance(doc, dict):
                doc.pop("status", None)  # câmpul corecturii; tolerat și la detectare
            errs = detection_errors(doc)
            if not errs:
                return doc, attempt
            failure = llm.LLMFailure("schema_invalid", "; ".join(errs))
        failure.attempts = attempt
        log.warning("geometry detect attempt %d invalid: %s", attempt, errs)
        messages += [{"role": "assistant", "content": text or "(empty)"},
                     {"role": "user", "content": "Your reply was not valid. Errors:\n- " + "\n- ".join(errs)
                      + "\nReply again with only the corrected JSON object."}]
    raise failure


def _refine(client, model: str, img: bytes, media_type: str, ov: bytes, doc: dict, timeout: float,
            size: tuple[int, int]) -> tuple[dict, str]:
    """→ (detecție nouă validă, status). ValueError / LLMFailure dacă răspunsul nu e folosibil."""
    messages = [{"role": "user", "content": [_img(img, media_type), _img(ov, "image/png"),
                                             {"type": "text", "text": f"The photo is {size[0]}x{size[1]} pixels. Current JSON:\n"
                                                                     + json.dumps(doc)}]}]
    new = llm.parse_json(llm._call(client, model, messages, system=REFINE_SYSTEM, max_tokens=MAX_TOKENS,
                                   timeout=timeout))
    status = new.pop("status", "adjusted") if isinstance(new, dict) else "adjusted"
    errs = detection_errors(new)
    if errs:
        raise ValueError("; ".join(errs))
    return new, status


def _fit_camera(doc: dict, size: tuple[int, int]) -> float:
    """Înlocuiește camera ghicită cu cea calculată din repere (dacă e mai bună). → eroarea RMS în pixeli."""
    cam, err = solve_camera(doc.get("anchors") or [], size[0], size[1], doc["camera"])
    doc["camera"] = cam
    return err


def scene_geometry(scene_id: str, image_bytes: bytes, media_type: str | None = None):
    """→ (sceneConfig, geometry | None, meta, overlays PNG). Mereu un sceneConfig valid (preset la fallback)."""
    t0 = time.perf_counter()
    img, media_type = llm.prepare_image(image_bytes)

    def ms() -> int:
        return int((time.perf_counter() - t0) * 1000)

    if not os.environ.get("ANTHROPIC_API_KEY"):
        return build_scene(scene_id), None, {"generator": "rules", "mode": "geometry", "attempts": 0,
                                             "latencyMs": ms(), "fallbackReason": "no_api_key"}, []
    model = os.environ.get("LLM_MODEL_VISION", "claude-sonnet-5-5")
    client = llm._client()
    try:
        size = Image.open(io.BytesIO(img)).size
        doc, attempts = _detect(client, model, img, media_type, t0, size)
    except llm.LLMFailure as f:
        return build_scene(scene_id), None, {"generator": "rules", "mode": "geometry",
                                             "attempts": getattr(f, "attempts", 1), "latencyMs": ms(),
                                             "model": model, "fallbackReason": f.reason}, []
    reproj = _fit_camera(doc, size)
    overlays, status, iterations = [overlay.draw_overlay(img, doc)], "adjusted", 0
    for _ in range(GEOM_ITER):
        left = GEOM_TOTAL_S - (time.perf_counter() - t0)
        if left < MIN_LEFT_S:
            break
        try:
            new, status = _refine(client, model, img, media_type, overlays[-1], doc, min(GEOM_CALL_S, left), size)
        except Exception as e:  # noqa: BLE001  — orice eșec al corecturii: rămâne ultima geometrie validă
            log.warning("geometry refine %d: %s", iterations + 1, e)
            break
        doc, iterations = new, iterations + 1
        reproj = _fit_camera(doc, size)
        overlays.append(overlay.draw_overlay(img, doc))
        if status == "ok":
            break
    meta = {"generator": "llm", "mode": "geometry", "attempts": attempts, "iterations": iterations,
            "status": status, "reprojPx": round(reproj, 1) if math.isfinite(reproj) else None,
            "latencyMs": ms(), "model": model}
    return derive_scene(scene_id, doc), to_geometry(doc), meta, overlays
