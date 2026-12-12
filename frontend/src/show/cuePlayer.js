import * as THREE from 'three';

// Cue player: starea luminilor = f(songTime, show, mod). Nicio stare temporală între frame-uri
// (fără delta time, timere sau numărare de frame-uri) → seek, pauză, frame-uri pierdute și
// înlocuirea show-ului sunt corecte prin construcție; același timp dă mereu aceeași stare.
//
// Prioritate pe intensitate, la nivel de corp:
//   1. blackout activ pe corp  → 0 (absolut: și baseline-ul, și lentila)
//   2. pulse-uri active        → HTP (cea mai mare valoare câștigă, nu se adună)
//   3. baseline                → doar în modul preview, doar beam/wash/spot (nu strobe)
// Culoarea: a cue-ului activ dominant (intensitate, apoi start mai târziu, apoi id) — stabilă
// între beat-uri, independentă de ordinea din array. Fără cue → culoarea de bază a corpului.
//
// Moduri:
//   strict  = cardul T3: baseline 0, pulse liniar max(0, 1 − faza/decay), fără mișcare
//   preview = baseline configurabil, anvelopă exponențială normalizată la 0 în `decay` secunde,
//             atac opțional care se TERMINĂ pe beat (vârful = beat-ul), mișcare subtilă pe songTime

export const DEFAULT_OPTIONS = {
  mode: 'preview',
  baseline: 0.13,   // nivel între beat-uri (preview)
  attack: 0,        // s; 0 = imediat. Dacă > 0, urcarea începe înainte de beat, vârful cade pe beat.
  decayCurve: 4,    // k al exponențialei; mare = stingere rapidă la început
  idle: { panDeg: 5, tiltDeg: 2, bars: 8 }, // amplitudini și perioada (în bare) a mișcării subtile
};

const SUPPORTED = new Set(['pulse', 'blackout']);   // T3
const LATER = new Set(['strobe', 'sweep', 'color']); // T4: ignorate, nu ating corpurile
const BASELINE_TYPES = new Set(['beam', 'wash', 'spot']);
const GRID_EPS = 0.001; // beat-urile sunt rotunjite la ms în JSON
const GROUP_PHASE = { front: 0, back: Math.PI / 2, sides: Math.PI, floor: 0 };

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

