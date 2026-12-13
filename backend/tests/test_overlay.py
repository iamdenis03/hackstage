"""Proiecția pinhole și desenul geometriei peste poză."""
import io
import math

import pytest
from PIL import Image

from app import overlay
from geometry_data import DET, png

CAM = {"position": [0, 1.7, -10], "target": [0, 1.7, 0], "fovDeg": 60}


def test_project_center_and_offset():
    assert overlay.project([0, 1.7, 0], CAM, 800, 600) == pytest.approx((400, 300))
    k = 300 / math.tan(math.radians(30))
    # din public (privind spre +Z, y în sus, sistem drept) +X apare în STÂNGA imaginii
    assert overlay.project([1, 1.7, 0], CAM, 800, 600) == pytest.approx((400 - k / 10, 300))


def test_project_behind_camera():
    assert overlay.project([0, 1.7, -20], CAM, 800, 600) is None


def test_project_portrait():  # Review Focus 3
    k = 400 / math.tan(math.radians(30))
    assert overlay.project([0, 2.7, 0], CAM, 600, 800) == pytest.approx((300, 400 - k / 10))


def test_draw_overlay_size_and_marks():
    out = Image.open(io.BytesIO(overlay.draw_overlay(png(800, 600), DET)))
    assert out.size == (800, 600)
    colors = {c for _, c in out.convert("RGB").getcolors(800 * 600)}
    assert (255, 43, 214) in colors and (0, 229, 255) in colors  # rânduri (magenta) și ecran (cyan) desenate
