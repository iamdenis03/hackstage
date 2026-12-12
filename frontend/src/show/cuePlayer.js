import * as THREE from 'three';
import {
  effectiveLevel, layerEnabled, baseBeamSet, chaseSteps, chaseStep, blockForLevel, pickIndex,
  CHASE_PATTERNS, MOTION_SHAPES, sectionPalette,
} from './layers.js';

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
const MOTION_TILT = 12;       // grade: tilt-ul adăugat de stratul de mișcare 2D (elipsă / opt)
const FAN_TILT = 8;           // grade: „respirația” pe tilt a evantaiului
const LOW_MAX_SPEED = 0.5;    // cicluri/măsură: mișcarea în secțiunile `low`
const mod = (a, n) => ((a % n) + n) % n;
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
  // Pe fiecare secțiune: primul downbeat, numărul de măsuri, blocurile de 4 măsuri și pattern-urile lor (precalculate:
  // în frame nu se alocă nimic). Mediu folosește pattern-ul blocului par (ține 8 măsuri) = subset al lui Intens.
  const downbeatsArr = grids.downbeat;
  const sectionById = new Map();
  for (const s of Array.isArray(showCues?.sections) ? showCues.sections : []) {
    if (!(s && typeof s.id === 'string' && Number.isFinite(s.start) && Number.isFinite(s.end))) continue;
    let first = -1;
    for (let i = 0; i < downbeatsArr.length; i++) if (downbeatsArr[i] >= s.start - 0.001) { first = i; break; }
    if (first >= 0 && downbeatsArr[first] >= s.end) first = -1;
    let nBars = 0;
    if (first >= 0) while (first + nBars < downbeatsArr.length && downbeatsArr[first + nBars] < s.end) nBars++;
    const nBlocks = Math.max(1, Math.ceil(nBars / 4));
    const pat = (salt, count) => ({
      mediu: Int8Array.from({ length: nBlocks }, (_, b) => pickIndex(s.id + salt, blockForLevel(b, 'mediu'), count)),
      intens: Int8Array.from({ length: nBlocks }, (_, b) => pickIndex(s.id + salt, b, count)),
    });
    sectionById.set(s.id, {
      id: s.id, type: s.type, start: s.start, end: s.end, energyLevel: s.energyLevel, first, nBars, nBlocks,
      blockBp: Float64Array.from({ length: nBlocks }, (_, b) => beatPos(b === 0 || first < 0 ? s.start : downbeatsArr[first + 4 * b])),
      chase: pat('', CHASE_PATTERNS.length), shape: pat(':m', MOTION_SHAPES.length),
    });
  }
  // Măsura curentă în secțiune (0 = prima), -1 înainte de primul downbeat sau fără downbeat-uri.
  function sectionBar(info, t) {
    if (!info || info.first < 0) return -1;
    const i = lastIndexAtOrBefore(downbeatsArr, t);
    return i < info.first ? -1 : Math.min(i - info.first, info.nBars - 1);
  }
  const blockOf = (info, bar) => (bar < 0 ? 0 : Math.min(Math.floor(bar / 4), info.nBlocks - 1));
  const levelKey = (level) => (level === 'mediu' ? 'mediu' : 'intens');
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
      startColor: { strict: null, preview: null, intens: null }, // preview = Simplu/Mediu; intens = cu split de culoare
      prio: 0,
      cut: isDropStart(raw.start), // fără crossfade / fade la intrare (N5)
      fadeOut: true,               // color: fade de 1 beat la ieșire, dacă nu continuă alt cue de culoare (vezi mai jos)
      section: sectionById.get(raw.sectionId) ?? null,
    };
    // Indexul i al corpului în grup (sweep): ordinea de patch, doar corpurile care se mișcă. Stabil la seek/show nou.
    for (const m of ['strict', 'preview']) cue.targets[m].forEach((ch, k) => { cue.order[m][ch] = k; });
    // Rangul după x (chase, split de culoare): separat pentru corpuri și pentru ecrane.
    const byX = (kind) => Array.from(cue.targets.preview).filter((i) => channels[i].kind === kind)
      .sort((a, b) => channels[a].position[0] - channels[b].position[0] || a - b);
    cue.fxRank = new Int32Array(N).fill(-1);
    cue.scrRank = new Int32Array(N).fill(-1);
    const fx = byX('fixture'); fx.forEach((ch, k) => { cue.fxRank[ch] = k; }); cue.fxN = fx.length;
    const sc = byX('screen'); sc.forEach((ch, k) => { cue.scrRank[ch] = k; }); cue.scrN = sc.length;
    const firstAt = (g) => (g ? Math.max(0, lastIndexAtOrBefore(g, raw.start - GRID_EPS - 1e-9) + 1) : 0);
    cue.gridStart = firstAt(cue.grid);
    cue.halfStart = firstAt(grids['half-beat']);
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

  // Split de culoare: partenerul culorii unui cue = următoarea culoare din paleta secțiunii (reconstituită din cue-uri).
  const rawCues = Array.isArray(showCues?.cues) ? showCues.cues : [];
  for (const cue of cues) {
    cue.hasPartner = false;
    if (!cue.section || (cue.effect !== 'pulse' && cue.effect !== 'color')) continue;
    const pal = sectionPalette(rawCues, cue.section.id);
    if (pal.length < 2) continue;
    const i = pal.indexOf(cue.hex);
    const partner = new THREE.Color(pal[i < 0 ? 0 : (i + 1) % pal.length]);
    if (partner.getHexString() === cue.hex.slice(1)) continue;
    cue.hasPartner = true;
    cue.pr = partner.r; cue.pg = partner.g; cue.pb = partner.b;
  }
  const beamChannels = Int32Array.from(fixtureChannels.filter((i) => channels[i].type === 'beam'));
  // Pulse/sweep sortate după end, apoi prioritate (pentru endBlend: la end-uri egale, cel afișat e ultimul). Un cue care se termină pe startul unui drop nu se estompează.
  const endCues = cues.filter((c) => c.effect === 'pulse' || c.effect === 'sweep').sort((a, b) => a.end - b.end || a.prio - b.prio);
  for (const c of endCues) c.endCut = isDropStart(c.end);
  const endTimes = Float64Array.from(endCues, (c) => c.end);
  const tmp2 = new Float32Array(3);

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
  const startKey = (m, level) => (m === 'strict' ? 'strict' : level === 'intens' ? 'intens' : 'preview');
  function cueColorAt(cue, ch, t, m, out, level = 'simplu') {
    const sc = cue.startColor[startKey(m, level)];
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
  // N2: nivelul constant (color și sweep free) intră și iese în 1 beat, cu excepția continuărilor: un cue de același
  // fel lipit pe aceleași corpuri nu face „gaură” nici la ieșire, nici la intrare. Pe startul unui drop: tăietură.
  const constLevel = (c) => c.effect === 'color' || (c.effect === 'sweep' && c.sync === 'free');
  const touches = (a, b) => Array.from(a.targets.preview).some((ch) => targetsHas(b, 'preview', ch));
  for (const cue of cues) {
    if (!constLevel(cue)) continue;
    const same = (o) => o !== cue && o.effect === cue.effect && constLevel(o) && touches(cue, o);
    cue.fadeOut = !isDropStart(cue.end) && !cues.some((o) => same(o) && Math.abs(o.start - cue.end) <= CUT_EPS);
    cue.fadeIn = !cue.cut && !cues.some((o) => same(o) && Math.abs(o.end - cue.start) <= CUT_EPS);
  }
  // Culoarea de start a fiecărei tranziții = culoarea AFIȘATĂ chiar înainte de start, pe fiecare variantă:
  // strict (literal), preview (Simplu/Mediu: + estomparea la ieșire), intens (+ split de culoare).
  // Se calculează după endCues/partenerii de culoare (mai jos), în ordinea startului.
  function precomputeStartColors() {
    for (const cue of cues) {
      if (cue.effect !== 'color' && cue.effect !== 'pulse' && cue.effect !== 'sweep') continue;
      for (const key of ['strict', 'preview', 'intens']) {
        const m = key === 'strict' ? 'strict' : 'preview';
        const sc = new Float32Array(3 * N);
        for (const ch of cue.targets[m]) {
          if (key === 'strict') resolveColorStatic(ch, cue.start - 1e-6, m, tmp);
          else resolveColorFull(ch, cue.start - 1e-6, key === 'intens' ? 'intens' : 'simplu', tmp);
          sc[3 * ch] = tmp[0]; sc[3 * ch + 1] = tmp[1]; sc[3 * ch + 2] = tmp[2];
        }
        cue.startColor[key] = sc;
      }
    }
  }
  function resolveColorFull(ch, t, level, out) {
    let win = null;
    for (const cue of cues) {
      if (cue.start > t) break;
      if (colorCandidate(cue, t, 'preview') && targetsHas(cue, 'preview', ch)) win = cue;
    }
    if (win) {
      cueColorAt(win, ch, t, 'preview', out, level);
      splitColor(win, ch, t, level, false, out);
    } else { const b = channels[ch].baseColor; out[0] = b.r; out[1] = b.g; out[2] = b.b; }
    endBlend(win ? win.prio : -1, ch, t, level, out);
  }
  precomputeStartColors(); // aici: după măști, endCues și partenerii de culoare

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

  function envelope(cue, t, m, safe, gridOverride = null) {
    if (cue.sync === 'free') return 1; // fără grilă = nivel constant
    const grid = gridOverride ?? (safe ? cue.gridSafe : cue.grid);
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

  // Faza sweep-ului pentru corpul ch, în cicluri (formula din card: speed·(t − start)/barLen + i·phaseSpread).
  function sweepPhase(cue, ch, t, m, speed = cue.speed) {
    const phase = options.sweepClock === 'grid'
      ? speed * (beatPos(t) - cue.bpStart) / 4
      : speed * (t - cue.start) / barLenBpm;
    return phase + cue.order[m][ch] * cue.phaseSpread;
  }
  function sweepPan(cue, ch, t, m, speed = cue.speed, ampMul = 1) {
    const amp = (cue.range / 2) * ampMul * (m === 'preview' && options.reducedMotion ? 0.5 : 1);
    return channels[ch].basePan + amp * Math.sin(2 * Math.PI * sweepPhase(cue, ch, t, m, speed));
  }

  // Mișcare 2D (Mediu+): forma de pe blocul curent (elipsă / opt / evantai), amestecată 2 beat-uri cu cea de pe
  // blocul anterior. Scrie în motion.tilt (grade adăugate) și motion.amp (multiplicatorul amplitudinii de pan).
  const motion = { tilt: 0, amp: 1 };
  function shapeAt(shape, phase, barPhase, out, w) {
    const name = MOTION_SHAPES[shape];
    if (name === 'ellipse') { out.tilt += w * MOTION_TILT * Math.cos(2 * Math.PI * phase); out.amp += w; }
    else if (name === 'eight') { out.tilt += w * MOTION_TILT * Math.sin(4 * Math.PI * phase); out.amp += w; }
    else { out.tilt += w * FAN_TILT * Math.sin(2 * Math.PI * barPhase); out.amp += w * (0.6 + 0.4 * Math.sin(2 * Math.PI * barPhase)); }
  }
  function motionAt(cue, ch, t, m, level, speed) {
    const info = cue.section;
    const phase = sweepPhase(cue, ch, t, m, speed);
    const bp = beatPos(t);
    const barPhase = (bp - cue.bpStart) / 4;
    motion.tilt = 0; motion.amp = 0;
    if (!info) { shapeAt(0, phase, barPhase, motion, 1); return motion; }
    const block = blockOf(info, sectionBar(info, t));
    const shapes = info.shape[levelKey(level)];
    const x = block > 0 ? smooth01((bp - info.blockBp[block]) / 2) : 1;
    shapeAt(shapes[block], phase, barPhase, motion, x);
    if (x < 1) shapeAt(shapes[block - 1], phase, barPhase, motion, 1 - x);
    return motion;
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
  function levelFade(cue, t) {
    const bp = beatPos(t);
    return (cue.fadeIn ? smooth01(bp - cue.bpStart) : 1) * (cue.fadeOut ? smooth01(cue.bpEnd - bp) : 1);
  }

  // Split de culoare (Intens): corpurile cu rangul de aceeași paritate ca blocul iau culoarea parteneră; la schimbarea
  // blocului (paritățile se inversează) și la intrarea cue-ului, crossfade de 1 beat (N1).
  function splitColor(cue, ch, t, level, safe, out) {
    if (!cue.hasPartner || safe || cue.fxRank[ch] < 0 || cue.fxN < 2) return;
    const info = cue.section;
    if (!layerEnabled('colorSplit', level, info.energyLevel, bpm)) return;
    const bp = beatPos(t);
    const block = blockOf(info, sectionBar(info, t));
    const parity = cue.fxRank[ch] % 2;
    let f = parity === block % 2 ? 1 : 0; // fără closure: în frame nu se alocă nimic
    if (block > 0) { const prev = 1 - f; f = prev + (f - prev) * smooth01(bp - info.blockBp[block]); }
    if (!cue.cut) f *= smooth01(bp - cue.bpStart);
    if (f <= 0) return;
    out[0] += (cue.pr - out[0]) * f; out[1] += (cue.pg - out[1]) * f; out[2] += (cue.pb - out[2]) * f;
  }

  // N1 la ieșire: un pulse/sweep care tocmai s-a terminat peste un cue mai vechi sau peste nimic (culoarea de bază)
  // se stinge pe 1 beat din culoarea pe care o afișa (inclusiv split-ul), în loc să sară. Pe startul unui drop: tăietură.
  function endBlend(winnerPrio, ch, t, level, out) {
    const bp = beatPos(t);
    let j = lastIndexAtOrBefore(endTimes, t);
    for (; j >= 0; j--) {
      const e = endCues[j];
      if (bp - e.bpEnd >= 1) break;
      if (e.prio <= winnerPrio || !targetsHas(e, 'preview', ch) || e.endCut) continue;
      const te = e.end - 1e-6;
      cueColorAt(e, ch, te, 'preview', tmp2, level);
      splitColor(e, ch, te, level, false, tmp2);
      const x = smooth01(bp - e.bpEnd);
      out[0] = tmp2[0] + (out[0] - tmp2[0]) * x; out[1] = tmp2[1] + (out[1] - tmp2[1]) * x; out[2] = tmp2[2] + (out[2] - tmp2[2]) * x;
      return;
    }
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
            // Chase (Mediu+): corpurile lovesc pe rând, pe grila cue-ului (Subdiviziune: half-beat pentru cue-urile pe
            // beat). Chase-ul pe ecrane (Intens): stânga → dreapta. Altfel pulsul rămâne la unison.
            const info = cue.section;
            const energy = info?.energyLevel;
            const chaseOn = layered && !safe && cue.grid !== null && cue.fxN >= 3 && layerEnabled('chase', level, energy, bpm);
            const scrOn = layered && !safe && cue.grid !== null && cue.scrN >= 3 && layerEnabled('screenChase', level, energy, bpm);
            const sub = chaseOn && cue.sync === 'beat' && layerEnabled('subdivision', level, energy, bpm);
            const v = cue.intensity * envelope(cue, t, m, safe);
            const vFx = sub ? cue.intensity * envelope(cue, t, m, safe, grids['half-beat']) : v;
            let pat = '';
            let relFx = 0;
            let relScr = 0;
            if (chaseOn) {
              pat = CHASE_PATTERNS[info ? info.chase[levelKey(level)][blockOf(info, sectionBar(info, t))] : 0];
              relFx = sub ? lastIndexAtOrBefore(grids['half-beat'], t) - cue.halfStart : lastIndexAtOrBefore(cue.grid, t) - cue.gridStart;
            }
            if (scrOn) relScr = lastIndexAtOrBefore(cue.grid, t) - cue.gridStart;
            for (let k = 0; k < tg.length; k++) {
              const ch = tg[k];
              let val = v;
              if (chaseOn && cue.fxRank[ch] >= 0) {
                val = chaseStep(pat, cue.fxRank[ch], cue.fxN) === mod(relFx, chaseSteps(pat, cue.fxN)) ? vFx : 0;
              } else if (scrOn && cue.scrRank[ch] >= 0) {
                val = chaseStep('lr', cue.scrRank[ch], cue.scrN) === mod(relScr, chaseSteps('lr', cue.scrN)) ? v : 0;
              }
              if (val > st.level[ch]) st.level[ch] = val; // HTP
              st.colorCue[ch] = c;                        // start mai recent (sau egalitate rezolvată în sortare) câștigă
            }
          }
          break;
        case 'color': {
          const colorLevel = active ? cue.intensity * (m === 'preview' ? levelFade(cue, t) : 1) : 0;
          for (let k = 0; k < tg.length; k++) {
            const ch = tg[k];
            if (active && colorLevel > st.level[ch]) st.level[ch] = colorLevel; // nivel constant (cu fade în preview), HTP
            if (active || m === 'preview') st.colorCue[ch] = c;                      // preview: persistă după end
          }
          break;
        }
        case 'sweep': {
          const v = active ? cue.intensity * envelope(cue, t, m, safe)
            * (m === 'preview' && cue.sync === 'free' ? levelFade(cue, t) : 1) : 0;
          const w = sweepWeight(cue, t, m);
          const energy = cue.section?.energyLevel;
          const motionOn = layered && layerEnabled('motion2d', level, energy, bpm);
          const speed = motionOn && energy === 'low' ? Math.min(cue.speed, LOW_MAX_SPEED) : cue.speed;
          for (let k = 0; k < tg.length; k++) {
            const ch = tg[k];
            if (active) {
              if (v > st.level[ch]) st.level[ch] = v;
              st.colorCue[ch] = c;
            }
            if (w > 0) {
              if (motionOn) {
                const mo = motionAt(cue, ch, t, m, level, speed);
                st.pan[ch] += (sweepPan(cue, ch, t, m, speed, mo.amp) - st.pan[ch]) * w;
                st.tilt[ch] += (channels[ch].baseTilt + mo.tilt - st.tilt[ch]) * w;
              } else {
                st.pan[ch] += (sweepPan(cue, ch, t, m) - st.pan[ch]) * w; // strat peste repaus / sweep-urile anterioare
              }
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
          // Rafale (Intens, energie high): în ultima măsură a fiecărui bloc de 4, strobe-ul cue-ului și pe beam-uri.
          if (v > 0 && layered && !safe && layerEnabled('bursts', level, cue.section?.energyLevel, bpm)) {
            const bar = sectionBar(cue.section, t);
            if (bar >= 0 && bar % 4 === 3) {
              for (let k = 0; k < beamChannels.length; k++) {
                const ch = beamChannels[k];
                if (v > st.strobe[ch]) { st.strobe[ch] = v; st.strobeCue[ch] = c; }
              }
            }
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
        const cc = cues[st.colorCue[ch]];
        cueColorAt(cc, ch, t, m, tmp, level);
        if (layered) {
          splitColor(cc, ch, t, level, safe, tmp);
          endBlend(cc.prio, ch, t, level, tmp);
        }
      } else {
        const bc = channels[ch].baseColor;
        tmp[0] = bc.r; tmp[1] = bc.g; tmp[2] = bc.b;
        if (layered) endBlend(-1, ch, t, level, tmp);
      }
      st.r[ch] = tmp[0]; st.g[ch] = tmp[1]; st.b[ch] = tmp[2];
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
