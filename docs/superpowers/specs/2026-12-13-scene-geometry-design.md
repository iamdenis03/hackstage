# Geometrie din poză (modul „geometrie”) — design

Data: 13 dec 2026 · Autor: Denis (decizii) + Claude (propuneri marcate „call Claude”)

## De ce
Azi poza scenei dă doar o clasificare (3 tipuri de scenă, layout de ecrane, densitate, paletă), iar geometria vine dintr-un șablon. Pe orice poză iese una din 3 scene. Denis vrea ca omul să-și recunoască scena: luminile și ecranele, dar și **forma**, adică structura (truss, acoperiș, turnuri) și nivelurile (podiumuri, rampe, scări, catwalk). AI-ul face o primă estimare, o compară cu poza și se corectează singur.

## Obiective
- Mod nou „geometrie”: backend-ul estimează din poză o listă de **piese** cu poziție, mărime și rotație, plus camera din care a fost făcută poza. Frontend-ul are un **kit de piese** și le așază.
- **Bucla de corectare (varianta 1, aleasă de Denis):** backend-ul desenează geometria estimată ca linii peste poza originală, din camera estimată. Claude compară desenul cu poza și corectează. Bucla are maximum 2 corecturi.
- Modul actual „preseturi” rămâne neschimbat și e **implicit**. Ne putem întoarce la el oricând: un comutator în panou și orice eroare în geometrie.
- Imaginea suprapusă („cum a văzut AI-ul scena ta”) se vede în panou. E bună pentru pitch.

## Non-obiective
- Precizie metrică. Un model de viziune estimează bine *unde* e ceva în poză și prost *câți metri* are. Ținta e „seamănă la prima vedere”, nu un plan tehnic.
- Randare 3D în backend sau comparație pe randarea din browser (variantele 2 și 3, respinse).
- Piese în afara vocabularului de mai jos: decor, oameni, public, pirotehnie.
- Modificarea `cuePlayer` sau a show-ului: grupurile front/back/floor/sides/screens rămân aceleași.

## Anti-obiective (eșec chiar dacă „merge”)
- Modul geometrie strică demo-ul în modul preseturi, sau demo-ul live depinde de un apel de geometrie. Ce se arată la demo vine din cache.
- Peste 24 de beam-uri, sau FPS mult mai mic decât la preseturi. Ținta e ≤ 60 de piese, instanțiate.
- O scenă care plutește, intră în podea sau are truss-uri prin ecrane. Mai bine fallback pe preset decât o scenă absurdă.

## Abordări (alegerea făcută în conversație)
1. **Comparație pe schiță, totul în backend — ALEASĂ.** Pillow proiectează piesele (muchii colorate și numerotate) peste poză, din camera estimată. Claude vede suprapunerea și corectează. Nu depinde de frontend, se testează fără browser, iar linii peste poză se compară mult mai ușor decât o randare întunecată.
2. Comparație pe randarea din browser: compară exact ce vede omul, dar bucla trece prin frontend (stări, mai multă muncă pentru Teodor) și o scenă cu fascicule se compară greu cu poza.
3. Randare headless în backend (Playwright): lentă, grea, fragilă înainte de demo. Respinsă.

## Contractul (de aplicat de Denis în `shared/` — Claude nu are voie)
`SceneConfig` NU se schimbă. Rămâne `additionalProperties: false`, iar fixtures, screens și dimensions se derivă din geometrie, deci show-ul și exportul merg neschimbate. Se adaugă **un fișier nou** `shared/contracts/stage-geometry.schema.json` (StageGeometry), plus un mock `shared/mocks/stage-geometry.example.json`. Mock-ul îl generează Claude în afara repo-ului, îl validează și îi dă lui Denis comanda de copiere.

