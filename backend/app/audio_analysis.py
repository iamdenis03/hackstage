"""Analiza audio cu librosa → partea de ShowCues fără `cues` și `generator`.

Funcții librosa folosite (toate din documentația oficială): load, get_duration, onset.onset_strength,
beat.beat_track, frames_to_time, time_to_frames, feature.rms, times_like.
Downbeat-urile și secțiunile sunt EURISTICE (librosa nu are downbeat-uri).
"""
from __future__ import annotations

import sys
import time

import librosa
import numpy as np

SR = 22050
HOP = 512
BPM_MIN, BPM_MAX = 75.0, 165.0   # fără bpm_hint, tempo-ul se aduce în plaja asta prin ×2 / ÷2
MIN_BARS = 4                     # segmentele mai scurte se lipesc de vecin
BUILD_BARS = 8                   # un build ține cel mult ultimele 8 măsuri dinaintea unui drop
MAX_SECTIONS = 24                # limita din show-cues.schema.json


def detect_beats(y: np.ndarray, sr: int, bpm_hint: float | None = None):
    """→ (bpm, beat_times, onset_env). Corectează tempo-ul ×2 / ÷2 (față de hint sau de plaja BPM_MIN–BPM_MAX)."""
    onset_env = librosa.onset.onset_strength(y=y, sr=sr, hop_length=HOP)
    tempo, frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr, hop_length=HOP,
                                            start_bpm=bpm_hint or 120.0)
    bpm = float(np.atleast_1d(tempo)[0])
    times = librosa.frames_to_time(frames, sr=sr, hop_length=HOP)

    factor = 1.0
    if bpm > 0:
        if bpm_hint:
            factor = min((0.5, 1.0, 2.0), key=lambda f: abs(bpm * f - bpm_hint))
        elif bpm < BPM_MIN:
            factor = 2.0
        elif bpm > BPM_MAX:
            factor = 0.5
    if factor == 2.0 and len(times) >= 2:
        mids = (times[:-1] + times[1:]) / 2
        times = np.sort(np.concatenate([times, mids]))
    elif factor == 0.5 and len(times) >= 2:
        # Păstrează faza (pară/impară) cu onset_strength mai mare.
        strength = _onset_at(onset_env, times, sr)
        phase = int(np.argmax([strength[p::2].mean() for p in (0, 1)]))
        times = times[phase::2]
    bpm *= factor
    return float(np.clip(bpm, 60, 200)), times, onset_env


def _onset_at(onset_env: np.ndarray, times: np.ndarray, sr: int) -> np.ndarray:
    idx = librosa.time_to_frames(times, sr=sr, hop_length=HOP)
    return onset_env[np.clip(idx, 0, len(onset_env) - 1)]


def energy_10hz(y: np.ndarray, sr: int, duration: float) -> np.ndarray:
    """RMS pe grilă fixă de 0,1 s (round(duration*10) valori), normalizat la p99, în [0, 1]."""
    rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=HOP)[0]
    t = librosa.times_like(rms, sr=sr, hop_length=HOP)
    grid = np.arange(int(round(duration * 10))) / 10.0
    vals = np.interp(grid, t, rms)
    ref = np.percentile(vals, 99) if len(vals) else 0.0
    return np.clip(vals / ref, 0.0, 1.0) if ref > 0 else np.zeros_like(vals)


def heuristic_downbeats(beat_times: np.ndarray, onset_env: np.ndarray, sr: int) -> np.ndarray:
    """Fiecare al 4-lea beat; faza 0–3 = cea cu media onset_strength maximă."""
    if len(beat_times) < 4:
        return beat_times[:1]
    strength = _onset_at(onset_env, beat_times, sr)
    phase = int(np.argmax([strength[p::4].mean() for p in range(4)]))
    return beat_times[phase::4]


