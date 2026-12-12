# Show de lumini complex, cu selector de complexitate — plan de implementare

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show-ul se construiește complet (nivelul Intens), cu straturi derivate din cue-uri (chase, mișcare 2D, rafale de strobe, split de culoare, fascicule extra). Selectorul Simplu / Mediu / Intens doar oprește straturi. Pe toate nivelurile tranzițiile sunt line, iar strobe-ul e real.

**Architecture:** Un modul pur nou, `frontend/src/show/layers.js`, decide ce strat e activ: nivel × energia secțiunii × BPM, pattern-ul pe blocuri de 4 măsuri, ordinea chase-ului și setul de bază de beam-uri. `cuePlayer.js` evaluează straturile ca funcții de `t`, fără stare, în `evaluateInto`. `main.js` și `panel.js` leagă selectorul prin evenimentul `hs:complexity`. Backend-ul doar ridică plafonul de strobe și numărul de beam-uri din șabloane.

**Tech Stack:** JS (ES modules, three 0.187, Vite 8), teste `node --test` (Node 22, fără dependențe noi); Python 3.12 + pytest.

**Spec:** `docs/superpowers/specs/2026-12-12-light-show-complexity-design.md`

## Precondiție (înainte de Task 5)
`frontend/src/main.js` și `frontend/src/ui/panel.js` au deja modificări necommit-uite (Show Promo). Denis le commit-uie înainte, ca un commit din acest plan să nu le includă. `cuePlayer.js` și `main.js` sunt zona lui Teodor: confirmă cu el că nu lucrează în paralel în ele.

## Global Constraints
- NU se modifică nimic din `shared/`. Testele nu citesc din `shared/` (hook-ul blochează și comenzile shell care menționează calea); folosesc date sintetice.
- Player fără stare: starea = f(songTime, show, opțiuni, sampleDt). Fără `setTimeout`/`setInterval`, delta time sau numărare de cadre. Fără alocări în `update` (bufferele se alocă la creare).
- Maximum 24 de beam-uri (`MAX_BEAMS`). `beamBudget` de pe LOW rămâne 12.
- Fără dependențe noi. `node --test` e inclus în Node.
- Nivelurile: `'simplu' | 'mediu' | 'intens'`, implicit `'intens'`. Valorile necunoscute sunt tratate ca `'intens'`.
- Tăieturi permise (N5): începutul și sfârșitul unui `blackout`, primul downbeat al unei secțiuni `drop`, pornirea și oprirea strobe-ului. În rest: culoare cu crossfade de 1 beat, nivelul `color` cu fade de 1 beat, mișcare amestecată pe 2 beat-uri (smoothstep).
- Strobe: implicit real (`safety: false`); `?safe=1` îl repornește și forțează nivelul `'simplu'`. `rateHz` în backend: `(2.0, 15.0, 8.0)`.
- Tilt-ul adăugat ≤ 15°. Viteza mișcării în secțiuni `low` ≤ 0,5 cicluri/măsură. Subdiviziunea doar la BPM ≤ 140.
- Explicațiile în română; cod, chei și nume de fișiere în engleză. Commit-urile în română, terminate cu `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus
1. **Show fără downbeat-uri sau fără `sections`** (show vechi din cache, piesă fără analiză bună): player-ul nu aruncă excepții, iar straturile care au nevoie de blocuri revin la redarea literală. Testul e în Task 3.
2. **Grup cu mai puțin de 3 corpuri sau un singur ecran** (club-small low: 3 beam-uri pe grup; layout `single-center`): chase-ul se aplică doar la n ≥ 3, altfel pulsul rămâne la unison. Testul e în Task 4.
3. **BPM foarte mare (≥ 170) cu strobe la 15 Hz în export (30 fps)**: Subdiviziunea e oprită, rata efectivă ≤ 15 Hz, fiecare flash ocupă un cadru întreg. Testul e în Task 3.
4. **Schimbarea nivelului în timpul redării sau după `hs:show`**: nivelul se păstrează la show nou, schimbarea e instantanee și `evaluate` reflectă noul nivel. Testul e în Task 3.
5. **Scenă veche din cache, cu mai puține beam-uri** (16 din mock, 12 dintr-o scenă salvată): setul de bază rămâne simetric și nu e gol. Testul e în Task 2.

---

### Task 1: Backend — plafonul de strobe și numărul de beam-uri

**Files:**
- Modify: `backend/app/show_plan.py:10-14` (`PARAM_SPEC["strobe"]` + comentariul despre plafonul de 8)
- Modify: `backend/app/scene_templates.py:15-22` (`TEMPLATES[*]["beams"]`)
- Modify: `backend/tests/test_analysis.py:93` (așteptarea `rateHz`)
- Modify: `backend/tests/test_scene.py` (test nou)
- Modify: `backend/README.md` (rândul despre șabloane/strobe)

**Interfaces:**
- Produces: `PARAM_SPEC["strobe"]["rateHz"] == (2.0, 15.0, 8.0)`; `TEMPLATES[stage]["beams"]` = `club-small {low 6, mid 12, high 18}`, `stage-medium {low 12, mid 18, high 24}`, `festival-main {low 18, mid 24, high 24}`.

- [ ] **Step 1: Write the failing tests**

În `test_scene.py`:
```python
@pytest.mark.parametrize("stage,expected", [
    ("club-small", {"low": 6, "mid": 12, "high": 18}),
    ("stage-medium", {"low": 12, "mid": 18, "high": 24}),
    ("festival-main", {"low": 18, "mid": 24, "high": 24}),
])
def test_beam_counts(stage, expected):
    for density, n in expected.items():
        scene = build_scene("x", {**GOOD, "stageType": stage, "lightDensity": density})
        assert sum(f["type"] == "beam" for f in scene["fixtures"]) == n
