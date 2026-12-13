"""Modul geometrie: validare de bun-simț, derivarea SceneConfig, bucla detectare → corectură (client fals)."""
import pytest

from app import contracts, geometry
from geometry_data import (DET, RISER_AT_Y_1, ROW_BEAM, ROW_WASH, TOWER_AT_X_100, TOWER_AT_Y_MINUS_1,
                           TRUSS_THROUGH_CENTER_SCREEN, with_piece)


def test_derive_valid():
    assert geometry.detection_errors(DET) == []
    sc = geometry.derive_scene("x", DET)
    assert contracts.errors("scene-config", sc) == []
    assert contracts.errors("stage-geometry", geometry.to_geometry(DET)) == []


def test_beam_cap_and_fixture_cap():  # Review Focus 4
    det = {**DET, "fixtureRows": [{**ROW_BEAM, "count": 12}] * 3 + [{**ROW_WASH, "count": 12}] * 2}
    sc = geometry.derive_scene("x", det)
    assert sum(f["type"] == "beam" for f in sc["fixtures"]) <= 24 and len(sc["fixtures"]) <= 32
    assert contracts.errors("scene-config", sc) == []


def test_adds_floor_and_sides_when_missing():
    groups = {f["group"] for f in geometry.derive_scene("x", DET)["fixtures"]}
    assert {"floor", "sides"} <= groups


def test_no_main_deck():
    det = {**DET, "pieces": [p for p in DET["pieces"] if p["kind"] != "deck"] + [RISER_AT_Y_1]}
    assert any("y=0" in e for e in geometry.detection_errors(det))


def test_below_floor_and_out_of_bounds():
    assert geometry.detection_errors(with_piece(DET, TOWER_AT_Y_MINUS_1))
    assert geometry.detection_errors(with_piece(DET, TOWER_AT_X_100))


def test_truss_through_screen():
    assert any("screen" in e for e in geometry.detection_errors(with_piece(DET, TRUSS_THROUGH_CENTER_SCREEN)))


def test_camera_must_face_stage():
    assert geometry.detection_errors({**DET, "camera": {**DET["camera"], "position": [0, 4, 5]}})


@pytest.mark.parametrize("bad", [{}, {**DET, "pieces": []}, {**DET, "extra": 1}])
def test_schema_errors(bad):
    assert geometry.detection_errors(bad)


# ---------------------------------------------------------------- bucla (Task 4), client fals
import json  # noqa: E402

from app.scene_templates import build_scene  # noqa: E402
from geometry_data import png  # noqa: E402
from test_scene import fake  # noqa: E402,F401  (fixture)


def test_geometry_ok_stops_on_ok(fake):
    client = fake(json.dumps(DET), json.dumps({**DET, "status": "ok"}))
    sc, geo, meta, ov = geometry.scene_geometry("x", png(400, 300))
    assert meta["generator"] == "llm" and meta["iterations"] == 1 and len(ov) == 2
    assert contracts.errors("stage-geometry", geo) == [] and len(client.calls) == 2
    assert contracts.errors("scene-config", sc) == []


def test_loop_bounded_when_never_ok(fake, monkeypatch):  # Review Focus 2
    monkeypatch.setattr(geometry, "GEOM_ITER", 2)
    client = fake(*[json.dumps({**DET, "status": "adjusted"})] * 3)
    _, _, meta, ov = geometry.scene_geometry("x", png())
    assert meta["iterations"] == 2 and len(client.calls) == 3 and len(ov) == 3


def test_invalid_refine_keeps_previous(fake):
    fake(json.dumps(DET), "nu e json")
    _, geo, meta, _ = geometry.scene_geometry("x", png())
    assert geo == geometry.to_geometry(DET) and meta["generator"] == "llm"


def test_dark_photo_falls_back_to_preset(fake):  # Review Focus 1
    bad = json.dumps({**DET, "pieces": [RISER_AT_Y_1]})
    fake(bad, bad)
    sc, geo, meta, ov = geometry.scene_geometry("x", png())
    assert geo is None and ov == [] and meta["fallbackReason"] == "schema_invalid" and sc == build_scene("x")


