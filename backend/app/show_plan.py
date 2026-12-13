"""ShowPlan → ShowCues: rules_plan (fallback fără LLM), expand (timpii îi pune codul), export USITT ASCII pentru console."""
from __future__ import annotations

import copy

DEFAULT_PALETTE = {"primary": "#ff1a1a", "secondary": "#1a1a1a", "accent": "#ffffff"}

# effect → {param: (min, max, implicit)} — în limitele din show-cues.schema.json ($defs/cue/allOf).
# strobe: real implicit (decizia lui Denis, 12 dec); plafonul = maximul din contract (15 Hz).
# Redarea (cuePlayer) limitează rata la fps/2, ca fiecare flash să ocupe un cadru întreg.
PARAM_SPEC = {
    "pulse": {"decay": (0.05, 1.0, 0.25)},
    "strobe": {"rateHz": (2.0, 15.0, 8.0)},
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
             _c("back", "sweep", "beat", 0.9, "accent", range=90, phaseSpread=0.2, speed=2),
             _c(STROBE_GROUP, "strobe", "free", 0.8, "white", rateHz=6),
             _c("screens", "pulse", "downbeat", 0.9, "primary", decay=0.4)],
    "breakdown": [_c("sides", "color", "free", 0.25, "secondary", transitionBeats=8),
                  _c("back", "sweep", "free", 0.3, "primary", range=40, phaseSpread=0.3, speed=0.25)],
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


# Variația pe fraze: un cue din plan ține toată secțiunea, deci un drop de 78 s ar arăta la fel de la cap la coadă.
# expand taie secțiunile lungi în fraze de PHRASE_BARS măsuri (pe downbeat-uri) și alternează între ele:
#   frazele impare: culoarea primary ↔ accent, sweep-ul trece front ↔ back și își schimbă viteza (×2, sau ÷2 de la 2 în sus),
#   strobe-ul apare doar pe frazele impare (bucăți de ~15 s, nu tot drop-ul).
# Înaintea fiecărui drop: ultimele RISER_BARS măsuri = puls pe tot (accent), ultimul beat = blackout.
PHRASE_VARIATION = True
PHRASE_BARS = 8
RISER_BARS = 2
MAX_CUES = 400  # maxItems în show-cues.schema.json
SWAP_COLOR = {"primary": "accent", "accent": "primary"}
SWAP_GROUP = {"front": "back", "back": "front"}


