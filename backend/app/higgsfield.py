"""Avatarul artistului pentru Show Promo, prin Higgsfield API (Seedance 2.0 · reference-to-video).

Poze cu artistul + un fragment din melodie (≤ 15 s) → clip video cu artistul „cântând”, pe fundal verde,
pe care front-end-ul îl pune pe scenă (chroma key) și pe ecranul central. Generarea durează minute,
deci rulează ÎNAINTE de demo, din linie de comandă; în demo se încarcă doar clipul rezultat.

Doar ce scrie în docs.higgsfield.ai (citit 12 dec 2026):
- auth: `Authorization: Key {HF_API_KEY_ID}:{HF_API_KEY_SECRET}`
- upload: POST /files/generate-upload-url {content_type} → {public_url, upload_url, upload_headers}; PUT pe upload_url
  (fără cheile noastre). Tipuri: image/jpeg|png|webp, audio/wav, video/mp4.
- generare: POST /bytedance/seedance-2.0/reference-to-video {prompt, image_urls ≤9, audio_urls ≤3 (2–15 s),
  duration 4–15, aspect_ratio, resolution} → {status, request_id, status_url}
- stări: queued, in_progress (în curs); completed, failed, nsfw, canceled (finale). completed → video.url
Prețul pe apel NU e publicat în documentație (e în consolă); nu l-am măsurat.

Consimțământ: fără `--consent` nu pornește. Lângă clip se scrie `{out}.consent.json` (cine, când, ce poze).

CLI:
  python -m app.higgsfield --photos a.jpg b.jpg --song media/x.mp3 --start 47.5 --duration 10 \
      --consent "Nume Artist, acord scris din 12.12.2026" --out media/avatars/artist.mp4
"""
from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import os
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path

import httpx

API = "https://api.higgsfield.ai"
MODEL_PATH = "/bytedance/seedance-2.0/reference-to-video"
TERMINAL_FAIL = {"failed", "nsfw", "canceled"}
IMAGE_TYPES = {".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp"}
MAX_IMAGES = 9
MIN_SEC, MAX_SEC = 4, 15          # duration la Seedance 2.0
MIN_AUDIO_SEC = 2                  # audio de referință: 2–15 s
DEFAULT_PROMPT = (
    "The performer from the reference photos sings this song live, full body from head to toe, standing still "
    "in the centre of the frame, facing the camera, mouth in sync with the reference audio, expressive "
    "performance with a handheld microphone. Solid flat chroma-key green background (#00b140), even lighting, "
    "no stage, no props, no text, static locked-off camera."
)


class HiggsfieldError(RuntimeError):
    pass


def _credentials() -> str:
    try:
        from dotenv import load_dotenv  # același .env ca llm.py
        load_dotenv(Path(__file__).resolve().parents[2] / ".env")
    except ImportError:
        pass
    key_id = os.environ.get("HF_API_KEY_ID", "").strip()
    secret = os.environ.get("HF_API_KEY_SECRET", "").strip()
    if not key_id or not secret:
        raise HiggsfieldError("lipsesc HF_API_KEY_ID / HF_API_KEY_SECRET în .env (cheie din console.higgsfield.ai)")
    return f"Key {key_id}:{secret}"


def make_client(transport: httpx.BaseTransport | None = None, auth: str | None = None) -> httpx.Client:
    return httpx.Client(
        base_url=API,
        headers={"Authorization": auth or _credentials()},
        timeout=httpx.Timeout(60.0),
        transport=transport,
    )


def make_external(transport: httpx.BaseTransport | None = None) -> httpx.Client:
    """Client FĂRĂ cheile noastre: URL-ul presemnat de upload și CDN-ul de unde descărcăm clipul."""
    return httpx.Client(timeout=httpx.Timeout(300.0), follow_redirects=True, transport=transport)


def upload(client: httpx.Client, ext: httpx.Client, data: bytes, content_type: str) -> str:
    """Urcă un fișier în stocarea Higgsfield; întoarce public_url (bun ca input pentru model)."""
    r = client.post("/files/generate-upload-url", json={"content_type": content_type})
    _check(r, "generate-upload-url")
    info = r.json()
    # URL presemnat: fără Authorization (documentația cere explicit să nu trimitem cheile acolo).
    put = ext.put(info["upload_url"], content=data, headers=info.get("upload_headers") or {"Content-Type": content_type})
    _check(put, "upload PUT")
    return info["public_url"]


def song_clip_wav(song: Path, start: float, duration: float) -> bytes:
    """Fragmentul din melodie (WAV, rata originală) folosit ca referință audio: același segment ca în teaser."""
    import io

    import librosa
    import soundfile as sf

    y, sr = librosa.load(str(song), sr=None, mono=True, offset=float(start), duration=float(duration))
    if len(y) < sr * MIN_AUDIO_SEC:
        raise HiggsfieldError(f"fragmentul audio are {len(y) / sr:.1f} s; Seedance cere 2–15 s")
    buf = io.BytesIO()
    sf.write(buf, y, sr, format="WAV", subtype="PCM_16")
    return buf.getvalue()


