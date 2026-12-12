import * as THREE from 'three';
import { effectiveLevel, layerEnabled, baseBeamSet } from './layers.js';

// Cue player (T3 + T4). Starea luminilor = f(songTime, show, mod, siguranță, perioada de eșantionare).
// Nicio stare temporală între frame-uri (fără delta time, timere, numărare de frame-uri): seek, pauză,
// frame-uri pierdute și show nou sunt corecte prin construcție; același t dă mereu aceeași stare.
//
// Pipeline, pe fiecare frame:
//   show (preprocesat la încărcare) → t → cue-uri active → evaluarea efectelor → rezolvare pe atribute
//   (intensitate, culoare, pan, tilt; luminozitate + nuanță pentru ecrane) → politica de siguranță → setFixture / setScreen
//
// Intensitate, pe canal: blackout (absolut) > HTP între pulse, sweep, color și strobe (max, nu sumă) > baseline.
// Culoare: flash-ul de strobe doar cât câștigă HTP; altfel cue-ul de culoare/intensitate cu startul cel mai
//   recent (egalitate: intensitate, apoi efect color > strobe > sweep > pulse, apoi id); altfel culoarea de bază.
//   Strobe-ul nu scrie niciodată în istoria culorii.
// Mișcare: sweep-urile în ordinea startului, peste mișcarea de repaus (preview) sau peste orientarea de bază.
//
// Moduri: strict = formulele din carduri, literal. preview = același show, cu politici de look (baseline,
// anvelopă exponențială, rutarea strobe-ului, intrare/ieșire lină din sweep, culoarea persistă).
// Siguranță (implicit pornită, în ambele moduri): niciun flash rapid randat. Valorile matematice brute
// rămân disponibile prin evaluate(t, { safety: false }) pentru validare.

export const DEFAULT_OPTIONS = {
  mode: 'preview',
  complexity: 'intens',  // 'simplu' | 'mediu' | 'intens': show-ul complet e Intens; nivelurile mai mici opresc straturi (layers.js)
  safety: false,         // politica anti-flash (WCAG 2.2 2.3.1): oprită implicit (strobe real, decizia lui Denis, 12 dec); ?safe=1
  reducedMotion: false,  // prefers-reduced-motion: în preview oprește mișcarea de repaus și înjumătățește sweep-ul
  baseline: 0.13,        // nivel între beat-uri pentru beam/wash (preview)
  screenBaseline: 0.08,  // ecranele, în preview
  screenLevel: 0.45,     // preview: ecranele (suprafață mare) primesc 45% din nivelul cue-urilor, ca accent, nu ca flash
  attack: 0,             // s; 0 = imediat. Dacă > 0, urcarea începe înainte de beat, vârful cade pe beat.
  decayCurve: 4,         // k al exponențialei din preview
  idle: { panDeg: 5, tiltDeg: 2, bars: 8 },
  sweepBlendBeats: 2,    // preview: intrarea și revenirea din sweep durează 2 beat-uri (fără salturi de poziție)
  sweepClock: 'bpm',     // 'bpm' = formula din card (bar = 4·60/bpm); 'grid' = pe grila reală (de discutat cu Denis)
  sweepDecayFraction: 0.5, // sweep pe sync: decay = fracțiune din intervalul grilei (contractul nu dă decay la sweep)
  sampleDt: 1 / 60,      // perioada de eșantionare (preview/export) pentru integrarea strobe-ului
};

// Parametrii politicii de siguranță. WCAG 2.2 2.3.1: cel mult 3 flash-uri în orice secundă (general și roșu saturat).
export const SAFETY = {
  maxFlashHz: 3,        // toate declanșările randate cad pe o singură grilă ≤ 3 Hz (beat-urile, decimate la nevoie)
  strobeLevel: 0.5,     // strobe-ul devine accent constant: 50% din intensitatea cue-ului…
  strobeSwell: 0.2,     // …+20% cu o undă lină de o bară (o singură variație lentă la ~2 s)
  screenMax: 0.6,       // ecranele (suprafață mare) nu depășesc 60%, sub pragul bloom-ului
};

const STROBE_DUTY = 0.2;
const GRID_EPS = 0.001;       // beat-urile sunt rotunjite la ms în JSON
const SAFE_MATCH_EPS = 0.006; // potrivirea unei grile cu grila sigură (s)
const CUT_EPS = 0.002;        // un cue care începe pe startul unui drop = tăietură (N5)
const EFFECT_RANK = { pulse: 0, sweep: 1, strobe: 2, color: 3, blackout: 4 };
const KNOWN = new Set(Object.keys(EFFECT_RANK));
const GROUP_PHASE = { front: 0, back: Math.PI / 2, sides: Math.PI, floor: 0 };

