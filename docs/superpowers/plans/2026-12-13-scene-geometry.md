# Geometrie din poză (backend) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mod nou „geometrie”: din poza scenei, backend-ul estimează camera + piesele scenei (deck, rampă, scări, truss, turn, acoperiș, line array) + rândurile de corpuri, se corectează singur pe o suprapunere desenată peste poză și întoarce un `SceneConfig` derivat + `StageGeometry`; modul „preseturi” rămâne implicit și neschimbat.

**Architecture:** `app/geometry.py` = validare de bun-simț, derivarea `SceneConfig`, bucla detectare → suprapunere → corectură (refolosește `llm._call`, `llm.parse_json`, bugetul zilnic). `app/overlay.py` = proiecție pinhole + desen Pillow. `main.py` primește câmpul `mode` și servește suprapunerile din cache. Frontend-ul (Teodor) e în afara planului: îl face după promptul din spec.

**Tech Stack:** Python (venv existent), FastAPI, Pillow, jsonschema + referencing (existente). Fără dependențe noi, fără numpy în codul nou (matematică simplă cu `math`).

**Spec:** `docs/superpowers/specs/2026-12-13-scene-geometry-design.md`

## Global Constraints

- NU modifica nimic din `shared/`. Schema și mock-ul se generează în afara repo-ului; Denis le copiază (Task 1).
- Max 24 de beam-uri (`scene_templates.MAX_BEAMS`); fixtures 4–32 (`scene-config.schema.json`).
- `pieces`: 1–60, id `^pc-[0-9]{1,3}$`, `kind` ∈ deck, ramp, stairs, truss, truss-arc, tower, roof, line-array.
- `mode` = `preset` (implicit) | `geometry`. `mode=preset` dă exact răspunsul de azi.
- Corecturi: `HS_GEOM_ITER` (implicit 2); plafon total `HS_GEOM_TOTAL_S` (implicit 75 s); fiecare apel trece prin `llm.take_budget()`.
- Doar rezultatele `generator == "llm"` intră în cache; cache-ul de geometrie e separat: `cache/scenes/scene-geometry.{id}.json` + `cache/scenes/{id}/overlay-{n}.png`.
- Coordonate: metri, y în sus, origine = centrul marginii din față a scenei la podea, publicul la −Z; `rotY` grade, implicit 0.
- Teste fără rețea (clientul fals din `tests/test_scene.py`); orice test care ar putea ajunge la LLM face `monkeypatch.delenv("ANTHROPIC_API_KEY")` sau folosește clientul fals. Comanda: `cd backend; .venv\Scripts\python -m pytest -q tests` — fără teste sărite.
- Mesaje de eroare/log în română, ca restul backend-ului.

## Review Focus

1. Poză fără scenă vizibilă / foarte întunecată: detectarea dă piese fără deck principal (y = 0) de două ori → fallback pe preset cu `fallbackReason: schema_invalid`, nu 500. Test în Task 4.
2. Corectura răspunde mereu `adjusted` (nu converge) → bucla se oprește după `HS_GEOM_ITER`. Test în Task 4.
3. Poză portret (înălțime > lățime) → proiecția folosește aspectul real al imaginii. Test în Task 3.
4. Rânduri cu `count` mare (ex. 3 × 12 beam) → max 24 beam, max 32 fixtures, sceneConfig valid. Test în Task 2.
5. Scenă încărcată doar în modul geometrie, apoi `generate-show` cu acel `sceneId` → paleta scenei de geometrie, nu cea implicită. Test în Task 5.

---

### Task 1: Contractul StageGeometry (schemă + mock, copiate de Denis)

**Files:**
- Create (în afara repo-ului): `%SCRATCH%\geometry\stage-geometry.schema.json`, `%SCRATCH%\geometry\stage-geometry.example.json`, `%SCRATCH%\geometry\scene-config.geometry.example.json`
- Create: `backend/tests/test_geometry_contract.py`

