// Preloader Next Stage: 1 800 de puncte (ca în ghid) cad de sus, se adună în silueta scenei Portal (inelul =
// ținta din logo, centrul verde), se unesc cu linii, apoi „bubuie” (undă + scântei verzi) și se vede scena 3D.
// Durată totală ≤ 2,8 s. Se sare cu click, orice tastă sau „Sari”. Nu rulează cu ?intro=0, ?bench, ?beamtest,
// ?debug și nici în modul export. prefers-reduced-motion: doar silueta, fără mișcare, 0,6 s.
// Ceasul de aici e doar pentru animația de interfață (rAF), nu atinge timpul show-ului.
import { el as h } from './dom.js';
import { isExportMode } from '../engine/exportInterface.js';

const WH = '#F7F7F5';
const LI = '#D1FE17';
const BK = '#050506';
const N = 1800;
const T_GATHER = 1.45;  // s: până se adună punctele
const T_LINK = 1.25;    // s: încep liniile
const T_BOOM = 1.9;     // s: bubuie
const T_END = 2.8;      // s: overlay-ul a dispărut

const R = (a, b) => a + Math.random() * (b - a);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t) => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Silueta scenei, în coordonate normalizate (x ∈ [-1, 1], y în jos), [x, y, lime(0|1)]. */
function stageShape(n) {
  const pts = [];
  const seg = (x0, y0, x1, y1, k, lime = 0) => {
    for (let i = 0; i < k; i++) { const t = Math.random(); pts.push([x0 + (x1 - x0) * t + R(-0.004, 0.004), y0 + (y1 - y0) * t + R(-0.004, 0.004), lime]); }
  };
  const ring = (cx, cy, r, k, w = 0.006) => {
    for (let i = 0; i < k; i++) { const a = R(0, Math.PI * 2), rr = r + R(-w, w); pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, 0]); }
  };
  const box = (xa, y0, xb, y1, k) => { // contur
    const x0 = Math.min(xa, xb), x1 = Math.max(xa, xb);
    const per = 2 * ((x1 - x0) + (y1 - y0));
    seg(x0, y0, x1, y0, Math.round(k * (x1 - x0) / per)); seg(x0, y1, x1, y1, Math.round(k * (x1 - x0) / per));
    seg(x0, y0, x0, y1, Math.round(k * (y1 - y0) / per)); seg(x1, y0, x1, y1, Math.round(k * (y1 - y0) / per));
  };
  const cy = -0.02;
  // inelul portalului (ținta): două inele + fixturile de pe inel
  ring(0, cy, 0.34, 330, 0.008);
  ring(0, cy, 0.29, 240, 0.006);
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; for (let j = 0; j < 3; j++) pts.push([Math.cos(a) * 0.315 + R(-0.004, 0.004), cy + Math.sin(a) * 0.315 + R(-0.004, 0.004), 0]); }
  // centrul verde (bullseye)
  for (let i = 0; i < 70; i++) { const a = R(0, Math.PI * 2), r = Math.sqrt(Math.random()) * 0.045; pts.push([Math.cos(a) * r, cy + Math.sin(a) * r, 1]); }
  // deck + trepte
  box(-0.78, 0.31, 0.78, 0.37, 170);
  seg(-0.1, 0.4, 0.1, 0.4, 20); seg(-0.1, 0.43, 0.1, 0.43, 20);
  // aripile LED, în trepte
  for (const s of [-1, 1]) {
    box(s * 0.37, 0.02, s * 0.6, 0.31, 70);
    box(s * 0.39, -0.12, s * 0.56, 0.02, 50);
    box(s * 0.41, -0.24, s * 0.52, -0.12, 36);
    // turnurile de truss: două corzi + zăbrele în zig-zag
    seg(s * 0.63, -0.42, s * 0.63, 0.31, 60); seg(s * 0.67, -0.42, s * 0.67, 0.31, 60);
    for (let k = 0; k < 9; k++) { const y0 = -0.42 + k * 0.081; seg(s * 0.63, y0, s * 0.67, y0 + 0.081, 6); }
    seg(s * 0.6, -0.42, s * 0.72, -0.42, 14); // brațul de sus
  }
  // fasciculele: din spatele inelului spre cer, în evantai
  for (let i = 0; i < 6; i++) {
    const x0 = -0.25 + i * 0.1, a = -Math.PI / 2 + (i - 2.5) * 0.18;
    seg(x0, cy - 0.3, x0 + Math.cos(a) * 0.5, cy - 0.3 + Math.sin(a) * 0.5, 22);
  }
  while (pts.length < n) pts.push(pts[(Math.random() * pts.length) | 0].slice());
  return pts.slice(0, n);
}

