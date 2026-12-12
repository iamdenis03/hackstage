# Hackstage — reguli pentru agenți

Poză de scenă + melodie → scenă Three.js cu light show pe beat → export video.
AI în produs: prompt → LLM → cue-uri pe secțiuni (vocabular închis) → show regenerat în câteva secunde.

## Hartă
- `shared/contracts/*.schema.json` — CONTRACTUL (JSON Schema 2020-12). Sursa unică de adevăr.
- `shared/mocks/*.json` — exemple valide. Front-end-ul lucrează pe ele până merge back-end-ul.
- `frontend/` (Teodor) — Vite + Three.js. `src/engine/exportInterface.js` = singura legătură cu exportul.
- `backend/` (Denis) — FastAPI + librosa. `app/audio_analysis.py`, `app/show_plan.py`, `app/llm.py`, `app/contracts.py`.
- `scripts/check.sh` — teste de schemă + build. `backend/cache/` — răspunsuri salvate pentru demo offline.

## Reguli dure
- NU modifica nimic din `shared/`. Dacă ai nevoie de un câmp nou, OPREȘTE-TE și spune ce câmp și de ce. (E blocat și prin hook.)
- NU instala madmom și NU schimba versiunea de Python. librosa NU are downbeat-uri: ele sunt euristice (fiecare al 4-lea beat, faza aleasă după onset_strength) — vezi `audio_analysis.py`.
- Folosește doar funcții librosa / Three.js / Web Audio pe care le poți cita din documentație. Dacă nu ești sigur că există, spune asta în loc să inventezi.
- Exportul folosește `getCanvas()`, `getAudioContext()`, `getAudioOutputNode()`, `setExportMode()` din `exportInterface.js`. NU crea alt AudioContext. NU folosi `<audio>`.
- Ceasul: `ctx.currentTime − startedAt − outputLatency + offset` (funcția `getSongTime()`). Fără `setTimeout`/`setInterval` pentru timing de show, fără `audio.currentTime`.
- Performanță: max 24 fascicule, `pixelRatio = 1` în modul performanță, bloom opțional. Fără CDN: totul din `node_modules`.
- LLM-ul din produs scrie DOAR `ShowPlan` (enum-uri). Timpii îi pune codul (`show_plan.expand`). Orice output LLM se validează; 1 retry; apoi fallback pe reguli.

## Definiția lui „gata”
1. `./scripts/check.sh` trece (testele de schemă + build).
2. Pentru task-uri vizuale/audio/export: spune explicit ce trebuie verificat cu ochii/urechile de om. Nu declara sincronizarea sau exportul „corecte” doar din logică.
3. În folderul modulului atins: `README.md` de 5 rânduri — ce face, intrări, ieșiri, capcane, cum se testează.

## Stil de lucru
- Răspunsuri scurte. Nu reafișa fișiere întregi; arată doar diff-ul relevant.
- Atinge doar fișierele din cardul de task. Dacă trebuie altele, întreabă.
- Nu adăuga dependențe fără să spui de ce. Nu adăuga funcționalități necerute.
