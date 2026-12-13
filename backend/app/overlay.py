"""Desenul geometriei estimate peste poză (bucla de corectură, varianta 1 din spec).

Proiecție pinhole din camera estimată (fovDeg = FOV vertical); muchiile cu un capăt în spatele camerei nu se desenează.
Culori pe tip; eticheta „#pc-N” lângă fiecare piesă, ca modelul să poată numi piesa pe care o corectează.
"""
from __future__ import annotations

import io
import math

from PIL import Image, ImageDraw, ImageEnhance

COLORS = {"deck": "#ffffff", "ramp": "#ffffff", "stairs": "#ffffff", "truss": "#ffd400", "truss-arc": "#ffd400",
          "tower": "#ff8a00", "roof": "#ff8a00", "line-array": "#ff8a00", "screen": "#00e5ff", "row": "#ff2bd6"}
EDGES = [(0, 1), (1, 3), (3, 2), (2, 0), (4, 5), (5, 7), (7, 6), (6, 4), (0, 4), (1, 5), (2, 6), (3, 7)]


def _sub(a, b):
    return [a[i] - b[i] for i in range(3)]


def _dot(a, b):
    return sum(a[i] * b[i] for i in range(3))


def _cross(a, b):
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def _norm(a):
    n = math.sqrt(_dot(a, a)) or 1.0
    return [x / n for x in a]


def project(p: list[float], camera: dict, w: int, h: int) -> tuple[float, float] | None:
    pos = camera["position"]
    f = _norm(_sub(camera["target"], pos))
    r = _norm(_cross(f, [0, 1, 0]))
    u = _cross(r, f)
    d = _sub(p, pos)
    xc, yc, zc = _dot(d, r), _dot(d, u), _dot(d, f)
    if zc <= 0.05:
        return None
    k = (h / 2) / math.tan(math.radians(camera["fovDeg"]) / 2)
    return w / 2 + k * xc / zc, h / 2 - k * yc / zc


def _box(piece: dict) -> list[list[float]]:
    """Cele 8 colțuri: indice = bx + 2·bz + 4·by (bx, bz, by ∈ {0, 1})."""
    (px, py, pz), (sw, sh, sd) = piece["position"], piece["size"]
    y0 = py - sh if piece["kind"] == "roof" else py  # roof: position = centrul feței de sus
    a = math.radians(piece.get("rotY", 0))
    out = []
    for by in (0, 1):
        for bz in (0, 1):
            for bx in (0, 1):
                x, z = (bx - 0.5) * sw, (bz - 0.5) * sd
                out.append([px + x * math.cos(a) + z * math.sin(a), y0 + by * sh, pz - x * math.sin(a) + z * math.cos(a)])
    return out


def _arc(piece: dict, n: int = 8) -> list[list[float]]:
    a, b, rise = piece["from"], piece["to"], piece["rise"]
    return [[a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]) + 4 * rise * t * (1 - t), a[2] + t * (b[2] - a[2])]
            for t in (i / n for i in range(n + 1))]


def draw_overlay(image_bytes: bytes, detection: dict) -> bytes:
    img = ImageEnhance.Brightness(Image.open(io.BytesIO(image_bytes)).convert("RGB")).enhance(0.6)
    w, h = img.size
    draw = ImageDraw.Draw(img)
    cam = detection["camera"]
    width = max(2, round(w / 400))

    def line(pts, color, wd=width):
        proj = [project(p, cam, w, h) for p in pts]
        for a, b in zip(proj, proj[1:]):
            if a and b:
                draw.line([a, b], fill=color, width=wd)
        return next((q for q in proj if q), None)

    def label(at, text, color):
        if at:
            draw.text((at[0] + 4, at[1] - 12), text, fill=color)

    for p in detection["pieces"]:
        color = COLORS[p["kind"]]
        if p["kind"] in ("truss", "truss-arc"):
            pts = _arc(p) if p["kind"] == "truss-arc" else [p["from"], p["to"]]
            label(line(pts, color, width + 1), f"#{p['id']}", color)
            continue
        c = _box(p)
        for i, j in EDGES:
            line([c[i], c[j]], color)
        label(project(c[4], cam, w, h), f"#{p['id']}", color)

    for s in detection["screens"]["items"]:
        (x, y, z), (sw, sh) = s["position"], s["size"]
        rect = [[x - sw / 2, y - sh / 2, z], [x + sw / 2, y - sh / 2, z], [x + sw / 2, y + sh / 2, z],
                [x - sw / 2, y + sh / 2, z], [x - sw / 2, y - sh / 2, z]]
        label(line(rect, COLORS["screen"]), f"#{s['id']}", COLORS["screen"])

    for i, row in enumerate(detection["fixtureRows"]):
        a, b, n = row["from"], row["to"], row["count"]
        label(line([a, b], COLORS["row"]), f"#row-{i}", COLORS["row"])
        for t in ([0.5] if n == 1 else [k / (n - 1) for k in range(n)]):
            q = project([a[m] + t * (b[m] - a[m]) for m in range(3)], cam, w, h)
            if q:
                draw.ellipse([q[0] - 3 * width, q[1] - 3 * width, q[0] + 3 * width, q[1] + 3 * width], fill=COLORS["row"])

    buf = io.BytesIO()
    img.save(buf, "PNG")
    return buf.getvalue()
