import { createCuePlayer } from '../show/cuePlayer.js';

// Benchmark (?bench): măsoară scena, renderer-ul și cue player-ul de PRODUCȚIE pe HIGH, MEDIUM, LOW.
// Ceasul benchmark-ului înlocuiește getSongTime() doar cât rulează (aceleași momente din show pentru
// fiecare presetare); fără buclă proprie: main.js cheamă update / beforeRender / afterRender din bucla lui.
// Modul sigur anti-flash rămâne pornit (benchmark-ul nu afișează niciodată flash-uri reale).

const SETTLE = 1.0;   // s după schimbarea presetării (compilare, target-uri)
const WARMUP = 4.0;   // s de încălzire, fără statistici
const MEASURE = 10.0; // s măsurați pe test
const GPU_MAX_PENDING = 4;

const fmt = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '—');

function percentile(sorted, p) {
  if (!sorted.length) return NaN;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[i];
}

// 1% low = FPS-ul mediu al celui mai lent 1% dintre cadre: 1000 / media celor mai mari 1% timpi de cadru.
function stats(frames) {
  const s = Float64Array.from(frames).sort();
  const n = s.length;
  const total = frames.reduce((a, b) => a + b, 0);
  const worst = Math.max(1, Math.ceil(n * 0.01));
  let wsum = 0;
  for (let i = n - worst; i < n; i++) wsum += s[i];
  return {
    frames: n,
    avgFps: n ? (1000 * n) / total : NaN,
    low1Fps: n ? 1000 / (wsum / worst) : NaN,
    median: percentile(s, 50),
    p95: percentile(s, 95),
    p99: percentile(s, 99),
    max: n ? s[n - 1] : NaN,
    over33: frames.filter((x) => x > 33.34).length,
    over50: frames.filter((x) => x > 50).length,
  };
}