export function createCuePlayer(showCues, sceneApi, userOptions = {}) {
  const options = { ...DEFAULT_OPTIONS, ...userOptions, idle: { ...DEFAULT_OPTIONS.idle, ...userOptions.idle } };
  let mode = options.mode === 'strict' ? 'strict' : 'preview';

  // ---- corpuri (cache) ----
  const fixtures = [...sceneApi.fixtures.values()];
  const n = fixtures.length;
  const indexById = new Map(fixtures.map((f, i) => [f.id, i]));
  const baselineEligible = Uint8Array.from(fixtures, (f) => (BASELINE_TYPES.has(f.type) ? 1 : 0));
  const baseColors = fixtures.map((f) => (f.baseColor ? f.baseColor.clone() : f.state.color.clone()));
  const halfWidth = Math.max(1, ...fixtures.map((f) => Math.abs(f.position[0])));
  const side = Float32Array.from(fixtures, (f) => (Math.abs(f.position[0]) < 0.5 ? 0 : Math.sign(f.position[0])));
  const spread = Float32Array.from(fixtures, (f) => Math.abs(f.position[0]) / halfWidth);

  // ---- grila muzicală ----
  const beats = cleanTimes(showCues?.beats);
  const grids = {
    beat: beats,
    'half-beat': withMidpoints(beats),
    downbeat: cleanTimes(showCues?.downbeats), // din date; NU presupunem „fiecare al 4-lea”
  };
  const intervals = [];
  for (let i = 1; i < beats.length; i++) intervals.push(beats[i] - beats[i - 1]);
  const beatLen = median(intervals) || (showCues?.bpm > 0 ? 60 / showCues.bpm : 0.5);
  const barLen = 4 * beatLen;
  if (beats.length === 0) console.warn('cuePlayer: show fără beat-uri valide; pulse-urile pe beat nu vor porni');

  // ---- cue-uri (preprocesate o dată) ----
  const cues = [];
  const unsupported = [];
  const warnings = [];
  for (const raw of Array.isArray(showCues?.cues) ? showCues.cues : []) {
    if (!raw || !(Number.isFinite(raw.start) && Number.isFinite(raw.end) && raw.start < raw.end)) {
      warnings.push(`${raw?.id ?? '?'}: interval invalid`);
      continue;
    }
    const groupMatch = raw.group === 'all'
      ? () => true
      : (f) => f.group === raw.group; // 'screens' nu are corpuri de lumină → nicio țintă
    let targets = fixtures.map((f, i) => (groupMatch(f) ? i : -1)).filter((i) => i >= 0);
    if (Array.isArray(raw.fixtureIds)) {
      const allowed = new Set(raw.fixtureIds.map((id) => indexById.get(id)).filter((i) => i !== undefined));
      targets = targets.filter((i) => allowed.has(i));
    }
    const cue = {
      id: String(raw.id),
      effect: raw.effect,
      start: raw.start,
      end: raw.end,
      sync: raw.sync,
      intensity: Math.min(1, Math.max(0, Number(raw.intensity) || 0)),
      color: new THREE.Color(typeof raw.color === 'string' ? raw.color : '#ffffff'),
      targets: Int32Array.from(targets),
      grid: grids[raw.sync] ?? null,
      decay: 0,
      prio: 0,
    };
    if (SUPPORTED.has(raw.effect)) {
      if (raw.effect === 'pulse') {
        const d = Number(raw.params?.decay);
        cue.decay = Number.isFinite(d) && d > 0 ? d : 0.3;
        if (!(Number.isFinite(d) && d > 0)) warnings.push(`${cue.id}: decay invalid, folosesc 0.3 s`);
      }
      cues.push(cue);
    } else if (LATER.has(raw.effect)) {
      unsupported.push(cue); // doar pentru HUD; nu modifică nimic
    } else {
      warnings.push(`${cue.id}: efect necunoscut „${raw.effect}”`);
    }
  }
  if (warnings.length) console.warn('cuePlayer:', warnings.join('; '));

  // Ordine de dominanță pentru culoare, independentă de ordinea din array.
  [...cues]
    .sort((a, b) => a.intensity - b.intensity || a.start - b.start || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
    .forEach((c, i) => { c.prio = i; });
  const pulses = cues.filter((c) => c.effect === 'pulse');
  const blackouts = cues.filter((c) => c.effect === 'blackout');

  // ---- buffere reutilizate (fără alocări în frame) ----
  const level = new Float32Array(n);
  const prio = new Int32Array(n);
  const colorCue = new Array(n).fill(null);
  const black = new Uint8Array(n);
  const pan = new Float32Array(n);
  const tilt = new Float32Array(n);
  // Cine controlează orientarea: -1 = mișcarea subtilă/repaus. T4 (sweep) va pune aici indexul cue-ului.
  const orientationOwner = new Int32Array(n).fill(-1);
  const applied = { intensity: new Float32Array(n).fill(-1), pan: new Float32Array(n).fill(NaN), tilt: new Float32Array(n).fill(NaN), color: new Array(n).fill(null) };
  const scratch = { intensity: 0, color: null, pan: 0, tilt: 0 };
  let lastT = NaN;
  const expK = () => Math.exp(-options.decayCurve);

  function envelope(cue, t) {
    if (cue.sync === 'free') return 1; // pulse fără grilă = nivel constant
    const grid = cue.grid;
    if (!grid || grid.length === 0) return 0;
    const i = lastIndexAtOrBefore(grid, t);
    let env = 0;
    // Doar beat-urile din interiorul cue-ului declanșează (un cue pornit între beat-uri așteaptă următorul).
    if (i >= 0 && grid[i] >= cue.start - GRID_EPS) {
      const x = (t - grid[i]) / cue.decay;
      if (x < 1) {
        if (mode === 'strict') env = 1 - x;
        else {
          const e = expK();
          env = (Math.exp(-options.decayCurve * x) - e) / (1 - e); // 1 la beat, exact 0 la `decay`
        }
      }
    }
    if (mode !== 'strict' && options.attack > 0) {
      const next = grid[i + 1];
      if (next !== undefined && next >= cue.start - GRID_EPS && next < cue.end) {
        const d = next - t;
        if (d < options.attack) {
          const r = 1 - d / options.attack;
          env = Math.max(env, r * r * (3 - 2 * r)); // vârful exact pe beat
        }
      }
    }
    return env;
  }

  function idleOrientation(i, t) {
    const f = fixtures[i];
    if (mode === 'strict' || f.type === 'strobe' || orientationOwner[i] >= 0) {
      pan[i] = f.basePan;
      tilt[i] = f.baseTilt;
      return;
    }
    // Simetric față de centru: stânga/dreapta se deschid și se închid în oglindă, pe o perioadă de N bare.
    const w = (2 * Math.PI) / (options.idle.bars * barLen);
    const ph = (GROUP_PHASE[f.group] ?? 0) + spread[i] * 0.9;
    pan[i] = f.basePan + side[i] * options.idle.panDeg * Math.sin(w * t + ph);
    tilt[i] = f.baseTilt + options.idle.tiltDeg * Math.sin(2 * w * t + ph);
  }

  function update(t) {
    if (!Number.isFinite(t)) return;
    lastT = t;
    const base = mode === 'strict' ? 0 : options.baseline;
    for (let i = 0; i < n; i++) {
      level[i] = baselineEligible[i] ? base : 0;
      prio[i] = -1;
      colorCue[i] = null;
      black[i] = 0;
    }
    for (let c = 0; c < blackouts.length; c++) {
      const cue = blackouts[c];
      if (cue.start <= t && t < cue.end) for (let k = 0; k < cue.targets.length; k++) black[cue.targets[k]] = 1;
    }
    for (let c = 0; c < pulses.length; c++) {
      const cue = pulses[c];
      if (!(cue.start <= t && t < cue.end)) continue;
      const v = cue.intensity * envelope(cue, t);
      for (let k = 0; k < cue.targets.length; k++) {
        const i = cue.targets[k];
        if (v > level[i]) level[i] = v;               // HTP
        if (cue.prio > prio[i]) { prio[i] = cue.prio; colorCue[i] = cue; }
      }
    }
    for (let i = 0; i < n; i++) {
      idleOrientation(i, t);
      const L = black[i] ? 0 : Math.min(1, Math.max(0, level[i]));
      const color = colorCue[i] ? colorCue[i].color : baseColors[i];
      if (L === applied.intensity[i] && color === applied.color[i] && pan[i] === applied.pan[i] && tilt[i] === applied.tilt[i]) continue;
      applied.intensity[i] = L;
      applied.color[i] = color;
      applied.pan[i] = pan[i];
      applied.tilt[i] = tilt[i];
      scratch.intensity = L;
      scratch.color = color;
      scratch.pan = pan[i];
      scratch.tilt = tilt[i];
      sceneApi.setFixture(fixtures[i].id, scratch);
    }
  }

  function setMode(m) {
    mode = m === 'strict' ? 'strict' : 'preview';
    applied.intensity.fill(-1); // forțează reaplicarea
    if (Number.isFinite(lastT)) update(lastT);
  }

  // Doar pentru HUD (alocă; nu se apelează când HUD-ul e ascuns).
  function debug(t = lastT) {
    const i = lastIndexAtOrBefore(beats, t);
    const last = i >= 0 ? beats[i] : NaN;
    const next = i + 1 < beats.length ? beats[i + 1] : NaN;
    const groups = {};
    fixtures.forEach((f, k) => { groups[f.group] = Math.max(groups[f.group] ?? 0, applied.intensity[k]); });
    const isActive = (c) => c.start <= t && t < c.end;
    return {
      t,
      mode,
      lastBeat: last,
      sinceBeat: t - last,
      beatPhase: Number.isFinite(next) ? (t - last) / (next - last) : NaN,
      beatIndex: i,
      active: cues.filter(isActive).map((c) => `${c.id} ${c.effect}/${c.sync} ${c.effect === 'pulse' ? `decay ${c.decay}s` : ''}`.trim()),
      ignored: unsupported.filter(isActive).map((c) => `${c.id} ${c.effect} (T4)`),
      groups,
      intensities: Array.from(applied.intensity),
      fixtureIds: fixtures.map((f) => f.id),
    };
  }

  return {
    update,
    setMode,
    get mode() { return mode; },
    options,
    debug,
    beats,
    grids,
    cues,
    orientationOwner,
    show: showCues,
  };
}