```
În `test_analysis.py:93`, așteptarea devine `c["params"] == {"rateHz": 15.0}` (plafonul = maximul din contract), cu comentariul actualizat.

- [ ] **Step 2: Run to verify they fail**

Run: `cd backend; .venv\Scripts\python -m pytest -q tests/test_scene.py::test_beam_counts tests/test_analysis.py`
Expected: FAIL (numere vechi: 4/8/12…, `rateHz` 8.0)

- [ ] **Step 3: Implement** — noile valori în `PARAM_SPEC` și `TEMPLATES`. Comentariul de deasupra `PARAM_SPEC` spune: strobe real implicit, plafon = maximul contractului (15 Hz), redarea la export limitează la fps/2.

- [ ] **Step 4: Run the whole suite**

Run: `cd backend; .venv\Scripts\python -m pytest -q tests`
Expected: toate trec, 0 skipped (`test_templates_valid` verifică în continuare ≤ 24 și schema).

- [ ] **Step 5: README + commit**

În `backend/README.md`, actualizează rândul despre strobe (plafon 15 Hz) și numărul de beam-uri.
```bash
git add backend/app/show_plan.py backend/app/scene_templates.py backend/tests/test_scene.py backend/tests/test_analysis.py backend/README.md
git commit -m "Strobe până la 15 Hz și mai multe beam-uri în șabloane (show complex)"
```

---

### Task 2: `layers.js` — deciziile pure despre straturi, plus testele

**Files:**
- Create: `frontend/src/show/layers.js`
- Create: `frontend/src/show/layers.test.js`
- Modify: `frontend/package.json` (script `"test": "node --test src/"`)
- Modify: `scripts/check.sh` (după build: `(cd "$ROOT/frontend" && npm test)`)

**Interfaces:**
- Produces (toate exportate din `layers.js`):
  - `LEVELS = ['simplu', 'mediu', 'intens']`
  - `levelRank(level: string): 0|1|2`. Necunoscut → 2.
  - `effectiveLevel(level: string, safety: boolean): string`. Cu `safety` → `'simplu'`.
  - `LAYER_MIN = { chase: 1, motion2d: 1, subdivision: 2, bursts: 2, colorSplit: 2, screenChase: 2, extraBeams: 2 }`
  - `layerEnabled(layer: string, level: string, energyLevel: 'low'|'mid'|'high'|undefined, bpm: number): boolean`. Rank ≥ `LAYER_MIN`, apoi energia:
    - `low` → doar `motion2d` și `extraBeams`;
    - `mid` → fără `subdivision` și fără `bursts`;
    - `high` → toate;
    - lipsă → ca `mid`.
    - `subdivision` cere în plus `bpm <= 140`.
  - `CHASE_PATTERNS = ['lr', 'rl', 'out', 'in', 'oddeven']`, `MOTION_SHAPES = ['ellipse', 'eight', 'fan']`
  - `chaseSteps(pattern: string, n: number): number`: `lr`/`rl` → `min(4, n)`; `out`/`in`/`oddeven` → 2.
  - `chaseStep(pattern: string, k: number, n: number): number`. `k` = rangul corpului după x (0 = cel mai din stânga):
    - `lr` → `floor(k·S/n)`;
    - `rl` → `S−1−floor(k·S/n)`;
    - `out` → 0 pentru jumătatea centrală (|k − (n−1)/2| < n/4), altfel 1;
    - `in` → invers față de `out`;
    - `oddeven` → `k % 2`.
  - `blockAt(downbeats: Float64Array, sectionStart: number, sectionEnd: number, t: number): { block: number, start: number }`. Blocuri de 4 măsuri, ancorate la primul downbeat ≥ `sectionStart − 0.001`. Înainte de primul downbeat sau fără downbeat-uri → `{ block: 0, start: sectionStart }`.
  - `blockForLevel(block: number, level: string): number`: `'mediu'` → `block − (block % 2)`; altfel `block`.
  - `pickIndex(sectionId: string, block: number, count: number): number`. Hash determinist (de ex. FNV-1a pe `${sectionId}:${block}`) mod `count`. Două blocuri consecutive din aceeași secțiune nu primesc același index (dacă se repetă, folosește `(i+1) % count`).
  - `baseBeamSet(channels: Array<{type, group, position}>): Uint8Array`. 1 = în setul de bază; orice corp care nu e `beam` (și ecranele) = 1. Pentru fiecare grup de beam-uri cu m corpuri, păstrează `q = m − 2·floor(m/6)` (păstrează paritatea, deci simetria), ales cu aceeași formulă de perechi ca `selectBeams` din `buildScene.js` (perechile `i = floor((j+0.5)·m/q)` și `m−1−i`, plus centrul dacă q e impar), după x.
  - `sectionPalette(cues: Array<{sectionId, color}>, sectionId: string): string[]`. Culori hex distincte din cue-urile secțiunii, ordonate după frecvență, fără cele cu luminanța relativă < 0,05 (de ex. `#1a1a1a`).