Coordonate ca în `scene-config` (call Claude, pentru că așa e deja tot proiectul): metri, y în sus, originea = centrul marginii din față a scenei la nivelul podelei, publicul la −Z. `rotY` în grade, în jurul axei Y, implicit 0 (ignorat la truss, unde orientarea vine din `from`/`to`).

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://hackstage.local/schemas/stage-geometry.schema.json",
  "title": "StageGeometry",
  "type": "object", "additionalProperties": false,
  "required": ["version", "camera", "pieces"],
  "properties": {
    "version": { "const": "1.0" },
    "camera": {
      "type": "object", "additionalProperties": false,
      "required": ["position", "target", "fovDeg"],
      "properties": {
        "position": { "$ref": "scene-config.schema.json#/$defs/vec3" },
        "target":   { "$ref": "scene-config.schema.json#/$defs/vec3" },
        "fovDeg":   { "type": "number", "minimum": 20, "maximum": 110, "description": "FOV vertical" }
      }
    },
    "pieces": {
      "type": "array", "minItems": 1, "maxItems": 60,
      "items": {
        "type": "object", "additionalProperties": false,
        "required": ["id", "kind"],
        "properties": {
          "id":   { "type": "string", "pattern": "^pc-[0-9]{1,3}$" },
          "kind": { "enum": ["deck", "ramp", "stairs", "truss", "truss-arc", "tower", "roof", "line-array"] },
          "position": { "$ref": "scene-config.schema.json#/$defs/vec3", "description": "deck/ramp/stairs/tower/line-array: centrul feței de jos; roof: centrul feței de sus" },
          "size": { "type": "array", "items": { "type": "number", "exclusiveMinimum": 0 }, "minItems": 3, "maxItems": 3, "description": "[lățime X, înălțime Y, adâncime Z] în metri, înainte de rotație" },
          "rotY": { "type": "number", "minimum": -180, "maximum": 180 },
          "from": { "$ref": "scene-config.schema.json#/$defs/vec3", "description": "truss, truss-arc: capătul 1" },
          "to":   { "$ref": "scene-config.schema.json#/$defs/vec3", "description": "truss, truss-arc: capătul 2" },
          "rise": { "type": "number", "minimum": -10, "maximum": 10, "description": "truss-arc: săgeata arcului în m (+ = în sus)" }
        },
        "allOf": [
          { "if": { "properties": { "kind": { "enum": ["truss", "truss-arc"] } } }, "then": { "required": ["from", "to"] }, "else": { "required": ["position", "size"] } },
          { "if": { "properties": { "kind": { "const": "truss-arc" } } }, "then": { "required": ["rise"] } }
        ]
      }
    }
  }
}
```

Semantica pieselor (pentru kit-ul din frontend și pentru promptul AI-ului):
- `deck`: cutie plină (podium, nivel, catwalk, DJ riser). Scena principală e un `deck` cu y = 0.
- `ramp`: cutie cu fața de sus înclinată, care urcă de la −Z local (jos) la +Z local (sus). `stairs` e la fel, dar în trepte de ~0,2 m.
- `truss`: truss box drept între `from` și `to`, latura ~0,4 m. `truss-arc`: arc prin mijlocul ridicat cu `rise`.
- `tower`: turn ground-support, `size` = [latură, înălțime, latură].
- `roof`: acoperiș plat (grid + membrană), `position` = centrul feței de sus.
- `line-array`: coloană de boxe agățată, `position` = centrul de jos.

Răspunsul `POST /api/scene-from-photo` devine `{sceneConfig, geometry?, meta}`. `geometry` apare doar în modul geometrie reușit. Răspunsul nu e o schemă în `shared/` azi și rămâne așa: `meta` primește câmpuri libere (`mode`, `iterations`, `overlays`).

## Backend (Denis)
**Intrări:** `POST /api/scene-from-photo` primește un câmp nou de formular `mode` = `preset` (implicit) | `geometry`. `GET /api/scenes/{id}?mode=geometry` funcționează pentru `?scene=`.

**Pașii în modul geometrie** (modul nou `app/geometry.py`, ca să nu crească `llm.py`):
1. **Detectare:** un apel de viziune, cu poza și promptul `GEOMETRY_SYSTEM`, întoarce `{camera, pieces, fixtureRows, screens, palette, stageType}`.
   - `fixtureRows` = rânduri de corpuri: `from`, `to`, `count`, `type` beam/wash/strobe, `group`, `mount` agățat/podea. Call Claude: rândurile sunt mai ușor de estimat și de desenat decât 24 de corpuri separate.
   - `screens` = ca în `scene-config`.
   - Promptul dă mărimi de referință: om 1,75 m; moving head ~0,6 m; truss 0,3–0,5 m; deck standard 1×2 m; treaptă 0,2 m. Cere ca toate piesele să stea pe ceva (podea, deck, turn sau truss).
2. **Validare:** schemă plus verificări de bun-simț în cod:
   - piese în limitele `dimensions` + 20%;
   - nimic sub podea;
   - truss-urile nu trec prin ecrane;
   - camera în public (z < 0) și îndreptată spre scenă.
   Invalid → 1 retry cu erorile → fallback pe preset, cu `fallbackReason`.
3. **Derivare `SceneConfig`:**
   - `dimensions` = cutia care cuprinde deck-urile;
   - fixtures = rânduri expandate, cu beam-urile scalate proporțional la max 24 (`MAX_BEAMS`) și cu pan/tilt implicite ca în șabloane;
   - dacă lipsesc grupurile `floor` sau `sides`, se adaugă strobe-urile și wash-urile din șablon (call Claude: altfel cue-urile de strobe nu s-ar vedea);
   - `stageType` și `source` = `{kind: "photo", templateId: <stageType>}`.
   Trebuie să treacă `scene-config.schema.json`.
4. **Suprapunerea (Pillow):**
   - poza la max 1568 px, întunecată ~40%;
   - proiecție pinhole din `camera` (fovDeg vertical, aspectul pozei), muchiile tăiate dacă ajung în spatele camerei;
   - culori pe tip: deck alb, truss galben, ecrane cyan, rânduri de corpuri magenta, turnuri portocaliu;
   - eticheta `#id` lângă fiecare piesă.
   Se salvează în `cache/scenes/{id}/overlay-{n}.png`.