// Capabilități pe tip (din contract: beam, wash, strobe; ecranele sunt canale separate, nu corpuri mobile).
const CAPS = {
  beam:   { moveStrict: true,  movePreview: true,  strobePreview: false, baseline: true,  screen: false },
  spot:   { moveStrict: true,  movePreview: true,  strobePreview: false, baseline: true,  screen: false },
  wash:   { moveStrict: true,  movePreview: true,  strobePreview: true,  baseline: true,  screen: false },
  strobe: { moveStrict: true,  movePreview: false, strobePreview: true,  baseline: false, screen: false },
  screen: { moveStrict: false, movePreview: false, strobePreview: false, baseline: true,  screen: true },
};
const capsFor = (type) => CAPS[type] ?? CAPS.beam;

function cleanTimes(arr) {
  if (!Array.isArray(arr)) return new Float64Array(0);
  const v = arr.filter((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0).sort((a, b) => a - b);
  const out = [];
  for (const x of v) if (out.length === 0 || x - out[out.length - 1] > 1e-6) out.push(x);
  return Float64Array.from(out);
}

// half-beat = beat-urile + mijlocul fiecărui interval real (BPM-ul nu e presupus constant)
function withMidpoints(beats) {
  const out = new Float64Array(Math.max(0, beats.length * 2 - 1));
  for (let i = 0; i < beats.length; i++) {
    out[2 * i] = beats[i];
    if (i + 1 < beats.length) out[2 * i + 1] = (beats[i] + beats[i + 1]) / 2;
  }
  return out;
}

// cel mai mare i cu arr[i] <= t, altfel -1
export function lastIndexAtOrBefore(arr, t) {
  let lo = 0;
  let hi = arr.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid] <= t) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

function median(values) {
  if (values.length === 0) return NaN;
  const s = [...values].sort((a, b) => a - b);
  return s[s.length >> 1];
}

function medianInterval(grid) {
  const d = [];
  for (let i = 1; i < grid.length; i++) d.push(grid[i] - grid[i - 1]);
  return median(d);
}

// Elementele din `grid` care coincid (± eps) cu un punct din `safe` (ambele sortate).
function intersectGrid(grid, safe) {
  const out = [];
  let j = 0;
  for (let i = 0; i < grid.length; i++) {
    while (j < safe.length && safe[j] < grid[i] - SAFE_MATCH_EPS) j++;
    if (j < safe.length && Math.abs(safe[j] - grid[i]) <= SAFE_MATCH_EPS) out.push(grid[i]);
  }
  return Float64Array.from(out);
}

const smooth01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

// Strobe, formula din card: aprins dacă fract(t·rateHz) < 0.2 (timp absolut, nu relativ la cue).
export function strobeRaw(rateHz, t) {
  const x = t * rateHz;
  return x - Math.floor(x) < STROBE_DUTY ? 1 : 0;
}
// Timpul aprins, în cicluri, pe [0, x] (primitiva funcției de mai sus).
function strobeCum(x) {
  const k = Math.floor(x);
  return k * STROBE_DUTY + Math.min(x - k, STROBE_DUTY);
}
// Fracțiunea din fereastra [t − dt, t] în care strobe-ul e aprins (obturator de 360°, filtru box).
// Fiecare flash își păstrează energia (apare în 1–2 cadre), nu se dublează și nu se re-redă după un cadru pierdut.
export function strobeCoverage(rateHz, a, b, dt) {
  if (!(b > a) || !(dt > 0)) return 0;
  return (strobeCum(rateHz * b) - strobeCum(rateHz * a)) / rateHz / dt;
}

function cueNumber(id) {
  const m = /(\d+)$/.exec(id);
  return m ? Number(m[1]) : NaN;
}
function compareIds(a, b) {
  const na = cueNumber(a);
  const nb = cueNumber(b);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a < b ? -1 : a > b ? 1 : 0;
}