**Interfaces:**
- Produces: `contracts.validator("stage-geometry")` (funcționează după copiere, fără schimbare în `contracts.py`); mock-urile `shared/mocks/stage-geometry.example.json` (geometria) și `shared/mocks/scene-config.geometry.example.json` (SceneConfig-ul derivat din ea, pentru `?geometryMock` la Teodor).

- [ ] **Step 1:** Scrie schema exact ca în spec („Contractul”). Mock-ul de geometrie: deck principal 16×1,2×10 la y = 0, un riser 4×0,6×3 pe el, o rampă, scări, 2 turnuri, truss față între turnuri la y ≈ 8, `truss-arc` în spate (`rise` 1,5), acoperiș, 2 line array-uri; camera în public la `[0, 4, -18]`, țintă `[0, 3, 5]`, `fovDeg` 50. Mock-ul de SceneConfig îl produce `derive_scene` din Task 2 (generează-l după Task 2 și revino aici la pasul de copiere).
- [ ] **Step 2: Validează în afara repo-ului**

Run (din `backend`): `.venv\Scripts\python -c "import json,sys; from jsonschema import Draft202012Validator as V; from referencing import Registry, Resource; from app.contracts import _registry; s=json.load(open(sys.argv[1],encoding='utf-8')); V.check_schema(s); r=_registry().with_resource(s['$id'], Resource.from_contents(s)); print(list(V(s,registry=r).iter_errors(json.load(open(sys.argv[2],encoding='utf-8')))))" <schema> <mock>`
Expected: `[]`

- [ ] **Step 3: Scrie testul (pică până la copiere)**

```python
def test_geometry_mock_valid():
    doc = json.loads((MOCKS / "stage-geometry.example.json").read_text(encoding="utf-8"))
    assert contracts.errors("stage-geometry", doc) == []

def test_geometry_scene_mock_valid():
    doc = json.loads((MOCKS / "scene-config.geometry.example.json").read_text(encoding="utf-8"))
    assert contracts.errors("scene-config", doc) == []
```

- [ ] **Step 4:** Dă-i lui Denis comanda de copiere (PowerShell, `Copy-Item` pe cele 3 fișiere în `shared/contracts/` și `shared/mocks/`) și **oprește-te** până confirmă.
- [ ] **Step 5:** Run: `.venv\Scripts\python -m pytest -q tests/test_geometry_contract.py` → PASS.
- [ ] **Step 6: Commit** `git add backend/tests/test_geometry_contract.py shared/` → `git commit -m "Contract StageGeometry (schemă + mock-uri) pentru modul geometrie"`

---

### Task 2: Validare de bun-simț + derivarea SceneConfig

**Files:**
- Create: `backend/app/geometry.py`
- Test: `backend/tests/test_geometry.py`

**Interfaces:**
- Consumes: `contracts.errors`, `contracts._registry()`, `scene_templates.TEMPLATES`, `scene_templates.MAX_BEAMS`, schema `stage-geometry` (Task 1).
- Produces:
  - `DETECTION_SCHEMA: dict` — obiect cu `required: [camera, pieces, fixtureRows, screens, palette, stageType]`; `camera`/`pieces` prin `$ref` la `stage-geometry`, `screens` la `scene-config#/properties/screens`, `palette` la `scene-config#/$defs/palette`, `stageType` la enum-ul din `scene-config`. `fixtureRows`: 1–12 itemi `{from: vec3, to: vec3, count: int 1–12, type: beam|wash|strobe, group: front|back|floor|sides}`, `additionalProperties: false`.
  - `detection_errors(doc) -> list[str]` — schemă + regulile de mai jos + `contracts.errors("scene-config", derive_scene("x", doc))`; max 10 erori „cale: mesaj”.
  - `derive_scene(scene_id: str, doc: dict) -> dict` — SceneConfig.
  - `to_geometry(doc) -> dict` — `{"version": "1.0", "camera": ..., "pieces": ...}` (contractul).