def heuristic_sections(downbeats: np.ndarray, energy: np.ndarray, duration: float) -> list[dict]:
    """Energia medie pe bare → low/mid/high cu praguri relative (p5 + 30% / 70% din plaja p5–p95),
    segmente scurte lipite, apoi etichete intro / build / drop / breakdown / outro."""
    edges = [0.0] + [float(d) for d in downbeats[1:] if 0 < d < duration] + [duration]
    if len(edges) < 3:
        return [_section(0, 0.0, duration, "intro", "mid")]
    bars = []
    for a, b in zip(edges[:-1], edges[1:]):
        seg = energy[int(a * 10):max(int(b * 10), int(a * 10) + 1)]
        bars.append(float(seg.mean()) if len(seg) else 0.0)
    bars = np.array(bars)
    p5, p95 = np.percentile(bars, 5), np.percentile(bars, 95)
    lo, hi = p5 + 0.3 * (p95 - p5), p5 + 0.7 * (p95 - p5)
    levels = ["high" if e >= hi else "low" if e < lo else "mid" for e in bars] if p95 > p5 else ["mid"] * len(bars)

    # segmente = [prima bară, ultima bară + 1, nivel]
    segs: list[list] = []
    for i, lvl in enumerate(levels):
        if segs and segs[-1][2] == lvl:
            segs[-1][1] = i + 1
        else:
            segs.append([i, i + 1, lvl])
    segs = _merge_short(segs)
    while len(segs) > MAX_SECTIONS:
        segs = _merge_short(segs, min_bars=min(s[1] - s[0] for s in segs) + 1)

    labeled: list[list] = []  # [prima bară, ultima bară + 1, tip, nivel]
    spare = MAX_SECTIONS - len(segs)  # fiecare build tăiat adaugă o secțiune
    for k, (a, b, lvl) in enumerate(segs):
        nxt = segs[k + 1][2] if k + 1 < len(segs) else None
        if lvl == "high":
            labeled.append([a, b, "drop", lvl])
        elif k == 0:
            labeled.append([a, b, "intro", lvl])
        elif k == len(segs) - 1:
            labeled.append([a, b, "outro", lvl])
        elif lvl == "mid" and nxt == "high":
            # Build = doar ultimele BUILD_BARS măsuri dinaintea drop-ului; o parte calmă lungă (ex. vocea filtrată
            # din mijlocul unei piese house) ar pulsa altfel pe fiecare beat minute întregi.
            cut = b - BUILD_BARS
            if cut - a >= MIN_BARS and spare > 0:
                spare -= 1
                labeled.append([a, cut, "breakdown", lvl])
                labeled.append([cut, b, "build", lvl])
            else:
                labeled.append([a, b, "build", lvl])
        else:
            labeled.append([a, b, "breakdown", lvl])

    merged: list[list] = []  # breakdown low + breakdown mid vecine = o singură secțiune (nivelul celei mai lungi)
    for seg in labeled:
        prev = merged[-1] if merged else None
        if prev and prev[2] == seg[2] == "breakdown":
            if seg[1] - seg[0] > prev[1] - prev[0]:
                prev[3] = seg[3]
            prev[1] = seg[1]
        else:
            merged.append(seg)
    return [_section(k, edges[a], edges[b], kind, lvl) for k, (a, b, kind, lvl) in enumerate(merged)]


def _merge_short(segs: list[list], min_bars: int = MIN_BARS) -> list[list]:
    segs = [s[:] for s in segs]
    while len(segs) > 1:
        lengths = [b - a for a, b, _ in segs]
        k = int(np.argmin(lengths))
        if lengths[k] >= min_bars:
            break
        j = k - 1 if k > 0 else k + 1          # lipit de segmentul anterior (sau următorul, dacă e primul)
        a, b = min(segs[k][0], segs[j][0]), max(segs[k][1], segs[j][1])
        segs[j] = [a, b, segs[j][2]]
        del segs[k]
        merged = [segs[0]]                       # vecinii cu același nivel devin un segment
        for s in segs[1:]:
            if s[2] == merged[-1][2]:
                merged[-1][1] = s[1]
            else:
                merged.append(s)
        segs = merged
    return segs


def _section(k: int, start: float, end: float, kind: str, level: str) -> dict:
    return {"id": f"sec-{k}", "type": kind, "start": round(start, 3), "end": round(end, 3), "energyLevel": level}


def analyze(path: str, track_id: str, bpm_hint: float | None = None) -> dict:
    """→ ShowCues fără `cues` și `generator`."""
    y, sr = librosa.load(path, sr=SR, mono=True)
    duration = float(librosa.get_duration(y=y, sr=sr))
    bpm, beats, onset_env = detect_beats(y, sr, bpm_hint)
    downbeats = heuristic_downbeats(beats, onset_env, sr)
    energy = energy_10hz(y, sr, duration)
    return {
        "version": "1.0",
        "trackId": track_id,
        "durationSec": round(duration, 3),
        "bpm": round(bpm, 2),
        "beats": [round(float(t), 3) for t in beats],
        "downbeats": [round(float(t), 3) for t in downbeats],
        "energy": {"rateHz": 10, "values": [round(float(v), 3) for v in energy]},
        "sections": heuristic_sections(downbeats, energy, duration),
    }


def sections_table(analysis: dict) -> str:
    rows = [f"{'id':<7}{'tip':<11}{'nivel':<6}{'start':>8}{'end':>8}"]
    for s in analysis["sections"]:
        rows.append(f"{s['id']:<7}{s['type']:<11}{s['energyLevel']:<6}{s['start']:>8.2f}{s['end']:>8.2f}")
    return "\n".join(rows)


if __name__ == "__main__":
    # python -m app.audio_analysis melodie.mp3 [bpm_hint]
    t0 = time.perf_counter()
    a = analyze(sys.argv[1], "cli", float(sys.argv[2]) if len(sys.argv) > 2 else None)
    print(f"bpm={a['bpm']}  durata={a['durationSec']}s  beats={len(a['beats'])}  "
          f"downbeats={len(a['downbeats'])}  timp={time.perf_counter() - t0:.1f}s")
    print(sections_table(a))
