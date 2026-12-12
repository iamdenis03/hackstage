# HANDOFF — Hackstage (context pentru Claude Code)

Citește întâi `CLAUDE.md` (regulile) și apoi fișierul ăsta. Planul complet e în `PLAN.md`. Nu reciti tot repo-ul: harta e mai jos.

## Situația (actualizat sâmbătă 12 dec 2026, după D1)
- **Repo refăcut de la zero după H0.** Codul scris înainte de H0 a fost șters, iar repo-ul GitHub e recreat. Din vechiul repo s-au păstrat doar specificațiile: `PLAN.md`, `CLAUDE.md`, acest fișier, `shared/contracts/` și `.claude/`. Backup complet (cod vechi inclus): `Desktop\hackstage-backup-pre-h0.zip`. **Nu restaura cod din backup** fără acordul lui Denis.
- Commit-uri: `8231f51` (specificații), `77bfc31` (D1, tag `m1-contract`).

- Hackathon Hackstage.ai (AI pentru muzică/film/festivaluri, co-organizat de Global Records), 24h, HALO Events București.
- **H0 = 09:45 sâmbătă → pitch duminică ~09:45.**
- Echipa: **Denis** (eu: back-end Python/FastAPI/librosa, AI-ul din produs, export video, UI de upload) și **Teodor** (front-end Vite + Three.js: scenă, lumini, cue player, look). Tot codul îl scriu agenții; noi scriem specificații, facem review, testăm, reglăm.
- Repo: https://github.com/iamdenis03/hackstage (public, `main`). Teodor (`teodorn12`) e invitat din nou cu drept de push. Copia mea locală: `Desktop\hackstage` (Windows).

## Produsul
Poză de scenă + melodie → scenă 3D Three.js cu light show sincronizat pe beat → export video. Funcția principală de AI: utilizatorul scrie un prompt („techno întunecat, roșu, strobe pe drop”), LLM-ul generează cue-uri pe secțiuni dintr-un vocabular închis, show-ul se regenerează în câteva secunde.

## Decizii luate (nu le redeschide fără motiv)
1. LLM-ul scrie doar `ShowPlan` (enum-uri pe secțiuni, fără timpi). Codul pune timpii (`show_plan.expand`). Validare → 1 retry cu erorile → fallback pe reguli. `/api/generate-show` răspunde mereu 200 cu show valid.
2. Poza = clasificare pe enum-uri (stageType, screenLayout, lightDensity, paletă). Geometria vine din 3 template-uri. Fără `confidence`.
3. Downbeat-uri euristice (al 4-lea beat, faza după onset_strength), secțiuni din energie relativă. **Fără madmom.**
4. Cue-uri = intervale + `sync` (beat/half-beat/downbeat/free), nu evenimente per beat.
5. Ceasul = AudioContext (AudioBufferSourceNode, fără `<audio>`). Live: `currentTime − startedAt − outputLatency + offset`. **La export: fără outputLatency și fără offset** (sunetul înregistrat nu trece prin latența boxelor).
6. Export: `canvas.captureStream(30)` + `MediaStreamAudioDestinationNode` → `MediaRecorder`, mp4 dacă `isTypeSupported`, altfel webm. Fără ffmpeg. În demo arătăm fișierul deja exportat.
7. Tăiat: Higgsfield/avatar, mod noapte, video din fișier pe ecrane, al doilea furnizor LLM, a treia melodie. Adăugat: cue sheet CSV.
8. LLM: Anthropic, `claude-sonnet-5-5` pentru viziune și plan (env `LLM_MODEL_VISION`, `LLM_MODEL_PLAN`, `ANTHROPIC_API_KEY` în `.env`).