- [ ] **Step 1: Write the failing tests** (`layers.test.js`, `import test from 'node:test'`, `assert from 'node:assert/strict'`)

```js
test('levelRank / effectiveLevel', () => {
  assert.equal(levelRank('simplu'), 0); assert.equal(levelRank('mediu'), 1);
  assert.equal(levelRank('intens'), 2); assert.equal(levelRank('xyz'), 2);
  assert.equal(effectiveLevel('intens', true), 'simplu');
  assert.equal(effectiveLevel('mediu', false), 'mediu');
});
test('layerEnabled: niveluri, energie, BPM', () => {
  assert.equal(layerEnabled('chase', 'simplu', 'high', 128), false);
  assert.equal(layerEnabled('chase', 'mediu', 'high', 128), true);
  assert.equal(layerEnabled('chase', 'intens', 'low', 128), false);
  assert.equal(layerEnabled('motion2d', 'intens', 'low', 128), true);
  assert.equal(layerEnabled('subdivision', 'intens', 'high', 128), true);
  assert.equal(layerEnabled('subdivision', 'intens', 'high', 150), false);
  assert.equal(layerEnabled('bursts', 'intens', 'mid', 128), false);
  assert.equal(layerEnabled('extraBeams', 'intens', 'low', 128), true);
  assert.equal(layerEnabled('extraBeams', 'mediu', 'high', 128), false);
});
test('subset: simplu ⊆ mediu ⊆ intens, pe orice strat/energie/BPM', () => {
  for (const layer of Object.keys(LAYER_MIN)) for (const e of ['low', 'mid', 'high', undefined]) for (const bpm of [90, 128, 150, 175]) {
    const [s, m, i] = LEVELS.map((l) => layerEnabled(layer, l, e, bpm));
    assert.ok(!s || m, `${layer} ${e} ${bpm}`); assert.ok(!m || i, `${layer} ${e} ${bpm}`);
  }
});
test('chaseStep', () => {
  assert.equal(chaseSteps('lr', 12), 4);
  assert.equal(chaseStep('lr', 0, 12), 0); assert.equal(chaseStep('lr', 11, 12), 3);
  assert.equal(chaseStep('rl', 0, 12), 3); assert.equal(chaseStep('oddeven', 3, 12), 1);
  assert.equal(chaseStep('out', 6, 12), 0); assert.equal(chaseStep('out', 0, 12), 1);
  assert.equal(chaseStep('in', 0, 12), 0);
});
test('blockAt + blockForLevel (Mediu ține 8 măsuri)', () => {
  const db = Float64Array.from({ length: 16 }, (_, i) => i * 2); // măsuri de 2 s, de la 0
  assert.deepEqual(blockAt(db, 0, 32, 7.9), { block: 0, start: 0 });
  assert.deepEqual(blockAt(db, 0, 32, 8.0), { block: 1, start: 8 });
  assert.deepEqual(blockAt(new Float64Array(0), 5, 9, 6), { block: 0, start: 5 });
  assert.equal(blockForLevel(3, 'mediu'), 2); assert.equal(blockForLevel(3, 'intens'), 3);
});
test('pickIndex: determinist, fără repetare consecutivă', () => {
  for (let b = 0; b < 20; b++) {
    assert.equal(pickIndex('sec-3', b, 5), pickIndex('sec-3', b, 5));
    assert.notEqual(pickIndex('sec-3', b, 5), pickIndex('sec-3', b + 1, 5));
  }
});
test('baseBeamSet: 2/3, simetric, non-beam mereu inclus', () => { /* 12 front + 12 back pe x simetric, 2 wash */
  // așteptări: 16 beam-uri în set (8 + 8); pentru orice beam ales la x, cel de la −x din același grup e ales; wash-urile = 1
});
test('baseBeamSet pe scene vechi (Review Focus 5)', () => {
  // 8 front + 8 back → 6 + 6; 6 + 6 → 4 + 4; 3 + 3 → 3 + 3; niciun grup gol
});
test('sectionPalette', () => {
  const cues = [{ sectionId: 'sec-1', color: '#ff0000' }, { sectionId: 'sec-1', color: '#ff0000' },
    { sectionId: 'sec-1', color: '#00ffff' }, { sectionId: 'sec-1', color: '#1a1a1a' }, { sectionId: 'sec-2', color: '#00ff00' }];
  assert.deepEqual(sectionPalette(cues, 'sec-1'), ['#ff0000', '#00ffff']);
});
```
Cele două teste `baseBeamSet` se scriu complet, cu așteptările din comentarii, pe canale construite în test.

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend; npm test`
Expected: FAIL (`layers.js` nu există)

- [ ] **Step 3: Implement `layers.js`** conform Interfaces. Funcțiile sunt pure, iar modulul nu importă `three`.

- [ ] **Step 4: Run tests + build**

Run: `cd frontend; npm test; npm run build`
Expected: toate testele trec; build OK.

- [ ] **Step 5: Commit**
```bash
git add frontend/src/show/layers.js frontend/src/show/layers.test.js frontend/package.json scripts/check.sh
git commit -m "layers.js: nivelurile de complexitate, pattern-uri pe blocuri, setul de bază de beam-uri"
```

---

### Task 3: `cuePlayer` — opțiunea `complexity`, netezimea, strobe real, fascicule extra

**Files:**
- Create: `frontend/src/show/testShow.js` (ajutoare de test, nu intră în bundle: nu se importă din `main.js`)
- Create: `frontend/src/show/cuePlayer.test.js`
- Modify: `frontend/src/show/cuePlayer.js` (`DEFAULT_OPTIONS`, `evaluateInto`, `cueColorAt`, precalcularea culorii de start, `strobeValue`, `debug`)

**Interfaces:**
- Consumes: din Task 2: `effectiveLevel`, `layerEnabled`, `baseBeamSet`.
- Produces:
  - `testShow.js`:
    - `makeSceneConfig({ beamsPerGroup = 6, screens = 3 } = {}) → sceneConfig`: beam-uri `front`/`back` simetrice pe x, 2 wash `sides`, 2 strobe `floor`, ecrane `scr-left|center|right` (sau doar `scr-center` dacă `screens = 1`);
    - `fakeSceneApi(sceneConfig) → { fixtures: Map, screens: Map, setFixture(){}, setScreen(){} }`, cu intrări `{ id, type, group, basePan, baseTilt, position, baseColor: THREE.Color, state: { color } }` și ecrane `{ position: THREE.Vector3, userData: { baseColor } }`. Merge și pe o scenă reală din `backend/cache/scenes/`;
    - `makeShow({ bpm = 120, sections, cues }) → ShowCues`: beat-uri de la 0, un downbeat la fiecare 4 beat-uri, `sections[i] = { type, energyLevel, bars }` consecutive, `cues[j] = { section, fromBar, toBar, group, effect, sync, intensity, color, params }`. Id-urile sunt `sec-i` / `cue-j`.
  - `cuePlayer`:
    - `DEFAULT_OPTIONS.complexity = 'intens'`, `DEFAULT_OPTIONS.safety = false`, `DEFAULT_OPTIONS.sweepBlendBeats = 2`;
    - `setOptions({ complexity })` funcționează ca orice altă opțiune;
    - `debug().complexity` = nivelul efectiv (după `effectiveLevel`);
    - `evaluate(t, { complexity })` acceptă nivelul ca suprascriere, la fel ca `safety`.

- [ ] **Step 1: Write the failing tests** (`cuePlayer.test.js`; ritm 120 BPM, beat = 0,5 s, măsură = 2 s)

```js
test('color: fade de 1 beat la intrare (N2)', () => { // color cue pe 'front', intensitate 1, de la măsura 1, secțiune 'build'/'mid'
  // la start + 0,25 s: intensitatea unui beam din setul de bază ≈ 0,5 (±0,05); la start + 0,5 s: 1
});
test('culoare: crossfade de 1 beat între două pulse-uri (N1), tăietură pe primul downbeat al drop-ului (N5)', () => {
  // pulse roșu în 'build', pulse albastru în 'build' de la măsura 4 → la +0,25 s: r și b ambele între 0,2 și 0,8
  // pulse albastru care începe exact la startul unei secțiuni 'drop' → la start + 1/60 s: culoarea = albastru
});
test('strobe real: fiecare flash = cadru întreg la intensitatea cue-ului (Review Focus 3)', () => {
  // safety false; strobe 10 Hz, intensitate 1, pe 'floor'; sampleDt 1/30; t = k/30 pe 1 s
  //   → fiecare cadru are strobe 0 sau 1 (nimic între ele); 10 grupuri de cadre aprinse
  // strobe 15 Hz, sampleDt 1/30 → 15 cadre aprinse pe secundă; bpm 175: niciun cadru cu valoare între 0 și 1
});
test('safety forțează simplu', () => { /* setOptions({safety:true, complexity:'intens'}) → debug().complexity === 'simplu' */ });
test('fascicule extra: în afara setului de bază, stinse pe simplu/mediu, aprinse pe intens', () => {
  // color cue 'front' intensitate 1, timp după fade; beam din afara baseBeamSet: simplu 0, mediu 0, intens 1
});
test('schimbarea nivelului e instantanee și se vede în evaluate (Review Focus 4)', () => {
  // același t: evaluate(t, {complexity:'simplu'}) și 'intens' diferă pe beam-ul extra; setOptions + update nu aruncă
});
test('determinism: ordinea seek-urilor nu contează', () => {
  // 200 de momente pe un show cu toate efectele; evaluate în ordine crescătoare vs. amestecată → stări identice (deepEqual)
});
test('show fără downbeats / fără sections nu aruncă (Review Focus 1)', () => {
  // makeShow, apoi downbeats = [] și sections = []: evaluate pe 3 niveluri, la 50 de momente, fără excepție
});
```
Fiecare test se scrie complet, cu valorile din comentarii.

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend; npm test`
Expected: FAIL (fără fade, fără `complexity`, strobe-ul integrat dă valori între 0 și 1)