Reguli de bun-simț (`detection_errors`), mesaje în engleză (merg în promptul de retry):
- cel puțin un `deck` cu `position[1]` în [−0,05; 0,05] („main stage deck at y=0 missing”);
- niciun punct (position, from, to, capete de rând, centre de ecran) cu y < −0,05;
- x și z ale tuturor punctelor în cutia deck-urilor lărgită cu 20% pe fiecare axă (`|x| ≤ 0,6·W`, `−0,2·D ≤ z ≤ 1,2·D`), y ≤ 36;
- un `truss`/`truss-arc` (segmentul `from`→`to`) nu intersectează dreptunghiul niciunui ecran (planul z al ecranului, ±lățime/2, ±înălțime/2);
- camera: `position[2] < 0` și `target[2] > position[2]`.

Derivarea (`derive_scene`):
- `W = clamp(2·max(|x| + max(w,d)/2) pe deck-uri, 4, 80)`, `D = clamp(max(z + max(w,d)/2) pe deck-uri, 3, 40)`, `H = clamp(max y al tuturor punctelor + 1, 3, 30)`; rotunjite la 0,01.
- rând de `n` corpuri: poziții egal distanțate între `from` și `to` (n = 1 → mijlocul); id `fx-{group}-{k}` cu k global pe grup.
- pan/tilt implicite: beam agățat (y ≥ 2) pan 0, tilt −20; beam pe podea pan 0, tilt 30; wash pan `−90·sign(x)` (0 la x = 0), tilt −10; strobe pan 0, tilt 10.
- plafon beam: dacă totalul B > 24, fiecare rând de beam primește `max(1, floor(n·24/B))`, apoi se scade câte 1 din cel mai mare rând până la ≤ 24.
- dacă niciun corp în `floor`: se adaugă cele 2 strobe din șablon (`[±0,22·W, 0,2, 2]`); dacă niciunul în `sides`: cele 2 wash-uri (`[±(W/2−1), H/2, D/2]`, pan ∓90, tilt −10) — aceleași ca `scene_templates._fixtures`.
- peste 32 de corpuri: se taie din coada rândurilor non-beam.
- `screens`, `palette`, `stageType` din detecție; `haze = TEMPLATES[stageType]["haze"]`; `source = {"kind": "photo", "templateId": stageType}`; `version "1.0"`.

- [ ] **Step 1: Scrie testele** (`DET` = un dict de detecție valid, construit din mock-ul `stage-geometry.example.json` + 2 rânduri: 8 beam agățate front, 8 beam back; ecran center; paletă; `stageType: "stage-medium"`):

```python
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
```

- [ ] **Step 2:** Run `.venv\Scripts\python -m pytest -q tests/test_geometry.py` → FAIL (`ModuleNotFoundError: app.geometry`).
- [ ] **Step 3:** Implementează în `backend/app/geometry.py`: `DETECTION_SCHEMA`, `detection_errors`, `derive_scene`, `to_geometry` (validatorul de detecție: `Draft202012Validator(DETECTION_SCHEMA, registry=contracts._registry())`).
- [ ] **Step 4:** Run același test → PASS. Generează aici mock-ul `scene-config.geometry.example.json` pentru Task 1 (`derive_scene("geometry-demo", DET)`), validează-l, și dacă Task 1 nu e încă copiat, adaugă-l la comanda de copiere.
- [ ] **Step 5: Commit** `git commit -m "geometry: validare de bun-simț și derivarea SceneConfig din piese și rânduri"`

---

### Task 3: Proiecție + suprapunere peste poză

**Files:**
- Create: `backend/app/overlay.py`
- Test: `backend/tests/test_overlay.py`