export function createBenchmark(ctx) {
  const {
    renderer, controls, setCamera, getSceneApi, getPlayer, getShow, applyQuality, getQualityName,
    presets, order, volumetricPass, getBeamsRendered, repeats = 1,
  } = ctx;
  const gl = renderer.getContext();
  const timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2');

  // ---- interfață ----
  const css = document.createElement('style');
  css.textContent = `
    #hs-panel, #hs-lab, #hud-dev { display: none !important; }
    #hs-bench { position: fixed; inset: 0; z-index: 40; display: flex; align-items: center; justify-content: center;
      font: 13px/1.45 ui-sans-serif, system-ui, sans-serif; color: #e3e6ee; pointer-events: none; }
    #hs-bench .card { pointer-events: auto; background: rgba(9,11,17,0.94); border: 1px solid #262c3a; border-radius: 8px;
      padding: 20px 24px; max-width: min(1100px, 94vw); max-height: 92vh; overflow: auto; box-shadow: 0 10px 40px #000a; }
    #hs-bench h1 { font-size: 18px; margin: 0 0 8px; letter-spacing: .02em; }
    #hs-bench .muted { color: #8b93a7; }
    #hs-bench button, #hs-bench a.btn { font: inherit; background: #2a62ff; color: #fff; border: 0; border-radius: 5px;
      padding: 8px 14px; cursor: pointer; text-decoration: none; display: inline-block; margin: 8px 8px 0 0; }
    #hs-bench button.sec { background: #2a3040; }
    #hs-bench table { border-collapse: collapse; margin: 12px 0; font: 12px/1.4 ui-monospace, monospace; }
    #hs-bench th, #hs-bench td { padding: 4px 10px; border-bottom: 1px solid #222837; text-align: right; white-space: nowrap; }
    #hs-bench th:first-child, #hs-bench td:first-child { text-align: left; }
    #hs-bench .ok { color: #5fd38d; } #hs-bench .bad { color: #ff6b6b; } #hs-bench .warn { color: #ffc65c; }
    #hs-bench .live { position: fixed; left: 12px; bottom: 12px; pointer-events: none; font: 12px/1.4 ui-monospace, monospace;
      background: rgba(0,0,0,.65); padding: 8px 10px; border-radius: 4px; }
  `;
  document.head.appendChild(css);
  const root = document.createElement('div');
  root.id = 'hs-bench';
  document.body.appendChild(root);

  const intro = () => {
    root.innerHTML = `
      <div class="card" style="max-width:560px">
        <h1>Benchmark Hackstage</h1>
        <p>Măsoară scena reală (aceleași fascicule, același show) pe <b>HIGH</b>, <b>MEDIUM</b> și <b>LOW</b>:
        drop-ul show-ului curent și un test de încărcare susținută (toate fasciculele aprinse, în mișcare).
        Durează aproximativ ${Math.round(order.length * (SETTLE + 2 * (WARMUP + MEASURE)) * repeats / 6) / 10} minute.</p>
        <p class="muted">Rulează pe laptopul de prezentare, la rezoluția proiectorului, cu alimentatorul conectat.
        Nu schimba tab-ul și nu redimensiona fereastra în timpul măsurătorii. Modul sigur anti-flash rămâne pornit.</p>
        <label><input type="checkbox" id="hb-fs" checked> ecran complet (recomandat)</label><br>
        <button id="hb-start">Pornește benchmark-ul</button>
      </div>`;
    root.querySelector('#hb-start').onclick = async () => {
      if (root.querySelector('#hb-fs').checked && !document.fullscreenElement) {
        try { await document.documentElement.requestFullscreen(); } catch { /* fără ecran complet */ }
        await new Promise((r) => setTimeout(r, 1200)); // lasă redimensionarea să se termine înainte de măsurare
      }
      start();
    };
  };

  // ---- testele ----
  function dropWindow(show) {
    const secs = Array.isArray(show?.sections) ? show.sections : [];
    const drop = secs.find((s) => s.type === 'drop') ?? secs.find((s) => s.energyLevel === 'high') ?? secs[0];
    const s0 = drop ? drop.start + 0.25 : 0;
    return { start: s0, label: drop ? `drop ${drop.id} (${fmt(s0, 2)}–${fmt(s0 + MEASURE, 2)} s)` : 'început' };
  }
  function sustainedShow(show) {
    const beats = show?.beats?.length ? show.beats : Array.from({ length: 200 }, (_, i) => i * 60 / 124);
    const end = beats[beats.length - 1] ?? 100;
    return {
      ...show, beats, downbeats: show?.downbeats?.length ? show.downbeats : beats.filter((_, i) => i % 4 === 0),
      cues: [
        { id: 'cue-1', sectionId: 'sec-1', start: 0, end, group: 'all', effect: 'color', sync: 'free', intensity: 0.9, color: '#ff2a3a', params: { transitionBeats: 0 } },
        { id: 'cue-2', sectionId: 'sec-1', start: 0, end, group: 'all', effect: 'sweep', sync: 'free', intensity: 0.9, color: '#ff2a3a', params: { range: 50, speed: 0.5, phaseSpread: 0.125 } },
      ],
    };
  }

  let running = false;
  let plan = [];
  let step = -1;
  let phase = null; // { kind: 'settle'|'warm'|'measure', until, t0, wall0 }
  let driver = null; // { player, songStart }
  let results = [];
  let current = null;
  let invalid = null;
  let lastNow = NaN;
  let expired = false;
  let viewport = '';
  const gpuPending = [];
  let gpuActive = null;
  const live = document.createElement('div');
  live.className = 'live';

  function onVisibility() { if (document.hidden && running) invalid = invalid ?? 'tab-ul a fost ascuns / suspendat'; }
  function onResize() { if (running && viewportString() !== viewport) invalid = invalid ?? 'fereastra a fost redimensionată'; }
  const viewportString = () => `${window.innerWidth}×${window.innerHeight}`;

  let qualityBefore = null;
  function start() {
    qualityBefore = getQualityName();
    plan = [];
    for (let r = 0; r < repeats; r++) {
      for (const q of order) {
        plan.push({ q, test: 'drop', r });
        plan.push({ q, test: 'sustained', r });
      }
    }
    results = [];
    step = -1;
    running = true;
    invalid = null;
    viewport = viewportString();
    controls.enabled = false;
    setCamera(1);
    renderer.info.autoReset = false;
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('resize', onResize);
    root.innerHTML = '';
    root.appendChild(live);
    next();
  }

  function next() {
    step += 1;
    if (step >= plan.length) return finish();
    const item = plan[step];
    const sceneApi = getSceneApi();
    if (step === 0 || plan[step - 1].q !== item.q) applyQuality(item.q);
    const show = getShow();
    if (item.test === 'drop') {
      const w = dropWindow(show);
      driver = { player: getPlayer(), songStart: w.start, label: w.label };
    } else {
      driver = {
        player: createCuePlayer(sustainedShow(show), sceneApi, { mode: 'preview', safety: true }),
        songStart: 0, label: 'încărcare susținută: toate corpurile 90%, sweep continuu',
      };
    }
    current = { ...item, label: driver.label, frames: [], gpu: [], calls: [], active: [], beams: [], quality: getQualityName() };
    const first = step === 0 || plan[step - 1].q !== item.q;
    beginPhase(first ? 'settle' : 'warm');
  }

  function beginPhase(kind) {
    const dur = kind === 'settle' ? SETTLE : kind === 'warm' ? WARMUP : MEASURE;
    phase = { kind, dur, wall0: performance.now() };
    if (kind === 'measure') {
      current.frames = []; current.gpu = []; current.calls = []; current.active = []; current.beams = [];
      current.invalid = null;
      invalid = null;
      current.viewport = viewportString();
      current.dpr = renderer.getPixelRatio();
      const c = renderer.domElement;
      current.buffer = `${c.width}×${c.height}`;
      current.vol = `${volumetricPass.volTarget.width}×${volumetricPass.volTarget.height}`;
      current.beamsBudget = getBeamsRendered();
    }
  }

  function elapsed() { return (performance.now() - phase.wall0) / 1000; }

  // Timpul show-ului în benchmark: încălzirea și măsurarea pornesc de la același moment.
  function songTime() {
    if (!running || !phase) return null;
    return driver.songStart + (phase.kind === 'measure' || phase.kind === 'warm' ? elapsed() : 0);
  }

  function update(sampleDt) {
    if (!running) {
      if (expired) { expired = false; return 'expired'; }
      return 'idle';
    }
    if (elapsed() >= phase.dur) {
      if (phase.kind === 'settle') beginPhase('warm');
      else if (phase.kind === 'warm') beginPhase('measure');
      else {
        current.invalid = invalid;
        results.push(current);
        next();
        if (!running) return 'expired';
      }
    }
    driver.player?.update(songTime(), { sampleDt });
    const label = presets[plan[step].q].label;
    live.textContent = `${label} · ${current.test === 'drop' ? 'drop' : 'susținut'} · ${phase.kind === 'settle' ? 'stabilizare' : phase.kind === 'warm' ? 'încălzire' : 'măsurare'} ${fmt(Math.max(0, phase.dur - elapsed()), 1)} s · pas ${step + 1}/${plan.length}`;
    return 'active';
  }

  function beforeRender() {
    if (!running) return;
    renderer.info.reset();
    if (timerExt && phase?.kind === 'measure' && gpuPending.length < GPU_MAX_PENDING && !gpuActive) {
      gpuActive = gl.createQuery();
      gl.beginQuery(timerExt.TIME_ELAPSED_EXT, gpuActive);
    }
  }

  function pollGpu() {
    while (gpuPending.length) {
      const { q, bucket } = gpuPending[0];
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      const disjoint = gl.getParameter(timerExt.GPU_DISJOINT_EXT);
      if (!disjoint) bucket.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
      gl.deleteQuery(q);
      gpuPending.shift();
    }
  }

  function afterRender(now) {
    if (!running) { lastNow = now; return; }
    if (gpuActive) {
      gl.endQuery(timerExt.TIME_ELAPSED_EXT);
      gpuPending.push({ q: gpuActive, bucket: current.gpu });
      gpuActive = null;
    }
    if (timerExt) pollGpu();
    if (phase?.kind === 'measure' && Number.isFinite(lastNow)) {
      const dt = now - lastNow;
      if (dt > 1000) invalid = invalid ?? `pauză de ${Math.round(dt)} ms între cadre (tab suspendat?)`;
      current.frames.push(dt);
      current.calls.push(renderer.info.render.calls);
      if (current.frames.length % 6 === 0) {
        const api = getSceneApi();
        let active = 0;
        for (const f of api.fixtures.values()) if (f.state.intensity > 0.001) active++;
        current.active.push(active);
        const col = api.beams.attrs.iColor.array;
        let lit = 0;
        for (let i = 0; i < api.beams.count; i++) if (col[3 * i] + col[3 * i + 1] + col[3 * i + 2] > 1e-5) lit++;
        current.beams.push(lit);
      }
    }
    lastNow = now;
  }

  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);

  function finish() {
    running = false;
    expired = true;
    renderer.info.autoReset = true;
    controls.enabled = true;
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('resize', onResize);
    if (qualityBefore) applyQuality(qualityBefore); // înapoi la calitatea de dinainte; recomandarea se deschide din link
    renderResults();
  }

  function summarize() {
    const byQ = {};
    for (const r of results) {
      const key = `${r.q}|${r.test}`;
      (byQ[key] ??= []).push(r);
    }
    const rows = [];
    for (const q of order) {
      for (const test of ['drop', 'sustained']) {
        const runs = byQ[`${q}|${test}`] ?? [];
        const frames = runs.flatMap((r) => r.frames);
        const gpu = runs.flatMap((r) => r.gpu).sort((a, b) => a - b);
        rows.push({
          q, test, label: runs[0]?.label ?? '', runs: runs.length,
          ...stats(frames),
          runFps: runs.map((r) => stats(r.frames).avgFps),
          gpuMedian: percentile(gpu, 50), gpuP95: percentile(gpu, 95), gpuN: gpu.length,
          calls: mean(runs.flatMap((r) => r.calls)), active: mean(runs.flatMap((r) => r.active)), beams: mean(runs.flatMap((r) => r.beams)),
          viewport: runs[0]?.viewport, dpr: runs[0]?.dpr, buffer: runs[0]?.buffer, vol: runs[0]?.vol, beamsBudget: runs[0]?.beamsBudget,
          invalid: runs.map((r) => r.invalid).filter(Boolean),
          frameSeries: frames,
        });
      }
    }
    // Potrivit pentru prezentare: ≥ 30 fps în medie, p95 ≤ 33,3 ms (≥ 30 fps în 95% din cadre),
    // ≤ 1% cadre peste 50 ms, pe ambele teste, fără măsurători invalide.
    const verdict = {};
    for (const q of order) {
      const rs = rows.filter((r) => r.q === q);
      const valid = rs.every((r) => r.invalid.length === 0 && r.frames > 0);
      const stable = rs.every((r) => r.avgFps >= 30 && r.p95 <= 33.4 && r.over50 <= 0.01 * r.frames);
      const dev50 = rs.every((r) => r.avgFps >= 50);
      const pres30 = rs.every((r) => r.avgFps >= 30);
      verdict[q] = { valid, stable, dev50, pres30 };
    }
    const rec = order.find((q) => verdict[q].valid && verdict[q].stable) ?? null;
    return { rows, verdict, rec };
  }

  function hardware() {
    let gpu = '';
    try {
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    } catch { gpu = '(indisponibil)'; }
    return {
      gpu,
      ua: navigator.userAgent,
      cores: navigator.hardwareConcurrency ?? '—',
      memory: navigator.deviceMemory ? `${navigator.deviceMemory} GB` : '—',
      screen: `${screen.width}×${screen.height}`,
      dpr: window.devicePixelRatio,
      timer: timerExt ? 'da (EXT_disjoint_timer_query_webgl2)' : 'indisponibil în acest browser',
    };
  }

  function report(sum, hw) {
    const L = [];
    L.push('# Hackstage benchmark');
    L.push(`Data: ${new Date().toISOString()}`);
    L.push(`GPU: ${hw.gpu}`);
    L.push(`Browser: ${hw.ua}`);
    L.push(`CPU-uri logice: ${hw.cores} · memorie: ${hw.memory} · ecran: ${hw.screen} · devicePixelRatio: ${hw.dpr}`);
    L.push(`Măsurare: ${order.length} presetări × 2 teste × ${MEASURE} s (încălzire ${WARMUP} s), repetări: ${repeats}. Cronometru GPU: ${hw.timer}.`);
    L.push('1% low = 1000 / media celor mai lenți 1% timpi de cadru. Timpii de cadru = intervalul dintre requestAnimationFrame (plafonat de refresh-ul ecranului).');
    L.push('');
    L.push('| preset | test | fps mediu | 1% low | median ms | p95 ms | p99 ms | max ms | >33,3 ms | >50 ms | GPU median/p95 ms | draw calls | corpuri aprinse | fascicule randate | rezoluție | DPR | valid |');
    L.push('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const r of sum.rows) {
      L.push(`| ${presets[r.q].label} | ${r.test === 'drop' ? 'drop' : 'susținut'} | ${fmt(r.avgFps)} | ${fmt(r.low1Fps)} | ${fmt(r.median)} | ${fmt(r.p95)} | ${fmt(r.p99)} | ${fmt(r.max)} | ${r.over33} | ${r.over50} | ${r.gpuN ? `${fmt(r.gpuMedian, 2)}/${fmt(r.gpuP95, 2)}` : '—'} | ${fmt(r.calls, 0)} | ${fmt(r.active, 1)} | ${fmt(r.beams, 1)} | ${r.viewport} | ${fmt(r.dpr, 2)} (buffer ${r.buffer}, volumetric ${r.vol}) | ${r.invalid.length ? 'NU: ' + r.invalid.join('; ') : 'da'} |`);
    }
    if (repeats > 1) L.push(`Rulări (fps mediu pe fiecare): ${sum.rows.map((r) => `${presets[r.q].label} ${r.test}: ${r.runFps.map((x) => fmt(x)).join(' / ')}`).join(' · ')}`);
    L.push('');
    for (const q of order) {
      const v = sum.verdict[q];
      L.push(`- ${presets[q].label}: stabil pentru prezentare (≥30 fps, p95 ≤ 33,3 ms, ≤1% cadre >50 ms): ${v.stable ? 'DA' : 'NU'} · criteriul T5 laptop dezvoltare (≥50 fps): ${v.dev50 ? 'DA' : 'NU'} · criteriul T5 laptop prezentare (≥30 fps): ${v.pres30 ? 'DA' : 'NU'}${v.valid ? '' : ' · MĂSURĂTOARE INVALIDĂ'}`);
    }
    L.push('');
    L.push(sum.rec ? `Recomandare: ${presets[sum.rec].label} → ?quality=${sum.rec}` : 'Recomandare: niciuna dintre presetări nu e stabilă pe acest hardware (vezi tabelul).');
    return L.join('\n');
  }

  function drawGraph(canvas, rows) {
    const c = canvas.getContext('2d');
    const W = canvas.width; const H = canvas.height;
    c.fillStyle = '#0b0e15'; c.fillRect(0, 0, W, H);
    const maxMs = 66.7;
    const y = (ms) => H - 18 - (Math.min(ms, maxMs) / maxMs) * (H - 30);
    c.font = '11px ui-monospace, monospace';
    for (const [ms, col] of [[16.7, '#2f3a52'], [33.3, '#5a4a2a'], [50, '#5a2a2a']]) {
      c.strokeStyle = col; c.beginPath(); c.moveTo(0, y(ms)); c.lineTo(W, y(ms)); c.stroke();
      c.fillStyle = '#8b93a7'; c.fillText(`${ms} ms`, 4, y(ms) - 3);
    }
    c.fillStyle = '#8b93a7'; c.fillText('≥ 66.7 ms (tăiat sus)', W - 150, 12);
    const colors = { high: '#7aa2ff', medium: '#5fd38d', low: '#ffc65c' };
    const series = rows;
    // Fiecare test primește aceeași lățime; axa X = timpul scurs în test (nu indexul cadrului).
    const w = W / Math.max(1, series.length);
    let x0 = 0;
    for (const r of series) {
      const dur = r.frameSeries.reduce((a, ms) => a + ms, 0) || 1;
      c.strokeStyle = '#222837'; c.beginPath(); c.moveTo(x0, 0); c.lineTo(x0, H); c.stroke();
      c.strokeStyle = colors[r.q]; c.beginPath();
      let acc = 0;
      r.frameSeries.forEach((ms, i) => {
        acc += ms;
        const x = x0 + (acc / dur) * w;
        if (i === 0) c.moveTo(x0, y(ms));
        c.lineTo(x, y(ms));
      });
      c.stroke();
      c.fillStyle = colors[r.q];
      c.fillText(`${presets[r.q].label} ${r.test === 'drop' ? 'drop' : 'susț.'}`, x0 + 4, H - 4);
      x0 += w;
    }
  }

  function renderResults() {
    const sum = summarize();
    const hw = hardware();
    const text = report(sum, hw);
    window.__hs.benchReport = text;
    const url = new URL(location.href);
    url.searchParams.delete('bench');
    url.searchParams.delete('perf');
    url.searchParams.delete('dev');
    if (sum.rec) url.searchParams.set('quality', sum.rec);
    const cls = (ok) => (ok ? 'ok' : 'bad');
    const head = '<tr><th>preset · test</th><th>fps mediu</th><th>1% low</th><th>median</th><th>p95</th><th>p99</th><th>max</th><th>&gt;33 ms</th><th>&gt;50 ms</th><th>GPU med/p95</th><th>draw</th><th>aprinse</th><th>fascicule randate / buget</th><th>buffer (volumetric)</th></tr>';
    const body = sum.rows.map((r) => `<tr>
      <td>${presets[r.q].label} · ${r.test === 'drop' ? 'drop' : 'susținut'}${r.invalid.length ? ' <span class="bad">invalid</span>' : ''}</td>
      <td class="${r.avgFps >= 30 ? 'ok' : 'bad'}">${fmt(r.avgFps)}</td><td>${fmt(r.low1Fps)}</td>
      <td>${fmt(r.median)} ms</td><td class="${r.p95 <= 33.4 ? '' : 'warn'}">${fmt(r.p95)} ms</td><td>${fmt(r.p99)} ms</td><td>${fmt(r.max)} ms</td>
      <td>${r.over33}</td><td class="${r.over50 > 0.01 * r.frames ? 'bad' : ''}">${r.over50}</td>
      <td>${r.gpuN ? `${fmt(r.gpuMedian, 2)} / ${fmt(r.gpuP95, 2)} ms` : '—'}</td>
      <td>${fmt(r.calls, 0)}</td><td>${fmt(r.active, 1)}</td><td>${fmt(r.beams, 1)} / ${r.beamsBudget}</td><td>${r.buffer} (vol ${r.vol})</td></tr>`).join('');
    const verdicts = order.map((q) => {
      const v = sum.verdict[q];
      return `<li><b>${presets[q].label}</b>: prezentare stabilă <span class="${cls(v.stable)}">${v.stable ? 'DA' : 'NU'}</span>
        · T5 dezvoltare ≥50 fps <span class="${cls(v.dev50)}">${v.dev50 ? 'DA' : 'NU'}</span>
        · T5 prezentare ≥30 fps <span class="${cls(v.pres30)}">${v.pres30 ? 'DA' : 'NU'}</span>${v.valid ? '' : ' · <span class="bad">măsurătoare invalidă</span>'}</li>`;
    }).join('');
    root.innerHTML = `
      <div class="card">
        <h1>Rezultate benchmark</h1>
        <div class="muted">${hw.gpu} · ${sum.rows[0]?.viewport ?? ''} · devicePixelRatio ${hw.dpr} · ${MEASURE} s pe test, încălzire ${WARMUP} s · cronometru GPU: ${hw.timer}</div>
        <div class="muted">Test drop: ${sum.rows.find((r) => r.test === 'drop')?.label ?? '—'} · test susținut: toate corpurile 90%, sweep continuu</div>
        <div style="overflow-x:auto"><table>${head}${body}</table></div>
        <canvas width="1000" height="180" style="width:100%;max-width:1000px;height:auto;display:block"></canvas>
        <ul>${verdicts}</ul>
        <p style="font-size:15px">${sum.rec
          ? `Recomandare: <b class="ok">${presets[sum.rec].label}</b> (cea mai bună calitate stabilă pe acest hardware).`
          : '<b class="bad">Nicio presetare nu e stabilă pe acest hardware</b> (≥30 fps cu p95 ≤ 33,3 ms). Încearcă o fereastră mai mică sau alt laptop.'}</p>
        <p class="muted">1% low = 1000 / media celor mai lenți 1% timpi de cadru. Timpii de cadru sunt intervale requestAnimationFrame (plafonate la refresh-ul ecranului); timpul GPU apare doar unde browserul expune cronometrul.</p>
        <button id="hb-copy">Copiază rezultatele</button>
        ${sum.rec ? `<a class="btn" href="${url.pathname}${url.search}">Deschide prezentarea pe ${presets[sum.rec].label}</a>` : ''}
        <button class="sec" id="hb-again">Rulează din nou</button>
      </div>`;
    drawGraph(root.querySelector('canvas'), sum.rows);
    root.querySelector('#hb-copy').onclick = async (e) => {
      try { await navigator.clipboard.writeText(text); e.target.textContent = 'Copiat ✓'; } catch {
        const ta = document.createElement('textarea');
        ta.value = text; root.querySelector('.card').appendChild(ta); ta.select(); document.execCommand?.('copy');
        e.target.textContent = 'Selectat: Ctrl/Cmd+C';
      }
    };
    root.querySelector('#hb-again').onclick = () => intro();
  }

  intro();
  return {
    update, beforeRender, afterRender, songTime,
    get running() { return running; },
    get results() { return results; },
    report: () => window.__hs.benchReport,
    startNow: start, // pentru teste automate
  };
}
