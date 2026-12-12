"""3 template-uri de geometrie (club-small, stage-medium, festival-main) → SceneConfig valid.

Poza nu dă geometrie, doar clasificarea pe enum-uri (stageType, screenLayout, lightDensity, palette).
Dimensiunile, ecranele și fixture-urile vin de aici. Max 24 de beam-uri (CLAUDE.md).
"""
from __future__ import annotations

from app.show_plan import DEFAULT_PALETTE

MAX_BEAMS = 24
FALLBACK_TEMPLATE = "stage-medium"

# stageType → dimensiuni (m), beam-uri pe lightDensity (show complex: ~+50%, max 24), layout implicit, haze
TEMPLATES = {
    "club-small": {"dims": (10, 6, 5), "beams": {"low": 6, "mid": 12, "high": 18},
                   "layout": "single-center", "haze": 0.6},
    "stage-medium": {"dims": (20, 12, 10), "beams": {"low": 12, "mid": 18, "high": 24},
                     "layout": "center-sides", "haze": 0.45},
    "festival-main": {"dims": (36, 18, 16), "beams": {"low": 18, "mid": 24, "high": 24},
                      "layout": "center-sides", "haze": 0.4, "fan": True},
}

# Festival (în aer liber): beam-urile bat spre cer, în evantai, nu spre public.
# Față: pe marginea scenei, deschise spre exterior (evantaiul mare). Spate: sus pe structură, încrucișate spre
# centru (X-urile de deasupra scenei). Valori reglate vizual pe o poză de festival (camera 1, din public).
# Convenția (buildScene.js): pan 0 = spre public, pan +90 = spre +X; tilt 0 = orizontal, pozitiv = în sus.
# "pan" = pan-ul corpului de la marginea din dreapta (+X); scade liniar spre 0 la centru și schimbă semnul în stânga.
FAN = {"back": {"tilt": 55, "pan": -60, "y": 1.0}, "front": {"tilt": 50, "pan": 50, "y": 1.5}}


def _r(x: float) -> float:
    return round(x, 2)


def _screens(layout: str, w: float, d: float, h: float) -> list[dict]:
    center = {"id": "scr-center", "role": "center", "position": [0, _r(h * 0.5), _r(d - 1)],
              "size": [_r(w * 0.44), _r(h * 0.56)]}
    if layout == "single-center":
        return [center]
    if layout == "led-wall":
        return [{"id": "scr-wall", "role": "wall", "position": [0, _r(h * 0.5), _r(d - 0.5)],
                 "size": [_r(w * 0.9), _r(h * 0.8)]}]
    side = {"position_y": _r(h * 0.45), "z": _r(d - 3), "size": [_r(w / 6), _r(h / 2)]}
    return [center] + [
        {"id": f"scr-{name}", "role": f"side-{name}", "position": [_r(sx * w * 0.42), side["position_y"], side["z"]],
         "size": side["size"]}
        for name, sx in (("left", -1), ("right", 1))]


def _row(n: int, w: float) -> list[float]:
    """n poziții x egal distanțate pe 80% din lățime."""
    if n == 1:
        return [0.0]
    span = w * 0.8
    return [_r(-span / 2 + i * span / (n - 1)) for i in range(n)]


def _fan_pan(x: float, w: float, max_pan: float) -> float:
    """Pan proporțional cu poziția pe rând: margini = ±max_pan, centru = 0."""
    return _r(max_pan * x / (w * 0.4)) if w else 0.0


def _fixtures(n_beams: int, w: float, d: float, h: float, fan: bool = False) -> list[dict]:
    n_beams = min(n_beams, MAX_BEAMS)
    n_front = n_beams // 2
    fx = []
    for i, x in enumerate(_row(n_front, w)):
        if fan:
            f = FAN["front"]
            fx.append({"id": f"fx-front-{i}", "type": "beam", "group": "front",
                       "position": [x, f["y"], 1.0], "pan": _fan_pan(x, w, f["pan"]), "tilt": f["tilt"]})
        else:
            fx.append({"id": f"fx-front-{i}", "type": "beam", "group": "front",
                       "position": [x, 0.5, 0.5], "pan": 0, "tilt": 30})
    for i, x in enumerate(_row(n_beams - n_front, w)):
        if fan:
            f = FAN["back"]
            fx.append({"id": f"fx-back-{i}", "type": "beam", "group": "back",
                       "position": [x, _r(h - f["y"]), _r(d - 2)], "pan": _fan_pan(x, w, f["pan"]),
                       "tilt": f["tilt"]})
        else:
            fx.append({"id": f"fx-back-{i}", "type": "beam", "group": "back",
                       "position": [x, _r(h - 2), _r(d - 2)], "pan": 0, "tilt": -20})
    for i, sx in enumerate((-1, 1)):
        fx.append({"id": f"fx-side-{i}", "type": "wash", "group": "sides",
                   "position": [_r(sx * (w / 2 - 1)), _r(h / 2), _r(d / 2)], "pan": -90 * sx, "tilt": -10})
    for i, sx in enumerate((-1, 1)):
        fx.append({"id": f"fx-strobe-{i}", "type": "strobe", "group": "floor",
                   "position": [_r(sx * w * 0.22), 0.2, 2], "pan": 0, "tilt": 10})
    return fx


def build_scene(scene_id: str, classification: dict | None = None) -> dict:
    """classification = $defs/photoClassification validat, sau None → template stage-medium + paleta implicită."""
    stage = classification["stageType"] if classification else FALLBACK_TEMPLATE
    t = TEMPLATES[stage]
    w, d, h = t["dims"]
    layout = classification["screenLayout"] if classification else t["layout"]
    density = classification["lightDensity"] if classification else "mid"
    palette = dict(classification["palette"]) if classification else dict(DEFAULT_PALETTE)
    source = {"kind": "photo", "templateId": stage, "photoClassification": classification} if classification \
        else {"kind": "template", "templateId": stage}
    return {
        "version": "1.0",
        "sceneId": scene_id,
        "stageType": stage,
        "dimensions": {"width": w, "depth": d, "height": h},
        "screens": {"layout": layout, "items": _screens(layout, w, d, h)},
        "palette": palette,
        "fixtures": _fixtures(t["beams"][density], w, d, h, fan=t.get("fan", False)),
        "haze": {"density": t["haze"]},
        "source": source,
    }