**Interfaces:**
- Consumes: formatul de detecție (Task 2).
- Produces:
  - `project(p: list[float], camera: dict, w: int, h: int) -> tuple[float, float] | None` — `None` dacă punctul e în spatele camerei (adâncime ≤ 0,05).
  - `draw_overlay(image_bytes: bytes, detection: dict) -> bytes` — PNG, aceeași mărime ca `image_bytes` (deja trecut prin `llm.prepare_image`).

Proiecția (pinhole, FOV vertical):
```
f = normalize(target − pos); r = normalize(f × (0,1,0)); u = r × f
d = p − pos; xc = d·r; yc = d·u; zc = d·f;  zc ≤ 0.05 → None
k = (h/2) / tan(fovDeg/2);  px = w/2 + k·xc/zc;  py = h/2 − k·yc/zc
```

Desen: poza întunecată ~40% (`ImageEnhance.Brightness(0.6)`); deck/ramp/stairs/tower/roof/line-array = cele 12 muchii ale cutiei (cu `rotY`; roof cu fața de sus la `position`); truss = linie groasă (3 px); truss-arc = 8 segmente pe o parabolă cu vârful ridicat cu `rise` la mijloc; ecrane = dreptunghi; rânduri = linie + punct pe fiecare corp. Culori: deck/ramp/stairs `#ffffff`, truss `#ffd400`, ecrane `#00e5ff`, rânduri `#ff2bd6`, tower/roof/line-array `#ff8a00`. Eticheta `#<id>` (fontul implicit Pillow) lângă primul punct proiectat. Un segment cu un capăt `None` nu se desenează.

- [ ] **Step 1: Scrie testele**

```python
CAM = {"position": [0, 1.7, -10], "target": [0, 1.7, 0], "fovDeg": 60}

def test_project_center_and_offset():
    assert overlay.project([0, 1.7, 0], CAM, 800, 600) == pytest.approx((400, 300))
    assert overlay.project([1, 1.7, 0], CAM, 800, 600) == pytest.approx((400 + 300 / math.tan(math.radians(30)) / 10, 300))

def test_project_behind_camera():
    assert overlay.project([0, 1.7, -20], CAM, 800, 600) is None

def test_project_portrait():  # Review Focus 3
    assert overlay.project([0, 2.7, 0], CAM, 600, 800) == pytest.approx((300, 400 - 400 / math.tan(math.radians(30)) / 10))

def test_draw_overlay_size_and_marks():
    out = Image.open(io.BytesIO(overlay.draw_overlay(png(800, 600), DET)))
    assert out.size == (800, 600)
    base = Image.open(io.BytesIO(png(800, 600)))
    assert ImageChops.difference(out.convert("RGB"), base.convert("RGB")).getbbox() is not None
```

- [ ] **Step 2:** Run `.venv\Scripts\python -m pytest -q tests/test_overlay.py` → FAIL (modul lipsă).
- [ ] **Step 3:** Implementează `project` și `draw_overlay` în `backend/app/overlay.py`.
- [ ] **Step 4:** Run → PASS. Salvează o suprapunere a mock-ului pe o poză de test în scratchpad și uit-te la ea (Read pe PNG): piesele trebuie să arate ca o scenă din public.
- [ ] **Step 5: Commit** `git commit -m "overlay: proiecție pinhole și desenul geometriei peste poză"`

---

### Task 4: Bucla detectare → suprapunere → corectură

**Files:**
- Modify: `backend/app/geometry.py` (adaugă bucla și prompturile)
- Test: `backend/tests/test_geometry.py` (adaugă)