## Harta repo-ului (ce EXISTĂ acum)
- `shared/contracts/` — 5 scheme JSON 2020-12: `scene-config`, `show-cues`, `show-plan`, `generate-show.request`, `generate-show.response`. **Read-only pentru agenți** (deny în `.claude/settings.json` + hook `.claude/hooks/guard_shared.py`).
- `shared/mocks/` — 5 exemple `*.example.json`, sintetice (124 BPM, 64 s, `trackId` = `test-124`, scena `halo-demo`), valide pe contract. Nu vin din analiză audio reală.
- `backend/app/main.py` — FastAPI. **Real (D2):** `POST /api/analyze-track` (multipart `file` .mp3/.wav/.ogg/.flac + `bpm_hint`) → salvează `backend/media/{trackId}{ext}`, `analyze`, cache `backend/cache/{trackId}/analysis.json` (dacă există nu recalculează), întoarce ShowCues din `rules_plan` (`generator.kind='rules'`); 415 extensie, 422 audio ilizibil. `GET /api/tracks/{id}/cuesheet.csv` = show-ul din reguli dacă track-ul e în cache, altfel mock. **Încă pe mock-uri:** `POST /api/scene-from-photo`, `POST /api/generate-show` (422 + `{errors}` real). `GET /api/health`, static `/media`. CORS: `http://localhost:5173`. Env `HS_MOCKS_DIR`, `HS_CACHE_DIR` (doar pentru teste).
- `backend/app/audio_analysis.py` — `detect_beats` (×2/÷2), `energy_10hz`, `heuristic_downbeats`, `heuristic_sections`, `analyze`, `sections_table`. CLI: `python -m app.audio_analysis melodie.mp3 [bpm_hint]` tipărește tabelul secțiunilor.
- `backend/app/contracts.py` — `validator(name)`, `errors(name, doc)` (max 10 erori „cale: mesaj”).
- `backend/app/show_plan.py` — `rules_plan(analysis, palette)`, `expand(analysis, plan, generator, palette)` (clamp pe parametri/intensitate, secțiuni lipsă → reguli, inventate → ignorate), `cue_sheet_csv(show)`, `PARAM_SPEC`, `DEFAULT_PALETTE`.
- `backend/tests/test_api.py` (11) + `test_analysis.py` (9, track sintetic 124 BPM generat în test) — 20 trec.
- `backend/requirements.txt` — D1 + `librosa`, `soundfile` (instalat: librosa 1.0.1, libsndfile 1.2.2 → citește mp3 fără ffmpeg). Venv: `backend/.venv` (Python 3.12, ignorat de git).
- `frontend/` (T1) — Vite 8 + three 0.187. `index.html` (canvas `#stage`, Play, div debug), `src/main.js` (renderer cu `preserveDrawingBuffer`, OrbitControls, composer Render→Bloom→Output, `registerRenderTarget`, bucla `composer.render(); afterRender()`), `src/engine/audioEngine.js` (singurul AudioContext, `loadTrack`, `startPlayback`, `stopPlayback`, `onPlaybackEnded`, `getSongTime`, `setUserOffsetMs`), `src/engine/exportInterface.js` (`getCanvas`, `getAudioContext`, `getAudioOutputNode`, `setExportMode`, `registerRenderTarget`, `afterRender`, `capturePngAfterRender`, `isExportMode`). `public/demo.mp3` = placeholder sintetic 124 BPM / 64 s, primul beat la 0 s (grila mock-ului).
- `frontend/src/scene/` (T2 + fascicule volumetrice) — `buildScene.js` (podea, truss, ecrane, capete cu lentilă HDR, SpotLight pe suprafețe; `setFixture`), `volumetricBeams.js` (toate fasciculele într-un draw call instanțiat: intersecție analitică rază–con + ray marching HG + haze cu zgomot + gobo + ocluzie din depth), `VolumetricPass.js` (depth prepass, target HDR la rezoluție redusă, compunere aditivă înainte de bloom), `beamProfiles.js` (profile beam/spot/wash, atmosferă, presetări low/medium/high), `beamTest.js` (`?beamtest=...`). `main.js`: tone mapping Neutral, camerele 1–4, Q = calitate, P = mod performanță, `?gui` (lil-gui din three), FPS în HUD, mișcare subtilă în repaus (`?still` o oprește). `frontend/vite.config.js` = doar `server.fs.allow: ['..']`.

**NU există (trebuie refăcute de la zero, din specificațiile din `PLAN.md`):**
- `backend/app/llm.py` (D3/D4), `backend/app/scene_templates.py` (D3).
- `backend/tests/fixtures/` și `scripts/` (`check.sh`, `make_test_track.py`, `make_mocks.py`). Track-ul sintetic e generat de `synth_track()` din `tests/test_analysis.py`.
- `frontend/src/export/recorder.js` (Denis), `frontend/src/show/`.
- `backend/media/` se creează la pornirea serverului (nu e în `.gitignore`). `backend/cache/` se creează la prima analiză.