export function createCuePlayer(showCues, sceneApi, userOptions = {}) {
  const options = { ...DEFAULT_OPTIONS, ...userOptions, idle: { ...DEFAULT_OPTIONS.idle, ...userOptions.idle } };
  let mode = options.mode === 'strict' ? 'strict' : 'preview';

  // ---- canale: corpurile (ordinea din sceneConfig.fixtures = ordinea de patch), apoi ecranele ----
  const channels = [];
  for (const f of sceneApi.fixtures.values()) {
    channels.push({
      id: f.id, kind: 'fixture', type: f.type, group: f.group, caps: capsFor(f.type),
      basePan: f.basePan, baseTilt: f.baseTilt, position: f.position,
      baseColor: (f.baseColor ?? f.state.color).clone(),
    });
  }
  for (const [id, mesh] of sceneApi.screens ?? []) {
    channels.push({
      id, kind: 'screen', type: 'screen', group: 'screens', caps: CAPS.screen,
      basePan: 0, baseTilt: 0, position: mesh.position.toArray(),
      baseColor: (mesh.userData.baseColor ?? new THREE.Color(0x202838)).clone(),
    });
  }
  const N = channels.length;
  const indexById = new Map(channels.map((c, i) => [c.id, i]));
  const halfWidth = Math.max(1, ...channels.map((c) => Math.abs(c.position[0])));
  const side = Float32Array.from(channels, (c) => (Math.abs(c.position[0]) < 0.5 ? 0 : Math.sign(c.position[0])));
  const spread = Float32Array.from(channels, (c) => Math.abs(c.position[0]) / halfWidth);
  const baseSet = baseBeamSet(channels); // Simplu/Mediu: beam-urile din afara setului de bază rămân stinse

  // ---- grila muzicală ----
  const beats = cleanTimes(showCues?.beats);
  const grids = {
    beat: beats,
    'half-beat': withMidpoints(beats),
    downbeat: cleanTimes(showCues?.downbeats), // din date; NU presupunem „fiecare al 4-lea”
  };
  const bpm = Number(showCues?.bpm);
  const beatLen = medianInterval(beats) || (bpm > 0 ? 60 / bpm : 0.5);
  const barLenBpm = 4 * 60 / (bpm > 0 ? bpm : 60 / beatLen); // cardul T4: barLen = 4·60/bpm
  // Grila sigură: beat-urile, decimate astfel încât rata să fie ≤ maxFlashHz. Toate declanșările randate în modul
  // sigur cad pe ea, deci și suma efectelor rămâne ≤ 3 flash-uri/s (nu doar fiecare efect separat).
  const safeStride = Math.max(1, Math.ceil((1 / beatLen) / SAFETY.maxFlashHz - 1e-9));
  const safeBeats = beats.filter((_, i) => i % safeStride === 0);
  if (beats.length === 0) console.warn('cuePlayer: show fără beat-uri valide; efectele pe beat nu vor porni');

  // Poziția muzicală (în beat-uri, fracționar) pe grila reală; în afara grilei, extrapolare cu beat-ul median.
  function beatPos(t) {
    const nb = beats.length;
    if (nb === 0) return t / beatLen;
    const i = lastIndexAtOrBefore(beats, t);
    if (i < 0) return (t - beats[0]) / beatLen;
    if (i >= nb - 1) return nb - 1 + (t - beats[nb - 1]) / beatLen;
    return i + (t - beats[i]) / (beats[i + 1] - beats[i]);
  }

  // ---- secțiuni: energia (straturi) și start-urile de drop (tăieturi permise, N5) ----
  const sectionById = new Map();
  for (const s of Array.isArray(showCues?.sections) ? showCues.sections : []) {
    if (s && typeof s.id === 'string' && Number.isFinite(s.start) && Number.isFinite(s.end)) sectionById.set(s.id, s);
  }
  const dropStarts = [...sectionById.values()].filter((s) => s.type === 'drop').map((s) => s.start);
  const isDropStart = (time) => dropStarts.some((d) => Math.abs(d - time) <= CUT_EPS);

  // ---- cue-uri (preprocesate o dată) ----
  const cues = [];
  const warnings = [];
  const fixtureChannels = channels.map((c, i) => i).filter((i) => channels[i].kind === 'fixture');
  for (const raw of Array.isArray(showCues?.cues) ? showCues.cues : []) {
    if (!raw || !(Number.isFinite(raw.start) && Number.isFinite(raw.end) && raw.start < raw.end)) {
      warnings.push(`${raw?.id ?? '?'}: interval invalid`);
      continue;
    }
    if (!KNOWN.has(raw.effect)) {
      warnings.push(`${raw.id}: efect necunoscut „${raw.effect}”`);
      continue;
    }
    // Apartenența literală la grup (strict). 'all' = toate corpurile + ecranele; fixtureIds = intersecție.
    let literal = channels.map((c, i) => i).filter((i) => raw.group === 'all' || channels[i].group === raw.group);
    if (Array.isArray(raw.fixtureIds)) {
      const allowed = new Set(raw.fixtureIds.map((id) => indexById.get(id)).filter((i) => i !== undefined));
      literal = literal.filter((i) => allowed.has(i));
    }
    const effect = raw.effect;
    const route = (m) => literal.filter((i) => {
      const c = channels[i].caps;
      if (effect === 'sweep') return m === 'strict' ? c.moveStrict : c.movePreview; // ecranele nu au pan/tilt
      if (effect === 'strobe' && m === 'preview') return c.strobePreview; // rutare B: panouri strobe + wash
      return true;
    });
    const p = raw.params ?? {};
    const color = new THREE.Color(typeof raw.color === 'string' ? raw.color : '#ffffff'); // sRGB → liniar
    const cue = {
      id: String(raw.id), effect, start: raw.start, end: raw.end, sync: raw.sync, group: raw.group,
      intensity: Math.min(1, Math.max(0, Number(raw.intensity) || 0)),
      cr: color.r, cg: color.g, cb: color.b, hex: `#${color.getHexString()}`,
      grid: grids[raw.sync] ?? null, gridSafe: null,
      decay: 0, rateHz: 0, range: 0, speed: 0, phaseSpread: 0, transitionBeats: 0,
      bpStart: beatPos(raw.start), bpEnd: beatPos(raw.end),
      targets: { strict: Int32Array.from(route('strict')), preview: Int32Array.from(route('preview')) },
      order: { strict: new Int32Array(N).fill(-1), preview: new Int32Array(N).fill(-1) },
      startColor: { strict: null, preview: null },
      prio: 0,
      cut: isDropStart(raw.start), // fără crossfade / fade la intrare (N5)
      fadeOut: true,               // color: fade de 1 beat la ieșire, dacă nu continuă alt cue de culoare (vezi mai jos)
      section: sectionById.get(raw.sectionId) ?? null,
    };
    // Indexul i al corpului în grup (sweep): ordinea de patch, doar corpurile care se mișcă. Stabil la seek/show nou.
    for (const m of ['strict', 'preview']) cue.targets[m].forEach((ch, k) => { cue.order[m][ch] = k; });
    if (cue.grid) cue.gridSafe = intersectGrid(cue.grid, safeBeats);

    const num = (v, lo, hi, def, name) => {
      const x = Number(v);
      if (Number.isFinite(x) && x >= lo && x <= hi) return x;
      warnings.push(`${cue.id}: ${name} invalid, folosesc ${def}`);
      return def;
    };
    if (effect === 'pulse') cue.decay = num(p.decay, 0.01, 10, 0.3, 'decay');
    if (effect === 'strobe') cue.rateHz = num(p.rateHz, 0.1, 60, 10, 'rateHz');
    if (effect === 'sweep') {
      cue.range = num(p.range, 0, 360, 60, 'range');
      cue.speed = num(p.speed, 0, 16, 0.5, 'speed');
      cue.phaseSpread = num(p.phaseSpread, 0, 1, 0, 'phaseSpread'); // în cicluri (0–1), ca în formula din card
      if (cue.grid) cue.decay = Math.max(0.05, options.sweepDecayFraction * (medianInterval(cue.grid) || beatLen));
    }
    if (effect === 'color') cue.transitionBeats = num(p.transitionBeats, 0, 64, 0, 'transitionBeats');
    cues.push(cue);
  }
  if (warnings.length) console.warn('cuePlayer:', warnings.join('; '));

  // Ordine stabilă, independentă de array: start, intensitate, efect, id. Folosită pentru culoare și straturile de sweep.
  cues.sort((a, b) => a.start - b.start || a.intensity - b.intensity
    || EFFECT_RANK[a.effect] - EFFECT_RANK[b.effect] || compareIds(a.id, b.id));
  cues.forEach((c, i) => { c.prio = i; });

  // ---- istoria culorii (precalculată, pe mod): culoarea de start a fiecărei tranziții ----
  // = culoarea rezolvată a corpului chiar înainte de start (dacă o tranziție anterioară e întreruptă, culoarea
  // ei interpolată din acel moment). Cue-urile sunt sortate după start, deci cele anterioare sunt deja calculate.
  const tmp = new Float32Array(3);
  function colorCandidate(cue, t, m) {
    if (cue.effect === 'pulse' || cue.effect === 'sweep') return cue.start <= t && t < cue.end;
    if (cue.effect === 'color') return cue.start <= t && (t < cue.end || m === 'preview'); // preview: culoarea persistă
    return false;
  }
  // Preview: pulse/sweep intră cu crossfade de 1 beat (N1); color își păstrează transitionBeats, minimum 1 beat.
  // Pe startul unui drop: tăietură (N5). Strict: formulele din card, literal.
  function cueColorAt(cue, ch, t, m, out) {
    const sc = cue.startColor[m];
    let a;
    if (cue.effect === 'color') {
      const tb = m === 'preview' && !cue.cut ? Math.max(1, cue.transitionBeats) : cue.transitionBeats;
      a = tb > 0 ? Math.min(1, Math.max(0, (beatPos(t) - cue.bpStart) / tb)) : 1;
    } else {
      a = m === 'preview' && !cue.cut && sc ? smooth01(beatPos(t) - cue.bpStart) : 1;
    }
    if (a >= 1 || !sc) { out[0] = cue.cr; out[1] = cue.cg; out[2] = cue.cb; return; }
    // Interpolare liniară în spațiul de lucru Three.js (RGB liniar), ca Color.lerp.
    out[0] = sc[3 * ch] + (cue.cr - sc[3 * ch]) * a;
    out[1] = sc[3 * ch + 1] + (cue.cg - sc[3 * ch + 1]) * a;
    out[2] = sc[3 * ch + 2] + (cue.cb - sc[3 * ch + 2]) * a;
  }
  function resolveColorStatic(ch, t, m, out) {
    let win = null;
    for (const cue of cues) {
      if (cue.start > t) break;
      if (!colorCandidate(cue, t, m) || !targetsHas(cue, m, ch)) continue;
      win = cue; // sortate crescător după prioritate → ultimul candidat câștigă
    }
    if (win) cueColorAt(win, ch, t, m, out);
    else { const b = channels[ch].baseColor; out[0] = b.r; out[1] = b.g; out[2] = b.b; }
  }
  const masks = new Map();
  function targetsHas(cue, m, ch) {
    let mk = masks.get(cue);
    if (!mk) {
      mk = { strict: new Uint8Array(N), preview: new Uint8Array(N) };
      for (const mm of ['strict', 'preview']) for (const i of cue.targets[mm]) mk[mm][i] = 1;
      masks.set(cue, mk);
    }
    return mk[m][ch] === 1;
  }
  cues.forEach((c) => targetsHas(c, 'strict', 0)); // construiește măștile acum, nu în frame
  // Un cue de culoare urmat imediat de altul pe aceleași corpuri nu se stinge (fără „gaură” la granița secțiunilor).
  for (const cue of cues) {
    if (cue.effect !== 'color') continue;
    cue.fadeOut = !cues.some((o) => o !== cue && o.effect === 'color' && Math.abs(o.start - cue.end) <= CUT_EPS
      && Array.from(cue.targets.preview).some((ch) => targetsHas(o, 'preview', ch)));
  }
  for (const cue of cues) {
    if (cue.effect !== 'color' && cue.effect !== 'pulse' && cue.effect !== 'sweep') continue;
    for (const m of ['strict', 'preview']) {
      const sc = new Float32Array(3 * N);
      for (const ch of cue.targets[m]) {
        resolveColorStatic(ch, cue.start - 1e-6, m, tmp);
        sc[3 * ch] = tmp[0]; sc[3 * ch + 1] = tmp[1]; sc[3 * ch + 2] = tmp[2];
      }
      cue.startColor[m] = sc;
    }
  }

  // ---- stare pe canal (buffere reutilizate: fără alocări în frame) ----
  function makeState() {
    return {
      level: new Float32Array(N), black: new Uint8Array(N), strobe: new Float32Array(N),
      strobeCue: new Int32Array(N), colorCue: new Int32Array(N),
      r: new Float32Array(N), g: new Float32Array(N), b: new Float32Array(N),
      pan: new Float32Array(N), tilt: new Float32Array(N), owner: new Int32Array(N),
    };
  }
  const out = makeState();
  // Cine controlează orientarea pe frame-ul curent: -1 = repaus/bază, altfel indexul cue-ului de sweep.
  const orientationOwner = out.owner;
  const outColors = channels.map(() => new THREE.Color());
  const applied = {
    level: new Float32Array(N).fill(-1), r: new Float32Array(N).fill(-1), g: new Float32Array(N).fill(-1),
    b: new Float32Array(N).fill(-1), pan: new Float32Array(N).fill(NaN), tilt: new Float32Array(N).fill(NaN),
  };
  const scratch = { intensity: 0, color: null, pan: 0, tilt: 0 };
  const screenScratch = { brightness: 0, color: null };
  let lastT = NaN;

  function envelope(cue, t, m, safe) {
    if (cue.sync === 'free') return 1; // fără grilă = nivel constant
    const grid = safe ? cue.gridSafe : cue.grid;
    if (!grid || grid.length === 0) return 0;
    const i = lastIndexAtOrBefore(grid, t);
    let env = 0;
    // Doar beat-urile din interiorul cue-ului declanșează (un cue pornit între beat-uri așteaptă următorul).
    if (i >= 0 && grid[i] >= cue.start - GRID_EPS) {
      const x = (t - grid[i]) / cue.decay;
      if (x < 1) {
        if (m === 'strict') env = 1 - x;
        else {
          const e = Math.exp(-options.decayCurve);
          env = (Math.exp(-options.decayCurve * x) - e) / (1 - e); // 1 la beat, exact 0 la `decay`
        }
      }
    }
    if (m !== 'strict' && options.attack > 0) {
      const next = grid[i + 1];
      if (next !== undefined && next >= cue.start - GRID_EPS && next < cue.end) {
        const d = next - t;
        if (d < options.attack) env = Math.max(env, smooth01(1 - d / options.attack)); // vârful exact pe beat
      }
    }
    return env;
  }

  // Strobe: strict = eșantion instantaneu (formula exactă); preview/export = flash real pe cadru întreg (vezi mai jos).
  // Sigur = accent lin, fără flash: nivel constant + o undă de o bară, cu intrare/ieșire de un beat.
  function strobeValue(cue, t, m, safe, dt) {
    if (safe) {
      if (!(cue.start <= t && t < cue.end)) return 0;
      const bp = beatPos(t);
      const fade = smooth01(bp - cue.bpStart) * smooth01(cue.bpEnd - bp);
      const swell = 0.5 - 0.5 * Math.cos(2 * Math.PI * (bp - cue.bpStart) / 4);
      return cue.intensity * fade * (SAFETY.strobeLevel + SAFETY.strobeSwell * swell);
    }
    if (m === 'strict') return cue.start <= t && t < cue.end ? cue.intensity * strobeRaw(cue.rateHz, t) : 0;
    // Strobe real: fiecare flash = cel puțin un cadru întreg la intensitatea cue-ului, urmat de cel puțin un cadru stins.
    // Rata ≤ 1/(2·dt) (15 Hz la exportul de 30 fps). Aprins cât timpul de la ultimul flash < max(dt, durata flash-ului),
    // dar mereu < perioada − dt: o fereastră de cel puțin un cadru după fiecare flash conține exact un eșantion.
    if (!(cue.start <= t && t < cue.end)) return 0;
    const rate = Math.min(cue.rateHz, 1 / (2 * dt));
    const period = 1 / rate;
    const phase = t * rate;
    const since = Math.max(0, phase - Math.floor(phase + 1e-6)) * period; // + ε: un flash pe granița cadrului nu se pierde
    return since < Math.min(Math.max(dt, STROBE_DUTY * period), period - dt) - 1e-6 ? cue.intensity : 0;
  }

  function sweepWeight(cue, t, m) {
    if (m === 'strict') return cue.start <= t && t < cue.end ? 1 : 0;
    if (t < cue.start) return 0;
    const bp = beatPos(t);
    const blend = Math.max(1e-6, options.sweepBlendBeats);
    const win = smooth01((bp - cue.bpStart) / blend);
    if (t < cue.end) return win;
    const r = (bp - cue.bpEnd) / blend;
    return r >= 1 ? 0 : win * (1 - smooth01(r)); // revenire de un beat spre orientarea de dedesubt
  }

  function sweepPan(cue, ch, t, m) {
    const phase = options.sweepClock === 'grid'
      ? cue.speed * (beatPos(t) - cue.bpStart) / 4
      : cue.speed * (t - cue.start) / barLenBpm; // cardul: speed·(t − start)/barLen
    const amp = (cue.range / 2) * (m === 'preview' && options.reducedMotion ? 0.5 : 1);
    return channels[ch].basePan + amp * Math.sin(2 * Math.PI * (phase + cue.order[m][ch] * cue.phaseSpread));
  }

  function idle(ch, t, m, st) {
    const c = channels[ch];
    st.pan[ch] = c.basePan;
    st.tilt[ch] = c.baseTilt;
    if (m === 'strict' || !c.caps.movePreview || options.reducedMotion) return;
    // Simetric față de centru: stânga/dreapta se deschid și se închid în oglindă, pe o perioadă de N bare.
    const w = (2 * Math.PI) / (options.idle.bars * 4 * beatLen);
    const ph = (GROUP_PHASE[c.group] ?? 0) + spread[ch] * 0.9;
    st.pan[ch] = c.basePan + side[ch] * options.idle.panDeg * Math.sin(w * t + ph);
    st.tilt[ch] = c.baseTilt + options.idle.tiltDeg * Math.sin(2 * w * t + ph);
  }

  // N2: nivelul unui cue de culoare intră și iese în 1 beat (fără intrare pe un drop, fără ieșire dacă urmează altul).
  function colorFade(cue, t) {
    const bp = beatPos(t);
    return (cue.cut ? 1 : smooth01(bp - cue.bpStart)) * (cue.fadeOut ? smooth01(cue.bpEnd - bp) : 1);
  }

  // Evaluarea completă într-o stare (fără efecte secundare asupra scenei).
  function evaluateInto(st, t, m, safe, dt, level) {
    const layered = m === 'preview'; // straturile și nivelurile sunt politică de look (preview); strict = literal
    const extraOn = !layered || layerEnabled('extraBeams', level, 'high', bpm);
    for (let ch = 0; ch < N; ch++) {
      const caps = channels[ch].caps;
      st.level[ch] = m === 'strict' || !caps.baseline ? 0 : (caps.screen ? options.screenBaseline : options.baseline);
      st.black[ch] = 0;
      st.strobe[ch] = 0;
      st.strobeCue[ch] = -1;
      st.colorCue[ch] = -1;
      st.owner[ch] = -1;
      idle(ch, t, m, st);
    }
    for (let c = 0; c < cues.length; c++) {
      const cue = cues[c];
      if (cue.start > t) break; // sortate după start
      const tg = cue.targets[m];
      const active = t < cue.end;
      switch (cue.effect) {
        case 'blackout':
          if (active) for (let k = 0; k < tg.length; k++) st.black[tg[k]] = 1;
          break;
        case 'pulse':
          if (active) {
            const v = cue.intensity * envelope(cue, t, m, safe);
            for (let k = 0; k < tg.length; k++) {
              const ch = tg[k];
              if (v > st.level[ch]) st.level[ch] = v; // HTP
              st.colorCue[ch] = c;                    // start mai recent (sau egalitate rezolvată în sortare) câștigă
            }
          }
          break;
        case 'color': {
          const colorLevel = active ? cue.intensity * (m === 'preview' ? colorFade(cue, t) : 1) : 0;
          for (let k = 0; k < tg.length; k++) {
            const ch = tg[k];
            if (active && colorLevel > st.level[ch]) st.level[ch] = colorLevel; // nivel constant (cu fade în preview), HTP
            if (active || m === 'preview') st.colorCue[ch] = c;                      // preview: persistă după end
          }
          break;
        }
        case 'sweep': {
          const v = active ? cue.intensity * envelope(cue, t, m, safe) : 0;
          const w = sweepWeight(cue, t, m);
          for (let k = 0; k < tg.length; k++) {
            const ch = tg[k];
            if (active) {
              if (v > st.level[ch]) st.level[ch] = v;
              st.colorCue[ch] = c;
            }
            if (w > 0) {
              st.pan[ch] += (sweepPan(cue, ch, t, m) - st.pan[ch]) * w; // strat peste repaus / sweep-urile anterioare
              st.owner[ch] = c;
            }
          }
          break;
        }
        case 'strobe': {
          if (t >= cue.end + dt) break;
          const v = strobeValue(cue, t, m, safe, dt);
          for (let k = 0; k < tg.length; k++) {
            const ch = tg[k];
            if (v > st.strobe[ch]) { st.strobe[ch] = v; st.strobeCue[ch] = c; }
          }
          break;
        }
        default:
          break;
      }
    }
    for (let ch = 0; ch < N; ch++) {
      // Culoarea de dedesubt (istoria culorii), apoi flash-ul de strobe doar cât câștigă HTP.
      if (st.colorCue[ch] >= 0) {
        cueColorAt(cues[st.colorCue[ch]], ch, t, m, tmp);
        st.r[ch] = tmp[0]; st.g[ch] = tmp[1]; st.b[ch] = tmp[2];
      } else {
        const bc = channels[ch].baseColor;
        st.r[ch] = bc.r; st.g[ch] = bc.g; st.b[ch] = bc.b;
      }
      if (st.strobe[ch] > st.level[ch]) {
        st.level[ch] = st.strobe[ch];
        const sc = cues[st.strobeCue[ch]];
        st.r[ch] = sc.cr; st.g[ch] = sc.cg; st.b[ch] = sc.cb;
      }
      let L = Math.min(1, Math.max(0, st.level[ch]));
      if (m === 'preview' && channels[ch].caps.screen) L = Math.max(options.screenBaseline, L * options.screenLevel);
      if (st.black[ch]) L = 0; // blackout: absolut (lentilă, fascicul, spot, ecran)
      if (!extraOn && baseSet[ch] === 0) L = 0; // Simplu/Mediu: doar setul de bază de beam-uri
      if (safe && channels[ch].caps.screen) L = Math.min(L, SAFETY.screenMax);
      st.level[ch] = L;
    }
    return st;
  }

  function update(t, { sampleDt } = {}) {
    if (!Number.isFinite(t)) return;
    lastT = t;
    const dt = sampleDt > 0 ? sampleDt : options.sampleDt;
    evaluateInto(out, t, mode, options.safety, dt, effectiveLevel(options.complexity, options.safety));
    for (let ch = 0; ch < N; ch++) {
      const L = out.level[ch];
      const r = out.r[ch]; const g = out.g[ch]; const b = out.b[ch];
      const pan = out.pan[ch]; const tilt = out.tilt[ch];
      if (L === applied.level[ch] && r === applied.r[ch] && g === applied.g[ch] && b === applied.b[ch]
        && pan === applied.pan[ch] && tilt === applied.tilt[ch]) continue;
      applied.level[ch] = L; applied.r[ch] = r; applied.g[ch] = g; applied.b[ch] = b;
      applied.pan[ch] = pan; applied.tilt[ch] = tilt;
      const color = outColors[ch].setRGB(r, g, b); // deja liniar: fără a doua conversie sRGB
      const c = channels[ch];
      if (c.kind === 'screen') {
        screenScratch.brightness = L;
        screenScratch.color = color;
        sceneApi.setScreen?.(c.id, screenScratch);
      } else {
        scratch.intensity = L;
        scratch.color = color;
        scratch.pan = pan;
        scratch.tilt = tilt;
        sceneApi.setFixture(c.id, scratch);
      }
    }
  }

  // Forțează reaplicarea completă (după ce altcineva — pagina de debug — a scris în corpuri).
  function invalidate() {
    applied.level.fill(-1);
    if (Number.isFinite(lastT)) update(lastT);
  }

  function setMode(m) {
    mode = m === 'strict' ? 'strict' : 'preview';
    invalidate();
  }
  function setOptions(patch) {
    Object.assign(options, patch);
    invalidate();
  }

  // Validare: instantaneu al evaluării, fără a atinge scena. Alocă (nu se folosește în frame).
  function evaluate(t, { mode: m = mode, safety = options.safety, sampleDt = options.sampleDt, complexity = options.complexity } = {}) {
    const st = evaluateInto(makeState(), t, m === 'strict' ? 'strict' : 'preview', safety, sampleDt, effectiveLevel(complexity, safety));
    return channels.map((c, ch) => ({
      id: c.id, kind: c.kind, type: c.type, group: c.group,
      intensity: st.level[ch], color: [st.r[ch], st.g[ch], st.b[ch]],
      hex: `#${new THREE.Color(st.r[ch], st.g[ch], st.b[ch]).getHexString()}`,
      pan: st.pan[ch], tilt: st.tilt[ch], blackout: st.black[ch] === 1,
      owner: st.owner[ch] >= 0 ? cues[st.owner[ch]].id : null,
      colorCue: st.colorCue[ch] >= 0 ? cues[st.colorCue[ch]].id : null,
      strobe: st.strobe[ch], strobeCue: st.strobeCue[ch] >= 0 ? cues[st.strobeCue[ch]].id : null,
    }));
  }

  // Pentru HUD (alocă; nu se apelează când HUD-ul e ascuns).
  function debug(t = lastT) {
    const i = lastIndexAtOrBefore(beats, t);
    const last = i >= 0 ? beats[i] : NaN;
    const next = i + 1 < beats.length ? beats[i + 1] : NaN;
    const groups = {};
    channels.forEach((c, k) => { groups[c.group] = Math.max(groups[c.group] ?? 0, applied.level[k]); });
    const isActive = (c) => c.start <= t && t < c.end;
    const describe = (c) => {
      const p = { pulse: `decay ${c.decay}s`, strobe: `${c.rateHz} Hz`, sweep: `±${c.range / 2}° ${c.speed}/bar φ${c.phaseSpread}`, color: `${c.transitionBeats} beats ${c.hex}`, blackout: '' }[c.effect];
      const routed = c.targets[mode].length !== c.targets.strict.length ? ` → ${c.targets[mode].length}/${c.targets.strict.length} canale` : '';
      return `${c.id} ${c.effect}/${c.sync} ${p}${routed}`.trim();
    };
    const strobing = cues.some((c) => c.effect === 'strobe' && isActive(c));
    return {
      t,
      mode,
      complexity: effectiveLevel(options.complexity, options.safety),
      safety: options.safety,
      safetyNote: options.safety
        ? `sigur: ≤${SAFETY.maxFlashHz} declanșări/s (grilă la ${(1 / (beatLen * safeStride)).toFixed(2)} Hz)${strobing ? ', strobe → accent lin' : ''}`
        : 'NESIGUR: flash-uri reale',
      lastBeat: last,
      sinceBeat: t - last,
      beatPhase: Number.isFinite(next) ? (t - last) / (next - last) : NaN,
      beatIndex: i,
      active: cues.filter(isActive).map(describe),
      ignored: [],
      groups,
      intensities: Array.from(applied.level),
      fixtureIds: channels.map((c) => c.id),
    };
  }

  return {
    update,
    invalidate,
    setMode,
    setOptions,
    evaluate,
    get mode() { return mode; },
    options,
    debug,
    beats,
    grids,
    safeBeats,
    beatPos,
    barLen: barLenBpm,
    cues,
    channels,
    orientationOwner,
    show: showCues,
  };
}
