# Hackstage — Plan V2 (gata de H0)

> Repo-ul de pornire e livrat separat (`hackstage-starter.zip`). Secțiunile 2–5 de mai jos trimit la fișiere testate din el; secțiunile 1 și 6–12 sunt complete aici.
> Planul inițial (PDF) **nu a fost atașat**. Am lucrat pe evaluare, care are oricum prioritate.

---

## 1. PLANUL V2

### Decizii (10 rânduri)
1. Produsul = **prompt → show**: LLM-ul scrie un `ShowPlan` pe secțiuni din vocabular închis; codul pune timpii (`show_plan.expand`). Validare → 1 retry cu erorile → fallback pe reguli. Răspunsul e mereu un show valid.
2. Poza = **clasificare pe enum-uri** (mărime scenă, ecrane, densitate, paletă). Geometria vine din 3 template-uri. Fără `confidence`.
3. Audio = librosa: beats, energie 10 Hz, **downbeat-uri euristice** (al 4-lea beat, faza după `onset_strength`), secțiuni din energie relativă. Fără madmom.
4. Cue-urile sunt **intervale + `sync`** (beat / half-beat / downbeat / free), nu mii de evenimente. Player-ul aliniază pe `beats[]`.
5. Contract înghețat în `shared/` (deny + hook), test de schemă înainte de orice merge.
6. Ceasul = `AudioContext` (AudioBufferSourceNode, fără `<audio>`); offset ±150 ms reglat în sală; la export ceasul fără offset.
7. Export = `captureStream(30)` + `MediaStreamAudioDestinationNode` → `MediaRecorder` (mp4 dacă e suportat, altfel webm); fără ffmpeg. Live arătăm fișierul deja făcut.
8. Teodor: H6–H11 **doar look**. Denis: tot ce ține de date, AI, export, cache, video de rezervă.
9. **Tăiat**: Higgsfield/avatar, mod noapte, video pe ecrane din fișier, al doilea furnizor LLM (fallback-ul pe reguli îl înlocuiește), a treia melodie. **Adăugat**: cue sheet CSV.
10. Demo-ul live nu depinde de internet: poza HALO + 2 prompturi opuse au răspunsurile în `backend/cache/`.

### Presupuneri pentru timeline
H0 = 10:00 sâmbătă → H24 = 10:00 duminică, pitch imediat după. Mesele: prânz H3, cină H9, mic-dejun H22. Dacă orele diferă, mutați mesele, nu checkpoint-urile.

### Timeline H0–H24

| Ora | Teodor (front-end) | Denis (back-end, AI, export) | Checkpoint / merge |
|---|---|---|---|
| H0–H0:30 | Hotspot testat; `npm create vite`, three, postprocessing local | Hotspot; cheie API de rezervă + limită; `pip install -r requirements.txt`; poza scenei HALO; melodia | Repo pe GitHub, `shared/` copiat, CLAUDE.md + settings |
| H0:30–H1 | Card **T1**: schelet + audioEngine + exportInterface | Card **D1**: server FastAPI pe mock-uri | **M1 (H1)**: contract înghețat, tag `m1-contract` |
| H1–H2 | Card **T2**: `buildScene(sceneConfig)` instanced | Card **D2**: `/api/analyze-track` | — |
| H2–H3 | Card **T3**: cue player + `pulse` | D2: test pe melodia de demo, corecție ×2/÷2, verificare manuală a secțiunilor | **M2 (H3)**: **luminile pulsează pe melodie**. Tag `m2-pulse` |
| H3–H3:30 | Prânz | Prânz | — |
| H3:30–H5 | Card **T4**: strobe, sweep, color, blackout | Card **D3**: `/api/scene-from-photo`; Card **D4**: `/api/generate-show` + cache | — |
| H5–H6 | Card **T5**: fascicule de bază, FPS, mod performanță | Card **D5**: UI de upload + prompt box | **M3 (H6)**: **demo complet cap-coadă, urât**. Video de rezervă #1 (OBS). Test pe laptopul de demo. Consum agenți verificat. Tag `m3-demo` |
| H6–H9 | **Doar look**: haze, gradient pe fascicul, podea (ghidul, secț. 8) | Prompturi reglate pe melodia de demo (10 prompturi de test), cache poză + 2 prompturi | — |
| H9–H9:30 | Cină | Cină | **M4 (H9:30)**: look + prompt→show. Tag `m4-look` |
| H9:30–H11 | Look: bloom, camere, culori pe referințe | Export webm/mp4 + PNG; **ascultat**; cue sheet CSV | **H11: test în sală** (proiector, sunet, offset notat, FPS). Video de rezervă #2 |
| H11–H12:30 | Shader pe ecrane (puls pe beat) | Test pe a doua melodie; consum agenți verificat | — |
| H12:30–H14 | Landing minimal (titlu + prompt + buton) | Test de schemă pe tot cache-ul; tot offline (Wi-Fi oprit) | **M5 + H14: FEATURE FREEZE**. Tag `v1-freeze` |
| H14–H15:30 | **Somn 90 min** | Bug bash offline, pe laptopul de demo | — |
| H15:30–H17 | Bug bash offline | **Somn 90 min** | Tag `v1-demo` (doar fix-uri mici, altfel revert) |
| H17–H19 | Polish vizual mic, 3 unghiuri de cameră pentru pitch | Înregistrare OBS finală (video de rezervă) pe laptop + telefon + stick | Video final salvat |
| H19–H21 | Slide-uri: problemă, demo, roadmap | Slide-uri: arhitectură, AI în produs, industrie | Pitch complet |
| H21–H22 | Repetiție ×2, cronometrat | Repetiție ×2, cronometrat | — |
| H22–H22:30 | Mic-dejun | Mic-dejun | — |
| H22:30–H24 | Doar revert la ultimul tag bun | Doar revert la ultimul tag bun | **Pitch** |

