"""Contractul StageGeometry: mock-urile din shared/mocks trec schemele."""
import json

from app import contracts
from app.main import MOCKS


def test_geometry_mock_valid():
    doc = json.loads((MOCKS / "stage-geometry.example.json").read_text(encoding="utf-8"))
    assert contracts.errors("stage-geometry", doc) == []


def test_geometry_scene_mock_valid():
    doc = json.loads((MOCKS / "scene-config.geometry.example.json").read_text(encoding="utf-8"))
    assert contracts.errors("scene-config", doc) == []