def build_payload(image_urls: list[str], audio_url: str, duration: int, aspect: str, resolution: str,
                  prompt: str = DEFAULT_PROMPT) -> dict:
    if not 1 <= len(image_urls) <= MAX_IMAGES:
        raise HiggsfieldError(f"Seedance primește 1–{MAX_IMAGES} poze (ai dat {len(image_urls)})")
    if not MIN_SEC <= duration <= MAX_SEC:
        raise HiggsfieldError(f"durata trebuie să fie {MIN_SEC}–{MAX_SEC} s (ai dat {duration})")
    if aspect not in {"16:9", "4:3", "1:1", "3:4", "9:16", "21:9"}:
        raise HiggsfieldError(f"aspect_ratio nesuportat: {aspect}")
    if resolution not in {"480p", "720p", "1080p", "4k"}:
        raise HiggsfieldError(f"resolution nesuportat: {resolution}")
    return {
        "prompt": prompt,
        "image_urls": image_urls,
        "audio_urls": [audio_url],
        "duration": duration,
        "aspect_ratio": aspect,
        "resolution": resolution,
    }


def submit(client: httpx.Client, payload: dict) -> dict:
    r = client.post(MODEL_PATH, json=payload, headers={"Idempotency-Key": str(uuid.uuid4())})
    _check(r, "submit")
    body = r.json()
    if not body.get("status_url"):
        raise HiggsfieldError(f"răspuns fără status_url: {body}")
    return body


def wait(client: httpx.Client, status_url: str, *, timeout_s: float = 900, interval_s: float = 5,
         sleep=time.sleep, on_status=None) -> dict:
    """Polling pe status_url până la o stare finală. completed → răspunsul; altfel HiggsfieldError."""
    waited = 0.0
    while True:
        r = client.get(status_url)
        _check(r, "status")
        body = r.json()
        st = body.get("status")
        if on_status:
            on_status(st, waited)
        if st == "completed":
            if not (body.get("video") or {}).get("url"):
                raise HiggsfieldError(f"completed fără video.url: {body}")
            return body
        if st in TERMINAL_FAIL:
            raise HiggsfieldError(f"generarea s-a terminat cu „{st}”: {body.get('error') or body}")
        if waited >= timeout_s:
            raise HiggsfieldError(f"nicio stare finală după {timeout_s:.0f} s (ultima: {st}); request_id {body.get('request_id')}")
        sleep(interval_s)
        waited += interval_s


def _check(r: httpx.Response, what: str) -> None:
    if r.status_code >= 400:
        raise HiggsfieldError(f"{what}: HTTP {r.status_code} {r.text[:300]}")


def make_avatar(photos: list[Path], song: Path, start: float, duration: int, out: Path, consent: str, *,
                aspect: str = "9:16", resolution: str = "720p", prompt: str = DEFAULT_PROMPT,
                client: httpx.Client | None = None, ext: httpx.Client | None = None,
                sleep=time.sleep, log=print) -> dict:
    """Pozele + fragmentul [start, start+duration] din melodie → clip mp4 în `out` + `{out}.consent.json`."""
    if not consent or len(consent.strip()) < 5:
        raise HiggsfieldError("fără acordul artistului nu generez avatarul (--consent \"nume, ce acord, data\")")
    for p in photos:
        if p.suffix.lower() not in IMAGE_TYPES:
            raise HiggsfieldError(f"{p.name}: doar jpg/png/webp")
    own = client is None
    client = client or make_client()
    own_ext = ext is None
    ext = ext or make_external()
    t0 = time.monotonic()
    try:
        image_urls = []
        for p in photos:
            image_urls.append(upload(client, ext, p.read_bytes(), IMAGE_TYPES[p.suffix.lower()]))
            log(f"poză urcată: {p.name}")
        audio_url = upload(client, ext, song_clip_wav(song, start, duration), "audio/wav")
        log(f"fragment audio urcat: {start:.2f}–{start + duration:.2f} s")
        payload = build_payload(image_urls, audio_url, duration, aspect, resolution, prompt)
        job = submit(client, payload)
        log(f"request_id {job.get('request_id')} · {job.get('status')}")
        done = wait(client, job["status_url"], sleep=sleep,
                    on_status=lambda st, s: log(f"  {st} · {s:.0f} s"))
        video = ext.get(done["video"]["url"])  # CDN, fără cheile noastre
        _check(video, "download")
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(video.content)
    finally:
        if own:
            client.close()
        if own_ext:
            ext.close()
    record = {
        "clip": out.name,
        "consent": consent.strip(),
        "recordedAt": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "photosSha1": [hashlib.sha1(p.read_bytes()).hexdigest() for p in photos],
        "song": song.name,
        "songStartSec": start,
        "durationSec": duration,
        "model": MODEL_PATH.strip("/"),
        "requestId": done.get("request_id"),
        "elapsedSec": round(time.monotonic() - t0, 1),
    }
    Path(f"{out}.consent.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
    return record


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Avatar Show Promo prin Higgsfield (Seedance 2.0)")
    ap.add_argument("--photos", nargs="+", required=True, type=Path)
    ap.add_argument("--song", required=True, type=Path)
    ap.add_argument("--start", required=True, type=float, help="secunda din melodie (= începutul teaserului)")
    ap.add_argument("--duration", type=int, default=10, help="4–15 s")
    ap.add_argument("--aspect", default="9:16")
    ap.add_argument("--resolution", default="720p")
    ap.add_argument("--consent", required=True, help="cine și-a dat acordul, cum și când")
    ap.add_argument("--out", required=True, type=Path)
    ap.add_argument("--prompt", default=DEFAULT_PROMPT)
    a = ap.parse_args(argv)
    try:
        rec = make_avatar(a.photos, a.song, a.start, a.duration, a.out, a.consent,
                          aspect=a.aspect, resolution=a.resolution, prompt=a.prompt)
    except HiggsfieldError as e:
        print(f"EROARE: {e}")
        return 1
    print(f"gata: {a.out} în {rec['elapsedSec']} s · acord în {a.out}.consent.json")
    print(f"în panou: Show Promo → avatar → „clipul începe la” {a.start}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