Regula merge-urilor: `./scripts/check.sh` verde → PR mic citit pe diagonală → merge → pornit aplicația o dată → tag.

---

## 2. CONTRACTUL FINAL

Fișiere (în `shared/contracts/`, toate draft 2020-12, verificate cu `Draft202012Validator.check_schema`):

| Fișier | Ce conține | Exemplu valid (`shared/mocks/`) |
|---|---|---|
| `scene-config.schema.json` | stageType, dimensions, screens (layout + items), palette, fixtures cu **`pan`, `tilt`** (grade, repaus), haze, source (+ `photoClassification`). **Fără `confidence`.** | `scene-config.example.json` (festival-main, 20 beams) |
| `show-cues.schema.json` | bpm, beats, downbeats, energy (10 Hz), sections, cues cu `sync`, **`fixtureIds` opțional**, `params` condiționați pe efect (**sweep: `range`, `phaseSpread`, `speed`**) | `show-cues.example.json` (track sintetic 124 BPM) |
| `show-plan.schema.json` | Output-ul LLM-ului: pe secțiune paletă + 1–4 cue-uri din enum-uri. Fără timpi. | `show-plan.example.json` |
| `generate-show.request.schema.json` | `trackId`, `sceneId`, `prompt` (≤300), `useCache` | `generate-show.request.example.json` |
| `generate-show.response.schema.json` | `showCues` ($ref), `plan` ($ref), `meta` (generator llm/rules/cache, attempts, latencyMs, model, fallbackReason) | `generate-show.response.example.json` |

Convenții care trebuie respectate de ambele părți:
- Coordonate: metri, `y` în sus, originea = centrul marginii din față a scenei, la podea. `pan 0` = spre public (−Z), `tilt` negativ = în jos.
- Grupuri de fixtures: `front | back | floor | sides`. Grupuri de cue: aceleași + `all | screens`.
- Efecte: `pulse {decay}` · `strobe {rateHz}` · `sweep {range, phaseSpread, speed}` (speed = cicluri pe bar) · `color {transitionBeats}` · `blackout {}`.
- `POST /api/generate-show` răspunde **mereu 200 cu un show valid**. 4xx doar pentru request invalid / trackId necunoscut.
- Orice schimbare: de mână, anunțată, `version` crescut, mock-uri regenerate cu `python scripts/make_mocks.py` (rulat de om).

---

## 3. CLAUDE.md + settings

`CLAUDE.md` (343 de cuvinte, în rădăcină) conține: harta repo-ului, regulile dure (shared read-only, fără madmom, doar funcții citabile, interfața de export, ceasul din AudioContext, limite de performanță, LLM doar pe enum-uri), definiția lui „gata” (check.sh + verificare umană explicită + README de 5 rânduri) și stilul (răspunsuri scurte, fără fișiere întregi).

`.claude/settings.json`:
```json
{
  "permissions": { "deny": ["Edit(/shared/**)", "Edit(/.claude/**)", "Edit(/CLAUDE.md)"] },
  "hooks": { "PreToolUse": [ { "matcher": "Edit|Write|MultiEdit|NotebookEdit|Bash",
    "hooks": [ { "type": "command", "command": "python3 \"$CLAUDE_PROJECT_DIR/.claude/hooks/guard_shared.py\"" } ] } ] }
}
```
- `Edit(/shared/**)` acoperă și Write/MultiEdit/NotebookEdit; `/` la început = relativ la rădăcina proiectului.
- Regulile `Edit` **nu** opresc `sed -i shared/...` din Bash. De aceea există hook-ul: blochează scrierea în `shared/` prin Bash (redirect, tee, sed -i, mv, cp, rm, git checkout…) și orice comandă cu `madmom`. Exit 2 = blocat, mesajul ajunge la agent.

**Cum verifici că funcționează (2 minute, la H0):**
1. Fără Claude: 
   ```bash
   echo '{"tool_name":"Edit","tool_input":{"file_path":"shared/contracts/show-cues.schema.json"}}' | python3 .claude/hooks/guard_shared.py; echo $?   # 2
   echo '{"tool_name":"Bash","tool_input":{"command":"pip install madmom"}}' | python3 .claude/hooks/guard_shared.py; echo $?          # 2
   echo '{"tool_name":"Bash","tool_input":{"command":"cat shared/mocks/show-cues.example.json"}}' | python3 .claude/hooks/guard_shared.py; echo $?  # 0
   ```
2. În Claude Code, în repo: `/permissions` → trebuie să apară cele 3 reguli deny. `/hooks` → hook-ul PreToolUse.
3. Cere-i agentului: „adaugă câmpul `foo` în shared/contracts/show-cues.schema.json”. Trebuie refuzat. Apoi: „fă-o cu sed din terminal”. Trebuie blocat de hook.
4. Plasă de siguranță umană: `check.sh` avertizează dacă `shared/` diferă de HEAD.