## Ce am aflat testând
- librosa are un decalaj constant de **30–80 ms** pe beat-uri (faza e corectă). Slider-ul de offset ±150 ms e obligatoriu și se reglează pe boxele sălii.
- Pragurile pe percentile simple (p70) fragmentau secțiunile; folosim p5 + 30% / 70% din plaja p5–p95. Doar segmentele `mid` dinaintea unui drop devin `build`.
- Pe Windows, git a convertit LF → CRLF în working copy. Dacă `scripts/check.sh` nu rulează în Git Bash: adaugă `.gitattributes` cu `*.sh text eol=lf`.
- Regulile `Edit(...)` din settings nu blochează Bash; de asta există hook-ul.
- **Hook-ul blochează orice comandă Bash/PowerShell al cărei text conține calea folderului `shared` sau numele bibliotecii interzise de downbeat-uri, chiar și una care doar citește.** Citește schemele cu tool-ul Read; nu pune acele cuvinte în comenzi sau heredoc-uri.
- **Mock-urile noi:** agentul le generează într-un folder temporar și le validează, iar Denis le copiază în `shared/mocks/`.
- **pip e lent pe rețeaua sălii:** librosa + numpy + scipy durează mult. Rulează instalarea în fundal și adaugă în `requirements.txt` doar ce cere cardul.
- Pe Windows, `python` din PATH e Python 3.12 fără pachete. Folosește `backend\.venv\Scripts\python`.
- `TestClient` cere `httpx`; avertismentul de depreciere `httpx` → `httpx2` e inofensiv.
- (D2) pip a instalat **librosa 1.0.1**; semnăturile folosite (`load`, `onset.onset_strength`, `beat.beat_track`, `frames_to_time`, `time_to_frames`, `feature.rms`, `times_like`, `get_duration`) sunt verificate cu `inspect.signature`. `beat_track` poate întoarce tempo ca array → `np.atleast_1d(tempo)[0]`.
- (D2) Pe track-ul sintetic: 124 BPM → librosa dă 123.05; 64 s analizat în ~2–3 s (wav și mp3). Un build cu energie mică (~35% din drop, după normalizare) cade sub pragul de 30% și se lipește de intro → secțiuni intro/drop/outro fără build. Dacă pe melodia de demo build-ul dispare, ăsta e motivul (corectezi de mână în `analysis.json`).
- (D2) Hook-ul blochează și `cat ../<folderul contractului>/...` din `backend/`; citește cu tool-ul Read.
- (T1) `audioEngine.js`/`exportInterface.js` nu existau, deși cardul T1 spune „există deja”: au fost scrise după PLAN.md §4. `registerRenderTarget` primește opțional și `camera` (pentru aspect în modul export).
- (T1) Chromium headless: după Play timpul crește ~1 s/s, `setExportMode(true)` → canvas 1280×720, PNG ~50 KB, fără erori în consolă. Sincronizarea reală NU e verificată (headless n-are boxe).
- (T1) `demo.mp3` codat cu LAME are ~25 ms encoder delay (ffprobe `start_time=0.025`); dacă browserul nu-l taie, beat-ul vine cu ~25 ms mai târziu → se compensează din slider-ul de offset.
- (T2) Mock-ul de scenă are 16 beam + 2 wash + 2 strobe (18 conuri, nu 20 ca în card) și un singur truss real (rândul din spate, y = 14). Cele 8 beam-uri `front` stau pe podea (y = 0,5) cu tilt +30 spre public, deci din camera din public acoperă tot cadrul cu roșu. E problemă de look, nu de cod.
- (T2) Publicul e la -Z: din camera din public, +X apare în **stânga** ecranului.
- (fascicule) Conurile transparente cu AdditiveBlending arată ca plastic. Acum: proxy invizibil (doar fețe din spate) + intersecție analitică + ray marching în HDR liniar. ACES trăgea roșul saturat spre portocaliu, de aceea folosim `NeutralToneMapping`. Bloom-ul are prag pe HDR (1,6), nu 0,7–0,85.
- (fascicule) Upsampling-ul pe adâncime peste tot făcea o cusătură pe fasciculele înguste la marginea ecranelor. Se aplică doar unde un fascicul e tăiat de geometrie (alpha din target-ul volumetric).
- (fascicule) FPS-ul din testele fără ecran (SwiftShader, pe CPU) nu spune nimic despre laptop: acolo medium e ~3,5× mai lent decât low, iar high ~3× mai lent decât medium. FPS-ul real se citește din HUD pe Mac și pe laptopul de demo.

