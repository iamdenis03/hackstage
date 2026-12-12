// Straturile show-ului complex: decizii pure (fără three, fără stare), folosite de cuePlayer.
// Show-ul se construiește complet (Intens); nivelurile mai mici doar opresc straturi (subset strict).
// Spec: docs/superpowers/specs/2026-12-12-light-show-complexity-design.md

export const LEVELS = ['simplu', 'mediu', 'intens'];

export function levelRank(level) {
  const i = LEVELS.indexOf(level);
  return i < 0 ? 2 : i;
}

// Modul sigur (anti-flash) forțează Simplu: straturile adaugă declanșări pe multe corpuri.
export function effectiveLevel(level, safety) {
  return safety ? 'simplu' : LEVELS[levelRank(level)];
}

export const LAYER_MIN = { chase: 1, motion2d: 1, subdivision: 2, bursts: 2, colorSplit: 2, screenChase: 2, extraBeams: 2 };

const LOW_ALLOWED = new Set(['motion2d', 'extraBeams']);
const MID_BLOCKED = new Set(['subdivision', 'bursts']);
export const SUBDIVISION_MAX_BPM = 140;

// Nivel × energia secțiunii (energyLevel din analiză; lipsă → ca mid) × BPM.
export function layerEnabled(layer, level, energyLevel, bpm) {
  const min = LAYER_MIN[layer];
  if (min === undefined || levelRank(level) < min) return false;
  if (energyLevel === 'low') { if (!LOW_ALLOWED.has(layer)) return false; }
  else if (energyLevel !== 'high' && MID_BLOCKED.has(layer)) return false;
  if (layer === 'subdivision' && !(bpm <= SUBDIVISION_MAX_BPM)) return false;
  return true;
}

export const CHASE_PATTERNS = ['lr', 'rl', 'out', 'in', 'oddeven'];
export const MOTION_SHAPES = ['ellipse', 'eight', 'fan'];

export function chaseSteps(pattern, n) {
  return pattern === 'lr' || pattern === 'rl' ? Math.min(4, n) : 2;
}

// k = rangul corpului după x (0 = cel mai din stânga), n = câte corpuri are grupul.
export function chaseStep(pattern, k, n) {
  const S = chaseSteps(pattern, n);
  switch (pattern) {
    case 'lr': return Math.floor((k * S) / n);
    case 'rl': return S - 1 - Math.floor((k * S) / n);
    case 'out': return Math.abs(k - (n - 1) / 2) < n / 4 ? 0 : 1;
    case 'in': return Math.abs(k - (n - 1) / 2) < n / 4 ? 1 : 0;
    default: return k % 2; // oddeven
  }
}

const BLOCK_BARS = 4;

// Blocuri de 4 măsuri, ancorate la primul downbeat al secțiunii. `downbeats` = toate downbeat-urile, sortate.
export function blockAt(downbeats, sectionStart, sectionEnd, t) {
  let first = -1;
  for (let i = 0; i < downbeats.length; i++) {
    if (downbeats[i] >= sectionStart - 0.001) { first = i; break; }
  }
  if (first < 0 || downbeats[first] >= sectionEnd || t < downbeats[first]) return { block: 0, start: sectionStart };
  let last = first;
  while (last + 1 < downbeats.length && downbeats[last + 1] <= t && downbeats[last + 1] < sectionEnd) last++;
  const block = Math.floor((last - first) / BLOCK_BARS);
  return { block, start: block === 0 ? sectionStart : downbeats[first + block * BLOCK_BARS] };
}

// Mediu păstrează doar schimbările de la granițele de 8 măsuri.
export function blockForLevel(block, level) {
  return level === 'mediu' ? block - (block % 2) : block;
}

function fnv1a(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
function rawIndex(sectionId, block, count) {
  return fnv1a(`${sectionId}:${block}`) % count;
}

// Index determinist pe (secțiune, bloc). Două blocuri consecutive nu primesc același index.
export function pickIndex(sectionId, block, count) {
  if (count <= 1) return 0;
  // Lanț de la blocul 0: fiecare bloc își compară indexul brut cu indexul final al blocului dinainte.
  let prev = -1;
  for (let b = 0; b <= block; b++) {
    let i = rawIndex(sectionId, b, count);
    if (i === prev) i = (i + 1) % count;
    prev = i;
  }
  return prev;
}

// Setul de bază: ~2/3 din beam-urile fiecărui grup, simetric (aceeași formulă de perechi ca selectBeams din
// buildScene.js). 1 = în set. Orice canal care nu e `beam` (wash, strobe, ecrane) e mereu în set.
export function baseBeamSet(channels) {
  const set = new Uint8Array(channels.length).fill(1);
  const groups = new Map();
  channels.forEach((c, i) => {
    if (c.type !== 'beam') return;
    if (!groups.has(c.group)) groups.set(c.group, []);
    groups.get(c.group).push(i);
  });
  for (const list of groups.values()) {
    list.sort((a, b) => channels[a].position[0] - channels[b].position[0] || a - b);
    const m = list.length;
    const q = m - 2 * Math.floor(m / 6);
    if (q >= m) continue;
    list.forEach((i) => { set[i] = 0; });
    for (let j = 0; j < Math.floor(q / 2); j++) {
      const i = Math.floor(((j + 0.5) * m) / q);
      set[list[i]] = 1;
      set[list[m - 1 - i]] = 1;
    }
    if (q % 2 === 1) set[list[(m - 1) >> 1]] = 1;
  }
  return set;
}

function luminance(hex) {
  const v = [1, 3, 5].map((o) => parseInt(hex.slice(o, o + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
}

// Paleta unei secțiuni, reconstituită din culorile cue-urilor ei (ShowCues nu are paleta), după frecvență.
export function sectionPalette(cues, sectionId) {
  const freq = new Map();
  for (const c of cues) {
    if (c.sectionId !== sectionId || typeof c.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(c.color)) continue;
    const hex = c.color.toLowerCase();
    if (luminance(hex) < 0.05) continue;
    freq.set(hex, (freq.get(hex) ?? 0) + 1);
  }
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([hex]) => hex);
}