- [ ] **Step 3: Implement în `cuePlayer.js`**
  - **Nivelul:** `level = effectiveLevel(options.complexity, safety)` se calculează la începutul fiecărui `evaluateInto`.
  - **Contextul secțiunilor:** la creare, construiești `sectionById` (start, end, type, energyLevel) și setul de momente-tăietură `dropStarts` (start-urile secțiunilor `drop`).
  - **N1:** extinzi precalcularea `startColor` și la cue-urile `pulse` și `sweep`. În `cueColorAt`, pentru ele, `a = smooth01(beatPos(t) − bpStart)` (1 beat); `a = 1` dacă `|cue.start − dropStart| ≤ GRID_EPS`. `color` își păstrează `transitionBeats`, cu minimum 1 beat în preview.
  - **N2:** în preview, nivelul `color` = `intensity · smooth01(bp − bpStart) · (1 − smooth01(bp − bpEnd))`. Tăietura pe drop rămâne.
  - **N3:** `sweepBlendBeats: 2`.
  - **Strobe** (nesigur, preview): `rate = min(rateHz, 1/(2·dt))`; valoarea = `intensity` dacă `strobeCoverage(rate, a, b, dt) > 0`, altfel 0.
  - **Fascicule extra:** `base = baseBeamSet(channels)`. Dacă `!layerEnabled('extraBeams', level, …)` și `base[ch] === 0`, nivelul final al canalului = 0. Regula se aplică după HTP, ca blackout-ul, dar doar pe acel canal.
  - **`debug()`** primește câmpul `complexity`.

