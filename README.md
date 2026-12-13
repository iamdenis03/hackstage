# Hackstage

**Your next show's promo, with no production budget.**

Give Hackstage a song and a sentence like *"dark techno, red and black, maximum impact on the drop"*.
In a few seconds it builds a 3D festival stage, programs a light show locked to the beat of the track and exports it as a video ready to post. It can also export the cue list for a real lighting console.

Built in 24 hours at the Hackstage.ai hackathon (AI for music, film and festivals, HALO Events, Bucharest) by **Denis** (back-end, in-product AI, export, UI) and **Teodor** (Three.js stage, lights, cue player, look).

---

## The problem

A small artist announcing a concert has nothing to show: no venue renders, no light designer, no budget for a teaser. A light show is normally programmed by hand, cue by cue, by someone who knows the console. That takes days and costs more than the gig.

## What Hackstage does

```
song (.mp3/.wav)  ──►  beat + section analysis (librosa)
prompt (1 line)   ──►  LLM writes a lighting PLAN per section (closed vocabulary)
                       code expands it into timed cues on the real beat grid
stage             ──►  THE PORTAL (104 fixtures) or a stage generated from a photo
                  ──►  real-time Three.js light show, in sync with the audio
                  ──►  export: MP4 video · 9:16 teaser · PNG · USITT ASCII cue list for consoles
```

1. **Upload a song.** We detect the tempo, beats, bars and sections (intro / build / drop / breakdown / outro) from the audio.
2. **Describe the show in plain words.** The LLM picks colors, effects and intensity for every section. A different prompt gives a visibly different show within seconds.
3. **Watch it live** on a detailed festival stage: volumetric beams, strobes, LED screens and a cinematic camera that cuts on sections and downbeats.
4. **Export.** You get the video straight from the browser, a 9:16 teaser with artist name, date and venue, or a `.asc` cue file that a lighting console (ETC Eos and others) can import.

## Try it

**Front-end only (no keys, no back-end needed):**

```powershell
cd frontend
npm ci
npm run dev
```

Open http://localhost:5173 and press **Play**. The default scene is **THE PORTAL**, a festival stage we modelled from a reference photo of the NIBIRU main stage: 104 fixtures, LED ring, LED wings, truss towers and line arrays.

**Full app (upload, AI prompts, photo → stage):**

