# HANDOFF — Hackstage (context pentru Claude Code)

Citește întâi `CLAUDE.md` (regulile) și apoi fișierul ăsta. Planul complet e în `PLAN.md`. Nu reciti tot repo-ul: harta e mai jos.

## Situația (actualizat sâmbătă 12 dec 2026, după D4)
- **Repo refăcut de la zero după H0.** Codul scris înainte de H0 a fost șters, iar repo-ul GitHub e recreat. Din vechiul repo s-au păstrat doar specificațiile: `PLAN.md`, `CLAUDE.md`, acest fișier, `shared/contracts/` și `.claude/`. Backup complet (cod vechi inclus): `Desktop\hackstage-backup-pre-h0.zip`. **Nu restaura cod din backup** fără acordul lui Denis.
- Commit-uri: `8231f51` (specificații), `77bfc31` (D1, tag `m1-contract`), `14cbd83` (D2), `b73306c`/`a21a5a9` (D3), `5a79746` (D4), `6ef5bad` (merge T1+T2+fascicule), `835ef8e` (D5), T3 + legăturile de evenimente pe `main`.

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
- `backend/app/main.py` — FastAPI. **Real (D2):** `POST /api/analyze-track` (multipart `file` .mp3/.wav/.ogg/.flac + `bpm_hint`) → salvează `backend/media/{trackId}{ext}`, `analyze`, cache `backend/cache/{trackId}/analysis.json` (dacă există nu recalculează), întoarce ShowCues din `rules_plan` (`generator.kind='rules'`); 415 extensie, 422 audio ilizibil. `GET /api/tracks/{id}/cuesheet.csv` = show-ul din reguli dacă track-ul e în cache, altfel mock. **Real (D3):** `POST /api/scene-from-photo` (multipart `file`) → sceneId = slug din numele pozei; cache `backend/cache/scenes/scene-config.{sceneId}.json` → `generator: "cache"`; altfel `llm.scene_from_photo` → `{sceneConfig, meta}`; 422 dacă nu e imagine. Doar rezultatele `llm` se salvează în cache. **Real (D4):** `POST /api/generate-show` (JSON `trackId`, `sceneId`, `prompt`, `useCache`) → 422 + `{errors}` la body invalid, 404 dacă lipsește `backend/cache/{trackId}/analysis.json`; paleta din `backend/cache/scenes/scene-config.{sceneId}.json` (lipsă → `DEFAULT_PALETTE`); cache `backend/cache/{trackId}/generate-show.response.{sha1(trackId + prompt.strip().lower())}.json` → `meta.generator` și `showCues.generator.kind` = `cache`, `attempts: 0`; doar `llm` intră în cache. `GET /api/generate-show/cached?trackId=` → `{trackId, prompts[]}` (promptul original e citit din `showCues.generator.prompt` din fiecare fișier de cache; ordinea = mtime). Cue sheet-ul CSV rămâne pe reguli. `GET /api/health`, static `/media`. CORS: `http://localhost:5173`. Env `HS_MOCKS_DIR`, `HS_CACHE_DIR` (doar pentru teste).
- `backend/app/audio_analysis.py` — `detect_beats` (×2/÷2), `energy_10hz`, `heuristic_downbeats`, `heuristic_sections`, `analyze`, `sections_table`. CLI: `python -m app.audio_analysis melodie.mp3 [bpm_hint]` tipărește tabelul secțiunilor.
- `backend/app/contracts.py` — `validator(name)`, `errors(name, doc)` (max 10 erori „cale: mesaj”).
- `backend/app/show_plan.py` — `rules_plan(analysis, palette)`, `expand(analysis, plan, generator, palette, phrase_variation=None)` (clamp pe parametri/intensitate, secțiuni lipsă → reguli, inventate → ignorate; variație pe fraze de 8 măsuri + riser/blackout înainte de drop, vezi `PHRASE_VARIATION`), `cue_sheet_csv(show)`, `PARAM_SPEC`, `DEFAULT_PALETTE`.
- `backend/app/scene_templates.py` — `TEMPLATES` (club-small 10×6×5 m, stage-medium 20×12×10, festival-main 36×18×16), `build_scene(scene_id, classification|None)`: beam-uri după lightDensity (4–24, jumătate front, jumătate back), 2 wash + 2 strobe, ecrane după screenLayout. `None` → stage-medium + `DEFAULT_PALETTE`. **festival-main** (`"fan": True`, constantele `FAN`): beam-urile bat spre cer în evantai: front pe marginea scenei (y 1,5, tilt 50, deschise spre exterior până la ±50° pan), back sus pe structură (tilt 55, încrucișate spre centru până la ∓60°). Club și scena medie rămân cu beam-urile spre public.
- `backend/app/llm.py` — `CLASSIFY_SYSTEM` (engleză), `prepare_image` (Pillow, ≤1568 px, EXIF rotit, altfel JPEG), `classify` (validare pe `$defs/photoClassification`, 1 retry cu erorile), `scene_from_photo(scene_id, bytes, media_type)`. Încarcă `.env` din rădăcină. `client.beta.messages.create` cu `fallbacks: "default"` (beta `server-side-fallback-2026-07-01`), effort `low`, timeout 20 s, `max_retries=0`. **D4:** `PLAN_SYSTEM` (engleză; parametrii și limitele sunt generați din `PARAM_SPEC`), `plan_input` (brief, bpm, durationSec, scenePalette, sections cu `meanEnergy` din energia 10 Hz; fără beat-uri), `plan_errors` (schemă + sectionId-uri în ordine), `plan_show` (1 retry cu primele 10 erori; după `expand` validează și show-cues), `generate_show(analysis, prompt, palette)` → `(plan, showCues, meta)`, fallback `rules_plan`. Model `LLM_MODEL_PLAN`. Usage-ul (tokeni in/out) se loghează (`plan usage`).
- `backend/tests/test_api.py` (11) + `test_analysis.py` (9, track sintetic 124 BPM generat în test) + `test_scene.py` (37: 27 combinații de template + 3 evantai festival / indoor neschimbat + 7 LLM/endpoint cu client fals) + `test_generate.py` (13, D4, client fals) + `test_limits.py` (5, limitele de cost) + `test_phrases.py` (5, variația pe fraze) + `test_cache.py` (4, D8, cache-ul real) — 84 trec. `conftest.py`: `synthetic_analysis` (o dată pe sesiune) și `analyzed_cache` (main.CACHE → tmp cu `test-124/analysis.json`).
- `backend/requirements.txt` — D1 + `librosa`, `soundfile` + (D3) `anthropic` (2.20.0), `Pillow` (13.0.0), `python-dotenv`. Venv: `backend/.venv` (Python 3.12, ignorat de git).
- `frontend/` (T1) — Vite 8 + three 0.187. `index.html` (canvas `#stage`, Play, div debug), `src/main.js` (renderer cu `preserveDrawingBuffer`, OrbitControls, composer Render→Bloom→Output, `registerRenderTarget`, bucla `composer.render(); afterRender()`), `src/engine/audioEngine.js` (singurul AudioContext, `loadTrack`, `startPlayback`, `stopPlayback`, `onPlaybackEnded`, `getSongTime`, `setUserOffsetMs`), `src/engine/exportInterface.js` (`getCanvas`, `getAudioContext`, `getAudioOutputNode`, `setExportMode`, `registerRenderTarget`, `afterRender`, `capturePngAfterRender`, `isExportMode`). `public/demo.mp3` = placeholder sintetic 124 BPM / 64 s, primul beat la 0 s (grila mock-ului).
- `frontend/src/scene/` (T2 + fascicule volumetrice) — `buildScene.js` (podea, truss, ecrane, capete cu lentilă HDR, SpotLight pe suprafețe; `setFixture`), `volumetricBeams.js` (toate fasciculele într-un draw call instanțiat: intersecție analitică rază–con + ray marching HG + haze cu zgomot + gobo + ocluzie din depth), `VolumetricPass.js` (depth prepass, target HDR la rezoluție redusă, compunere aditivă înainte de bloom), `beamProfiles.js` (profile beam/spot/wash, atmosferă, presetări low/medium/high), `beamTest.js` (`?beamtest=...`). `main.js`: tone mapping Neutral, camerele 1–4, `applyQuality` (T5: P/Q = HIGH → MEDIUM → LOW, `?quality=high|medium|low`, compat `?perf` = medium, `?perf=2` = low), `?gui` (lil-gui din three), FPS doar cu `?dev`/`?hud`/`?bench`, mișcare subtilă în repaus (`?still` o oprește).
- `frontend/src/bench/` (T5) — `benchmark.js`: `?bench` măsoară HIGH/MEDIUM/LOW pe scena și show-ul reale (drop + încărcare susținută), tabel + grafic + recomandare + „Copiază rezultatele” + link `?quality=...`. `frontend/vite.config.js` = doar `server.fs.allow: ['..']`.
- `frontend/src/show/cuePlayer.js` (T3) — `createCuePlayer(showCues, sceneApi, {mode})`, `update(getSongTime())` în bucla din `main.js`, fără stare între frame-uri. Din T4: toate cele 5 efecte (`pulse`, `strobe`, `sweep`, `color`, `blackout`), atribute rezolvate separat (intensitate HTP, culoare cu istorie precalculată în RGB liniar, pan în straturi de sweep), ecranele = canale separate (`buildScene.setScreen`: nuanță + luminozitate, fără pan), mod sigur anti-flash implicit, `evaluate(t)` pentru validare, `src/show/debugEffects.js` = `?debug=effects`. Moduri `strict` (cardul) / `preview` (baseline 13%, exponențială, mișcare pe songTime). `main.js` ascultă o singură dată `hs:scene` (detail = sceneConfig), `hs:track` (detail = {trackId, audioUrl}: stopPlayback + loadTrack, Play așteaptă încărcarea) și `hs:show` (detail = ShowCues), cu reconstruire fără reload. `audioEngine.js` are acum și `pausePlayback`, `resumePlayback`, `seekTo`, `getPlaybackPosition`, `getClockInfo`. Ceasul live folosește `getOutputTimestamp()` (rezervă `outputLatency`): latența se scade o singură dată. `buildScene` are curba de dimmer (square law) și `baseColor` pe fiecare corp. Dev: `?hud`/H, `?mode=strict`/M, `?t=`, spațiu, R, ←/→, `,` `.` `/` pentru offset.
- `frontend/src/ui/panel.js` (D5) — panou lateral DOM + fetch, montat din `main.js` cu `import './ui/panel.js'`: poză → `/api/scene-from-photo` → `hs:scene`; melodie → `/api/analyze-track` → `hs:track` {trackId, audioUrl = `${API}/media/{trackId}{ext}`} apoi `hs:show`; prompt (≤300) + Generează → `/api/generate-show` → `hs:show`; butoane din `/api/generate-show/cached`; slider −150..+150 ms → `setUserOffsetMs`; indicator AI/reguli/cache + latencyMs/attempts/fallbackReason. API din `VITE_API_BASE` (implicit http://localhost:8000). Fără poză, `sceneId` = `halo-demo`. `main.js` ascultă toate trei (T3).
- `frontend/src/export/recorder.js` (D6) — `exportVideo({trackId, durationSec?, onProgress})`: `setExportMode(true)` → `captureStream(30)` + `MediaStreamAudioDestinationNode` din masterGain → `MediaRecorder` (`MIME_CANDIDATES` mp4 întâi, apoi webm) pornit înaintea melodiei → `startPlayback(0)` → `onPlaybackEnded` → `out.disconnect(dest)` → `setExportMode(false)` (și pe eroare/anulare); pistă audio + video verificate, < 50 KB = eroare, descărcare `{trackId}.mp4|webm`. `exportPng`, `cancelExport`, `pickMimeType`. Panoul are secțiunea „Export” (video cu progres + anulare, Captură PNG, **Cue sheet CSV** (D7, `frontend/src/export/cuesheet.js`: CSV din ultimul `hs:show`, adică show-ul care rulează, AI inclus); în timpul exportului tastele din `main.js` și Play sunt blocate).
- `backend/tests/test_cache.py` (D8) — 4 teste pe cache-ul real de demo (nu tmp): analize → show din reguli valid; show-uri generate valide, `llm`, nume = sha1(trackId + prompt), beat-uri/secțiuni = `analysis.json`; scene `sceneId` = nume fișier; `llm-budget.json` lizibil. Raportează toate problemele odată; cache gol = trece (nu „skipped”). Intră în `check.sh` (pytest).

- `scripts/check.sh` — pytest backend (venv Windows sau macOS) + `npm ci` dacă lipsește `node_modules` + `npm run build`. `.gitattributes`: `*.sh text eol=lf`.

**NU există (trebuie refăcute de la zero, din specificațiile din `PLAN.md`):**
- `backend/tests/fixtures/`, `scripts/make_test_track.py`, `scripts/make_mocks.py`. Track-ul sintetic e generat de `synth_track()` din `tests/test_analysis.py`.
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
- (D3) Validarea pe un `$defs` se face cu `contracts.validator("scene-config").evolve(schema={"$ref": "<$id>#/$defs/photoClassification"})` — fără `$id` complet, `$ref`-ul relativ nu se rezolvă. Nu a fost nevoie de modificări în `contracts.py`.
- (D3) Fallback-ul (fără cheie / LLM picat) NU se scrie în cache: altfel o poză încercată o dată offline ar rămâne pe template pentru totdeauna. Pentru demo offline, poza HALO trebuie trecută o dată cu cheia (atunci intră în cache).
- (D3) Pe Sonnet 5.5 `thinking: disabled` dă 400, deci clasificarea merge cu thinking adaptiv + effort `low` ca să încapă în 20 s. Latența reală pe poze NU e măsurată (testele sunt fără rețea).
- (D3, test real) 3 poze → 3 stageType diferite (outdoor → festival-main, club neon → club-small, teatru → stage-medium), 2,3–9,8 s. Club și teatru sunt ilustrații, nu fotografii; poza HALO încă netestată. Regula „outdoor ⇒ festival-main” e prea largă (o scenă mobilă de ~12 m iese festival-main); lăsată așa până avem o poză de festival mare. Paleta lua cerul/fundalul → regulă nouă în `CLASSIFY_SYSTEM`: doar culorile luminilor, primary saturat, la lumină de zi paletă potrivită stilului. Un retry ocazional (`attempts: 2`) nereproductibil; erorile se loghează acum (`classify attempt N invalid`).
- (D4, test real) Track sintetic (4 secțiuni), Sonnet 5.5, effort `low`: prompt A 6,1 s (1391 in / 657 out ≈ $0,009), prompt B 5,1 s (1393 / 819 ≈ $0,011), ambele `attempts: 1`, valide. A: roșu închis, intro la 0,1, strobe doar pe drop; B: roz/turcoaz, fără strobe, sweep-uri `free` în calm. Din cache: 20 ms (46 ms cu HTTP în TestClient). Output-ul crește cu numărul de secțiuni: pe o melodie reală cu 8–12 secțiuni estimez 10–15 s; dacă trece de 20 s → fallback `timeout`, deci de măsurat pe melodia de demo.
- (D4) LLM-ul primește și `scenePalette` (nu era în spec) ca să aibă culori când brief-ul nu numește niciuna; altfel ar inventa. `params` sunt opționale în plan (lipsă → valorile implicite din `PARAM_SPEC`), ceea ce scurtează răspunsul. Strobe-ul pe drop e doar regulă în prompt, nu e impus în cod.
- (D4) Promptul original e salvat în `showCues.generator.prompt` (câmp din contract), deci fișierele de cache trec direct pe `generate-show.response.schema.json` și nu e nevoie de fișier alăturat.
- (T1) `audioEngine.js`/`exportInterface.js` nu existau, deși cardul T1 spune „există deja”: au fost scrise după PLAN.md §4. `registerRenderTarget` primește opțional și `camera` (pentru aspect în modul export).
- (T1) Chromium headless: după Play timpul crește ~1 s/s, `setExportMode(true)` → canvas 1280×720, PNG ~50 KB, fără erori în consolă. Sincronizarea reală NU e verificată (headless n-are boxe).
- (T1) `demo.mp3` codat cu LAME are ~25 ms encoder delay (ffprobe `start_time=0.025`); dacă browserul nu-l taie, beat-ul vine cu ~25 ms mai târziu → se compensează din slider-ul de offset.
- (T2) Mock-ul de scenă are 16 beam + 2 wash + 2 strobe (18 conuri, nu 20 ca în card) și un singur truss real (rândul din spate, y = 14). Cele 8 beam-uri `front` stau pe podea (y = 0,5) cu tilt +30 spre public, deci din camera din public acoperă tot cadrul cu roșu. E problemă de look, nu de cod.
- (T2) Publicul e la -Z: din camera din public, +X apare în **stânga** ecranului.
- (fascicule) Conurile transparente cu AdditiveBlending arată ca plastic. Acum: proxy invizibil (doar fețe din spate) + intersecție analitică + ray marching în HDR liniar. ACES trăgea roșul saturat spre portocaliu, de aceea folosim `NeutralToneMapping`. Bloom-ul are prag pe HDR (1,6), nu 0,7–0,85.
- (fascicule) Upsampling-ul pe adâncime peste tot făcea o cusătură pe fasciculele înguste la marginea ecranelor. Se aplică doar unde un fascicul e tăiat de geometrie (alpha din target-ul volumetric).
- (fascicule) FPS-ul din testele fără ecran (SwiftShader, pe CPU) nu spune nimic despre laptop: acolo medium e ~3,5× mai lent decât low, iar high ~3× mai lent decât medium. FPS-ul real se citește din HUD pe Mac și pe laptopul de demo.
- (T3) Validat în pagină: granițele 15.484/23.226/46.452/54.194/64 sunt exacte în ambele moduri; decay 0,15 → 0 la +150 ms; blackout → lentile, fascicule, spoturi și strobe toate la 0; ordinea cue-urilor nu contează (0 diferențe în 400 de momente); un cue pornit între beat-uri așteaptă beat-ul următor; seek înapoi/înainte = evaluare proaspătă. Eroarea de vârf randat = cuantizarea cadrului: medie ½ cadru, max 1 cadru (60 fps: 8 / 16,5 ms); matematic, vârful e exact pe beat.
- (T3) Lanțul de latență: ceasul scade latența de ieșire audio (Chrome: getOutputTimestamp, 38,7 ms în headless). NU compensează afișarea (~1 cadru + monitorul/proiectorul) și nici decalajul librosa (30–80 ms). Restul îl reglează omul din offset (pozitiv = luminile vin mai devreme).
- (T3) Fără curba de dimmer, 13% față de 88% arăta aproape la fel după tone mapping, iar intro-ul părea scenă plină. Cu square law (13% logic ≈ 2% lumină) pulsul are contrast. E în renderer, cue player-ul dă intensitate logică.
- (T3, test uman pe MacBook, Chrome, 60 fps medium) Pulsul se simte pe beat cu **offset −80 ms** pe `demo.mp3` (luminile întârziate cu 80 ms). Valoarea depinde de dispozitivul de ieșire (boxe/căști Bluetooth/sala): se reglează din nou la testul din sală.
- (T4, de la Denis) Strobe pe `rateHz` indiferent de sync (LLM-ul pune `half-beat` pe drop); cue-uri pe grupul `screens`; `color` la început fără culoare anterioară (de la culoarea de bază sau direct la culoarea cue-ului).
- (T4) Strobe-ul de 20% la 10 Hz ține 20 ms, adică ~1 cadru la 60 fps: eșantionat instantaneu, unele flash-uri cad pe 2 cadre, altele pe niciunul. În preview se integrează pe perioada cadrului (energia exactă: 0,4 s aprins în 2 s la 30/60/120 fps, fiecare flash vizibil); peste ~fps/2 nu se mai poate reda fidel. Exportul folosește `1/EXPORT_FPS` (30) din `main.js`: dacă recorder-ul are alt fps, schimbă constanta.
- (T4) Mod sigur implicit: strobe-ul real pe drop-ul mock-ului înseamnă 12–13 flash-uri/s pe tot cadrul (măsurat pe `evaluate`). Cu protecția: ≤ 3/s pe canal și pe total, inclusiv half-beat roșu + strobe 15 Hz. E o măsurătoare numerică pe intensități, nu o certificare WCAG.
- (T4) Contractul nu dă `decay` la sweep: pe sync folosim jumătate din intervalul grilei (downbeat ≈ 0,97 s). `bar = 4·60/bpm` (cardul); varianta pe grila reală există ca opțiune (`sweepClock: 'grid'`), oprită până o discutăm.
- (T5, SwiftShader 960×540, toate corpurile aprinse, ms/cadru, doar relativ) Costul vine din ray marching și rezoluția volumetrică: medium 155 ms → fără volumetric 73, pași 7/14/28 → 115/155/212, rezoluție 0,35/0,5/1 → 128/154/292; bloom 27, spoturi 24; draw calls doar 46. Câștiguri fără pierdere vizibilă: zgomot la fiecare al doilea pas (−14), bloom la jumătate de rezoluție (−19) → medium 125. LOW = 8 pași, fără zgomot/gobo, 35%, bloom la 35%, fără spoturi, 12 fascicule → ~52 (vechiul LOW, fără bloom, 47). Benchmark-ul headless: HIGH 2 fps, MEDIUM 7,7, LOW 18,4: nu spune nimic despre laptop.
- (T5) Show-ul nu depinde de calitate: aceeași stare (intensitate, culoare, pan, tilt, ecrane) la 10 momente pe HIGH/MEDIUM/LOW. 129 de comutări de calitate: geometrii și texturi constante, programe 45 → 47 după primul ciclu, apoi stabile. Schimbarea presetării recompilează shader-ul (`renderer.compile` imediat, nu la drop) și nu repornește melodia.
- (T5, `?bench` pe MacBook Air M4, Chrome, 1710×1073, DPR 2) HIGH 16 fps (fasciculele randate la 3420×2146 = 4× pixelii CSS), MEDIUM 60 fps stabil pe testul susținut (drop invalid: tab ascuns), LOW 60 fps. După corecție, HIGH 37,8 fps (rulare 2, toate valide). Corectat: HIGH randează fasciculele la cel mult 1 pixel / pixel CSS (`effectsMaxPixelRatio`), bloom-ul și geometria rămân la DPR 2; în capturi la DPR 2 nu se vede diferența. Cronometrul GPU de pe ANGLE/Metal arăta 22 ms la 60 fps stabil, deci nu e de încredere acolo.
- (T5) Mock-ul are 18 fascicule volumetrice (16 beam + 2 wash), nu 24: LOW păstrează 12 (front 0,2,3,4,5,7; back 1,3,4,6; ambele wash-uri), simetric.
- (D5) Testat cu Playwright pe localhost:5173, backend fără cheie și cache în tmp: poză → `hs:scene` (reguli, `no_api_key`), wav sintetic → `hs:track` + `hs:show` în ~11 s (analiza), `/media/demo-synth.wav` se descarcă din 5173 (CORS ok), butonul din cache → `hs:show` cu `cache` în ~250 ms, offset −40 ajunge în `getUserOffsetMs()`, backend oprit → mesaj de eroare în panou. LLM-ul real și efectul vizual/sonor NU sunt verificate (vezi „Neverificat”).
- (D5) Fallback-ul pe reguli nu intră în cache, deci fără cheie lista „Prompturi salvate” rămâne goală. Butoanele apar doar după o generare reușită cu LLM-ul.
- (D5) `backend/media/` primește fișierul urcat și nu e în `.gitignore`. Nu-l adăuga în commit-uri.
- (feedback T4) `expand` mută orice cue `strobe` pe grupul `floor` (corpurile strobe), oricum l-ar pune LLM-ul, iar `rateHz` e plafonat la 8 (contractul permite 15; WCAG pune pragul la 3 flash-uri/s pe suprafață mare). „Strobe doar pe bucăți scurte” NU se poate cere LLM-ului: cue-ul ține toată secțiunea, deci e treaba T4 (renderer). Sweep: regulă în `PLAN_SYSTEM` + `RULES` pe front/back; `sides` (2 wash-uri) doar color/pulse.
- (feedback T4) Panoul ține offset-ul în `localStorage` și ascultă `hs:error`; `main.js` emite `hs:error` (track: audioUrl lipsă sau neîncărcabil; scene/show: payload invalid).
- (fraze, test pe Daft Punk „One More Time”, 123 BPM, 8 secțiuni) Show-ul din reguli trece de la 17 la 48 de cue-uri, valid pe schemă. Verificat cu `player.evaluate` din cuePlayer (preview, mod sigur): riser = toate corpurile la 0,73 pe beat, blackout total pe ultimul beat (47,0–47,5 s), drop fraza 1 = front roșu + sweep alb în spate, fraza 2 (de la 63,1 s) = front alb + sweep pe front + strobe pe podea. Între beat-uri totul stă pe baseline 0,13: e normal.
- (fraze) Regulile dădeau sweep-ului din drop culoarea `secondary` = `#1a1a1a`, deci fasciculele care se mișcau erau aproape negre: de-asta drop-ul din reguli părea „basic”. Acum sweep pe `accent`, plus puls pe `screens` la fiecare măsură pe drop; în `PLAN_SYSTEM`: `secondary` doar pentru wash-uri de culoare.
- (fraze) Pe track-ul sintetic drop-ul are ~9 măsuri, deci o singură frază de 8: testele de alternanță folosesc `PHRASE_BARS = 4`. Secțiunea 2:29–3:58 din Daft Punk (vocea filtrată) iese `build` (vezi D2): primește puls pe fiecare beat 1,5 min, deși muzica e calmă.
- (poză) Pe `bpstage.jpg` (festival în aer liber, lasere verzi spre cer) clasificarea AI era **corectă** (festival-main, center-sides, high, verde/mov/roz). Nepotrivirea venea din șablon: beam-urile băteau spre public ca în club. Acum festival-main are evantai spre cer (reglat vizual pe captură, camera 1). Rămân la Teodor: ecranele sunt blocuri închise (8%) când nu e cue, iar camera 1 e prea aproape pentru festival.
- (poză) Cache-ul `backend/cache/scenes/scene-config.{id}.json` ține scena **construită**, nu doar clasificarea: după o schimbare de șablon, scenele vechi se reconstruiesc din `source.photoClassification` fără apel AI (`build_scene(sceneId, cls)` peste fiecare fișier). Am făcut-o pentru `bpstage`.
- (poză) AI-ul NU reconstruiește geometria: recunoaște tipul scenei, ecranele, densitatea luminilor și culorile. Așa trebuie formulat și în pitch.
- (limite) Upload-ul nu costă credite (doar librosa); creditele se duc la Generează și la poză. Protecții: melodie > 10 min → 413 (durata citită din header în ~2 s pe un mp3 de 1 h), > 16 secțiuni sau > 10 min → show din reguli fără apel, max 150 apeluri API/zi (`backend/cache/llm-budget.json`). Peste limită meta spune `llm_error`: dacă vrem `limit` în enum-ul `fallbackReason`, schimbarea e de mână în contract. Limita reală de bani se pune din Anthropic Console (spend limit pe workspace).
- (D6) În Chromium-ul din panoul Browser, `MediaRecorder` NU emite `start` până nu vin date pe pista audio (tăcută înainte de melodie), deși `state` = `recording` imediat: prima versiune aștepta `onstart` și rămânea agățată. Acum nu-l mai așteaptă. Tot acolo `isTypeSupported` dă **mp4** (`avc1.42E01F,mp4a.40.2`).
- (D6, test în panoul Browser, demo.mp3) Export complet din buton: `demo.mp4` 1280×720, 18,2 MB, durata fișierului 63,95 s față de 64,0 s ale melodiei; export de 8 s: 8,01 s, pistele audio și video se decodează (verificat cu un `<video>` mut doar în test). Anularea și blocarea tastei spațiu merg; după export canvas-ul revine la mărimea ferestrei. PNG la 30 s: 309 KB cu scena vizibilă (la final melodia e în outro, deci PNG aproape negru).
- (D6) Dacă tab-ul e ascuns, `requestAnimationFrame` se oprește: video-ul îngheață, iar sunetul merge mai departe. Tab-ul trebuie să rămână în față tot exportul (exportul durează cât melodia).
- (D7) CSV-ul din browser e identic cu `show_plan.cue_sheet_csv` pe 5 show-uri (mock, 2 din reguli, 2 generate de AI; 474 de cue-uri), cu o singură diferență: params întregi `8` în loc de `8.0` (după JSON nu se pot distinge). Endpoint-ul backend rămâne pe reguli; butonul din panou ia show-ul curent. Show-ul mock de la pornire nu trece prin `hs:show`, deci butonul e activ abia după melodie/prompt.
- (D8) Pe cache-ul de acum (Daft Punk + church-bells, 2 show-uri AI, scena bpstage) testul trece. Pe o copie stricată intenționat a prins toate cele 5 cazuri: JSON trunchiat, intensitate 5 (peste contract), nume de fișier care nu corespunde promptului, show făcut pe altă analiză (un beat mutat cu 10 ms), `sceneId` greșit.
- (D8) În cache, promptul A (techno) a avut **latencyMs 19003**: la 1 s de timeout-ul de 20 s. Pe o melodie cu mai multe secțiuni poate cădea pe fallback `timeout`. Bine de știut când alegi promptul pentru demo: dacă e în cache, latența nu mai contează.

## Neverificat (de bifat de om)
Tot ce testele automate NU acoperă. Agentul adaugă aici, la fiecare card, ce n-a putut verifica; omul bifează `[x]` și notează rezultatul pe același rând. Nu șterge rânduri nebifate.

**Fluxul complet (D5 + T3), în Chrome pe localhost:5173, backend pornit cu cheia**
- [x] Upload poză reală → scena 3D se schimbă fără reload. (Denis, Chrome pe Windows: merge, dar scena rezultată nu seamănă prea bine cu poza; acceptat deocamdată.)
- [x] Upload melodie → Play cântă melodia nouă, nu `demo.mp3`, și luminile pulsează pe beat. (Denis, Daft Punk „One More Time”.)
- [x] Prompt A, apoi B → show-uri vizibil diferite. (Denis, pe Daft Punk, cu variația pe fraze: ok.)
- [ ] Al doilea click pe același prompt → indicator „cache” instant.
- [x] Slider-ul de offset se vede imediat. (Denis, laptop Windows: **+15 ms**; Teodor pe MacBook: −80 ms. Diferența vine din dispozitivul audio, deci în sală se reglează din nou.)
- [ ] Wi-Fi oprit → prompturile din cache și poza din cache merg în continuare. (D8: după ce pui în cache melodia de demo, poza HALO și prompturile, rulează `check.sh`: `test_cache.py` le validează pe toate.)
- [ ] Eroare de audio afișată în panou: `main.js` emite acum `hs:error`; verificat doar în headless, cu un `audioUrl` greșit.
- [ ] Offset-ul reglat rămâne după reload (testat în panoul Browser, nu în Chrome-ul de demo).
- [ ] Panoul (300 px, dreapta) nu acoperă scena la pitch / pe proiector. Dacă o acoperă: trebuie un buton de ascundere (încă nu există).

**Efecte (T4)** — Teodor a confirmat pe Mac că show-ul mock și laboratorul `?debug=effects` arată corect.
- [ ] Strobe-ul real (fără modul sigur) nu a fost randat niciodată pe ecran: decizie de echipă dacă îl folosim la pitch (recomandat: nu).
- [x] Show generat de LLM (nu mock-ul) cu `color`, `sweep` pe front/back și strobe pe `floor`: arată bine în preview? (Denis: ok cu prompturile A/B.)
- [ ] Exportul presupune 30 fps pentru integrarea strobe-ului (`EXPORT_FPS` în `main.js`); de potrivit cu recorder-ul. (D6: recorder-ul folosește `captureStream(30)`, `EXPORT_FPS = 30` în `recorder.js`; dacă se schimbă unul, schimbă-l și pe celălalt.)

**Backend / AI (real, nu cu clientul fals)**
- [ ] Latența LLM pe melodia de demo (8–12 secțiuni) e sub 20 s; altfel fallback `timeout`.
- [ ] Poza HALO: clasificare + paletă corecte, apoi intră în cache.
- [ ] Secțiunile pe melodia de demo arată corect (`python -m app.audio_analysis melodie.mp3`).
- [ ] Limitele de cost din UI: melodie > 10 min → mesaj 413 în panou; contorul zilnic `backend/cache/llm-budget.json` crește la fiecare apel. (Verificate doar în teste.)
- [ ] Promptul nou după feedback-ul T4 (strobe doar pe `floor`, ≤ 8 Hz, sweep pe front/back): verificat doar în teste și pe textul promptului, nu pe un răspuns real al LLM-ului.
- [x] `./scripts/check.sh` pe Mac-ul lui Teodor: trece (72 de teste, build OK). Prima dată cere `backend/.venv` cu Python 3.12: `cd backend && python3.12 -m venv .venv && .venv/bin/pip install -r requirements.txt`.
- [ ] Spend limit setat în Anthropic Console (singura limită reală de bani).
- [x] Variația pe fraze, cu ochii: schimbarea la fiecare ~15 s se simte „designed”, nu ca un sughiț; riser + blackout înainte de drop dau impact. (Denis, pe Daft Punk: ok.)
- [ ] Poza → scenă: pe „bpstage” clasificarea era corectă, iar șablonul festival-main are acum evantai spre cer (verificat doar în captura agentului, cu show-ul de test). De privit de Denis cu un show real în Chrome, și pe poza HALO (care probabil iese `stage-medium`, deci fără evantai).
- [ ] Teodor: ecranele luminoase / cu paleta chiar fără cue și o cameră „din public” mai largă pentru festival (din comparația cu poza).
- [ ] Show cu AI după variație: LLM-ul respectă regulile 7–8 noi din `PLAN_SYSTEM` (secondary doar pe wash-uri, nu încearcă să varieze singur). Neverificat pe un răspuns real.
- [ ] Cache-ul vechi de prompturi (generat înainte de variație) NU are variația: șterge `backend/cache/{trackId}/generate-show.response.*.json` și regenerează A/B.

**Demo / export**
- [ ] Melodia de demo aleasă (120–128 BPM, drop clar, licență liberă).
- [ ] Export (D6): fișierul exportat dintr-o melodie întreagă **deschis în VLC și ascultat** (sunet curat, fără sughițuri/tăieturi).
- [ ] Export: sincronizarea sunet–lumini în fișier, privită pe un beat clar (în export ceasul e fără latență și fără offset; nu s-a verificat cu ochii/urechile).
- [ ] Export: bloom-ul se vede în fișier (×0,7 față de aplicație) și look-ul e ca în aplicație.
- [ ] Export: mp4 vs webm în Chrome-ul de pe laptopul de demo (în panoul Browser a ieșit mp4); dacă iese webm, verifică derularea în VLC.
- [ ] Export: durata reală a fișierului vs durata melodiei pe melodia de demo (pe `demo.mp3`: 63,95 / 64,0 s în panoul Browser).
- [ ] Export: FPS-ul real al fișierului pe laptopul de demo (dacă randarea scade sub 30 fps, video-ul sacadează; atunci P = mod performanță înainte de export).
- [ ] Export pornit imediat după upload, înainte ca melodia nouă să fie decodată: ar trebui să dea eroare „redarea s-a oprit…”, nu să atârne (neverificat).
- [ ] Captura PNG în Chrome: arată scena (în panoul Browser: da, la 30 s).
- [ ] Cue sheet CSV (D7): descărcat în Chrome după un prompt AI și deschis în Excel/Numbers; coloanele se separă corect (Excel cu setări românești poate aștepta `;` ca separator).
- [ ] FPS pe laptopul de demo (`?dev` sau `?bench`; HUD-ul e ascuns implicit după T5), nu în headless.
- [ ] **T5:** `?bench` rulat pe laptopul de demo, pe ecran complet, la rezoluția proiectorului, cu alimentatorul în priză; raportul copiat trimis lui Teodor. Criteriul T5 (≥ 30 fps în mod performanță pe laptopul de demo) NU e verificat.
- [x] **T5:** `?bench` pe Mac-ul lui Teodor (M4, Chrome, DPR 2): MEDIUM 60 fps pe drop și pe testul susținut (1% low 56,5, 0 cadre > 33 ms) → recomandat; HIGH 37,8 / 36,8 fps (de la 16, după corecția pentru Retina); LOW 60 fps. Criteriul T5 pentru laptopul de dezvoltare trece pe MEDIUM.
- [ ] **T5:** LOW (12 fascicule, fără spoturi pe podea) arată acceptabil pe proiector; MEDIUM arată aproape ca HIGH pe ecranul real (comparat doar în capturi headless).
- [ ] **T5:** Cronometrul GPU (`EXT_disjoint_timer_query_webgl2`) există în Chrome-ul de pe Mac/laptopul de demo? Headless: nu.
- [ ] Offset reglat în sală, pe boxele/proiectorul de acolo.

## Ce urmează pentru mine (Denis), cu ore reale
| Ora | Card | Rezumat |
|---|---|---|
| 09:45–10:45 | **D1 ✅** | (gata, `77bfc31`, tag `m1-contract`) `backend/app/main.py`: FastAPI + CORS (localhost:5173), endpoint-uri pe mock-uri: `GET /api/health`, `POST /api/analyze-track`, `POST /api/scene-from-photo`, `POST /api/generate-show` (422 cu erorile din `contracts.errors`), `GET /api/tracks/{id}/cuesheet.csv`, static `backend/media/`. **10:45: M1, tag `m1-contract`.** |
| 10:45–12:45 | **D2 ✅ (cod)** | `/api/analyze-track` real: salvează în `backend/media/{trackId}.mp3`, `analyze`, cache `backend/cache/{trackId}/analysis.json`, întoarce ShowCues cu `rules_plan`. Verific secțiunile de mână pe melodia de demo. **12:45: M2, luminile pulsează.** |
| 13:15–14:00 | **D3 ✅ (cod, branch)** | `/api/scene-from-photo`: Pillow resize la 1568 px, `scene_from_photo`, cache `backend/cache/scenes/scene-config.{id}.json`. |
| 14:00–14:45 | **D4 ✅ (cod, branch)** | `/api/generate-show` + cache pe `sha1(trackId + prompt normalizat)` → `generate-show.response.{hash}.json`; `GET /api/generate-show/cached?trackId=`. |
| 14:45–15:45 | **D5 ✅ (cod, main)** | `frontend/src/ui/panel.js` (+ un import în `main.js`): upload poză, upload melodie, prompt + Generează, butoane din cache, slider offset → `setUserOffsetMs`, indicator AI/reguli/cache; emite `hs:scene`, `hs:track` și `hs:show` pe `window`. **15:45: M3, demo complet + video de rezervă #1 + test pe laptopul de demo.** |
| 15:45–20:45 | — | Reglaj prompturi pe melodia de demo (10 prompturi), cache poză HALO + prompturile A/B, export mp4/webm + PNG **deschis și ascultat**, cue sheet CSV. **20:45: test în sală** (proiector, sunet, offset notat). |
| 20:45–23:45 | — | A doua melodie, tot offline cu Wi-Fi oprit, test de schemă pe tot cache-ul. **23:45: FEATURE FREEZE, tag `v1-freeze`.** |
| 23:45–01:15 | — | Bug bash offline (Teodor doarme). |
| 01:15–02:45 | — | **Somn 90 min.** |
| 02:45–09:45 | — | Video de rezervă final (laptop + telefon + stick + al doilea laptop), slide-uri arhitectură/AI/industrie, repetiții, doar revert la crash. |

Cardurile complete (D1–D5, cu „Gata când” și „NU”) sunt în `PLAN.md`, secțiunea 7. **Atenție:** D2–D4 spun „folosește X, e testat / există deja” pentru `audio_analysis.py`, `llm.py`, `scene_templates.py`, dar acum nu mai există. Fiecare card le scrie întâi, după descrierea din `PLAN.md` (secțiunile 5–6) și din „Ce am aflat testând”.

La sfârșitul fiecărui card: actualizează harta de mai sus, adaugă 2–3 rânduri la „Ce am aflat testând” și **trece în „Neverificat” tot ce n-ai putut verifica** (vizual, audio, LLM real, laptopul de demo, sala).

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