## Ce urmează pentru mine (Denis), cu ore reale
| Ora | Card | Rezumat |
|---|---|---|
| 09:45–10:45 | **D1 ✅** | (gata, `77bfc31`, tag `m1-contract`) `backend/app/main.py`: FastAPI + CORS (localhost:5173), endpoint-uri pe mock-uri: `GET /api/health`, `POST /api/analyze-track`, `POST /api/scene-from-photo`, `POST /api/generate-show` (422 cu erorile din `contracts.errors`), `GET /api/tracks/{id}/cuesheet.csv`, static `backend/media/`. **10:45: M1, tag `m1-contract`.** |
| 10:45–12:45 | **D2 ✅ (cod)** | `/api/analyze-track` real: salvează în `backend/media/{trackId}.mp3`, `analyze`, cache `backend/cache/{trackId}/analysis.json`, întoarce ShowCues cu `rules_plan`. Verific secțiunile de mână pe melodia de demo. **12:45: M2, luminile pulsează.** |
| 13:15–14:00 | **D3** | `/api/scene-from-photo`: Pillow resize la 1568 px, `scene_from_photo`, cache `backend/cache/scenes/scene-config.{id}.json`. |
| 14:00–14:45 | **D4** | `/api/generate-show` + cache pe `sha1(trackId + prompt normalizat)` → `generate-show.response.{hash}.json`; `GET /api/generate-show/cached?trackId=`. |
| 14:45–15:45 | **D5** | `frontend/src/ui/panel.js` (doar acolo): upload poză, upload melodie, prompt + Generează, butoane din cache, slider offset → `setUserOffsetMs`, indicator AI/reguli/cache; emite `hs:scene` și `hs:show` pe `window`. **15:45: M3, demo complet + video de rezervă #1 + test pe laptopul de demo.** |
| 15:45–20:45 | — | Reglaj prompturi pe melodia de demo (10 prompturi), cache poză HALO + prompturile A/B, export mp4/webm + PNG **deschis și ascultat**, cue sheet CSV. **20:45: test în sală** (proiector, sunet, offset notat). |
| 20:45–23:45 | — | A doua melodie, tot offline cu Wi-Fi oprit, test de schemă pe tot cache-ul. **23:45: FEATURE FREEZE, tag `v1-freeze`.** |
| 23:45–01:15 | — | Bug bash offline (Teodor doarme). |
| 01:15–02:45 | — | **Somn 90 min.** |
| 02:45–09:45 | — | Video de rezervă final (laptop + telefon + stick + al doilea laptop), slide-uri arhitectură/AI/industrie, repetiții, doar revert la crash. |

Cardurile complete (D1–D5, cu „Gata când” și „NU”) sunt în `PLAN.md`, secțiunea 7. **Atenție:** D2–D4 spun „folosește X, e testat / există deja” pentru `audio_analysis.py`, `llm.py`, `scene_templates.py`, dar acum nu mai există. Fiecare card le scrie întâi, după descrierea din `PLAN.md` (secțiunile 5–6) și din „Ce am aflat testând”.

La sfârșitul fiecărui card: actualizează harta de mai sus și adaugă 2–3 rânduri la „Ce am aflat testând”.

## Demo (de pregătit până la 23:45)
- Prompt A: `techno întunecat, roșu și negru, strobe agresiv pe drop, aproape întuneric la intro`
- Prompt B: `pop luminos, pastel roz și turcoaz, sweep-uri lente, fără strobe, cald și visător`
- Momentul „wow”: poza scenei de la HALO încărcată live (din cache).
- Nimic din demo-ul live nu depinde de internet.

## Deschis / de aflat de la organizatori
- ~~E permis cod pregătit dinainte?~~ Rezolvat prin restart: tot codul e scris după H0. Doar specificațiile sunt de dinainte.
- Criterii de jurizare, durata pitch-ului, proiector/sunet (când testăm), melodii permise, sponsori ale căror API-uri contează.
- Melodia de demo: încă nealeasă (electronică, 120–128 BPM, drop clar, licență liberă).
- Mp4 nativ în Chrome-ul de pe laptopul de demo: neverificat.

## Cum vreau să lucrezi cu mine
- Direct, fără laude, fără introduceri. Spune-mi cinstit când ceva nu merge sau e o idee proastă.
- Nu mări scopul. Dacă propui ceva nou, spune ce tai.
- Răspunsuri scurte; nu reafișa fișiere întregi. Folosește harta de mai sus în loc să cauți prin tot repo-ul.
- Română pentru explicații; cod, chei JSON și nume de fișiere în engleză.
