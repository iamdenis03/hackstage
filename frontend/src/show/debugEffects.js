import { GUI } from 'three/examples/jsm/libs/lil-gui.module.min.js';
import { createCuePlayer, strobeRaw, strobeCoverage, SAFETY } from './cuePlayer.js';

// Laboratorul de efecte (?debug=effects). Folosește EXACT motorul de producție (createCuePlayer) pe un show
// sintetic, cu un ceas de debug independent de audio (merge fără Play). Show-ul încărcat nu e atins:
// laboratorul are propriul player; la expirare, main.js invalidează player-ul de producție și starea revine imediat.
// Fără buclă proprie: update() e chemat din bucla din main.js.

const GROUPS = ['all', 'front', 'back', 'floor', 'sides', 'screens'];
const SYNCS = ['beat', 'half-beat', 'downbeat', 'free'];
const DURATION = 4;

export function createEffectsLab({ getSceneApi, getProductionPlayer, getSongTime, getOptions, setMode, setSafety }) {
  const epoch = performance.now();
  const clock = () => (performance.now() - epoch) / 1000; // ceasul de debug (nu e folosit de show)

  const P = {
    group: 'all', bpm: 124,
    mode: getOptions().mode, safety: getOptions().safety,
    pulseDecay: 0.3, pulseIntensity: 0.9, pulseSync: 'beat', pulseColor: '#ff1a1a',
    strobeRate: 10, strobeIntensity: 1, strobeColor: '#ffffff',
    sweepRange: 60, sweepSpeed: 0.5, sweepPhase: 0.25, sweepSync: 'free', sweepIntensity: 0.7, sweepGroup: 'all', sweepColor: '#ffffff',
    colorFrom: '#2040ff', colorTo: '#ff1a1a', colorBeats: 4, colorIntensity: 0.8,
    inspect: 'all',
  };

  // ---- DOM ----
  const root = document.createElement('div');
  root.id = 'hs-lab';
  Object.assign(root.style, {
    position: 'fixed', left: '12px', top: '52px', width: '320px', maxHeight: 'calc(100vh - 64px)', overflowY: 'auto',
    zIndex: 15, font: '12px/1.35 ui-monospace, monospace', color: '#cfd3dc', background: 'rgba(8,10,16,0.88)',
    borderRadius: '6px', padding: '8px',
  });
  const status = document.createElement('div');
  status.style.margin = '0 0 6px';
  const canvas = document.createElement('canvas');
  canvas.width = 304; canvas.height = 96;
  Object.assign(canvas.style, { width: '304px', height: '96px', display: 'block', background: '#0b0e15', margin: '6px 0' });
  const attrs = document.createElement('pre');
  Object.assign(attrs.style, { margin: '6px 0 0', whiteSpace: 'pre', overflowX: 'auto', fontSize: '11px' });
  const guiHost = document.createElement('div');
  root.append(status, guiHost, canvas, attrs);
  document.body.appendChild(root);

  const gui = new GUI({ container: guiHost, title: 'Laborator efecte (ceas de debug)', width: 304 });
  const fg = gui.addFolder('General');
  fg.add(P, 'group', GROUPS).name('grup');
  fg.add(P, 'bpm', 60, 200, 1).name('BPM (grila de debug)');
  fg.add(P, 'mode', ['preview', 'strict']).name('mod').onChange((m) => { setMode(m); active?.player.setMode(m); });
  const safetyCtl = fg.add(P, 'safety').name('mod sigur (anti-flash)').onChange((on) => {
    if (!on && !window.confirm('Atenție: dezactivezi protecția anti-flash. Strobe-ul real poate declanșa crize la persoanele fotosensibile. Continui?')) {
      P.safety = true;
      safetyCtl.updateDisplay();
      return;
    }
    setSafety(on);
    active?.player.setOptions({ safety: on });
  });
  fg.add(P, 'inspect', ['all', ...GROUPS.slice(1)]).name('inspectează');

  const fp = gui.addFolder('Pulse');
  fp.add(P, 'pulseDecay', 0.05, 1, 0.01).name('decay (s)');
  fp.add(P, 'pulseIntensity', 0, 1, 0.01).name('intensitate');
  fp.add(P, 'pulseSync', SYNCS.slice(0, 3)).name('sync');
  fp.addColor(P, 'pulseColor').name('culoare');
  fp.add({ go: () => run([pulseCue()]) }, 'go').name('▶ Pulse 4 s');

  const fs = gui.addFolder('Strobe');
  fs.add(P, 'strobeRate', 2, 15, 0.5).name('rateHz');
  fs.add(P, 'strobeIntensity', 0, 1, 0.01).name('intensitate');
  fs.addColor(P, 'strobeColor').name('culoare');
  fs.add({ go: () => run([strobeCue()]) }, 'go').name('▶ Strobe 4 s');

  const fw = gui.addFolder('Sweep');
  fw.add(P, 'sweepRange', 5, 180, 1).name('range (°)');
  fw.add(P, 'sweepSpeed', 0.125, 4, 0.125).name('speed (cicluri/bar)');
  fw.add(P, 'sweepPhase', 0, 1, 0.05).name('phaseSpread (cicluri)');
  fw.add(P, 'sweepSync', SYNCS).name('sync');
  fw.add(P, 'sweepIntensity', 0, 1, 0.01).name('intensitate');
  fw.add(P, 'sweepGroup', GROUPS.slice(0, 5)).name('grup sweep');
  fw.add({ go: () => run([sweepCue()]) }, 'go').name('▶ Sweep 4 s');

  const fc = gui.addFolder('Color');
  fc.addColor(P, 'colorFrom').name('de la');
  fc.addColor(P, 'colorTo').name('la');
  fc.add(P, 'colorBeats', 0, 16, 0.5).name('transitionBeats');
  fc.add(P, 'colorIntensity', 0, 1, 0.01).name('intensitate');
  fc.add({ go: () => run(colorCues()) }, 'go').name('▶ Color 4 s');

  const fb = gui.addFolder('Combinații și control');
  fb.add({ go: () => run([blackoutCue()]) }, 'go').name('▶ Blackout 4 s');
  fb.add({ go: () => run([pulseCue(), sweepCue()]) }, 'go').name('▶ Pulse + Sweep');
  fb.add({ go: () => run([...colorCues(), pulseCue()]) }, 'go').name('▶ Pulse + Color');
  fb.add({ go: () => run([pulseCue(), strobeCue()]) }, 'go').name('▶ Pulse + Strobe');
  fb.add({ go: () => run([...colorCues(), sweepCue()]) }, 'go').name('▶ Color + Sweep');
  fb.add({ go: () => run([...colorCues(), pulseCue(), sweepCue(), strobeCue(), blackoutCue(1.5, 1)]) }, 'go')
    .name('▶ Toate + Blackout (1,5–2,5 s)');
  fb.add({ go: () => stop() }, 'go').name('■ Reset (înapoi la show)');

  // ---- cue-uri sintetice (contractul show-cues; start/end relativ la ceasul de debug) ----
  const cue = (effect, extra) => ({ group: P.group, sync: 'free', intensity: 1, color: '#ffffff', params: {}, offset: 0, dur: DURATION, effect, ...extra });
  const pulseCue = () => cue('pulse', { sync: P.pulseSync, intensity: P.pulseIntensity, color: P.pulseColor, params: { decay: P.pulseDecay } });
  const strobeCue = () => cue('strobe', { sync: 'free', intensity: P.strobeIntensity, color: P.strobeColor, params: { rateHz: P.strobeRate } });
  const sweepCue = () => cue('sweep', { group: P.sweepGroup, sync: P.sweepSync, intensity: P.sweepIntensity, color: P.sweepColor, params: { range: P.sweepRange, speed: P.sweepSpeed, phaseSpread: P.sweepPhase } });
  const blackoutCue = (offset = 0, dur = DURATION) => cue('blackout', { intensity: 0, color: '#000000', offset, dur });
  // Culoarea de start = un cue de culoare de 10 ms chiar înainte (transitionBeats 0), apoi tranziția reală.
  const colorCues = () => [
    cue('color', { intensity: P.colorIntensity, color: P.colorFrom, params: { transitionBeats: 0 }, offset: -0.01, dur: 0.01 }),
    cue('color', { intensity: P.colorIntensity, color: P.colorTo, params: { transitionBeats: P.colorBeats } }),
  ];

  let active = null; // { player, until, show }
  let expired = false;

  function buildShow(defs) {
    const now = clock();
    const beatLen = 60 / P.bpm;
    const horizon = now + DURATION + 30;
    const beats = [];
    for (let i = 0; i * beatLen < horizon; i++) beats.push(Math.round(i * beatLen * 1e4) / 1e4);
    const cues = defs.map((d, k) => ({
      id: `cue-${k + 1}`, sectionId: 'sec-1', start: Math.max(0, now + d.offset), end: now + d.offset + d.dur,
      group: d.group, effect: d.effect, sync: d.sync, intensity: d.intensity, color: d.color, params: d.params,
    }));
    return {
      version: '1.0', trackId: 'debug-lab', durationSec: horizon, bpm: P.bpm, beats,
      downbeats: beats.filter((_, i) => i % 4 === 0), energy: { rateHz: 10, values: [] },
      sections: [{ id: 'sec-1', type: 'drop', start: 0, end: horizon, energyLevel: 'high' }],
      cues, generator: { kind: 'rules' },
    };
  }

  function run(defs) {
    const show = buildShow(defs);
    const player = createCuePlayer(show, getSceneApi(), { ...getOptions() });
    active = { player, show, until: Math.max(...show.cues.map((c) => c.end)) };
  }
  function stop() {
    if (active) expired = true;
    active = null;
  }

  // ---- vizualizarea fazei strobe-ului: ultima secundă ----
  const ctx = canvas.getContext('2d');
  const RING = 240;
  const ringT = new Float64Array(RING);
  const ringV = new Float32Array(RING);
  let ringN = 0;
  function drawPhase(t, rate, dt) {
    const W = canvas.width; const H = canvas.height;
    ctx.fillStyle = '#0b0e15'; ctx.fillRect(0, 0, W, H);
    const x = (tt) => W - (t - tt) * W; // ultima secundă
    // banda aprinsă (formula exactă) și dinte de fierăstrău fract(t·rate)
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    for (let px = 0; px < W; px++) if (strobeRaw(rate, t - (W - px) / W)) ctx.fillRect(px, 8, 1, H - 16);
    ctx.strokeStyle = '#5a6478'; ctx.beginPath();
    for (let px = 0; px < W; px++) {
      const tt = t - (W - px) / W;
      const ph = tt * rate - Math.floor(tt * rate);
      const y = H - 8 - ph * (H - 16);
      if (px === 0) ctx.moveTo(px, y); else ctx.lineTo(px, y);
    }
    ctx.stroke();
    // eșantioanele pe cadru (integrare pe dt) și ce se randează efectiv
    ctx.fillStyle = '#ffcc33';
    for (let k = 0; k < Math.min(ringN, RING); k++) {
      const tt = ringT[k];
      if (t - tt > 1) continue;
      ctx.fillRect(x(tt) - 1, H - 8 - ringV[k] * (H - 16) - 1, 3, 3);
    }
    ctx.fillStyle = '#cfd3dc';
    ctx.fillText(`fract(t·${rate}) · bandă = aprins (formula) · galben = acoperire pe cadru (dt ${(dt * 1000).toFixed(1)} ms)`, 4, 10);
    if (P.safety) ctx.fillText(`mod sigur: randat ca accent lin (${Math.round(SAFETY.strobeLevel * 100)}–${Math.round((SAFETY.strobeLevel + SAFETY.strobeSwell) * 100)}%)`, 4, H - 2);
  }

  let lastText = 0;
  function renderAttrs(player, t) {
    if (!player) { attrs.textContent = ''; return; }
    const rendered = player.evaluate(t);
    const raw = player.evaluate(t, { safety: false });
    const rows = rendered
      .map((r, i) => ({ r, raw: raw[i] }))
      .filter(({ r }) => P.inspect === 'all' || r.group === P.inspect);
    const pct = (v) => `${Math.round(v * 100)}`.padStart(3);
    attrs.textContent = [
      'canal            I%  brut%  culoare  pan°    owner',
      ...rows.map(({ r, raw: q }) => `${r.id.replace(/^fx-|^scr-/, '').padEnd(15)} ${pct(r.intensity)}  ${pct(q.intensity)}   ${r.hex}  ${r.kind === 'screen' ? '   —  ' : r.pan.toFixed(1).padStart(6)}  ${r.owner ?? (r.blackout ? 'BLACKOUT' : '—')}`),
    ].join('\n');
  }

  // Chemat o dată pe frame din main.js. 'active' = laboratorul conduce corpurile; 'expired' = tocmai s-a terminat.
  function update(sampleDt) {
    const t = clock();
    let state = 'idle';
    if (active && t >= active.until) stop();
    if (active) {
      active.player.update(t, { sampleDt });
      state = 'active';
    } else if (expired) {
      expired = false;
      state = 'expired';
    }
    // eșantionul curent al strobe-ului (pentru grafic), din aceleași funcții ca motorul
    const cov = Math.min(1, strobeCoverage(P.strobeRate, t - sampleDt, t, sampleDt));
    ringT[ringN % RING] = t; ringV[ringN % RING] = cov; ringN++;
    drawPhase(t, P.strobeRate, sampleDt);
    const now = performance.now();
    if (now - lastText > 100) {
      lastText = now;
      const left = active ? Math.max(0, active.until - t) : 0;
      status.textContent = active
        ? `debug: ${active.show.cues.map((c) => c.effect).join(' + ')} · ${left.toFixed(1)} s rămase · ${P.mode}${P.safety ? ' · sigur' : ' · NESIGUR'}`
        : `show-ul de producție (t = ${getSongTime().toFixed(2)} s) · ${P.mode}${P.safety ? ' · sigur' : ' · NESIGUR'}`;
      renderAttrs(active ? active.player : getProductionPlayer(), active ? t : getSongTime());
    }
    return state;
  }

  // Scena sau show-ul s-au schimbat: oprește efectul de debug (player-ul lui ținea scena veche).
  function reset() {
    active = null;
    expired = false;
  }

  function syncFromMain() {
    const o = getOptions();
    P.mode = o.mode; P.safety = o.safety;
    gui.controllersRecursive().forEach((c) => c.updateDisplay());
  }

  return { update, reset, syncFromMain, run, stop, clock, params: P, get active() { return active; } };
}