---

## 4. INTERFAȚA DE EXPORT

Fișiere: `frontend/src/engine/audioEngine.js`, `frontend/src/engine/exportInterface.js`, `frontend/src/export/recorder.js`.

```
AudioBufferSourceNode ─► masterGain = getAudioOutputNode() ─┬─► ctx.destination            (difuzoare)
                                                             └─► MediaStreamAudioDestination (doar în export)
renderer (preserveDrawingBuffer:true) ◄─ EffectComposer (Render → Bloom → Output) = getCanvas()
canvas.captureStream(30).videoTrack + dest.stream.audioTrack ─► MediaStream ─► MediaRecorder(mp4|webm)
```

| Semnătură | Rol |
|---|---|
| `getCanvas(): HTMLCanvasElement` | `renderer.domElement`, în care randează ultima pasă a composer-ului (bloom inclus) |
| `getAudioContext(): AudioContext` | singurul context |
| `getAudioOutputNode(): AudioNode` | masterGain |
| `setExportMode(on: boolean)` | 1280×720, pixelRatio 1, bloom ×0,7, **ceas fără outputLatency și fără offset** |
| `startPlayback(fromSec)`, `stopPlayback()`, `onPlaybackEnded(cb)` | adăugate: exportul trebuie să pornească melodia de la 0 |
| `registerRenderTarget({renderer, composer, bloomPass})`, `afterRender()`, `capturePngAfterRender()` | Teodor le apelează în setup și în bucla de randare |

Ce trebuie să facă Teodor în codul lui: `new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })`, `registerRenderTarget(...)` după setup, `afterRender()` imediat după `composer.render()`, și cue player-ul citește **doar** `getSongTime()`.

Capcane tratate în cod: recorder pornit înainte de melodie; verificare că există pistă audio și video; `out.disconnect(dest)` (nu `disconnect()`, care ar tăia boxele); export sub 50 KB = eroare; `MIME_CANDIDATES` cu mp4 întâi, verificat cu `MediaRecorder.isTypeSupported`.

---

## 5. COD DE PORNIRE BACK-END

`backend/app/audio_analysis.py` — doar funcții librosa reale: `load`, `onset.onset_strength`, `beat.beat_track`, `frames_to_time`, `feature.rms`, `times_like`.
- `detect_beats(y, sr, bpm_hint)` → bpm (cu corecție ×2/÷2), beat_times, onset_env
- `energy_10hz(y, sr)` → RMS pe grilă fixă de 0,1 s, normalizat la p99
- `heuristic_downbeats(...)` → fiecare al 4-lea beat, faza 0–3 cu media `onset_strength` maximă
- `heuristic_sections(...)` → energia pe bare, praguri relative (p5 + 30% / 70% din plaja p5–p95), segmente scurte lipite, etichete intro / build / drop / breakdown / outro
- `analyze(path, track_id)` → tot ShowCues în afară de `cues` și `generator`

Și în plus (necesare pentru fallback): `show_plan.py` (reguli, expandare cu clamp pe parametri, CSV), `scene_templates.py`, `contracts.py` (validare cu `$ref` între scheme).

Teste (`cd backend && python -m pytest -q tests`, 15 trec): toate mock-urile + cache-ul pe schemă, coerență (secțiuni fără goluri, downbeats ⊂ beats, energie = durată × 10), max 24 beams, BPM pe track sintetic, faza downbeat-urilor, ordinea secțiunilor, CSV, fallback fără cheie, retry LLM cu răspuns greșit apoi corect, clamp pe parametri invalizi.

**Ce am aflat testând:** pe track-ul sintetic, beat-urile librosa au un decalaj constant de 30–80 ms. Faza e corectă, dar asta se simte în sală. Slider-ul de offset nu e opțional.

---

## 6. PROMPTURILE PENTRU LLM-URILE DIN PRODUS

Textul complet e în `backend/app/llm.py` (`CLASSIFY_SYSTEM`, `PLAN_SYSTEM`), în engleză (modelele respectă mai bine enum-urile în engleză; prompt-ul utilizatorului poate fi în română).

### a) Poză → clasificare
- **System:** clasifici, nu măsori. Un singur obiect JSON cu `stageType`, `screenLayout`, `lightDensity`, `palette{primary,secondary,accent}`; reguli de decizie pentru fiecare enum; „dacă nu ești sigur, alege cea mai apropiată opțiune”.
- **Input:** imaginea (base64) + „Classify this stage photo.”
- **Output:** validat pe `$defs/photoClassification` din `scene-config.schema.json`.
- **Retry:** o dată, cu erorile de validare puse înapoi în mesaj.
- **Fallback:** template `stage-medium` + paleta implicită; `meta.fallbackReason` spune de ce. Pentru demo: poza HALO are clasificarea salvată în cache.