def test_no_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    sc, geo, meta, _ = geometry.scene_geometry("x", png())
    assert geo is None and meta["fallbackReason"] == "no_api_key" and sc == build_scene("x")


def test_time_cap_skips_refine(fake, monkeypatch):
    monkeypatch.setattr(geometry, "GEOM_TOTAL_S", 0.0)
    client = fake(json.dumps(DET))
    _, _, meta, _ = geometry.scene_geometry("x", png())
    assert meta["iterations"] == 0 and len(client.calls) == 1


# ---------------------------------------------------------------- review final
TRUSS_WITH_SIZE = {"id": "pc-60", "kind": "truss", "from": [-6, 8, 1], "to": [6, 8, 1], "size": [0.4, 0.4, 12]}


def test_truss_with_size_does_not_crash():
    det = with_piece(DET, TRUSS_WITH_SIZE)
    assert geometry.detection_errors(det) == []
    assert contracts.errors("scene-config", geometry.derive_scene("x", det)) == []


def test_refine_crash_keeps_valid_scene(fake, monkeypatch):
    fake(json.dumps(DET), json.dumps({**DET, "status": "adjusted"}))
    real = geometry.detection_errors
    calls = []

    def boom(doc):
        calls.append(1)
        if len(calls) > 1:
            raise RuntimeError("bug")
        return real(doc)
    monkeypatch.setattr(geometry, "detection_errors", boom)
    sc, geo, meta, _ = geometry.scene_geometry("x", png())
    assert geo == geometry.to_geometry(DET) and contracts.errors("scene-config", sc) == []


def test_single_small_row_still_valid():
    det = {**DET, "fixtureRows": [{**ROW_BEAM, "count": 1, "group": "floor", "type": "strobe"}]}
    assert geometry.detection_errors(det) == []


def test_detection_respects_total_cap(fake, monkeypatch):
    monkeypatch.setattr(geometry, "GEOM_TOTAL_S", 10.0)
    client = fake("nu e json", json.dumps(DET))
    geometry.scene_geometry("x", png())
    assert all(c["timeout"] <= 10.0 for c in client.calls)


# ---------------------------------------------------------------- camera calculată din repere (pixeli)
from app import overlay  # noqa: E402

TRUE_CAM = {"position": [2, 5, -40], "target": [0, 6, 5], "fovDeg": 45}
WORLD = [[-8, 0, 0], [8, 0, 0], [-8, 0, 10], [8, 0, 10], [-7.6, 9, 0.6], [7.6, 9, 0.6], [0, 6.75, 9.5], [-4, 2.25, 9.5]]


def anchors_for(cam, w=738, h=414):
    return [{"world": p, "pixel": list(overlay.project(p, cam, w, h))} for p in WORLD]


def test_solve_camera_recovers_projection():
    guess = {"position": [0, 3, -60], "target": [0, 9, 0], "fovDeg": 50}
    cam, err = geometry.solve_camera(anchors_for(TRUE_CAM), 738, 414, guess)
    assert err < 1.0
    for a in anchors_for(TRUE_CAM):
        assert overlay.project(a["world"], cam, 738, 414) == pytest.approx(a["pixel"], abs=1.5)


def test_solve_camera_keeps_guess_when_too_few_or_bad():
    guess = {"position": [0, 3, -60], "target": [0, 9, 0], "fovDeg": 50}
    assert geometry.solve_camera(anchors_for(TRUE_CAM)[:3], 738, 414, guess)[0] == guess
    behind = [{"world": [0, 0, -100], "pixel": [10, 10]}] * 6
    assert geometry.solve_camera(behind, 738, 414, guess)[0] == guess


def test_loop_uses_solved_camera(fake):
    img_w, img_h = 400, 300
    det = {**DET, "anchors": anchors_for(TRUE_CAM, img_w, img_h)}
    fake(json.dumps(det), json.dumps({**det, "status": "ok"}))
    _, geo, meta, _ = geometry.scene_geometry("x", png(img_w, img_h))
    for a in det["anchors"]:
        assert overlay.project(a["world"], geo["camera"], img_w, img_h) == pytest.approx(a["pixel"], abs=1.5)
    assert meta["reprojPx"] < 1.0
