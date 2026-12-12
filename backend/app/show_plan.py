"""ShowPlan → ShowCues: rules_plan (fallback fără LLM), expand (timpii îi pune codul), cue sheet CSV."""
from __future__ import annotations

import copy
import csv
import io

DEFAULT_PALETTE = {"primary": "#ff1a1a", "secondary": "#1a1a1a", "accent": "#ffffff"}

# effect → {param: (min, max, implicit)} — în limitele din show-cues.schema.json ($defs/cue/allOf).
# strobe: contractul permite 2–15 Hz; noi plafonăm la 8 (fotosensibilitate pe proiector).
PARAM_SPEC = {
    "pulse": {"decay": (0.05, 1.0, 0.25)},
    "strobe": {"rateHz": (2.0, 8.0, 6.0)},
    "sweep": {"range": (5.0, 180.0, 60.0), "phaseSpread": (0.0, 1.0, 0.25), "speed": (0.125, 4.0, 1.0)},
    "color": {"transitionBeats": (0.0, 16.0, 4.0)},
    "blackout": {},
}


# Corpurile strobe din template-uri sunt în grupul "floor". Strobe pe alt grup (ex. "all") ar albi tot cadrul,
# deci expand îl mută aici indiferent ce a ales LLM-ul.
STROBE_GROUP = "floor"


def _c(group, effect, sync, intensity, color_ref, **params) -> dict:
    return {"group": group, "effect": effect, "sync": sync, "intensity": intensity, "colorRef": color_ref,
            "params": params}


# Cue-urile din reguli, pe tipul secțiunii (1–2 în rest, 3 pe drop).
RULES = {
    "intro": [_c("back", "color", "free", 0.3, "primary", transitionBeats=8),
              _c("front", "pulse", "downbeat", 0.4, "primary", decay=0.5)],
    "build": [_c("front", "pulse", "beat", 0.7, "primary", decay=0.25),
              _c("back", "sweep", "downbeat", 0.6, "accent", range=60, phaseSpread=0.25, speed=1)],
    "drop": [_c("front", "pulse", "beat", 1.0, "primary", decay=0.15),
             _c("back", "sweep", "beat", 0.9, "secondary", range=90, phaseSpread=0.2, speed=2),
             _c(STROBE_GROUP, "strobe", "free", 0.8, "white", rateHz=6)],
    "breakdown": [_c("sides", "color", "free", 0.25, "secondary", transitionBeats=8),
                  _c("back", "sweep", "free", 0.3, "secondary", range=40, phaseSpread=0.3, speed=0.25)],
    "outro": [_c("back", "color", "free", 0.2, "primary", transitionBeats=16)],
}


def rules_plan(analysis: dict, palette: dict | None = None, title: str = "Show din reguli") -> dict:
    """ShowPlan determinist din tipurile de secțiune (fallback când nu e LLM)."""
    pal = {k: (palette or DEFAULT_PALETTE)[k] for k in ("primary", "secondary", "accent")}
    return {"title": title[:60], "sections": [
        {"sectionId": s["id"], "palette": dict(pal), "cues": copy.deepcopy(RULES[s["type"]])}
        for s in analysis["sections"]]}


def _clamp_params(effect: str, params) -> dict:
    params = params if isinstance(params, dict) else {}
    out = {}
    for key, (lo, hi, default) in PARAM_SPEC[effect].items():
        v = params.get(key, default)
        if isinstance(v, bool) or not isinstance(v, (int, float)):
            v = default
        out[key] = min(hi, max(lo, float(v)))
    return out


def expand(analysis: dict, plan: dict, generator: dict, palette: dict | None = None) -> dict:
    """ShowPlan + analiză → ShowCues complet. Secțiunile din plan care nu există în analiză se ignoră;
    cele lipsă primesc cue-urile din reguli. Parametrii și intensitatea se limitează la intervalele permise."""
    by_id = {p.get("sectionId"): p for p in plan.get("sections", []) if isinstance(p, dict)}
    fallback = {p["sectionId"]: p for p in rules_plan(analysis, palette)["sections"]}
    cues = []
    for s in analysis["sections"]:
        entry = by_id.get(s["id"]) or fallback[s["id"]]
        pal = {**(palette or DEFAULT_PALETTE), **(entry.get("palette") or {}), "white": "#ffffff"}
        for c in entry.get("cues", [])[:4]:
            effect = c["effect"]
            cues.append({
                "id": f"cue-{len(cues)}",
                "sectionId": s["id"],
                "start": s["start"],
                "end": s["end"],
                "group": STROBE_GROUP if effect == "strobe" else c["group"],
                "effect": effect,
                "sync": c["sync"],
                "intensity": min(1.0, max(0.0, float(c["intensity"]))),
                "color": pal.get(c.get("colorRef"), "#ffffff"),
                "params": _clamp_params(effect, c.get("params")),
            })
    show = {k: analysis[k] for k in ("version", "trackId", "durationSec", "bpm", "beats", "downbeats",
                                     "energy", "sections")}
    return {**show, "cues": cues, "generator": generator}


def _timecode(t: float) -> str:
    """mm:ss.ff la 30 fps."""
    frames = int(round(t * 30))
    m, rest = divmod(frames, 60 * 30)
    s, f = divmod(rest, 30)
    return f"{m:02d}:{s:02d}.{f:02d}"


def cue_sheet_csv(show: dict) -> str:
    types = {s["id"]: s["type"] for s in show["sections"]}
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["timecode_in", "timecode_out", "section", "group", "effect", "sync", "color", "intensity", "params"])
    for c in sorted(show["cues"], key=lambda c: (c["start"], c["group"])):
        w.writerow([_timecode(c["start"]), _timecode(c["end"]), types.get(c["sectionId"], ""), c["group"],
                    c["effect"], c["sync"], c["color"], f'{c["intensity"]:.2f}',
                    ";".join(f"{k}={v}" for k, v in c["params"].items())])
    return buf.getvalue()