```powershell
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
copy ..\.env.example ..\.env    # add ANTHROPIC_API_KEY
.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

Then run the front-end as above. With no API key, everything still works on the rule-based fallback and the panel says so.

Useful URL options:

| URL | What it does |
|---|---|
| `/` | THE PORTAL with the light show (default) |
| `/?venue=none` | the stage generated from the photo / templates |
| `/?track=<id>&scene=<id>` | loads a cached song and stage, no file dialogs (offline demo) |
| `/?complexity=simplu\|mediu\|intens` | light-show layering level (simple / medium / intense) |
| `/?quality=high\|medium\|low` | render quality; `P` cycles it at runtime |
| `/?safe=1` | photosensitivity-safe mode (≤ 3 flashes/s) |
| `/?bench` | benchmark HIGH / MEDIUM / LOW on your GPU |
| `/?intro=0` | skip the Next Stage intro animation (also skipped with `?bench`, `?beamtest`, `?debug`, and by any click/key) |

Keys: **Space** play/pause (uses the camera preset picked next to Play) · **R** restart · **← / →** seek · **C** cinematic camera · **1–4** fixed cameras · **, . /** sync offset −/+/reset · **E** export window · **U** hide the interface · **P** render quality · **H** HUD · **M** strict/preview cue mode. The same list is under the gear icon (top right).

## How the AI works (and why it doesn't break)

The LLM (**Claude Sonnet 5.5** via the Anthropic API) never writes timestamps and never touches the renderer.

- **It writes a `ShowPlan`**: for each detected section, which fixture groups do what (`pulse`, `strobe`, `sweep`, `color`, `blackout`), which colors, which intensity and which sync (`beat`, `half-beat`, `downbeat`, `free`). Every field is an enum or a clamped number from a JSON Schema.
- **The timing comes from code.** `show_plan.expand` places every cue on the real beat grid from the audio analysis. On top of the plan it adds variation every 8 bars, a riser before each drop and a one-beat blackout right before the drop hits. An LLM can't keep frame-accurate timing over a 4-minute track, and our code doesn't have to guess it.
- **Every response is validated** against the schema. If it's invalid, we send one retry with the exact errors. If that also fails, the show comes from deterministic rules. `/api/generate-show` always returns a valid show, and the UI always says honestly whether the show came from AI, rules or cache.
- **Hard limits** cover cost and time: a 25 s total budget per generation, a daily call cap, a maximum track length, and a cache keyed on song + prompt, so the demo also runs offline.

**Photo → stage.** Claude's vision model classifies a stage photo into stage type, screen layout, light density and palette. Code then builds the 3D stage from parametric templates. We also built an experimental *geometry mode*: the model places reference points (3D point + pixel) and `scipy.optimize.least_squares` solves the camera, then the parts are re-projected over the photo for correction. It is not the default, because we've validated it on only one photo.

**Artist avatar (offline).** A CLI sends photos plus a slice of the song to Higgsfield Seedance 2.0. It refuses to run without a written consent string. The resulting clip is chroma-keyed onto the stage and the central screen in the teaser.

## Engineering we're proud of

- **Audio-clock sync.** Show time = `AudioContext.currentTime − start − output latency + user offset`, read every frame. No `setTimeout`, no `<audio>`. A ±150 ms slider tunes it to the room's speakers. Cue peaks land exactly on the beat, with at most one frame of render quantization.
- **Volumetric beams in one draw call.** Analytic ray–cone intersection, ray-marched haze with Henyey–Greenstein scattering, gobo and depth occlusion, rendered in HDR with bloom. Up to 24 visible beams are chosen symmetrically from the 90 beam fixtures of the portal rig.
- **A light show that reads as designed.** Three layering levels (simple / medium / intense) add chases, 2D movement, bursts and color splits on 4-bar blocks without changing the plan. A smoothness checker (`verify-show.mjs`) proves there are no color or level jumps on the real cached AI shows.
- **Strobe that survives video export.** At 30 fps a 15 Hz strobe would blur into steady light. We render it as one lit frame and one dark frame, checked on exact frame times.
- **In-browser export.** `canvas.captureStream(30)` + `MediaStreamAudioDestinationNode` → `MediaRecorder` gives MP4 where the browser supports it, otherwise WebM. No ffmpeg, no server.
- **Real-world output.** The `.asc` cue list follows USITT ASCII 3.0, the closest thing lighting consoles have to a shared format. The browser export and the back-end export are byte-identical across 16 shows.

## How we built it: tools and AI

| Layer | Tools |
|---|---|
| Back-end | Python 3.12, FastAPI, librosa (beats, onset strength, RMS energy), scipy, Pillow, jsonschema |
| In-product AI | Anthropic API, `claude-sonnet-5-5` (vision + show planning), Higgsfield Seedance 2.0 (avatar, offline) |
| Front-end | Vite, Three.js (custom shaders, EffectComposer, bloom), Web Audio API, MediaRecorder |
| Contracts | JSON Schema 2020-12 in `shared/contracts/`: the single source of truth between front-end and back-end |
| Building | **Claude Code** (agents wrote the code; we wrote specs, reviewed, tested and tuned by eye and ear) |

How we worked with the agents:

- **Contract first.** Five JSON Schemas plus valid mocks were frozen in hour one. The front-end built against mocks while the back-end was still empty, and the two met without integration surprises.
- **Guardrails, not hope.** A pre-tool hook blocks any agent from modifying `shared/`. `CLAUDE.md` holds hard rules (no invented library APIs, one AudioContext, the timing formula, the performance budget, a definition of done).
- **Shared memory between sessions.** `HANDOFF.md` carries the repo map, the decisions, a *"what we learned testing"* log and an **unverified** checklist. Agents may not mark visual, audio or sync work as done; a human ticks it after looking and listening.
- **Spec → plan → implementation → review.** Larger features (complex light show, photo geometry) have a written design and plan in `docs/superpowers/`, then a separate review pass that found real bugs (color jumps, strobe aliasing, abrupt sweep levels).

## Tests

```powershell
bash scripts/check.sh
```

This runs **141 back-end tests** (analysis on a synthetic 124 BPM track, scene templates, the LLM paths with a fake client, cost limits, phrase variation, USITT export, and validation of the real demo cache), **37 front-end tests** (cue player, layering, smoothness) and the production build. No test calls the real LLM or the network.

## Repository map

```
shared/contracts/   JSON Schemas: scene-config, show-cues, show-plan, generate-show, stage-geometry
shared/mocks/       valid examples for every contract
backend/app/        main.py (API) · audio_analysis.py · show_plan.py · llm.py · scene_templates.py
                    geometry.py + overlay.py (photo geometry) · higgsfield.py (avatar CLI)
backend/tests/      pytest suite
frontend/src/       main.js · engine/ (audio clock, export interface) · scene/ (stage, volumetric beams)
                    show/ (cue player, layers) · venue/portal/ (THE PORTAL) · ui/ · export/ · promo/
docs/superpowers/   design specs and implementation plans
HANDOFF.md          decisions, lessons learned, what is still unverified
```

## Honest limits

- Downbeats are heuristic (every 4th beat, phase picked by onset strength). librosa has no downbeat tracker, and its beats sit 30–80 ms early or late, which is why the offset slider exists.
- Photo → stage recognizes the type and look of a stage, not its exact geometry. Geometry mode is experimental.
- Live generation takes 5–20 s depending on the number of sections. The demo prompts are cached so the live demo doesn't depend on the venue Wi-Fi.
- Strobe is real by default. Use `?safe=1` for photosensitive audiences.