- [ ] **Step 4: Run tests + build**

Run: `cd frontend; npm test; npm run build`
Expected: toate trec; build OK.

- [ ] **Step 5: Commit**
```bash
git add frontend/src/show/cuePlayer.js frontend/src/show/cuePlayer.test.js frontend/src/show/testShow.js
git commit -m "cuePlayer: nivel de complexitate, tranziții line, strobe real pe cadru întreg, fascicule extra"
```

---

### Task 4: `cuePlayer` — straturile (chase, mișcare 2D, rafale, split de culoare, ecrane) + verificarea de netezime

**Files:**
- Create: `frontend/src/show/smoothness.js`
- Create: `frontend/src/show/layers.player.test.js`
- Modify: `frontend/src/show/cuePlayer.js` (cazurile `pulse`, `sweep` și `strobe` din `evaluateInto`, plus culoarea finală)

**Interfaces:**
- Consumes: Task 2 (`layerEnabled`, `chaseSteps`, `chaseStep`, `blockAt`, `blockForLevel`, `pickIndex`, `CHASE_PATTERNS`, `MOTION_SHAPES`, `sectionPalette`); Task 3 (`testShow.js`, `evaluate(t, { complexity })`).
- Produces: `findJumps(player, { from, to, fps = 60, complexity, maxDegPerFrame = 4, maxColorPerFrame = 0.2 }) → Array<{ t, id, kind: 'pan'|'tilt'|'color', delta }>`. Ignoră cadrele la ±1 cadru de momentele N5 (blackout start/end, `dropStarts`, start/end strobe) și canalele cu strobe activ.

