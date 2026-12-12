"""LLM-ul din produs.

D3: poză → clasificare pe enum-uri → SceneConfig din template (fallback: template stage-medium).
D4: prompt + secțiuni → ShowPlan → show_plan.expand → ShowCues (fallback: rules_plan).
Ambele: validare → 1 retry cu erorile → fallback. Fără ANTHROPIC_API_KEY → fallback direct, fără apel.
"""
from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import threading
import time
from datetime import date
from pathlib import Path

from dotenv import load_dotenv
from PIL import Image, ImageOps

from app import contracts
from app.scene_templates import build_scene
from app.show_plan import DEFAULT_PALETTE, PARAM_SPEC, expand, rules_plan

load_dotenv(Path(__file__).resolve().parents[2] / ".env")  # nu suprascrie variabilele deja setate

log = logging.getLogger("uvicorn.error")
MAX_SIDE = 1568
TIMEOUT_S = 20.0
# Plafonul pe TOATĂ generarea de show (încercare + retry): fără el, cazul cel mai rău era 2 × 20 s.
# Retry-ul pornește doar dacă mai rămân MIN_RETRY_S; timeout-ul lui = cât a mai rămas.
TOTAL_S = float(os.environ.get("HS_LLM_TOTAL_S", "25"))
MIN_RETRY_S = 6.0
API_MEDIA = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "GIF": "image/gif"}

# Protecții de cost. Peste limită → fallback pe reguli, fără apel la API.
# Contractul nu are un fallbackReason pentru „limită”, deci meta spune "llm_error"; motivul real e în log.
DAILY_CALLS = int(os.environ.get("HS_LLM_DAILY_CALLS", "150"))  # apeluri API pe zi (retry-urile se numără)
MAX_LLM_SECTIONS = int(os.environ.get("HS_MAX_LLM_SECTIONS", "16"))
MAX_TRACK_SEC = float(os.environ.get("HS_MAX_TRACK_SEC", "600"))
BUDGET_PATH = Path(os.environ.get("HS_CACHE_DIR", Path(__file__).resolve().parents[1] / "cache")) / "llm-budget.json"
_budget_lock = threading.Lock()

CLASSIFY_SYSTEM = """You classify photos of concert stages for a 3D light-show generator. You classify; you do not measure.

Reply with exactly one JSON object and nothing else:
{"stageType": ..., "screenLayout": ..., "lightDensity": ..., "palette": {"primary": "#rrggbb", "secondary": "#rrggbb", "accent": "#rrggbb"}}

Decision rules:
- stageType:
  - "club-small": indoor club or bar, low ceiling, DJ booth or small riser, stage under ~12 m wide.
  - "stage-medium": theatre, concert hall or arena stage with a proscenium or indoor truss; mid-size crowd.
  - "festival-main": outdoor or huge main stage, big roof or truss structure, large crowd, tall LED structures.
- screenLayout:
  - "single-center": one main screen (or none visible) behind the performer.
  - "center-sides": a center screen plus separate screens on the left and right.
  - "led-wall": the back of the stage is one continuous LED wall.
- lightDensity: count visible moving heads, beams and washes. "low" = under ~8, "mid" = ~8-20, "high" = more than ~20.
- palette: the colors of the stage LIGHTING (beams, washes, LED screens) as 6-digit hex. Ignore sky, walls, floor, crowd and set. primary = most present light color and must be bright and saturated (never near-black or near-white); secondary = second light color (may be dark); accent = highlight color. If the lights are off or the photo is in daylight, choose a palette that suits the stage style.

If you are not sure, choose the closest option. Use only the enum values above, exactly as written."""

USER_TEXT = "Classify this stage photo."


class LLMFailure(Exception):
    def __init__(self, reason: str, detail: str = ""):
        super().__init__(f"{reason}: {detail}")
        self.reason, self.detail = reason, detail


def prepare_image(image_bytes: bytes) -> tuple[bytes, str]:
    """Max 1568 px pe latura lungă; formatele pe care API-ul nu le ia → JPEG. ValueError dacă nu e imagine."""
    try:
        img = Image.open(io.BytesIO(image_bytes))
        img.load()
    except Exception as e:
        raise ValueError(f"nu e o imagine citibilă ({type(e).__name__})") from e
    fmt = img.format
    if max(img.size) <= MAX_SIDE and fmt in API_MEDIA and not img.getexif().get(0x0112):
        return image_bytes, API_MEDIA[fmt]
    img = ImageOps.exif_transpose(img)
    img.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    img.convert("RGB").save(out, "JPEG", quality=90)
    return out.getvalue(), "image/jpeg"


def _client():
    import anthropic
    # max_retries=0: timeout-ul de 20 s e pe încercare; retry-ul îl facem noi doar pe validare.
    return anthropic.Anthropic(timeout=TIMEOUT_S, max_retries=0)


