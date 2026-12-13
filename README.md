<p align="center"><img src="docs/brand/banner.svg" alt="NEXT STAGE by DART — Promo pentru următorul tău show, fără buget de producție." width="100%"></p>

<h1 align="center">NEXT STAGE</h1>
<p align="center"><b>Your next show deserves a promo.</b><br>
<sub>by <b>DART</b> · built in 24 hours at Hackstage.ai 2026, HALO Events, Bucharest</sub></p>

---

## ONE SHOW.<br>ONE TEASER.

You have a date, a venue and a song. You don't have a stage designer, a light designer or a production budget.

Next Stage gives you all three, from **one song and one sentence**:

- **A festival stage**, lit for your track.
- **A light show that hits on your beat**: every pulse, sweep, strobe and blackout lands on the music.
- **Your teaser, ready to post.** 9:16, with your name, date and venue on it.
- **The cue list for the real gig.** A file your venue's lighting console can import.

Type *"dark techno, red and black, maximum impact on the drop"*. A few seconds later, the show is yours. Don't like it? Type another line.

## HOW IT FEELS.<br>THREE STEPS.

1. **Drop your song.** We find the tempo, the beats, the bars, the build and the drop.
2. **Say what you want.** Plain words, any style. The show rewrites itself.
3. **Press export.** You get a full video, a 9:16 teaser, a still, or a console cue file.

The default stage is **THE PORTAL**: a festival main stage with a giant LED ring, LED wings, truss towers, line arrays and **104 light fixtures**, modelled from a reference photo of the NIBIRU main stage.

## TRY IT.<br>IN ONE MINUTE.

No keys and no back-end needed for the stage and the show:

```powershell
cd frontend
npm ci
npm run dev
```

Open **http://localhost:5173** and press **Play**.

For the full app (your song, your prompt, a stage from a photo):

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
copy ..\.env.example ..\.env    # add ANTHROPIC_API_KEY
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

With no API key the app still works: the show comes from built-in rules, and the app tells you so.

| URL | What you get |
|---|---|
| `/` | THE PORTAL with the light show |
| `/?venue=none` | a stage generated from your photo |
| `/?track=<id>&scene=<id>` | a saved song and stage, fully offline |
| `/?complexity=simplu\|mediu\|intens` | how busy the light show is (simple / medium / intense) |
| `/?quality=high\|medium\|low` | render quality |
| `/?safe=1` | photosensitivity-safe mode (≤ 3 flashes per second) |

---

## UNDER THE HOOD.<br>FOR THE JURY.

### The AI writes the show, the code keeps the time

Inside the product, **Claude Sonnet 5.5** (Anthropic API) does two jobs.

**1. Prompt → light show.** The model writes a `ShowPlan`: for every section of the song, which lights do what (`pulse`, `strobe`, `sweep`, `color`, `blackout`), in which colors, how hard, and locked to `beat`, `half-beat`, `downbeat` or `free`. Every value is an enum or a clamped number from a JSON Schema.

- **The model never writes a timestamp.** Our code (`show_plan.expand`) places every cue on the beat grid measured from the audio. It also adds what a light designer would: variation every 8 bars, a riser before each drop, and a one-beat blackout right before it hits.
- **It cannot break the show.** Every answer is validated. If it's invalid, the model gets one retry with the exact errors. If that also fails, deterministic rules take over. The endpoint always returns a valid show, and the screen always says whether you are seeing AI, rules or a cached result.
- **It respects cost and time.** There is a 25 s budget per generation, a daily call cap, a maximum track length, and a cache keyed on song + prompt, so the live demo also runs offline.

**2. Photo → stage.** The vision model reads a stage photo as stage type, screen layout, light density and the colors of the lights, and our code builds the 3D stage from that. An experimental *geometry mode* goes further: the model marks reference points (a 3D point plus its pixel), `scipy.optimize.least_squares` solves the camera, and the parts are drawn back over the photo for correction. It is off by default because we have validated it on only one photo.

**Artist avatar (offline).** A CLI sends photos and a slice of the song to Higgsfield Seedance 2.0. It refuses to run without a written consent string. The clip is chroma-keyed onto the stage and the central screen of the teaser.

### Engineering we're proud of