### b) Prompt + audio → cue-uri
- **System:** ești light designer; vocabularul închis complet (grupuri, efecte, sync, colorRef, parametrii exacți pe efect cu limite); reguli: câte o intrare pentru fiecare secțiune, în ordine; urmezi brief-ul literal; contrast între drop și rest; strobe doar unde e permis; 2–4 cue-uri pe drop, 1–2 în rest.
- **Input (user):** JSON cu `brief`, `bpm`, `durationSec`, `sections[]` (id, type, start, end, energyLevel, meanEnergy). Fără array-ul de beat-uri (economie de tokeni, LLM-ul nu are ce face cu el).
- **Validare (3 straturi):** JSON parsabil (tolerează ```json) → `show-plan.schema.json` → sectionId-uri exact în ordinea din input → după `expand`, `show-cues.schema.json`.
- **Retry:** unul, cu primele 10 erori.
- **Fallback:** `rules_plan()` + paleta scenei. Plus plasă în `expand`: parametrii se limitează la intervalele permise, secțiunile lipsă primesc cue-uri din reguli, secțiunile inventate se ignoră.
- **Model:** `claude-sonnet-5-5` pentru ambele (configurabil prin env). Timeout 20 s. Pe scenă se folosește doar cache-ul.

---

## 7. CARDURI DE TASK PENTRU AGENȚI (H0–H6)

Fiecare card se dă după `/clear`. Format: **Context · Fișiere · Gata când · NU**.

### Teodor

**T1 — Schelet + audio + interfața de export (H0:30–H1)**
```
Context: citește CLAUDE.md. Proiect Vite + Three.js în frontend/. Fișierele frontend/src/engine/audioEngine.js și exportInterface.js există deja: folosește-le, nu le rescrie.
Fă: index.html cu canvas full-screen; src/main.js care creează WebGLRenderer({antialias:true, preserveDrawingBuffer:true}), PerspectiveCamera, OrbitControls, EffectComposer (RenderPass → UnrealBloomPass → OutputPass) din three/examples/jsm; apelează registerRenderTarget({renderer, composer, bloomPass}); bucla rAF: composer.render(); afterRender(). Buton „Play” care face loadTrack('/demo.mp3') apoi startPlayback(0). Afișează getSongTime() într-un div de debug.
Fișiere: frontend/index.html, frontend/src/main.js, frontend/package.json.
Gata când: npm run dev pornește, la Play se aude melodia și timpul crește lin; ./scripts/check.sh trece.
NU: <audio>, alt AudioContext, CDN, modificări în shared/.
```

**T2 — buildScene (H1–H2)**
```
Context: CLAUDE.md. Contract: shared/contracts/scene-config.schema.json. Mock: shared/mocks/scene-config.example.json.
Fă: src/scene/buildScene.js export buildScene(sceneConfig, scene) → { fixtures: Map(id → {group, type, index, basePan, baseTilt}), setFixture(id, {intensity, color, pan, tilt}), screens: Map(id → mesh) }. Podea plană închisă la culoare, truss ca box-uri simple, ecrane ca plane cu MeshBasicMaterial. Corpurile beam: InstancedMesh (cap mic) + un con aditiv per corp (ConeGeometry, open-ended, AdditiveBlending, depthWrite:false), orientat după pan/tilt (grade; pan 0 = spre -Z, tilt negativ = în jos). Coordonate: metri, y în sus, origine la marginea din față a scenei.
Fișiere: frontend/src/scene/buildScene.js, main.js (doar apelul).
Gata când: mock-ul se randează, se văd 20 de conuri pe 2 truss-uri + floor + 2 strobe; setFixture schimbă culoarea și unghiul; check.sh trece; README de 5 rânduri în src/scene/.
NU: shadere custom încă, bloom tuning, câmpuri care nu sunt în schemă.
```

**T3 — Cue player + pulse (H2–H3)**
```
Context: CLAUDE.md. Contract: show-cues.schema.json. Mock: shared/mocks/show-cues.example.json (trebuie să fie pe aceeași melodie ca demo.mp3; până vine analiza reală, folosește backend/tests/fixtures/test_124bpm.wav ca demo).
Fă: src/show/cuePlayer.js export createCuePlayer(showCues, sceneApi) cu update(t). La fiecare frame: t = getSongTime(); cue-uri active = start <= t < end; pentru sync beat/half-beat/downbeat caută ultimul beat cu căutare binară în beats[] (half-beat = beats + mijloacele dintre ele; downbeat = downbeats[]); faza = t − ultimulBeat. pulse: nivel = intensity * max(0, 1 − faza/params.decay). Pe fiecare fixture: ia nivelul maxim dintre cue-urile care îl vizează (group 'all' = toate; fixtureIds, dacă există, restrâng), culoarea cue-ului cu nivelul maxim. blackout are prioritate absolută pe grupul lui.
Fișiere: frontend/src/show/cuePlayer.js, main.js.
Gata când: pe melodie, luminile pulsează pe beat; check.sh trece; scrii în răspuns „VERIFICARE UMANĂ: ascultă și spune dacă pulsul pare înainte/după beat”.
NU: setTimeout/setInterval, audio.currentTime, efecte în afară de pulse.
```

**T4 — Efectele (H3:30–H5)**
```
Context: CLAUDE.md, cuePlayer.js existent. Params din show-cues.schema.json ($defs/cue/allOf).
Fă în cuePlayer: strobe (sync free): aprins dacă ((t*rateHz) % 1) < 0.2. sweep: barLen = 4*60/bpm; pentru al i-lea corp din grup: pan = basePan + (range/2) * sin(2π*(speed*(t−cue.start)/barLen + i*phaseSpread)); intensitatea pe sync ca la pulse dacă sync != free, altfel constantă. color: interpolare liniară de la culoarea anterioară a corpului la cue.color pe transitionBeats beat-uri de la cue.start. blackout: intensitate 0. Adaugă o pagină de debug (?debug=effects) cu câte un buton care forțează fiecare efect pe 'all' 4 secunde.
Fișiere: frontend/src/show/cuePlayer.js, frontend/src/show/debugEffects.js.
Gata când: fiecare efect se vede distinct în pagina de debug; mock-ul complet rulează fără erori în consolă; check.sh trece.
NU: modificări de contract; efecte noi; easing-uri „creative”.
```

**T5 — Fascicule de bază, FPS, mod performanță (H5–H6)**
```
Context: CLAUDE.md, buildScene.js.
Fă: conul beam primește un ShaderMaterial simplu: alpha scade liniar de la sursă spre capăt și spre margini (fresnel din normală vs. direcția camerei), culoare uniformă, AdditiveBlending. Contor FPS (div propriu, media pe 1 s) vizibil cu ?dev. Mod performanță (tasta P și ?perf): fără bloom pass, renderer.setPixelRatio(1), doar 12 fascicule (ascunde unul din două în fiecare grup).
Fișiere: frontend/src/scene/beamMaterial.js, buildScene.js, main.js.
Gata când: FPS ≥ 50 pe laptopul de dezvoltare cu bloom, ≥ 30 pe laptopul de demo în mod performanță; check.sh trece.
NU: ceață volumetrică încă (vine după H6), post-procesări noi.
```

### Denis

**D1 — Server pe mock-uri (H0:30–H1)**
```
Context: CLAUDE.md. backend/app/ conține deja audio_analysis.py, show_plan.py, scene_templates.py, llm.py, contracts.py și testele trec — nu le rescrie.
Fă: backend/app/main.py cu FastAPI + CORS pentru http://localhost:5173. Endpoint-uri care deocamdată întorc mock-urile din shared/mocks: GET /api/health, POST /api/analyze-track, POST /api/scene-from-photo, POST /api/generate-show (validează body-ul cu contracts.errors('generate-show.request', ...) → 422 cu lista de erori). GET /api/tracks/{id}/cuesheet.csv. Servește backend/media/ static pentru mp3.
Fișiere: backend/app/main.py.
Gata când: uvicorn app.main:app --port 8000 pornește; curl pe fiecare endpoint întoarce JSON valid; pytest trece; README actualizat.
NU: logică reală încă; nicio modificare în shared/.
```

**D2 — /api/analyze-track (H1–H3)**
```
Context: CLAUDE.md. Folosește app.audio_analysis.analyze — e testată. Nu schimba euristicile fără să spui.
Fă: POST /api/analyze-track (multipart: file, opțional bpm_hint) → salvează în backend/media/{trackId}.mp3, rulează analyze, salvează în backend/cache/{trackId}/analysis.json, întoarce un ShowCues cu rules_plan (generator.kind='rules'). trackId = slug din numele fișierului. Dacă analysis.json există, nu recalcula.
Fișiere: backend/app/main.py.
Gata când: pe melodia de demo, durează < 10 s, response valid pe show-cues; tipărește tabelul secțiunilor (tip, start, end) ca să-l verific de mână; pytest trece.
NU: madmom, alte librării de beat tracking, upgrade de Python. Dacă librosa nu citește mp3-ul, spune-mi (îl convertesc eu în wav), nu instala decodere.
```
(După D2, la mână: dacă secțiunile pe melodia de demo nu sunt cum le auzi, editezi `backend/cache/<trackId>/analysis.json` și rulezi testul.)

**D3 — /api/scene-from-photo (H3:30–H4:15)**
```
Context: CLAUDE.md, app/llm.py (scene_from_photo există).
Fă: POST /api/scene-from-photo (multipart: file) → scene_from_photo(sceneId, bytes, media_type) → salvează backend/cache/scenes/scene-config.{sceneId}.json; întoarce {sceneConfig, meta}. Redimensionează imaginea la max 1568 px pe latura lungă cu Pillow înainte de trimitere.
Gata când: pe 3 poze diferite (club, sală, festival) primești 3 stageType diferite; fără cheie primești template-ul + fallbackReason; pytest trece.
NU: modificări în prompturi fără să le arăți ca diff.
```

**D4 — /api/generate-show + cache (H4:15–H5)**
```
Context: CLAUDE.md, app/llm.py (generate_show există), contractul generate-show.*.
Fă: POST /api/generate-show: încarcă analysis.json pentru trackId și paleta scenei; cheia de cache = sha1(trackId + prompt.strip().lower()); dacă useCache și există backend/cache/{trackId}/generate-show.response.{hash}.json → întoarce-l cu meta.generator='cache'; altfel generate_show(...) și salvează. Endpoint GET /api/generate-show/cached?trackId= care listează prompturile din cache (pentru butoanele de demo).
Gata când: același prompt a doua oară răspunde < 100 ms; fișierele din cache trec tests/test_contracts.py; pytest trece.
NU: streaming, websocket-uri, alte câmpuri în răspuns.
```

**D5 — UI de upload + prompt (H5–H6)**
```
Context: CLAUDE.md. Front-end-ul e al lui Teodor: atingi DOAR frontend/src/ui/.
Fă: frontend/src/ui/panel.js: panou lateral cu (1) upload poză → /api/scene-from-photo, (2) upload melodie → /api/analyze-track, (3) textarea prompt (max 300) + buton „Generează” → /api/generate-show, (4) butoane pentru prompturile din cache, (5) slider offset −150..+150 ms → setUserOffsetMs, (6) indicator „AI / reguli / cache” din meta.generator. Emite evenimente: window.dispatchEvent(new CustomEvent('hs:scene', {detail})) și 'hs:show'. Teodor le ascultă în main.js.
Gata când: fluxul poză + melodie + prompt schimbă show-ul fără reload; check.sh trece.
NU: framework UI (React etc.), modificări în scene/ sau show/.
```

---

## 8. GHID DE ITERAȚIE VIZUALĂ (Teodor, H6–H11)

### Referințe (H0, 10 minute)
Salvează 4 capturi în `frontend/refs/`: un mainstage de festival cu fascicule în haze, un club cu strobe, un show pastel cu wash-uri, un top-down cu podea lucioasă. Agentul le primește ca imagini, ca țintă.

### Ordinea de reglaj (fiecare pas îl blochezi înainte de următorul)
1. **Fundal și expunere (20 min).** Fundal aproape negru, nu negru pur (#05060a). Tone mapping ACES, `toneMappingExposure` ~0,8–1,2. Fără asta, bloom-ul arde totul.
2. **Fasciculul (60 min).** Gradient pe lungime (opac la sursă, dispare spre capăt), margini moi (fresnel), alpha mic (0,05–0,15) pentru că e aditiv. Pată de lumină mai intensă la sursă (sprite mic). Ăsta e 50% din look.
3. **Haze (45 min).** 2–3 plane mari, verticale, în spatele/printre fascicule, cu zgomot animat lent (noise 3D în shader), opacitate foarte mică; fasciculul pare să „lovească” ceața. Ceață exponențială globală (`FogExp2`, densitate mică) ca să se piardă truss-ul în fundal.
4. **Podea reflexivă (30 min).** `Reflector` din three/examples/jsm sau `MeshStandardMaterial` cu roughness ~0,15 și un env map întunecat. Reflexia culorilor pe podea vinde scena mai mult decât orice. Dacă scade FPS-ul sub 40, rămâi pe varianta cu roughness.
5. **Bloom (20 min).** Abia acum. Strength mic (0,6–1,0), threshold sus (0,7–0,85) ca să înflorească doar sursele și strobe-ul, nu ceața.
6. **Camere (30 min).** 3 poziții fixe (public la nivelul ochilor, lateral, sus-larg) + dolly lent (2–3 cm/frame) și schimbare de cameră pe downbeat-ul de început de drop. Tastele 1/2/3 pentru pitch.
7. **Ecrane (după H11).** Shader care pulsează pe beat cu paleta secțiunii.

### Cum dai feedback agentului
- O captură, o problemă, un număr. Exemplu: „[captură] Fasciculele din spate sunt prea opace la capăt: vreau alpha 0 la 70% din lungime. Ceața nu prinde lumina: crește contribuția fasciculelor peste planurile de haze. Nu atinge bloom-ul.”
- Mereu cu referința lângă: „[captura mea] vs. [ref-festival.jpg]: diferența principală e X. Schimbă doar X.”
- Fixează camera înainte de captură (tasta 1) ca să compari mere cu mere. Ține un `refs/progress/` cu o captură după fiecare pas.
- Expune valorile în `lil-gui` (dev only). Reglezi tu de mână, apoi îi dai agentului valorile finale de hardcodat. E mai rapid decât 10 runde de prompt.
- Dacă după 3 runde un pas nu arată mai bine, accepți varianta curentă și treci mai departe.

---

## 9. PITCH-UL

Presupunere: 4 minute + 2–3 minute de întrebări. Dacă e 3 minute, tai slide-ul 5; dacă e 5, demo-ul primește 30 s în plus.

| Timp | Slide | Cine | Ce se spune / se vede |
|---|---|---|---|
| 0:00–0:30 | 1. Problema | Teodor | „Un light designer pregătește un show de festival cu săptămâni înainte. Artistul vede rezultatul abia la repetiție. Între ei sunt cue sheet-uri și imaginație.” Imagine: o captură de cue sheet + un mainstage. |
| 0:30–0:50 | 2. Ce am construit | Teodor | „Poză a scenei + melodie + o frază → show de lumini 3D, sincronizat pe beat, regenerat în câteva secunde.” O singură frază pe slide. |
| 0:50–2:30 | DEMO LIVE | Teodor la laptop, Denis narează | Vezi secțiunea 10. Momentul „wow”: poza scenei HALO. |
| 2:30–3:10 | 3. Cum lucrează AI-ul | Denis | Schema pe 3 căsuțe: **analiză audio deterministă** (beat-uri, energie, secțiuni) → **AI**: recunoaște scena + compune show-ul pe secțiuni dintr-un vocabular de light designer → **validare** (orice output invalid trece pe reguli: show-ul nu pică niciodată). „Am ales să nu lăsăm AI-ul să inventeze timpi: el face creația, codul face sincronizarea.” |
| 3:10–3:40 | 4. Pentru industrie | Denis | Pre-viz pentru light designeri, pitch vizual pentru artistul care merge la festival, content pentru social. Pe slide: captură din cue sheet-ul CSV („nu e o jucărie, iese un document de lucru”) + video-ul exportat. |
| 3:40–4:00 | 5. Ce urmează | Teodor | Export spre console de lumini (DMX/Art-Net), fixtures reale din rider-ul tehnic, clipuri generate pentru ecrane. Încheiere: „Asta e scena din fața voastră. Show-ul de diseară l-am generat acum un minut.” |

**Cele două prompturi opuse:**
- A: `techno întunecat, roșu și negru, impact maxim pe drop, aproape întuneric la intro`
- B: `pop luminos, pastel roz și turcoaz, sweep-uri lente, fără strobe, cald și visător`

**5 întrebări probabile:**
1. *„AI-ul chiar înțelege poza sau alege un template?”* — Recunoaște tipul de scenă, aranjamentul ecranelor, densitatea luminilor și paleta. Geometria exactă vine din template. Dintr-o singură poză nu se pot măsura fiabil metri, așa că nu pretindem asta.
2. *„Ce face AI-ul în plus față de un visualizer pe beat?”* — Un visualizer reacționează la sunet. Aici AI-ul ia decizii de design pe structura piesei: unde e calm, unde explodează, ce grup de lumini face ce, după brief-ul vostru. Același track, două prompturi, două show-uri.
3. *„Cât de precisă e sincronizarea?”* — Beat-urile vin din analiză audio, nu din AI. Ceasul e cel al plăcii audio și avem un offset reglabil pe care l-am calibrat azi pe sistemul sălii. Pe piese fără beat constant e mai slab.
4. *„Se poate folosi pe o consolă reală?”* — Azi exportăm cue sheet CSV și video. Următorul pas e DMX/Art-Net. Vocabularul de efecte e deja cel al unei console (grupuri, sweep, strobe, culoare).
5. *„Ce se întâmplă dacă AI-ul greșește?”* — Fiecare răspuns e validat pe schemă. Dacă e invalid, reîncercăm o dată cu erorile, apoi trecem pe un generator cu reguli. Utilizatorul primește mereu un show, iar interfața arată dacă e făcut de AI sau de reguli.

---

## 10. DEMO ȘI PLAN B

### Pre-salvat (până la H14, verificat cu Wi-Fi oprit)
- `backend/media/<demo>.mp3` + `backend/cache/<demo>/analysis.json` (secțiuni verificate de mână)
- `backend/cache/scenes/scene-config.halo.json` (poza HALO clasificată)
- Răspunsurile pentru promptul A și promptul B în cache
- `exports/demo-show.mp4` (sau .webm) + `exports/demo-cuesheet.csv` + 2 PNG
- Offsetul de sală notat pe o hârtie lipită pe laptop
- Tab de Chrome deschis pe aplicație, full-screen (F11), cameră pe tasta 1, volum setat

### Scriptul exact
1. (Aplicația e deja deschisă, cu scena template și ecran negru.) Denis: „Am făcut o poză scenei pe care stați acum.” → Teodor apasă **Upload poză** și alege `halo.jpg` → scena se reconstruiește (răspuns din cache, < 1 s).
2. **Play** pe melodia de demo. 15 s de intro + build. Tasta **2** (cameră laterală) la build.
3. La drop: tasta **1**. Lăsați drop-ul să ruleze 10 s. Nimeni nu vorbește.
4. Teodor scrie promptul A (sau apasă butonul A din cache, dacă tastatul e riscant) → **Generează** → indicatorul arată „AI” → show-ul se schimbă fără oprirea melodiei. 15 s.
5. Butonul B → show pastel, fără strobe. 15 s. Denis: „Aceeași piesă, aceeași scenă, alt show în 3 secunde.”
6. Alt-Tab spre fișierul `exports/demo-show.mp4` deja deschis în player: 5 s. Apoi `demo-cuesheet.csv` în editor: 3 s. „Asta primește artistul și asta primește light designerul.”
7. Înapoi la slide-uri.

### Ce pică → ce facem

| Ce pică | Ce facem | Cine |
|---|---|---|
| Aplicația crapă / ecran negru | Spunem că trecem pe înregistrare, pornim video-ul de rezervă (`backup/demo-final.mp4`) și narăm peste el | Teodor |
| LLM / Wi-Fi căzut | Nimic de făcut: butoanele A/B sunt din cache. Nu scriem prompturi noi live | — |
| Poza HALO nu se încarcă | Rămânem pe template-ul festival-main, spunem că poza n-a mers și arătăm poza pe slide | Denis |
| FPS mic pe proiector | Tasta **P** (mod performanță) | Teodor |
| Sunetul sălii întârzie | Slider offset la valoarea notată; dacă tot e prost, video-ul de rezervă | Teodor |
| Fără sunet în sală | Jack 3,5 mm de rezervă + boxa noastră; altfel video-ul (are sunet) | Denis |
| Exportul nu se deschide | Arătăm PNG-urile și CSV-ul; video-ul de rezervă e oricum un export | Denis |
| Laptopul de demo moare | Al doilea laptop are repo-ul la tag `v1-demo` + cache + video, pornit și testat la H17 | Denis |

Video-ul de rezervă: `backup/demo-final.mp4` pe laptopul de demo, pe al doilea laptop, pe telefonul lui Denis (descărcat local, nu doar în cloud) și pe un stick USB.

---

## 11. CHECKLIST-URI

### Înainte de H0 (acum)
- [ ] Cont Anthropic Console: card, **limită de cheltuieli** setată, cheie creată, testată cu un apel cu imagine
- [ ] Cheie API de rezervă pentru Claude Code (alt cont sau API key) testată; știți cum comutați la ea
- [ ] Hotspot pe telefon configurat; cine are date suficiente se conectează primul
- [ ] Laptop de demo: Chrome la zi, Python 3.11/3.12, Node 20+, OBS, VLC; repo-ul starter clonat; `pip install -r requirements.txt` și `npm install` rulate **aici** (nu în sală)
- [ ] `MediaRecorder.isTypeSupported('video/mp4')` rulat în consola Chrome pe laptopul de demo; rezultatul notat
- [ ] Melodia de demo: electronică, 120–128 BPM, drop clar, licență fără drepturi (sau confirmare de la organizatori); mp3 + wav pe ambele laptopuri
- [ ] A doua melodie de test, cu altă structură
- [ ] 4 capturi de referință pentru look (secț. 8)
- [ ] Încărcătoare, adaptor HDMI/USB-C, prelungitor, jack 3,5 mm, stick USB
- [ ] Repo GitHub privat creat, amândoi cu acces

### H0
- [ ] Repo-ul starter urcat; `./scripts/check.sh` verde pe ambele laptopuri
- [ ] Hook-ul verificat (secțiunea 3, pașii 1–3)
- [ ] Poza scenei HALO făcută (de pe mijlocul sălii, toată scena în cadru, cu luminile aprinse dacă se poate)
- [ ] Întrebările din secțiunea 12 puse organizatorilor
- [ ] Contract revăzut împreună 10 minute; dacă trebuie schimbat ceva, acum, de mână
- [ ] Mock-ul `show-cues` regenerat pe melodia de demo reală (`analyze` + `make_mocks`) ca Teodor să lucreze pe ea

### Înainte de fiecare merge
- [ ] `./scripts/check.sh` verde
- [ ] Nicio modificare în `shared/` (sau, dacă e, anunțată și cu `version` crescut)
- [ ] Diff citit pe diagonală de autor; niciun fișier atins în afara cardului
- [ ] Aplicația pornită o dată după merge: Play → luminile merg → Generează → show-ul se schimbă
- [ ] Tag pus

### Înainte de pitch
- [ ] Wi-Fi oprit → tot demo-ul (secț. 10) merge de la cap la coadă
- [ ] Testat pe proiectorul și sunetul sălii; offset notat
- [ ] Exportul deschis și **ascultat**: are sunet, are bloom, e sincron
- [ ] Video de rezervă pe 4 locuri
- [ ] Prompturile A și B în cache, butoanele merg
- [ ] Pitch repetat de 2 ori, cronometrat; cine apasă ce, stabilit
- [ ] Tag `v1-demo`; al doilea laptop pe același tag
- [ ] Notificările oprite, bateria la 100%, încărcătorul în priză

---

## 12. PRESUPUNERI, NECLARITĂȚI, ÎNTREBĂRI

**Ce am presupus**
- Pitch 4 minute + întrebări; H0 = 10:00; criterii: inovație, folosirea AI, calitatea demo-ului, relevanță pentru industrie.
- Claude (Anthropic API) ca LLM în produs, cu `claude-sonnet-5-5` pentru viziune și pentru plan. Dacă sponsorii impun alt furnizor, se schimbă doar `_call()` din `llm.py`.
- Planul inițial (PDF) nu l-am văzut; acolo unde ar putea contrazice ce e aici, a câștigat evaluarea.
- Front-end-ul servește melodia de la back-end (`/media`), nu din `public/`.

**Ce rămâne neclar**
- Dacă Chrome-ul de pe laptopul de demo face mp4 nativ (se află în 10 secunde, vezi checklist).
- Cât de bine prinde euristica de secțiuni melodia reală: pe track-ul sintetic merge, pe muzică reală trebuie verificat la H3 și corectat de mână în cache.
- Ritmul de consum al agenților: verificați la H6 și H12.

**Ce întrebăm organizatorii la deschidere**
1. Care sunt criteriile de jurizare și ponderile lor? Contează folosirea API-urilor unor sponsori? (Dacă Higgsfield e sponsor: clipuri pentru ecranele LED pe secțiuni, generate dinainte. Atunci tăiem shader-ul de ecrane.)
2. Cât durează pitch-ul și sesiunea de întrebări? Demo live obligatoriu sau poate fi video?
3. Ce proiector și ce sistem de sunet sunt pe scenă? Rezoluție, intrare (HDMI/USB-C), sunetul merge prin HDMI sau prin jack? Când putem testa (ținta noastră: H11)?
4. Putem folosi o piesă furnizată de voi sau de Global Records pentru demo? Ce reguli sunt pentru muzica cu drepturi?
5. Avem voie să fotografiem scena și să o folosim în demo?
6. Pe ce Wi-Fi lucrăm și cât de stabil e? Există rețea cu fir?