**Interfaces:**
- Consumes: `llm._client`, `llm._call(client, model, messages, system=..., max_tokens=..., timeout=...)`, `llm.parse_json`, `llm.prepare_image`, `llm.LLMFailure` (atribut `.reason`, `.attempts`), `scene_templates.build_scene`; `detection_errors`, `derive_scene`, `to_geometry` (Task 2); `overlay.draw_overlay` (Task 3).
- Produces: `scene_geometry(scene_id: str, image_bytes: bytes, media_type: str | None = None) -> tuple[dict, dict | None, dict, list[bytes]]` = `(sceneConfig, geometry sau None, meta, overlays PNG)`. La fallback: `build_scene(scene_id)` (preset), `geometry None`, `overlays []`, `meta = {generator: "rules", mode: "geometry", attempts, latencyMs, fallbackReason[, model]}`. La succes: `meta = {generator: "llm", mode: "geometry", attempts, iterations, status, latencyMs, model}`.

Constante: `GEOM_ITER = int(os.environ.get("HS_GEOM_ITER", "2"))`, `GEOM_TOTAL_S = float(os.environ.get("HS_GEOM_TOTAL_S", "75"))`, `GEOM_CALL_S = 40.0` (timeout per apel, `min(GEOM_CALL_S, rămas)`), `max_tokens = 8192`, modelul `LLM_MODEL_VISION`.

Conținutul obligatoriu al prompturilor (textul îl scrie implementatorul, în engleză, ca `CLASSIFY_SYSTEM`):
- `GEOMETRY_SYSTEM`: exact formatul de detecție (Task 2) și vocabularul pieselor cu semantica din spec; coordonatele proiectului; mărimi de referință: om 1,75 m, moving head ~0,6 m, truss 0,3–0,5 m, deck standard 1×2 m, treaptă 0,2 m; „every piece must rest on the floor, a deck, a tower or a truss”; deck-ul principal la y = 0; camera = de unde e făcută poza; max 60 de piese; doar JSON.
- `REFINE_SYSTEM`: primește poza, suprapunerea (culorile și etichetele explicate) și JSON-ul curent; compară piesă cu piesă; întoarce JSON-ul complet corectat cu câmpul în plus `"status": "ok" | "adjusted"` (`ok` = suprapunerea se potrivește deja; atunci JSON-ul rămâne neschimbat). Câmpul `status` se scoate înainte de validare.

Bucla:
1. Fără `ANTHROPIC_API_KEY` → fallback `no_api_key` (fără apel).
2. Detectare cu 1 retry pe erori (ca `llm.classify`: mesajul de retry listează `detection_errors`). `LLMFailure` sau 2 răspunsuri invalide → fallback cu `reason` (`timeout`, `llm_error`, `invalid_json`, `schema_invalid`).
3. `overlays.append(draw_overlay(img, doc))`.
4. Pentru `i` în `range(GEOM_ITER)`: dacă au rămas < 6 s din `GEOM_TOTAL_S` → stop; corectura; răspuns invalid sau `LLMFailure` → log + stop (rămâne `doc`-ul anterior); altfel `doc = nou`, `overlays.append(...)`; `status == "ok"` → stop.
5. Întoarce `(derive_scene(scene_id, doc), to_geometry(doc), meta, overlays)`.

- [ ] **Step 1: Scrie testele** (clientul fals din `test_scene.py`, importat sau mutat în `tests/conftest.py` dacă e nevoie):