- **Sync from the audio clock.** Show time = `AudioContext.currentTime − start − output latency + offset`, read every frame. No timers, no `<audio>` tag. A ±150 ms slider tunes it to the room's speakers.
- **Volumetric beams in one draw call.** Analytic ray–cone intersection, ray-marched haze with Henyey–Greenstein scattering, gobos and depth occlusion, rendered in HDR with bloom. Up to 24 visible beams are chosen symmetrically from the portal's 90 beam fixtures.
- **A show that reads as designed.** Three levels (simple / medium / intense) layer chases, 2D movement, bursts and color splits on 4-bar blocks without changing the plan. A checker (`verify-show.mjs`) proves there are no color or level jumps on the real AI shows.
- **Strobe that survives export.** At 30 fps a 15 Hz strobe would blur into steady light. We render it as one lit frame and one dark frame, checked on exact frame times.
- **Video straight from the browser.** `canvas.captureStream(30)` + Web Audio → `MediaRecorder` gives MP4, or WebM where the browser doesn't support MP4. No ffmpeg, no server.
- **Real-world output.** The `.asc` cue list follows USITT ASCII 3.0, the closest thing lighting consoles share. The browser and the back-end produce byte-identical files on 16 shows.

### Tools and AI we used

| | |
|---|---|
| **Back-end** | Python 3.12, FastAPI, librosa (beats, onsets, energy), scipy, Pillow, jsonschema |
| **AI in the product** | Anthropic API, `claude-sonnet-5-5` (vision + show planning) · Higgsfield Seedance 2.0 (avatar, offline) |
| **Front-end** | Vite, Three.js (custom shaders, bloom), Web Audio API, MediaRecorder |
| **Contracts** | JSON Schema 2020-12 in `shared/contracts/`, the single source of truth between front-end and back-end |
| **How we built it** | **Claude Code**: agents wrote the code; we wrote the specs, reviewed, tested, and tuned by eye and ear |

**How we worked with the agents:**

- **Contract first.** Five JSON Schemas and valid mocks were frozen in hour one. The front-end was built on mocks while the back-end was still empty, and the two met with no integration surprises.
- **Guardrails, not hope.** A pre-tool hook blocks agents from editing `shared/`. `CLAUDE.md` holds the hard rules: no invented library APIs, one AudioContext, the timing formula, the performance budget, a definition of done.
- **Memory across sessions.** `HANDOFF.md` keeps the repo map, the decisions, a *"what we learned testing"* log and an **unverified** checklist. Agents can't mark visual, audio or sync work as done; a person ticks it after watching and listening.
- **Spec → plan → build → review.** The big features have a written design and plan in `docs/superpowers/`, followed by a separate review that caught real bugs: color jumps, strobe aliasing, abrupt sweep levels.

### Tests

```powershell
bash scripts/check.sh
```

The script runs **141 back-end tests**, **37 front-end tests** and the production build:

- **back-end:** analysis on a synthetic 124 BPM track, stage templates, the LLM paths with a fake client, cost limits, phrase variation, the USITT export, and validation of the real demo cache;
- **front-end:** the cue player, the complexity layers and the smoothness checks.

No test calls the real model or the network.

### Repository map

```
shared/contracts/   JSON Schemas: scene-config, show-cues, show-plan, generate-show, stage-geometry
shared/mocks/       valid examples for every contract
backend/app/        main.py (API) · audio_analysis.py · show_plan.py · llm.py · scene_templates.py
                    geometry.py + overlay.py (photo geometry) · higgsfield.py (avatar CLI)
frontend/src/       engine/ (audio clock, export) · scene/ (stage, volumetric beams) · show/ (cue player)
                    venue/portal/ (THE PORTAL) · ui/ · export/ · promo/ (teaser)
docs/               brand/ · superpowers/ (design specs and implementation plans)
HANDOFF.md          decisions, lessons learned, what is still unverified
```

### Honest limits

- **Downbeats are heuristic:** every 4th beat, with the phase chosen by onset strength, because librosa has no downbeat tracker. Its beats also land 30–80 ms early or late, which is why the offset slider exists.
- **Photo → stage recognizes a stage's type and look, not its exact geometry.** Geometry mode is still experimental.
- **Live generation takes 5–20 s**, depending on how many sections the song has. The demo prompts are cached.
- **The strobe is real.** Use `?safe=1` for photosensitive audiences.

---

<p align="center"><b>NEXT STAGE · DART</b><br><sub>Promo pentru următorul tău show, fără buget de producție.</sub></p>