5. **Corectură:** un apel cu poza, suprapunerea și JSON-ul curent întoarce JSON-ul complet corectat și `status` = `ok` | `adjusted`.
   - Se oprește la `ok` sau după `HS_GEOM_ITER` corecturi (implicit 2).
   - Plafon total `HS_GEOM_TOTAL_S` (implicit 75 s) și bugetul zilnic existent (`take_budget`).
   - O corectură invalidă **nu** strică nimic: rămâne ultima geometrie validă.
6. **Cache:** în `cache/scenes/scene-geometry.{id}.json` = `{sceneConfig, geometry, meta}`, separat de `scene-config.{id}.json`, deci preset-ul existent nu e atins. Se salvează doar rezultatele `llm`, ca azi.
   `GET /api/scenes/{id}/overlay/{n}.png` servește imaginile.

**Teste** (fără rețea, client fals ca în `test_scene.py`):
- proiecția: un punct cunoscut ajunge la pixelul așteptat;
- expandarea rândurilor și plafonul de 24;
- validarea de bun-simț;
- bucla se oprește la `ok`, la iterații, la timp;
- o corectură invalidă păstrează geometria anterioară;
- fallback pe preset;
- `mode=preset` dă exact ce dă azi.

## Frontend (Teodor) — vezi promptul de mai jos
- Kit de piese parametrice `scene/geometryKit.js`. Refolosește truss-ul și materialele din `stageStructure.js`.
- `buildScene(sceneConfig, scene, {geometry})`:
  - cu `geometry`, structura vine din piese, nu din deducția din `stageStructure.js` (pașii 1–2: truss pe rânduri, acoperiș, turnuri);
  - ramele de ecran și draperia rămân;
  - line array-urile se deduc doar dacă geometria nu are niciunul.
- `hs:scene` acceptă `{sceneConfig, geometry}`. Fără `geometry`, totul e exact ca azi.
- Comutatorul din panou „Scenă: Preseturi | Geometrie din poză” trimite `mode`. Miniatura cu suprapunerea are un link spre imaginea mare.
- Opțional: cadrul de cameră „ca în poză” (din `geometry.camera`), pentru comparația din pitch.

## Ce rămâne decis de cine construiește
- Pan/tilt exacte pentru rândurile detectate (pornește de la convențiile din `scene_templates.py`).
- Forma exactă a promptului și a schemei interne pentru `fixtureRows` (internă backend-ului, nu e în `shared/`).
- Aspectul pieselor din kit, între limitele de performanță din CLAUDE.md.

## Riscuri și cum le vedem
- **Convergența buclei nu e garantată.** Claude poate „corecta” în cerc. Măsura: pe 3 poze (bpstage, HALO, un festival), omul compară suprapunerea finală cu prima; dacă a doua nu e mai bună pe cel puțin 2 din 3, punem `HS_GEOM_ITER=0`.
- **Latența:** 1 + 2 apeluri ≈ 40–75 s. Acceptabil doar pentru că se face înainte de demo și se pune în cache. În panou apare mesajul „durează ~1 min”.
- **Cost:** de 3 ori mai multe apeluri pe poză decât acum. Se numără în bugetul zilnic.
- **Verificări cu ochii (nu se pot declara din cod):** scena seamănă cu poza, nimic nu plutește, FPS-ul pe laptopul de demo e apropiat de cel în modul preset.