def _classification_validator():
    sc = contracts.validator("scene-config")
    return sc.evolve(schema={"$ref": f"{sc.schema['$id']}#/$defs/photoClassification"})


def classification_errors(doc) -> list[str]:
    errs = sorted(_classification_validator().iter_errors(doc), key=lambda e: [str(p) for p in e.absolute_path])
    return [f"{'/'.join(map(str, e.absolute_path)) or '<root>'}: {e.message[:160]}" for e in errs][:10]


def parse_json(text: str):
    """Tolerează ```json ... ``` și text în jurul obiectului."""
    m = re.search(r"```(?:json)?\s*(.*?)```", text, re.S)
    if m:
        text = m.group(1)
    start, end = text.find("{"), text.rfind("}")
    if start < 0 or end < start:
        raise ValueError("niciun obiect JSON în răspuns")
    return json.loads(text[start:end + 1])


def take_budget() -> None:
    """Numără un apel API în contorul zilnic (BUDGET_PATH); LLMFailure dacă s-a atins DAILY_CALLS."""
    with _budget_lock:
        today = date.today().isoformat()
        try:
            state = json.loads(BUDGET_PATH.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            state = {}
        calls = state.get("calls", 0) if state.get("date") == today else 0
        if calls >= DAILY_CALLS:
            log.warning("LLM: limita zilnică atinsă (%d apeluri, HS_LLM_DAILY_CALLS)", DAILY_CALLS)
            raise LLMFailure("llm_error", f"daily limit {DAILY_CALLS} calls")
        BUDGET_PATH.parent.mkdir(parents=True, exist_ok=True)
        BUDGET_PATH.write_text(json.dumps({"date": today, "calls": calls + 1}), encoding="utf-8")


def _call(client, model: str, messages: list[dict], system: str = CLASSIFY_SYSTEM,
          max_tokens: int = 2048, usage: list | None = None, timeout: float = TIMEOUT_S) -> str:
    import anthropic
    take_budget()
    try:
        resp = client.beta.messages.create(
            model=model, max_tokens=max_tokens, system=system, messages=messages,
            timeout=timeout,  # opțiune per request a SDK-ului (suprascrie timeout-ul clientului)
            output_config={"effort": "low"},  # clasificare simplă / plan scurt; încape în 20 s
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
        )
    except anthropic.APITimeoutError as e:
        raise LLMFailure("timeout", str(e)) from e
    except anthropic.APIError as e:
        raise LLMFailure("llm_error", f"{type(e).__name__}: {e}") from e
    if usage is not None and getattr(resp, "usage", None) is not None:
        usage.append(resp.usage)
    if resp.stop_reason == "refusal":
        raise LLMFailure("llm_error", "refusal")
    return "".join(b.text for b in resp.content if getattr(b, "type", None) == "text")


def classify(image_bytes: bytes, media_type: str, model: str) -> tuple[dict, int]:
    """→ (clasificare validă, attempts). LLMFailure cu reason din enum-ul fallbackReason."""
    client = _client()
    b64 = base64.standard_b64encode(image_bytes).decode("ascii")
    messages = [{"role": "user", "content": [
        {"type": "image", "source": {"type": "base64", "media_type": media_type, "data": b64}},
        {"type": "text", "text": USER_TEXT}]}]
    failure = None
    for attempt in (1, 2):
        try:
            text = _call(client, model, messages)
        except LLMFailure as f:  # eroare de API / timeout: fără retry, direct fallback
            f.attempts = attempt
            raise
        try:
            doc = parse_json(text)
        except ValueError as e:  # json.JSONDecodeError e subclasă de ValueError
            failure, errs = LLMFailure("invalid_json", str(e)), [f"<root>: invalid JSON ({e})"]
        else:
            errs = classification_errors(doc)
            if not errs:
                return doc, attempt
            failure = LLMFailure("schema_invalid", "; ".join(errs))
        failure.attempts = attempt
        log.warning("classify attempt %d invalid: %s | raw: %.300r", attempt, errs, text)
        messages += [{"role": "assistant", "content": text or "(empty)"},
                     {"role": "user", "content": "Your reply was not valid. Errors:\n- " + "\n- ".join(errs)
                      + "\nReply again with only the corrected JSON object."}]
    raise failure


def scene_from_photo(scene_id: str, image_bytes: bytes, media_type: str | None = None) -> tuple[dict, dict]:
    """→ (sceneConfig, meta). Mereu un sceneConfig valid. ValueError doar dacă bytes nu sunt imagine."""
    t0 = time.perf_counter()
    image_bytes, media_type = prepare_image(image_bytes)

    def ms() -> int:
        return int((time.perf_counter() - t0) * 1000)

    if not os.environ.get("ANTHROPIC_API_KEY"):
        return build_scene(scene_id), {"generator": "rules", "attempts": 0, "latencyMs": ms(),
                                       "fallbackReason": "no_api_key"}
    model = os.environ.get("LLM_MODEL_VISION", "claude-sonnet-5-5")
    try:
        cls, attempts = classify(image_bytes, media_type, model)
    except LLMFailure as f:
        return build_scene(scene_id), {"generator": "rules", "attempts": getattr(f, "attempts", 1),
                                       "latencyMs": ms(), "model": model, "fallbackReason": f.reason}
    return build_scene(scene_id, cls), {"generator": "llm", "attempts": attempts, "latencyMs": ms(), "model": model}


# ---------------------------------------------------------------- D4: prompt + analiză → ShowPlan

PARAM_DOC = {  # doar descrieri; limitele și valorile implicite vin din PARAM_SPEC (show_plan.py)
    "decay": "seconds to fade after each hit",
    "rateHz": "flashes per second",
    "range": "total pan angle in degrees",
    "phaseSpread": "phase offset between neighbouring fixtures",
    "speed": "sweep cycles per bar (4 beats)",
    "transitionBeats": "beats to cross-fade into the color",
}


def _effects_doc() -> str:
    lines = []
    for effect, spec in PARAM_SPEC.items():
        if not spec:
            lines.append(f'  - "{effect}": no params')
            continue
        ps = "; ".join(f'"{k}" {lo:g} to {hi:g}, default {d:g} ({PARAM_DOC[k]})' for k, (lo, hi, d) in spec.items())
        lines.append(f'  - "{effect}": {ps}')
    return "\n".join(lines)


PLAN_SYSTEM = """You are a concert lighting designer. From a short brief and the sections of a track you write a light-show plan using only a closed vocabulary. You never write times: the code places each cue on its whole section and locks it to the beats.

The user message is JSON: brief (what the show should feel like, any language), bpm, durationSec, scenePalette (the colors of the venue's lights) and sections (id, type, start, end in seconds, energyLevel, meanEnergy 0-1).

Reply with exactly one compact JSON object and nothing else:
{"title": "...", "sections": [{"sectionId": "sec-0", "palette": {"primary": "#rrggbb", "secondary": "#rrggbb", "accent": "#rrggbb"}, "cues": [{"group": "...", "effect": "...", "sync": "...", "intensity": 0.8, "colorRef": "...", "params": {...}}]}]}

Vocabulary (only these values, exactly as written):
- group: "all", "front", "back", "floor", "sides", "screens"
- effect and its params (ranges inclusive; omit "params" to use the defaults):
""" + _effects_doc() + """
- sync: "beat" (every beat), "half-beat" (twice per beat), "downbeat" (once per bar), "free" (not tied to the beat)
- colorRef: "primary", "secondary", "accent" (from that section's palette) or "white"
- intensity: number from 0 to 1
- palette colors: 6-digit hex "#rrggbb"
- title: at most 60 characters, in the language of the brief

Rules:
1. Exactly one entry per input section, with the same sectionId, in the same order as the input. Do not add, skip or merge sections.
2. Follow the brief literally. Colors it names become the palettes; effects it asks for appear where it says; effects it forbids never appear. If it asks for near-darkness somewhere, use low intensity (0.05-0.2) or "blackout". If it names no colors, use scenePalette.
3. Contrast: drop sections are the peak (highest intensity, faster sync, more cues, brightest colors); the other sections are clearly calmer. Use energyLevel and meanEnergy to scale intensity.
4. "strobe" only in drop sections, only on group "floor" (the strobe units), and never if the brief forbids strobe or asks for something calm or soft. Beams keep pulsing during a strobe.
5. 2 to 4 cues in each drop section; 1 or 2 cues in every other section.
6. "sweep" on "front" or "back" (the moving heads). "sides" are wash lights: use them for "color" or "pulse", not "sweep".
7. "secondary" may be a dark color: use it for "color" washes, not for "pulse", "sweep" or "strobe", which must be clearly visible.
8. The code already varies long sections every 8 bars (swaps primary/accent, alternates sweep front/back, strobe only in alternate phrases) and adds a riser plus a one-beat blackout before each drop. Do not try to do this yourself.
9. Keep the reply short: no comments, no explanations, no extra keys."""


def plan_input(analysis: dict, prompt: str, palette: dict) -> dict:
    """Ce vede LLM-ul: brief + secțiuni (cu meanEnergy calculat din energia 10 Hz). Fără beat-uri."""
    vals, rate = analysis["energy"]["values"], analysis["energy"]["rateHz"]
    sections = []
    for s in analysis["sections"]:
        a = int(s["start"] * rate)
        chunk = vals[a:max(a + 1, int(s["end"] * rate))]
        mean = round(sum(chunk) / len(chunk), 2) if chunk else 0.0
        sections.append({**{k: s[k] for k in ("id", "type", "start", "end", "energyLevel")}, "meanEnergy": mean})
    return {"brief": prompt, "bpm": analysis["bpm"], "durationSec": analysis["durationSec"],
            "scenePalette": {k: palette[k] for k in ("primary", "secondary", "accent")}, "sections": sections}


def plan_errors(plan, analysis: dict) -> list[str]:
    """Straturile 2 și 3: show-plan.schema.json, apoi sectionId-urile exact în ordinea din analiză."""
    errs = contracts.errors("show-plan", plan)
    if errs:
        return errs
    want = [s["id"] for s in analysis["sections"]]
    got = [p["sectionId"] for p in plan["sections"]]
    if got != want:
        return [f"sections: sectionIds must be exactly {want} in this order, got {got}"]
    return []


def plan_show(analysis: dict, prompt: str, palette: dict, model: str, usage: list | None = None):
    """→ (plan, showCues, attempts). LLMFailure cu reason din enum-ul fallbackReason."""
    client = _client()
    messages = [{"role": "user", "content": json.dumps(plan_input(analysis, prompt, palette), ensure_ascii=False)}]
    failure = None
    deadline = time.monotonic() + TOTAL_S
    for attempt in (1, 2):
        remaining = deadline - time.monotonic()
        if attempt == 2 and remaining < MIN_RETRY_S:
            log.warning("plan: fără retry, mai rămân %.1f s din %.0f", remaining, TOTAL_S)
            raise failure
        try:
            text = _call(client, model, messages, system=PLAN_SYSTEM, max_tokens=8192, usage=usage,
                         timeout=max(1.0, min(TIMEOUT_S, remaining)))
        except LLMFailure as f:  # eroare de API / timeout: fără retry, direct fallback
            f.attempts = attempt
            raise
        try:
            plan = parse_json(text)
        except ValueError as e:
            failure, errs = LLMFailure("invalid_json", str(e)), [f"<root>: invalid JSON ({e})"]
        else:
            errs = plan_errors(plan, analysis)
            if not errs:
                show = expand(analysis, plan, {"kind": "llm", "prompt": prompt[:300]}, palette)
                errs = contracts.errors("show-cues", show)  # stratul 4: după expand
                if not errs:
                    return plan, show, attempt
            failure = LLMFailure("schema_invalid", "; ".join(errs))
        failure.attempts = attempt
        log.warning("plan attempt %d invalid: %s | raw: %.300r", attempt, errs, text)
        messages += [{"role": "assistant", "content": text or "(empty)"},
                     {"role": "user", "content": "Your reply was not valid. Errors:\n- " + "\n- ".join(errs[:10])
                      + "\nReply again with only the corrected JSON object."}]
    raise failure


def generate_show(analysis: dict, prompt: str, palette: dict | None = None) -> tuple[dict, dict, dict]:
    """→ (plan, showCues, meta). Mereu un show valid: LLM → 1 retry → rules_plan cu meta.fallbackReason."""
    t0 = time.perf_counter()
    palette = palette or DEFAULT_PALETTE

    def ms() -> int:
        return int((time.perf_counter() - t0) * 1000)

    def fallback(meta: dict):
        plan = rules_plan(analysis, palette)
        return plan, expand(analysis, plan, {"kind": "rules", "prompt": prompt[:300]}, palette), \
            {"generator": "rules", "latencyMs": ms(), **meta}

    if not os.environ.get("ANTHROPIC_API_KEY"):
        return fallback({"attempts": 0, "fallbackReason": "no_api_key"})
    n_sections = len(analysis.get("sections", []))
    if n_sections > MAX_LLM_SECTIONS or analysis.get("durationSec", 0) > MAX_TRACK_SEC:
        log.warning("generate_show: track prea lung pentru LLM (%d secțiuni, %.0f s) → reguli",
                    n_sections, analysis.get("durationSec", 0))
        return fallback({"attempts": 0, "fallbackReason": "llm_error"})
    model = os.environ.get("LLM_MODEL_PLAN", "claude-sonnet-5-5")
    usage: list = []
    try:
        plan, show, attempts = plan_show(analysis, prompt, palette, model, usage)
    except LLMFailure as f:
        log.warning("generate_show fallback: %s", f)
        return fallback({"attempts": getattr(f, "attempts", 1), "model": model, "fallbackReason": f.reason})
    finally:
        for u in usage:
            log.info("plan usage: in=%s out=%s", getattr(u, "input_tokens", "?"), getattr(u, "output_tokens", "?"))
    return plan, show, {"generator": "llm", "attempts": attempts, "latencyMs": ms(), "model": model}
