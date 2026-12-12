"""LLM-ul din produs. D3: poză → clasificare pe enum-uri → SceneConfig din template.

Validare pe $defs/photoClassification → 1 retry cu erorile → fallback pe template stage-medium.
Fără ANTHROPIC_API_KEY → fallback direct, fără apel. (D4: generate_show / PLAN_SYSTEM.)
"""
from __future__ import annotations

import base64
import io
import json
import logging
import os
import re
import time
from pathlib import Path

from dotenv import load_dotenv
from PIL import Image, ImageOps

from app import contracts
from app.scene_templates import build_scene

load_dotenv(Path(__file__).resolve().parents[2] / ".env")  # nu suprascrie variabilele deja setate

log = logging.getLogger("uvicorn.error")
MAX_SIDE = 1568
TIMEOUT_S = 20.0
API_MEDIA = {"JPEG": "image/jpeg", "PNG": "image/png", "WEBP": "image/webp", "GIF": "image/gif"}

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


def _call(client, model: str, messages: list[dict]) -> str:
    import anthropic
    try:
        resp = client.beta.messages.create(
            model=model, max_tokens=2048, system=CLASSIFY_SYSTEM, messages=messages,
            output_config={"effort": "low"},  # clasificare simplă; încape în 20 s
            betas=["server-side-fallback-2026-07-01"], fallbacks="default",
        )
    except anthropic.APITimeoutError as e:
        raise LLMFailure("timeout", str(e)) from e
    except anthropic.APIError as e:
        raise LLMFailure("llm_error", f"{type(e).__name__}: {e}") from e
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