def _phrases(s: dict, downbeats: list[float]) -> list[tuple[float, float]]:
    """Granițele frazelor din secțiune, pe downbeat-uri. O coadă sub jumătate de frază se lipește de fraza dinainte."""
    dbs = [d for d in downbeats if s["start"] - 1e-3 <= d < s["end"]]
    cuts = [dbs[i] for i in range(PHRASE_BARS, len(dbs), PHRASE_BARS) if len(dbs) - i >= PHRASE_BARS // 2]
    edges = [s["start"], *cuts, s["end"]]
    return list(zip(edges[:-1], edges[1:]))


def _vary(c: dict, k: int) -> dict | None:
    """Cue-ul din plan pentru fraza k (None = lipsește în fraza asta)."""
    if k % 2 == 0:
        return c
    if c["effect"] == "strobe":
        return c
    c = {**c, "colorRef": SWAP_COLOR.get(c.get("colorRef"), c.get("colorRef"))}
    if c["effect"] == "sweep":
        params = dict(c.get("params") or {})
        speed = float(params.get("speed", PARAM_SPEC["sweep"]["speed"][2]))
        params["speed"] = speed / 2 if speed >= 2 else speed * 2  # se schimbă mereu, dar nu devine frenetic
        c = {**c, "group": SWAP_GROUP.get(c["group"], c["group"]), "params": params}
    return c


def _pre_drop(s: dict, nxt: dict, beats: list[float], downbeats: list[float]) -> list[tuple]:
    """(start, end, cue din plan) pentru riser + blackout la finalul secțiunii s, dacă urmează un drop."""
    if nxt is None or nxt["type"] != "drop" or s["type"] == "drop":
        return []
    out = []
    dbs = [d for d in downbeats if s["start"] <= d < nxt["start"] - 1e-3]
    if len(dbs) > RISER_BARS:  # secțiunea are loc și de altceva înainte de riser
        out.append((dbs[-RISER_BARS], nxt["start"], _c("all", "pulse", "beat", 0.9, "accent", decay=0.2)))
    last = [b for b in beats if s["start"] <= b < nxt["start"] - 0.15]
    if last:
        out.append((last[-1], nxt["start"], _c("all", "blackout", "free", 1.0, "primary")))
    return out


def expand(analysis: dict, plan: dict, generator: dict, palette: dict | None = None,
           phrase_variation: bool | None = None) -> dict:
    """ShowPlan + analiză → ShowCues complet. Secțiunile din plan care nu există în analiză se ignoră;
    cele lipsă primesc cue-urile din reguli. Parametrii și intensitatea se limitează la intervalele permise.
    Cu variația pe fraze (implicit), secțiunile lungi se taie în fraze care alternează (vezi PHRASE_VARIATION)."""
    vary = PHRASE_VARIATION if phrase_variation is None else phrase_variation
    by_id = {p.get("sectionId"): p for p in plan.get("sections", []) if isinstance(p, dict)}
    fallback = {p["sectionId"]: p for p in rules_plan(analysis, palette)["sections"]}
    sections = analysis["sections"]
    cues = []

    def add(s, start, end, c, pal):
        effect = c["effect"]
        cues.append({
            "id": f"cue-{len(cues)}",
            "sectionId": s["id"],
            "start": round(start, 3),
            "end": round(end, 3),
            "group": STROBE_GROUP if effect == "strobe" else c["group"],
            "effect": effect,
            "sync": c["sync"],
            "intensity": min(1.0, max(0.0, float(c["intensity"]))),
            "color": pal.get(c.get("colorRef"), "#ffffff"),
            "params": _clamp_params(effect, c.get("params")),
        })

    for i, s in enumerate(sections):
        entry = by_id.get(s["id"]) or fallback[s["id"]]
        pal = {**(palette or DEFAULT_PALETTE), **(entry.get("palette") or {}), "white": "#ffffff"}
        phrases = _phrases(s, analysis.get("downbeats", [])) if vary else [(s["start"], s["end"])]
        for c in entry.get("cues", [])[:4]:
            if len(phrases) == 1 or c["effect"] in ("color", "blackout"):
                add(s, s["start"], s["end"], c, pal)  # o singură frază, sau efect care nu are ce alterna
                continue
            for k, (a, b) in enumerate(phrases):
                v = _vary(c, k)
                if v["effect"] == "strobe" and k % 2 == 0:
                    continue  # strobe doar pe frazele impare
                add(s, a, b, v, pal)
        if vary:
            nxt = sections[i + 1] if i + 1 < len(sections) else None
            for a, b, c in _pre_drop(s, nxt, analysis.get("beats", []), analysis.get("downbeats", [])):
                add(s, a, b, c, pal)

    if vary and len(cues) > MAX_CUES:  # n-ar trebui (10 min max), dar contractul are plafon: fără variație
        return expand(analysis, plan, generator, palette, phrase_variation=False)
    show = {k: analysis[k] for k in ("version", "trackId", "durationSec", "bpm", "beats", "downbeats",
                                     "energy", "sections")}
    return {**show, "cues": cues, "generator": generator}


def _timecode(t: float) -> str:
    """mm:ss.ff la 30 fps."""
    frames = int(t * 30 + 0.5)  # rotunjire „jumătate în sus”, ca Math.round din frontend/src/export/cuesheet.js
    m, rest = divmod(frames, 60 * 30)
    s, f = divmod(rest, 30)
    return f"{m:02d}:{s:02d}.{f:02d}"


# USITT ASCII 3.0 (sintaxa din „A Guide to ASCII Cues”, Strand Fact Sheet 8, 1992): o linie ≤ 80 caractere,
# „!” = comentariu, CHAN pune nivelurile (0–100), canalele nelistate merg la 0, FOLLOWON = cue-ul următor pornește
# după N secunde. Nu știm patch-ul sălii, deci fiecare grup = un canal virtual (1–5), plus un Group cu același nume:
# light designerul îl repatchează pe aparatele lui. Efectele (pulse/sweep/strobe) nu au echivalent standard:
# apar doar în TEXT, iar CHAN dă nivelul grupului.
USITT_CHANNELS = {"front": 1, "back": 2, "sides": 3, "floor": 4, "screens": 5}
USITT_LINE = 80


def _r2(t: float) -> float:
    """La 0,01 s, „jumătate în sus” (nu round() din Python, care rotunjește la par): identic cu exportul din browser."""
    return int(t * 100 + 0.5) / 100


def _usitt_state(show: dict, t: float) -> tuple[dict, list[dict]]:
    """Nivelurile pe canale (0–100) și cue-urile active la momentul t. Blackout-ul stinge grupul lui."""
    active = [c for c in show["cues"] if c["start"] <= t < c["end"]]
    levels = {ch: 0 for ch in USITT_CHANNELS.values()}
    dark = set()
    for c in active:
        chans = USITT_CHANNELS.values() if c["group"] == "all" else [USITT_CHANNELS[c["group"]]]
        for ch in chans:
            if c["effect"] == "blackout":
                dark.add(ch)
            else:
                levels[ch] = max(levels[ch], int(c["intensity"] * 100 + 0.5))
    return {ch: (0 if ch in dark else lvl) for ch, lvl in levels.items()}, active


def _usitt_text(t: float, section: str, active: list[dict]) -> str:
    parts = [f'{c["group"]} {c["effect"]} {c["color"]}' for c in sorted(active, key=lambda c: c["group"])]
    text = f'Text {_timecode(t)} {section} ' + ", ".join(parts) if parts else f'Text {_timecode(t)} {section} dark'
    return text if len(text) <= USITT_LINE else text[:USITT_LINE - 3] + "..."


def usitt_ascii(show: dict) -> str:
    """ShowCues → fișier USITT ASCII (.asc): un cue la fiecare schimbare, legate cu FOLLOWON.
    GO pe cue 1 la secunda 0 a melodiei, restul rulează singure. Timpii FOLLOWON vin din timpii absoluți rotunjiți
    la 0,01 s, deci erorile de rotunjire nu se adună pe durata melodiei."""
    types = {s["id"]: s["type"] for s in show["sections"]}
    dur = _r2(show["durationSec"])
    points = sorted({_r2(t) for c in show["cues"] for t in (c["start"], c["end"])} | {0.0})
    points = [t for t in points if t < dur] + [dur]
    lines = ["Ident 3:0", "Manufacturer Hackstage", "Console Hackstage", "Clear All",
             f'! trackId {show["trackId"]}, {int(show["bpm"] * 10 + 0.5) / 10:.1f} BPM, {dur:.2f} s',
             "! GO pe cue 1 la start; restul ruleaza singure (Followon).",
             "! Canale virtuale: repatchati-le pe aparatele salii."]
    for name, ch in USITT_CHANNELS.items():
        lines += [f"Group {ch}", f"Chan {ch} 100", f"Text {name}"]

    cues, prev_key = [], None
    for t in points:
        levels, active = _usitt_state(show, t)
        key = (tuple(levels.items()), tuple(sorted(c["id"] for c in active)))
        if key == prev_key:
            continue  # nimic nu se schimbă (ex. un cue se termină exact când începe unul identic)
        prev_key = key
        section = next((types[s["id"]] for s in show["sections"] if s["start"] <= t < s["end"]), "end")
        cues.append((t, levels, _usitt_text(t, section, active)))

    for n, (t, levels, text) in enumerate(cues, start=1):
        lines += [f"Cue {n}", "Up 0", "Down 0"]
        on = [f"{ch} {lvl}" for ch, lvl in levels.items() if lvl > 0]
        if on:
            lines.append("Chan " + " ".join(on))
        lines.append(text)
        if n < len(cues):
            lines.append(f"Followon {cues[n][0] - t:.2f}")
    lines.append("EndData")
    assert all(len(line) <= USITT_LINE for line in lines)
    return "\r\n".join(lines) + "\r\n"