```python
def test_geometry_ok_stops_on_ok(fake):
    client = fake(json.dumps(DET), json.dumps({**DET, "status": "ok"}))
    sc, geo, meta, ov = geometry.scene_geometry("x", png(400, 300))
    assert meta["generator"] == "llm" and meta["iterations"] == 1 and len(ov) == 2
    assert contracts.errors("stage-geometry", geo) == [] and len(client.calls) == 2

def test_loop_bounded_when_never_ok(fake, monkeypatch):  # Review Focus 2
    monkeypatch.setattr(geometry, "GEOM_ITER", 2)
    client = fake(*[json.dumps({**DET, "status": "adjusted"})] * 3)
    _, _, meta, ov = geometry.scene_geometry("x", png())
    assert meta["iterations"] == 2 and len(client.calls) == 3 and len(ov) == 3

def test_invalid_refine_keeps_previous(fake):
    fake(json.dumps(DET), "nu e json")
    sc, geo, meta, _ = geometry.scene_geometry("x", png())
    assert geo == geometry.to_geometry(DET) and meta["generator"] == "llm"

def test_dark_photo_falls_back_to_preset(fake):  # Review Focus 1
    bad = json.dumps({**DET, "pieces": [RISER_AT_Y_1]})
    fake(bad, bad)
    _, geo, meta, ov = geometry.scene_geometry("x", png())
    assert geo is None and ov == [] and meta["fallbackReason"] == "schema_invalid"

def test_no_key(monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    sc, geo, meta, _ = geometry.scene_geometry("x", png())
    assert geo is None and meta["fallbackReason"] == "no_api_key" and sc == build_scene("x")

def test_time_cap_skips_refine(fake, monkeypatch):
    monkeypatch.setattr(geometry, "GEOM_TOTAL_S", 0.0)
    client = fake(json.dumps(DET))
    _, _, meta, _ = geometry.scene_geometry("x", png())
    assert meta["iterations"] == 0 and len(client.calls) == 1
```

- [ ] **Step 2:** Run `.venv\Scripts\python -m pytest -q tests/test_geometry.py` → noile teste FAIL (`scene_geometry` lipsă).
- [ ] **Step 3:** Implementează `GEOMETRY_SYSTEM`, `REFINE_SYSTEM`, `scene_geometry` în `backend/app/geometry.py`.
- [ ] **Step 4:** Run toată suita `.venv\Scripts\python -m pytest -q tests` → PASS, 0 skipped.
- [ ] **Step 5: Commit** `git commit -m "geometry: detectare, suprapunere și corectură în buclă, cu fallback pe preset"`

---

### Task 5: Endpoint-uri, cache, paleta pentru show

**Files:**
- Modify: `backend/app/main.py` (`scene_from_photo`, `scene_get`, `scene_palette`, rută nouă pentru suprapuneri)
- Modify: `backend/tests/test_cache.py` (validează și cache-ul de geometrie)
- Test: `backend/tests/test_geometry_api.py`

**Interfaces:**
- Consumes: `geometry.scene_geometry` (Task 4), `contracts.errors`.
- Produces (HTTP, pentru Teodor):
  - `POST /api/scene-from-photo` multipart `file` + `mode` (Form, implicit `"preset"`; altă valoare → 422). `geometry` reușit → `{sceneConfig, geometry, meta}` cu `meta.mode = "geometry"` și `meta.overlays = ["/api/scenes/{id}/overlay/0.png", ...]`; fallback → `{sceneConfig, meta}` (preset, `meta.fallbackReason`), necache-uit.
  - `GET /api/scenes/{id}?mode=geometry` → același format din `scene-geometry.{id}.json`, 404 dacă lipsește.
  - `GET /api/scenes/{id}/overlay/{n}.png` (`n` 0–9) → `image/png`, 404 dacă lipsește.
  - Cache hit: `meta.generator = "cache"`, `meta.overlays` păstrat.
- `scene_palette(scene_id)`: întâi `scene-config.{id}.json`, apoi `scene-geometry.{id}.json` → `sceneConfig.palette`, altfel `DEFAULT_PALETTE`.

- [ ] **Step 1: Scrie testele** (fixture-urile `api` și `fake` ca în `test_scene.py`; `main.CACHE` spre tmp):