Regulile straturilor (stratul e activ dacă `layerEnabled(layer, level, sectiunea_cue-ului.energyLevel, bpm)`):
- **chase** (cue `pulse`, grupul cu n ≥ 3 corpuri de tip fixture):
  - Rangul `k` al fiecărui corp se ia după x, calculat o dată la creare.
  - Pattern-ul = `CHASE_PATTERNS[pickIndex(sectionId, blockForLevel(block, level), 5)]`, cu `block` din `blockAt` pe downbeat-urile secțiunii.
  - Grila e grila cue-ului. La declanșarea cu indexul relativ `i` (indexul primului punct de grilă ≥ `cue.start` = 0), se aprind doar corpurile cu `chaseStep(p, k, n) === i % chaseSteps(p, n)`. Restul primesc doar nivelul de bază.
- **subdivision:** doar pentru cue-urile pe `sync: 'beat'`; grila devine `half-beat`.
- **screenChase:** același mecanism pe ecrane (rang după x, n ≥ 3, pattern `lr`), pentru cue-urile `pulse` pe `screens` sau pe `all`.
- **motion2d** (cue `sweep`):
  - Forma = `MOTION_SHAPES[pickIndex(sectionId + ':m', blockForLevel(block, level), 3)]`.
  - `ellipse`: `tilt += 12·cos(2π·phase)`; `eight`: `tilt += 12·sin(4π·phase)`; `fan`: amplitudinea pan-ului × `(0.6 + 0.4·sin(2π·barPhase))`.
  - La schimbarea blocului, forma veche și cea nouă se amestecă pe 2 beat-uri (`smooth01((bp − bpBlockStart)/2)`), ambele calculate la `t`.
  - În secțiunile `low`, viteza efectivă = `min(cue.speed, 0.5)`.
- **colorSplit** (cue `pulse` sau `color`, paleta secțiunii cu ≥ 2 culori):
  - Partenerul culorii cue-ului = următoarea culoare din `sectionPalette`.
  - Corpurile cu `k % 2 === (block % 2)` primesc partenerul.
  - La schimbarea blocului, crossfade de 1 beat (N1).
