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
- `backend/app/main.py` — FastAPI, toate endpoint-urile pe mock-uri: `GET /api/health`, `POST /api/analyze-track`, `POST /api/scene-from-photo` → `{sceneConfig, meta}`, `POST /api/generate-show` (422 + `{errors}`), `GET /api/tracks/{id}/cuesheet.csv`, static `/media`. CORS: `http://localhost:5173`. Env `HS_MOCKS_DIR` = alt folder de mock-uri (doar pentru teste).
- `backend/app/contracts.py` — `validator(name)`, `errors(name, doc)` (max 10 erori „cale: mesaj”).
- `backend/app/show_plan.py` — deocamdată doar `cue_sheet_csv(show)`.
- `backend/tests/test_api.py` — 12 teste, toate trec. Se sar dacă lipsesc mock-urile.
- `backend/requirements.txt` — doar dependențele pentru D1 (fastapi, uvicorn, python-multipart, jsonschema, referencing, pytest, httpx). Venv: `backend/.venv` (Python 3.12, ignorat de git).

**NU există (trebuie refăcute de la zero, din specificațiile din `PLAN.md`):**
- `backend/app/audio_analysis.py` (D2), `show_plan.rules_plan` / `expand` (D2), `backend/app/llm.py` (D3/D4), `backend/app/scene_templates.py` (D3).
- `backend/tests/fixtures/` și `scripts/` (`check.sh`, `make_test_track.py`, `make_mocks.py`).
- Tot `frontend/`: inclusiv `src/engine/audioEngine.js`, `exportInterface.js` și `src/export/recorder.js`, la care trimit `CLAUDE.md` și `PLAN.md`.
- `backend/media/` se creează la pornirea serverului. `backend/cache/` nu există încă.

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

## Ce urmează pentru mine (Denis), cu ore reale
| Ora | Card | Rezumat |
|---|---|---|
| 09:45–10:45 | **D1 ✅** | (gata, `77bfc31`, tag `m1-contract`) `backend/app/main.py`: FastAPI + CORS (localhost:5173), endpoint-uri pe mock-uri: `GET /api/health`, `POST /api/analyze-track`, `POST /api/scene-from-photo`, `POST /api/generate-show` (422 cu erorile din `contracts.errors`), `GET /api/tracks/{id}/cuesheet.csv`, static `backend/media/`. **10:45: M1, tag `m1-contract`.** |
| 10:45–12:45 | **D2** | `/api/analyze-track` real: salvează în `backend/media/{trackId}.mp3`, `analyze`, cache `backend/cache/{trackId}/analysis.json`, întoarce ShowCues cu `rules_plan`. Verific secțiunile de mână pe melodia de demo. **12:45: M2, luminile pulsează.** |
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