```python
def test_preset_unchanged(api, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    a = api.post("/api/scene-from-photo", files={"file": ("s.png", png(), "image/png")}).json()
    b = api.post("/api/scene-from-photo", files={"file": ("s.png", png(), "image/png")}, data={"mode": "preset"}).json()
    assert "geometry" not in a and a["sceneConfig"] == b["sceneConfig"]

def test_bad_mode(api):
    assert api.post("/api/scene-from-photo", files={"file": ("s.png", png(), "image/png")}, data={"mode": "x"}).status_code == 422

def test_geometry_roundtrip_and_cache(api, fake):
    fake(json.dumps(DET), json.dumps({**DET, "status": "ok"}))
    r = api.post("/api/scene-from-photo", files={"file": ("Halo.png", png(), "image/png")}, data={"mode": "geometry"}).json()
    assert contracts.errors("stage-geometry", r["geometry"]) == [] and len(r["meta"]["overlays"]) == 2
    assert api.get(r["meta"]["overlays"][1]).headers["content-type"] == "image/png"
    again = api.get("/api/scenes/halo?mode=geometry").json()
    assert again["geometry"] == r["geometry"] and again["meta"]["generator"] == "cache"

def test_geometry_fallback_not_cached(api, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    r = api.post("/api/scene-from-photo", files={"file": ("s.png", png(), "image/png")}, data={"mode": "geometry"}).json()
    assert "geometry" not in r and api.get("/api/scenes/s?mode=geometry").status_code == 404

def test_palette_from_geometry_scene(api, fake):  # Review Focus 5
    fake(json.dumps(DET), json.dumps({**DET, "status": "ok"}))
    api.post("/api/scene-from-photo", files={"file": ("geo.png", png(), "image/png")}, data={"mode": "geometry"})
    assert main.scene_palette("geo") == DET["palette"]

def test_overlay_404(api):
    assert api.get("/api/scenes/nimic/overlay/0.png").status_code == 404
```

- [ ] **Step 2:** Run `.venv\Scripts\python -m pytest -q tests/test_geometry_api.py` → FAIL.
- [ ] **Step 3:** Implementează în `main.py`. În `test_cache.py`: fiecare `scenes/scene-geometry.*.json` are `sceneConfig` valid pe `scene-config`, `geometry` valid pe `stage-geometry`, `sceneConfig.sceneId` = numele fișierului și există `scenes/{id}/overlay-0.png`.
- [ ] **Step 4:** Run toată suita → PASS, 0 skipped.
- [ ] **Step 5: Commit** `git commit -m "API: mode=geometry la scene-from-photo, cache și suprapuneri servite"`

---

### Task 6: Rulare reală, documentație, HANDOFF

**Files:**
- Modify: `backend/README.md`, `HANDOFF.md`, `.env.example` (`HS_GEOM_ITER`, `HS_GEOM_TOTAL_S`)

- [ ] **Step 1:** Cere-i lui Denis voie pentru rularea reală (cost: 3 apeluri pe poză). Pe poza bpstage (și HALO, dacă o are), cu serverul pornit: `curl.exe -F "file=@<poza>" -F "mode=geometry" http://localhost:8000/api/scene-from-photo`. Notează latența, `iterations`, `status`.
- [ ] **Step 2:** Deschide suprapunerile `overlay-0.png` … `overlay-n.png` (Read) și scrie în HANDOFF, cinstit, dacă ultima e mai bună decât prima. Nu declara „seamănă cu poza” fără ochii lui Denis.
- [ ] **Step 3:** README backend (5 rânduri, ca acum): `mode`, `app/geometry.py`, `app/overlay.py`, cache, variabilele de mediu, capcanele (strobe/wash adăugate din șablon, corectura invalidă păstrează anterioara, fallback-ul nu intră în cache).
- [ ] **Step 4:** HANDOFF: harta (fișierele noi, endpoint-urile), 2–3 rânduri la „Ce am aflat testând”, iar la „Neverificat”: geometria pe pozele reale, convergența buclei pe 3 poze (regula din spec: dacă nu ajută pe ≥ 2 din 3 → `HS_GEOM_ITER=0`), scena în browser după integrarea lui Teodor, FPS-ul.
- [ ] **Step 5:** Run toată suita → PASS. **Commit** `git commit -m "Docs și HANDOFF pentru modul geometrie"`