- **bursts:**
  - Se activează când e activ un cue `strobe` în secțiune și `t` e în ultima măsură a blocului de 4 măsuri.
  - Fiecare canal `beam` primește strobe-ul aceluiași cue (aceeași rată, regula de cadru întreg din Task 3) și culoarea cue-ului de strobe.

- [ ] **Step 1: Write the failing tests** (`layers.player.test.js`; scenă `makeSceneConfig({ beamsPerGroup: 12 })`, 120 BPM)

```js
test('chase pe beat (mediu, high): la fiecare beat se aprinde doar o treaptă', () => {
  // pulse 'front' beat decay 0.15, 8 măsuri; la beat j + 0.01 s: corpurile din setul de bază > 0.5 sunt exact cele cu chaseStep(p,k,n) === j % S
});
test('chase pe downbeat: pași doar pe downbeat', () => { /* la beat-uri care nu sunt downbeat (+0.01 s) niciun beam front > 0.5 */ });
test('simplu: pulse la unison', () => { /* la fiecare beat + 0.01 toate beam-urile din setul de bază > 0.5 */ });
test('subdivision: intens/high la 128 BPM pas pe half-beat; la 150 BPM nu', () => {});
test('low energy: fără chase, chiar pe intens', () => {});
test('grup cu < 3 corpuri și un singur ecran: unison, fără excepții (Review Focus 2)', () => { /* beamsPerGroup 2, screens 1 */ });
test('motion2d: tilt pe mediu între 5° și 17° față de baseTilt; pe simplu ≤ 2° (repaus)', () => {});
test('bursts: beam-uri cu strobe doar în ultima măsură a blocului, doar pe intens/high', () => {
  // în măsura 3 a blocului există cadre cu beam strobe = 1 și culoare albă; în măsura 0: strobe beam = 0; pe mediu: niciodată
});
test('regula prompt-ului: secțiune fără strobe în plan → strobe 0 pe toate canalele, pe toate nivelurile', () => {});
test('colorSplit: intens = corpurile pare/impare în roșu/cyan; mediu = toate roșii', () => {});
test('netezime: findJumps(...) gol pe un show sintetic complet (intro low, build mid, drop high, breakdown low), pe toate cele 3 niveluri', () => {});
```
Fiecare test se scrie complet, cu valorile din comentarii.

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend; npm test`
Expected: FAIL

- [ ] **Step 3: Implement `smoothness.js` (`findJumps`) și straturile în `cuePlayer.js`**, conform regulilor de mai sus. Rangurile, setul de bază, paletele pe secțiune și downbeat-urile pe secțiune se calculează la creare; în `update` nu se alocă nimic.

- [ ] **Step 4: Run tests + build**

Run: `cd frontend; npm test; npm run build`
Expected: toate trec; build OK.

- [ ] **Step 5: Commit**
```bash
git add frontend/src/show/cuePlayer.js frontend/src/show/smoothness.js frontend/src/show/layers.player.test.js
git commit -m "cuePlayer: straturi pe niveluri (chase, mișcare 2D, rafale, split de culoare, ecrane) + verificare de netezime"
```

---

### Task 5: Selectorul în panou + legăturile din `main.js`

**Files:**
- Modify: `frontend/src/ui/panel.js` (secțiune nouă după „Generat de”)
- Modify: `frontend/src/main.js:91-131` (safety, complexity, ascultător), HUD-ul (`~403`)
- Modify: `frontend/src/show/debugEffects.js` doar dacă presupune `safety: true` implicit (verifică `syncFromMain`)

**Interfaces:**
- Consumes: `player.setOptions({ complexity })`, `player.debug().complexity` (Task 3).
- Produces: evenimentul `window` `hs:complexity` cu `detail = { level: 'simplu'|'mediu'|'intens' }`.

- [ ] **Step 1: `main.js`**
  - `let safety = params.get('safe') === '1';`. Dispare `confirm`-ul de la `?unsafeflash`, iar comentariul se actualizează.
  - `let complexity = LEVELS.includes(params.get('complexity')) ? params.get('complexity') : 'intens';`
  - `playerOptions()` include `complexity`.
  - `window.addEventListener('hs:complexity', (e) => { complexity = …; player?.setOptions({ complexity }); })`.
  - În `window.__hs`: `setComplexity` și `setSafety`.
  - Linia din HUD arată `complexitate ${d.complexity}`.

- [ ] **Step 2: `panel.js`**
  - Secțiunea „Complexitate lumini” are 3 butoane (`Simplu`, `Mediu`, `Intens`), cu cel activ marcat (clasă CSS nouă în `CSS`, în stilul existent).
  - Valoarea inițială se citește din `?complexity`, implicit `Intens`.
  - Clicul emite `hs:complexity` prin `emit()`.
  - Butoanele rămân active în timpul exportului: nivelul se aplică instantaneu și vrei să-l poți alege înainte.

- [ ] **Step 3: Verify**

Run: `cd frontend; npm test; npm run build`, apoi `npm run dev`. În pagină (`?hud`), consola trebuie să arate `__hs.player.debug().complexity === 'intens'`. Clic pe „Simplu” → `'simplu'`; `?safe=1` → `'simplu'` indiferent de buton.
Expected: build OK; valorile de mai sus.

- [ ] **Step 4: Commit** (doar după ce Denis a commit-uit modificările Show Promo din aceste fișiere, vezi Precondiție)
```bash
git add frontend/src/main.js frontend/src/ui/panel.js
git commit -m "Selector de complexitate în panou; strobe real implicit, ?safe=1 pentru modul sigur"
```

---

### Task 6: Verificare pe show-uri reale, documentație, verificările de om

**Files:**
- Create: `frontend/scripts/verify-show.mjs`
- Modify: `frontend/src/show/README.md`, `HANDOFF.md` (harta, „Decizii luate” punctul despre modul sigur, „Ce am aflat testând”, „Neverificat”, prompt-ul A de demo)

**Interfaces:**
- Consumes: `fakeSceneApi`, `findJumps`, `createCuePlayer`.

- [ ] **Step 1: `verify-show.mjs <show.json> <scene-config.json>`**
  - Acceptă și un `generate-show.response.*.json` (ia `showCues`).
  - Pe fiecare nivel tipărește: numărul de salturi (`findJumps` pe tot show-ul, 60 fps), numărul de cadre cu strobe pe beam-uri, numărul de beam-uri aprinse cel puțin o dată.
  - Exit code 1 dacă găsește salturi.

- [ ] **Step 2: Rulează pe cache-ul real**

Run: `cd frontend; node scripts/verify-show.mjs ../backend/cache/daft-punk-one-more-time-official-video/generate-show.response.4c3136c9fda6eabe2df05c4e23e7e39edc23d500.json ../backend/cache/scenes/scene-config.bpstage.json`
Expected: 0 salturi pe toate nivelurile. Cadrele cu strobe pe beam-uri sunt > 0 doar pe `intens` și doar dacă show-ul are strobe. Rulează și pe celelalte două fișiere `generate-show.response.*.json`.

- [ ] **Step 3: Documentație**
  - `show/README.md` (5 rânduri): ce face, intrări, ieșiri, capcane, cum se testează. Include nivelurile, straturile, faptul că strobe-ul e real implicit (`?safe=1`), `npm test` și `verify-show.mjs`.
  - În `HANDOFF.md`:
    - harta: `layers.js`, testele, `verify-show.mjs`, noile numere de beam-uri, `rateHz` 15;
    - „Decizii luate”: modul sigur nu mai e implicit (decizia lui Denis, 12 dec);
    - 2–3 rânduri la „Ce am aflat testând”;
    - la „Neverificat”: lista de la Step 4;
    - la „Demo”: prompt-ul A poate cere din nou „strobe agresiv”; scena HALO trebuie regenerată ca să primească noile beam-uri (șterge `scene-config.halo.json` din cache și reîncarcă poza).

- [ ] **Step 4: Verificări de om (nu le declara făcute din cod)**
  - drop-ul pe fiecare nivel arată ca un show real, nu haotic, iar trecerile nu sar;
  - strobe-ul se vede ca flash-uri clare în mp4-ul exportat la 30 fps (fișierul deschis și redat);
  - fps-ul pe M4, MEDIUM, Intens, 24 de beam-uri, citit din HUD. Dacă e sub 60, MEDIUM primește `beamBudget: 18` în `beamProfiles.js` (decizia din spec);
  - prompt-ul B („fără strobe”) nu are strobe pe niciun nivel.

- [ ] **Step 5: Verificarea finală + commit**

Run: `./scripts/check.sh` (Git Bash)
Expected: `== check: OK`
```bash
git add frontend/scripts/verify-show.mjs frontend/src/show/README.md HANDOFF.md
git commit -m "verify-show.mjs, README și HANDOFF pentru show-ul complex"
```
