# HANDOFF — Hackstage (context pentru Claude Code)

Citește întâi `CLAUDE.md` (regulile) și apoi fișierul ăsta. Planul complet e în `PLAN.md`. Nu reciti tot repo-ul: harta e mai jos.

## Situația (sâmbătă 12 dec 2026, 09:50)
- Hackathon Hackstage.ai (AI pentru muzică/film/festivaluri, co-organizat de Global Records), 24h, HALO Events București.
- **H0 = 09:45 sâmbătă → pitch duminică ~09:45.**
- Echipa: **Denis** (eu: back-end Python/FastAPI/librosa, AI-ul din produs, export video, UI de upload) și **Teodor** (front-end Vite + Three.js: scenă, lumini, cue player, look). Tot codul îl scriu agenții; noi scriem specificații, facem review, testăm, reglăm.
- Repo: https://github.com/iamdenis03/hackstage (public, `main`, tag `m0-starter`). Teodor (`teodorn12`) e invitat cu drept de push. Copia mea locală: `Desktop\hackstage` (Windows).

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

## Harta repo-ului
- `shared/contracts/` — 5 scheme JSON 2020-12: `scene-config`, `show-cues`, `show-plan`, `generate-show.request`, `generate-show.response`. **Read-only pentru agenți** (deny în `.claude/settings.json` + hook `.claude/hooks/guard_shared.py`, care blochează și scrierea prin Bash și madmom).
- `shared/mocks/` — exemple valide (generate din track-ul sintetic; regenerare: `python scripts/make_mocks.py`, rulat de om).
- `backend/app/audio_analysis.py` — `detect_beats`, `energy_10hz`, `heuristic_downbeats`, `heuristic_sections`, `analyze(path, track_id)`.
- `backend/app/show_plan.py` — `rules_plan`, `expand` (clamp pe params, completează secțiunile lipsă), `cue_sheet_csv`.
- `backend/app/llm.py` — `CLASSIFY_SYSTEM`, `PLAN_SYSTEM`, `classify_photo`, `scene_from_photo`, `generate_show`.
- `backend/app/scene_templates.py` — `build_scene(scene_id, classification)`.
- `backend/app/contracts.py` — `validator(name)`, `errors(name, doc)`.
- `backend/tests/` — 15 teste, toate trec (`cd backend && python -m pytest -q tests`). Fixture: `tests/fixtures/test_124bpm.wav`.
- `frontend/src/engine/audioEngine.js`, `exportInterface.js` — graful audio și interfața de export (le folosește Teodor, nu se rescriu).
- `frontend/src/export/recorder.js` — `exportVideo`, `exportPng`, `download` (ale mele).
- `scripts/check.sh` — rulat înainte de orice merge.
- **Nu există încă:** `backend/app/main.py` (FastAPI), scheletul Vite, scena, cue player-ul, UI-ul.

## Ce am aflat testând
- librosa are un decalaj constant de **30–80 ms** pe beat-uri (faza e corectă). Slider-ul de offset ±150 ms e obligatoriu și se reglează pe boxele sălii.
- Pragurile pe percentile simple (p70) fragmentau secțiunile; folosim p5 + 30% / 70% din plaja p5–p95. Doar segmentele `mid` dinaintea unui drop devin `build`.
- Pe Windows, git a convertit LF → CRLF în working copy. Dacă `scripts/check.sh` nu rulează în Git Bash: adaugă `.gitattributes` cu `*.sh text eol=lf`.
- Regulile `Edit(...)` din settings nu blochează Bash; de asta există hook-ul.

## Ce urmează pentru mine (Denis), cu ore reale
| Ora | Card | Rezumat |
|---|---|---|
| 09:45–10:45 | **D1** | `backend/app/main.py`: FastAPI + CORS (localhost:5173), endpoint-uri pe mock-uri: `GET /api/health`, `POST /api/analyze-track`, `POST /api/scene-from-photo`, `POST /api/generate-show` (422 cu erorile din `contracts.errors`), `GET /api/tracks/{id}/cuesheet.csv`, static `backend/media/`. **10:45: M1, tag `m1-contract`.** |
| 10:45–12:45 | **D2** | `/api/analyze-track` real: salvează în `backend/media/{trackId}.mp3`, `analyze`, cache `backend/cache/{trackId}/analysis.json`, întoarce ShowCues cu `rules_plan`. Verific secțiunile de mână pe melodia de demo. **12:45: M2, luminile pulsează.** |
| 13:15–14:00 | **D3** | `/api/scene-from-photo`: Pillow resize la 1568 px, `scene_from_photo`, cache `backend/cache/scenes/scene-config.{id}.json`. |
| 14:00–14:45 | **D4** | `/api/generate-show` + cache pe `sha1(trackId + prompt normalizat)` → `generate-show.response.{hash}.json`; `GET /api/generate-show/cached?trackId=`. |
| 14:45–15:45 | **D5** | `frontend/src/ui/panel.js` (doar acolo): upload poză, upload melodie, prompt + Generează, butoane din cache, slider offset → `setUserOffsetMs`, indicator AI/reguli/cache; emite `hs:scene` și `hs:show` pe `window`. **15:45: M3, demo complet + video de rezervă #1 + test pe laptopul de demo.** |
| 15:45–20:45 | — | Reglaj prompturi pe melodia de demo (10 prompturi), cache poză HALO + prompturile A/B, export mp4/webm + PNG **deschis și ascultat**, cue sheet CSV. **20:45: test în sală** (proiector, sunet, offset notat). |
| 20:45–23:45 | — | A doua melodie, tot offline cu Wi-Fi oprit, test de schemă pe tot cache-ul. **23:45: FEATURE FREEZE, tag `v1-freeze`.** |
| 23:45–01:15 | — | Bug bash offline (Teodor doarme). |
| 01:15–02:45 | — | **Somn 90 min.** |
| 02:45–09:45 | — | Video de rezervă final (laptop + telefon + stick + al doilea laptop), slide-uri arhitectură/AI/industrie, repetiții, doar revert la crash. |

Cardurile complete (D1–D5, cu „Gata când” și „NU”) sunt în `PLAN.md`, secțiunea 7.

## Demo (de pregătit până la 23:45)
- Prompt A: `techno întunecat, roșu și negru, strobe agresiv pe drop, aproape întuneric la intro`
- Prompt B: `pop luminos, pastel roz și turcoaz, sweep-uri lente, fără strobe, cald și visător`
- Momentul „wow”: poza scenei de la HALO încărcată live (din cache).
- Nimic din demo-ul live nu depinde de internet.

## Deschis / de aflat de la organizatori
- **E permis cod pregătit dinainte?** Repo-ul e public cu cod scris înainte de H0. Dacă nu e permis: îl folosim ca specificații și regenerăm codul.
- Criterii de jurizare, durata pitch-ului, proiector/sunet (când testăm), melodii permise, sponsori ale căror API-uri contează.
- Melodia de demo: încă nealeasă (electronică, 120–128 BPM, drop clar, licență liberă).
- Mp4 nativ în Chrome-ul de pe laptopul de demo: neverificat.

## Cum vreau să lucrezi cu mine
- Direct, fără laude, fără introduceri. Spune-mi cinstit când ceva nu merge sau e o idee proastă.
- Nu mări scopul. Dacă propui ceva nou, spune ce tai.
- Răspunsuri scurte; nu reafișa fișiere întregi. Folosește harta de mai sus în loc să cauți prin tot repo-ul.
- Română pentru explicații; cod, chei JSON și nume de fișiere în engleză.