## Ordinea de lucru propusă
1. Denis aplică schema + mock-ul în `shared/` (5 min, după ce Claude dă fișierele validate).
2. **În paralel:** backend-ul (Denis + Claude), pașii 1–6 de mai sus; frontend-ul (Teodor) pe mock, fără să aștepte backend-ul.
3. Integrare pe poza bpstage, apoi HALO. Decizia „geometrie la demo sau nu” se ia după verificarea cu ochii.

---

## Prompt pentru Teodor (de copiat în sesiunea lui de Claude Code)

> Lucrăm în `frontend/` (Vite + Three.js). Citește întâi `CLAUDE.md`, `HANDOFF.md` și `docs/superpowers/specs/2026-12-13-scene-geometry-design.md`.
>
> **Scopul:** un mod nou „geometrie din poză”. Backend-ul trimite, pe lângă `sceneConfig`, un obiect `geometry` (contract: `shared/contracts/stage-geometry.schema.json`, exemplu: `shared/mocks/stage-geometry.example.json`). Conține camera estimată din poză și o listă de piese: `deck`, `ramp`, `stairs`, `truss`, `truss-arc`, `tower`, `roof`, `line-array`. Semantica fiecărei piese și sistemul de coordonate sunt în spec, la „Semantica pieselor”. Modul actual (preseturi) rămâne neschimbat și implicit.
>
> **De făcut:**
> 1. `src/scene/geometryKit.js`: `buildGeometry(geometry, {track, materials})` → `THREE.Group` cu toate piesele.
>    - Refolosește truss-ul box și materialele din `stageStructure.js`: exportă funcția de truss, nu o copia.
>    - `truss-arc` = segmente de truss pe un arc prin mijlocul ridicat cu `rise`.
>    - `ramp` = fața de sus înclinată spre +Z local; `stairs` = trepte de ~0,2 m.
>    - Deck-urile folosesc materialul deck-ului existent (cu reflexia).
>    - Max 60 de piese; folosește `InstancedMesh` unde se repetă geometria.
> 2. `buildScene(sceneConfig, scene, {geometry})`:
>    - cu `geometry`, structura vine din kit și NU se mai deduc truss-urile pe rânduri, acoperișul și turnurile din `stageStructure.js`;
>    - ramele de ecran și draperia rămân;
>    - line array-urile se deduc doar dacă geometria nu are niciunul;
>    - fără `geometry`, totul e exact ca azi (verifică vizual: scena de la pornire și bpstage nu se schimbă).
> 3. `main.js`: `hs:scene` acceptă și `{sceneConfig, geometry}`.
> 4. `ui/panel.js`:
>    - comutator „Scenă: Preseturi | Geometrie din poză”, trimis ca câmp de formular `mode` (`preset` | `geometry`) la `POST /api/scene-from-photo`, și ca `?mode=` la `GET /api/scenes/{id}`; implicit `preset`;
>    - în modul geometrie, mesajul „durează ~1 min”;
>    - miniatura ultimei imagini din `meta.overlays` (URL-uri `/api/scenes/{id}/overlay/{n}.png`), cu click spre imaginea mare.
>    - Dacă răspunsul nu are `geometry` (fallback), afișează motivul din `meta.fallbackReason` și rămâi pe preset.
> 5. Opțional, la final: un cadru de cameră „ca în poză”, din `geometry.camera` (`position`, `target`, `fovDeg` vertical), pe tasta 5.
>
> **Reguli:**
> - NU modifica `shared/`.
> - Max 24 de beam-uri, `pixelRatio = 1` în modul performanță, fără CDN.
> - Lucrează pe mock până e gata backend-ul: încarcă mock-ul cu `?geometryMock`.
> - Citează doar API-uri Three.js pe care le găsești în documentație.
>
> **Gata când:**
> - `npm test` și `npm run build` trec;
> - mock-ul se vede în pagină fără erori în consolă;
> - FPS-ul cu mock-ul pe MEDIUM e apropiat de scena preset (raportează cifrele);
> - README-ul din `src/scene/` e actualizat;
> - în `HANDOFF.md` ai trecut ce n-ai putut verifica cu ochii.
