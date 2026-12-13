"""Clientul Higgsfield (Show Promo) pe un server fals: fără rețea, fără cheie, fără bani."""
import json

import httpx
import numpy as np
import pytest
import soundfile as sf

from app import higgsfield as hf


def fake_api(final_status="completed", polls_before_done=2):
    """Întoarce (transport API, transport extern, jurnal de cereri)."""
    log = []
    state = {"polls": 0, "uploads": 0}

    def api(req: httpx.Request):
        log.append(("api", req.method, req.url.path, req.headers.get("authorization"), req.content))
        if req.url.path == "/files/generate-upload-url":
            state["uploads"] += 1
            ct = json.loads(req.content)["content_type"]
            n = state["uploads"]
            return httpx.Response(200, json={
                "public_url": f"https://cdn.test/in/{n}", "upload_url": f"https://store.test/put/{n}",
                "content_type": ct, "upload_headers": {"Content-Type": ct, "x-amz-tagging": "retention=temporary"}})
        if req.url.path == hf.MODEL_PATH:
            return httpx.Response(200, json={"status": "queued", "request_id": "r1",
                                             "status_url": "https://api.higgsfield.ai/requests/r1/status"})
        if req.url.path == "/requests/r1/status":
            state["polls"] += 1
            if state["polls"] <= polls_before_done:
                return httpx.Response(200, json={"status": "in_progress", "request_id": "r1"})
            if final_status == "completed":
                return httpx.Response(200, json={"status": "completed", "request_id": "r1",
                                                 "video": {"url": "https://cdn.test/out.mp4"}})
            return httpx.Response(200, json={"status": final_status, "request_id": "r1", "error": "x"})
        return httpx.Response(404)

    def ext(req: httpx.Request):
        log.append(("ext", req.method, str(req.url), req.headers.get("authorization"), b""))
        if req.method == "PUT":
            return httpx.Response(200)
        if str(req.url) == "https://cdn.test/out.mp4":
            return httpx.Response(200, content=b"\x00\x00\x00\x18ftypmp42" + b"0" * 100)
        return httpx.Response(404)

    return httpx.MockTransport(api), httpx.MockTransport(ext), log


@pytest.fixture
def photos(tmp_path):
    ps = []
    for i in range(2):
        p = tmp_path / f"artist{i}.jpg"
        p.write_bytes(b"\xff\xd8\xff" + bytes([i]) * 50)
        ps.append(p)
    return ps


@pytest.fixture
def song(tmp_path):
    sr = 22050
    t = np.arange(sr * 20) / sr
    p = tmp_path / "song.wav"
    sf.write(p, 0.2 * np.sin(2 * np.pi * 220 * t), sr)
    return p


def run(photos, song, tmp_path, **kw):
    api_t, ext_t, log = fake_api(**kw)
    client = hf.make_client(transport=api_t, auth="Key id:secret")
    ext = hf.make_external(transport=ext_t)
    out = tmp_path / "avatars" / "artist.mp4"
    rec = hf.make_avatar(photos, song, 5.0, 10, out, "Artist X, acord scris 12.12.2026",
                         client=client, ext=ext, sleep=lambda s: None, log=lambda m: None)
    return rec, out, log


def test_full_flow_writes_clip_and_consent(photos, song, tmp_path):
    rec, out, log = run(photos, song, tmp_path)
    assert out.read_bytes().startswith(b"\x00\x00\x00\x18ftyp")
    sidecar = json.loads((tmp_path / "avatars" / "artist.mp4.consent.json").read_text(encoding="utf-8"))
    assert sidecar["consent"].startswith("Artist X") and len(sidecar["photosSha1"]) == 2
    assert sidecar["requestId"] == "r1" and rec["songStartSec"] == 5.0
    submit = next(c for c in log if c[0] == "api" and c[2] == hf.MODEL_PATH)
    body = json.loads(submit[4])
    assert body["image_urls"] == ["https://cdn.test/in/1", "https://cdn.test/in/2"]
    assert body["audio_urls"] == ["https://cdn.test/in/3"]
    assert body["duration"] == 10 and body["aspect_ratio"] == "9:16" and "green" in body["prompt"]


def test_keys_never_sent_to_presigned_or_cdn(photos, song, tmp_path):
    _, _, log = run(photos, song, tmp_path)
    assert all(c[3] == "Key id:secret" for c in log if c[0] == "api")
    ext_calls = [c for c in log if c[0] == "ext"]
    assert len(ext_calls) == 4 and all(c[3] is None for c in ext_calls)  # 3 PUT + 1 download


@pytest.mark.parametrize("status", ["failed", "nsfw", "canceled"])
def test_terminal_failures_raise_and_write_nothing(photos, song, tmp_path, status):
    with pytest.raises(hf.HiggsfieldError, match=status):
        run(photos, song, tmp_path, final_status=status)
    assert not (tmp_path / "avatars" / "artist.mp4").exists()


def test_consent_required(photos, song, tmp_path):
    with pytest.raises(hf.HiggsfieldError, match="acordul"):
        hf.make_avatar(photos, song, 0, 10, tmp_path / "a.mp4", "  ", client=object(), ext=object())


def test_payload_limits():
    with pytest.raises(hf.HiggsfieldError):
        hf.build_payload([], "a", 10, "9:16", "720p")
    with pytest.raises(hf.HiggsfieldError):
        hf.build_payload(["i"] * 10, "a", 10, "9:16", "720p")
    with pytest.raises(hf.HiggsfieldError):
        hf.build_payload(["i"], "a", 16, "9:16", "720p")
    with pytest.raises(hf.HiggsfieldError):
        hf.build_payload(["i"], "a", 10, "2:1", "720p")
    assert hf.build_payload(["i"], "a", 4, "16:9", "1080p")["duration"] == 4


def test_song_clip_is_exact_segment(song):
    import io
    y, sr = sf.read(io.BytesIO(hf.song_clip_wav(song, 5.0, 10)))
    assert sr == 22050 and abs(len(y) / sr - 10.0) < 0.01
    with pytest.raises(hf.HiggsfieldError, match="2–15"):
        hf.song_clip_wav(song, 19.5, 10)  # rămâne 0,5 s


def test_missing_keys_message(monkeypatch):
    monkeypatch.setenv("HF_API_KEY_ID", "")
    monkeypatch.setenv("HF_API_KEY_SECRET", "")  # load_dotenv nu suprascrie variabile deja setate
    with pytest.raises(hf.HiggsfieldError, match="HF_API_KEY_ID"):
        hf._credentials()