/** Perechi de puncte apropiate (pentru „se unesc”), calculate o dată pe grilă. */
function links(pts, maxD = 0.028, cap = 2400) {
  const cell = maxD, grid = new Map(), out = [];
  pts.forEach((p, i) => { const k = `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`; (grid.get(k) ?? grid.set(k, []).get(k)).push(i); });
  for (let i = 0; i < pts.length && out.length < cap; i += 2) {
    const p = pts[i], gx = Math.floor(p[0] / cell), gy = Math.floor(p[1] / cell);
    let best = -1, bd = maxD;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(`${gx + dx},${gy + dy}`) ?? []) {
        if (j <= i) continue;
        const d = Math.hypot(pts[j][0] - p[0], pts[j][1] - p[1]);
        if (d > 0.006 && d < bd) { bd = d; best = j; }
      }
    }
    if (best >= 0) out.push(i, best);
  }
  return out;
}

export function shouldShowPreloader(params = new URLSearchParams(location.search)) {
  if (params.get('intro') === '0') return false;
  return !['bench', 'beamtest', 'debug'].some((k) => params.has(k)) && !isExportMode();
}

/** Montează preloader-ul peste aplicație. @returns {Promise<void>} se rezolvă când a dispărut. */
export function runPreloader() {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const canvas = h('canvas', { class: 'ns-pre-canvas', 'aria-hidden': 'true' });
  const word = h('div', { class: 'ns-pre-word' }, h('p', { class: 'ns-title' }, 'NEXT STAGE'), h('p', { class: 'ns-keyword' }, 'by DART'));
  const skip = h('button', { type: 'button', class: 'ns-btn ns-pre-skip' }, 'Sari');
  const root = h('div', { class: 'ns-pre', role: 'presentation' }, canvas, word, skip);
  document.body.append(root);
  document.body.classList.add('ns-intro');

  const g = canvas.getContext('2d');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  let W = 0, H = 0, S = 1, CX = 0, CY = 0, B = 2;
  const resize = () => {
    W = canvas.width = Math.round(innerWidth * dpr);
    H = canvas.height = Math.round(innerHeight * dpr);
    S = Math.min(W * 0.5, H * 0.78) * 0.92;
    CX = W / 2;
    CY = H * 0.43;
    B = Math.max(2, Math.round(Math.min(W, H) / 380));
  };
  resize();
  window.addEventListener('resize', resize);

  const tgt = stageShape(N);
  const pairs = links(tgt);
  const ph = Float32Array.from({ length: N * 2 }, () => R(0, 1000));
  // pornesc din locuri aleatoare de pe tot ecranul (și puțin peste margini)
  const sx = (W / 2) / S * 1.1, syT = CY / S * 1.1, syB = (H - CY) / S * 1.1;
  const start = tgt.map(() => [R(-sx, sx), R(-syT, syB)]);
  const vel = tgt.map(([x, y]) => { const a = Math.atan2(y + 0.02, x), v = R(0.6, 2.2); return [Math.cos(a) * v, Math.sin(a) * v - R(0, 0.4)]; });
  const sparks = Array.from({ length: 140 }, () => [R(0, Math.PI * 2), R(0.25, 1.1), R(0.5, 1)]);
  const px = new Float32Array(N), py = new Float32Array(N);

  let t0 = -1, done = false, resolveDone;
  const finished = new Promise((r) => { resolveDone = r; });
  const total = reduced ? 0.6 : T_END;

  function finish() {
    if (done) return;
    done = true;
    window.removeEventListener('resize', resize);
    window.removeEventListener('keydown', onKey, true);
    root.classList.add('is-out');
    document.body.classList.remove('ns-intro');
    // ștergerea din DOM după tranziția CSS (UI, nu timing de show)
    setTimeout(() => { root.remove(); resolveDone(); }, reduced ? 0 : 260);
  }
  const onKey = (e) => { e.stopPropagation(); e.preventDefault(); finish(); };
  window.addEventListener('keydown', onKey, true);
  root.addEventListener('pointerdown', finish);

  function frame() {
    if (done) return;
    const now = performance.now();
    if (t0 < 0) t0 = now; // de la primul cadru: dacă scena 3D blochează la pornire, animația nu se pierde
    const t = (now - t0) / 1000;
    if (t >= total) { finish(); return; }
    g.clearRect(0, 0, W, H);

    // fundalul negru dispare după explozie: scena 3D apare dedesubt
    const bgA = reduced ? 1 - clamp01((t - 0.35) / 0.25) : 1 - easeOut(clamp01((t - T_BOOM - 0.05) / (T_END - T_BOOM - 0.15)));
    root.style.backgroundColor = `rgba(5, 5, 6, ${bgA.toFixed(3)})`;
    word.style.opacity = String(reduced ? 1 : clamp01((t - 0.45) / 0.4) * (1 - clamp01((t - T_BOOM) / 0.25)));

    const boom = reduced ? 0 : Math.max(0, t - T_BOOM);
    const jit = reduced ? 0 : 0.004;
    for (let i = 0; i < N; i++) {
      const [tx, ty] = tgt[i];
      let x, y;
      if (reduced) { x = tx; y = ty; }
      else {
        const k = ease(clamp01((t - 0.05 - (i / N) * 0.45) / (T_GATHER - 0.45)));
        x = start[i][0] + (tx - start[i][0]) * k + Math.sin(t * 2.1 + ph[i]) * jit;
        y = start[i][1] + (ty - start[i][1]) * k + Math.cos(t * 1.7 + ph[i + N]) * jit;
        if (boom > 0) { const e = easeOut(clamp01(boom / 0.9)); x += vel[i][0] * e * 0.9; y += vel[i][1] * e * 0.9 + e * e * 0.15; }
      }
      px[i] = CX + x * S;
      py[i] = CY + y * S;
    }

    // „se unesc”: liniile dintre vecini, după ce s-au adunat, până la explozie
    const linkA = reduced ? 0.16 : clamp01((t - T_LINK) / 0.35) * (1 - clamp01(boom / 0.15)) * 0.2;
    if (linkA > 0.01) {
      g.globalAlpha = linkA;
      g.strokeStyle = WH;
      g.lineWidth = dpr;
      g.beginPath();
      for (let j = 0; j < pairs.length; j += 2) { g.moveTo(px[pairs[j]], py[pairs[j]]); g.lineTo(px[pairs[j + 1]], py[pairs[j + 1]]); }
      g.stroke();
    }

    const dotA = reduced ? 1 : clamp01(t / 0.2) * (1 - clamp01((boom - 0.35) / 0.5));
    const pulse = boom > 0 ? 1 + 0.8 * Math.exp(-boom / 0.25) : 1;
    g.fillStyle = WH;
    for (let i = 0; i < N; i++) {
      if (tgt[i][2]) continue;
      g.globalAlpha = dotA * (0.55 + 0.45 * Math.sin(ph[i]));
      g.fillRect(px[i], py[i], B, B);
    }
    g.fillStyle = LI;
    g.globalAlpha = dotA;
    for (let i = 0; i < N; i++) if (tgt[i][2]) g.fillRect(px[i] - (B * pulse - B) / 2, py[i] - (B * pulse - B) / 2, B * 1.2 * pulse, B * 1.2 * pulse);

    if (boom > 0) {
      const cy = CY - 0.02 * S;
      // fulger scurt + unda verde din centru
      g.globalAlpha = 0.18 * Math.exp(-boom / 0.08);
      g.fillStyle = WH;
      g.fillRect(0, 0, W, H);
      const r = easeOut(clamp01(boom / 0.7)) * Math.hypot(W, H) * 0.6;
      g.globalAlpha = (1 - clamp01(boom / 0.7)) * 0.9;
      g.strokeStyle = LI;
      g.lineWidth = Math.max(2, 6 * dpr * (1 - clamp01(boom / 0.7)));
      g.beginPath();
      g.arc(CX, cy, r, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = LI;
      for (const [a, v, al] of sparks) {
        const k = clamp01(boom / 0.8), rr = easeOut(k) * v * S * 0.9;
        g.globalAlpha = (1 - k) * (1 - k) * al;
        g.fillRect(CX + Math.cos(a) * rr, cy + Math.sin(a) * rr + k * k * S * 0.08, B * 1.3, B * 1.3);
      }
    }
    g.globalAlpha = 1;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  skip.addEventListener('click', finish);
  return finished;
}
