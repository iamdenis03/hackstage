// Panoul lateral de upload + prompt (D5). Doar DOM + fetch, fără framework.
// Emite pe window:
//   'hs:scene' {detail: sceneConfig}
//   'hs:track' {detail: {trackId, audioUrl}}   — înainte de primul 'hs:show' pentru melodia nouă
//   'hs:show'  {detail: showCues}
// Ascultă 'hs:error' {detail: {source: 'track' | 'scene' | 'show', message}} (emis de main.js) și îl afișează.
// Se montează singur la import (`import './ui/panel.js'` în main.js).
import { setUserOffsetMs, getUserOffsetMs } from '../engine/audioEngine.js';

const API = (import.meta.env.VITE_API_BASE || 'http://localhost:8000').replace(/\/+$/, '');
const DEFAULT_SCENE_ID = 'halo-demo'; // sceneId-ul mock-ului; backend-ul cade pe paleta implicită dacă nu are scena
const GENERATOR_LABEL = { llm: 'AI', rules: 'reguli', cache: 'cache' };
const OFFSET_KEY = 'hs:offsetMs';
const clampOffset = (ms) => Math.max(-150, Math.min(150, Math.round(ms)));

const state = { trackId: null, sceneId: DEFAULT_SCENE_ID, busy: false };

const CSS = `
#hs-panel { position: fixed; top: 12px; right: 12px; bottom: 12px; width: 300px; z-index: 20; overflow-y: auto;
  box-sizing: border-box; padding: 12px; display: flex; flex-direction: column; gap: 12px;
  background: rgba(10, 12, 18, 0.85); border: 1px solid #2a2f3a; border-radius: 8px;
  font: 13px/1.35 system-ui, sans-serif; color: #cfd3dc; }
#hs-panel h2 { margin: 0; font-size: 14px; letter-spacing: 0.04em; }
#hs-panel section { display: flex; flex-direction: column; gap: 6px; }
#hs-panel label { font-weight: 600; }
#hs-panel input[type=file] { font: inherit; color: inherit; max-width: 100%; }
#hs-panel textarea { font: inherit; resize: vertical; min-height: 64px; background: #11141b; color: inherit;
  border: 1px solid #2a2f3a; border-radius: 4px; padding: 6px; }
#hs-panel button { font: inherit; padding: 6px 10px; cursor: pointer; border-radius: 4px;
  border: 1px solid #3a4150; background: #1b2030; color: inherit; text-align: left; }
#hs-panel button:disabled { opacity: 0.45; cursor: default; }
#hs-panel .hs-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
#hs-panel .hs-muted { color: #8a90a0; font-size: 12px; }
#hs-panel .hs-status { min-height: 1em; font-size: 12px; color: #8a90a0; }
#hs-panel .hs-status.err { color: #ff7a7a; }
#hs-panel .hs-cached { display: flex; flex-direction: column; gap: 4px; }
#hs-panel .hs-badge { display: inline-block; padding: 2px 8px; border-radius: 10px; font-weight: 700; font-size: 12px;
  background: #2a2f3a; }
#hs-panel .hs-badge.llm { background: #5b3df5; color: #fff; }
#hs-panel .hs-badge.rules { background: #8a6d1f; color: #fff; }
#hs-panel .hs-badge.cache { background: #1f7a4d; color: #fff; }
`;

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  node.append(...children);
  return node;
}

function emit(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

// fetch + mesaj de eroare lizibil din răspunsurile backend-ului ({detail} la HTTPException, {errors} la 422 pe generate-show).
async function api(path, options) {
  let res;
  try {
    res = await fetch(`${API}${path}`, options);
  } catch (err) {
    throw new Error(`backend-ul nu răspunde la ${API} (${err.message})`);
  }
  let body = null;
  try { body = await res.json(); } catch { /* corp gol sau ne-JSON */ }
  if (!res.ok) {
    let msg = '';
    if (Array.isArray(body?.errors)) msg = body.errors.join('; ');
    else if (typeof body?.detail === 'string') msg = body.detail;
    else if (body?.detail) msg = JSON.stringify(body.detail);
    throw new Error(`HTTP ${res.status}${msg ? `: ${msg}` : ''}`);
  }
  return body;
}

function mountPanel() {
  if (document.getElementById('hs-panel')) return;
  document.head.append(el('style', {}, CSS));

  const photoInput = el('input', { type: 'file', accept: 'image/*' });
  const photoStatus = el('div', { class: 'hs-status' });
  const trackInput = el('input', { type: 'file', accept: '.mp3,.wav,.ogg,.flac,audio/*' });
  const trackStatus = el('div', { class: 'hs-status' });
  const promptBox = el('textarea', { maxlength: '300', placeholder: 'ex. techno întunecat, roșu, strobe pe drop' });
  const promptCount = el('span', { class: 'hs-muted' }, '0/300');
  const generateBtn = el('button', { type: 'button' }, 'Generează');
  const genStatus = el('div', { class: 'hs-status' });
  const cachedList = el('div', { class: 'hs-cached' });
  const offsetSlider = el('input', { type: 'range', min: '-150', max: '150', step: '5' });
  const offsetValue = el('span', { class: 'hs-muted' });
  const badge = el('span', { class: 'hs-badge' }, '—');
  const metaLine = el('div', { class: 'hs-muted' });

  const panel = el('aside', { id: 'hs-panel' },
    el('h2', {}, 'Hackstage'),
    el('section', {}, el('label', {}, '1. Poza scenei'), photoInput, photoStatus),
    el('section', {}, el('label', {}, '2. Melodia'), trackInput, trackStatus),
    el('section', {},
      el('div', { class: 'hs-row' }, el('label', {}, '3. Prompt'), promptCount),
      promptBox, generateBtn, genStatus),
    el('section', {}, el('label', {}, 'Prompturi salvate'), cachedList),
    el('section', {},
      el('div', { class: 'hs-row' }, el('label', {}, 'Offset sincronizare'), offsetValue),
      offsetSlider),
    el('section', {},
      el('div', { class: 'hs-row' }, el('label', {}, 'Generat de'), badge),
      metaLine),
  );
  document.body.append(panel);

  function setStatus(node, text, isError = false) {
    node.textContent = text;
    node.classList.toggle('err', isError);
  }

  function showGenerator(kind, meta = {}) {
    badge.textContent = GENERATOR_LABEL[kind] ?? kind ?? '—';
    badge.className = `hs-badge ${kind ?? ''}`;
    const parts = [];
    if (meta.latencyMs != null) parts.push(`${Math.round(meta.latencyMs)} ms`);
    if (meta.attempts != null) parts.push(`încercări: ${meta.attempts}`);
    if (meta.fallbackReason) parts.push(`fallback: ${meta.fallbackReason}`);
    metaLine.textContent = parts.join(' · ');
  }

  function refreshButtons() {
    const canGenerate = !state.busy && !!state.trackId;
    generateBtn.disabled = !canGenerate || !promptBox.value.trim();
    for (const b of cachedList.querySelectorAll('button')) b.disabled = !canGenerate;
  }

  // --- 1. Poza ---
  photoInput.addEventListener('change', async () => {
    const file = photoInput.files?.[0];
    if (!file) return;
    setStatus(photoStatus, 'se analizează poza…');
    const form = new FormData();
    form.append('file', file);
    try {
      const { sceneConfig, meta } = await api('/api/scene-from-photo', { method: 'POST', body: form });
      state.sceneId = sceneConfig.sceneId;
      emit('hs:scene', sceneConfig);
      showGenerator(meta?.generator, meta);
      setStatus(photoStatus, `scena „${sceneConfig.sceneId}” (${sceneConfig.stageType})`);
    } catch (err) {
      setStatus(photoStatus, err.message, true);
    }
  });

  // --- 2. Melodia ---
  trackInput.addEventListener('change', async () => {
    const file = trackInput.files?.[0];
    if (!file) return;
    const ext = (file.name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();
    setStatus(trackStatus, 'se analizează melodia…');
    state.busy = true;
    refreshButtons();
    const form = new FormData();
    form.append('file', file);
    try {
      const showCues = await api('/api/analyze-track', { method: 'POST', body: form });
      state.trackId = showCues.trackId;
      emit('hs:track', { trackId: showCues.trackId, audioUrl: `${API}/media/${showCues.trackId}${ext}` });
      emit('hs:show', showCues);
      showGenerator('rules');
      setStatus(trackStatus, `„${showCues.trackId}” · ${Math.round(showCues.bpm)} BPM · ${showCues.durationSec.toFixed(0)} s · ${showCues.sections.length} secțiuni`);
      await loadCached();
    } catch (err) {
      setStatus(trackStatus, err.message, true);
    } finally {
      state.busy = false;
      refreshButtons();
    }
  });

  // --- 3. Prompt + Generează ---
  async function generate(prompt) {
    if (state.busy || !state.trackId) return;
    state.busy = true;
    refreshButtons();
    setStatus(genStatus, 'se generează show-ul…');
    try {
      const { showCues, meta } = await api('/api/generate-show', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackId: state.trackId, sceneId: state.sceneId, prompt }),
      });
      emit('hs:show', showCues);
      showGenerator(meta.generator, meta);
      setStatus(genStatus, `show nou: ${showCues.cues.length} cue-uri`);
      await loadCached();
    } catch (err) {
      setStatus(genStatus, err.message, true);
    } finally {
      state.busy = false;
      refreshButtons();
    }
  }

  promptBox.addEventListener('input', () => {
    promptCount.textContent = `${promptBox.value.length}/300`;
    refreshButtons();
  });
  generateBtn.addEventListener('click', () => generate(promptBox.value.trim()));

  // --- 4. Prompturi din cache ---
  async function loadCached() {
    if (!state.trackId) return;
    try {
      const { prompts } = await api(`/api/generate-show/cached?trackId=${encodeURIComponent(state.trackId)}`);
      cachedList.replaceChildren(...prompts.map((p) => {
        const b = el('button', { type: 'button', title: p }, p.length > 60 ? `${p.slice(0, 57)}…` : p);
        b.addEventListener('click', () => {
          promptBox.value = p;
          promptCount.textContent = `${p.length}/300`;
          generate(p);
        });
        return b;
      }));
      if (!prompts.length) cachedList.replaceChildren(el('span', { class: 'hs-muted' }, 'niciunul încă'));
    } catch (err) {
      cachedList.replaceChildren(el('span', { class: 'hs-status err' }, err.message));
    }
    refreshButtons();
  }

  // --- 5. Offset (ținut minte în localStorage: valoarea reglată în sală rămâne după reload) ---
  const stored = Number(localStorage.getItem(OFFSET_KEY));
  if (localStorage.getItem(OFFSET_KEY) !== null && Number.isFinite(stored)) setUserOffsetMs(clampOffset(stored));
  const syncOffset = () => {
    const ms = Math.round(getUserOffsetMs());
    offsetSlider.value = String(clampOffset(ms));
    offsetValue.textContent = `${ms > 0 ? '+' : ''}${ms} ms`;
    localStorage.setItem(OFFSET_KEY, String(ms));
  };
  offsetSlider.addEventListener('input', () => {
    setUserOffsetMs(Number(offsetSlider.value));
    syncOffset();
  });
  // Tastele , . / din main.js schimbă offset-ul direct în audioEngine: keyup vine după keydown-ul lor.
  window.addEventListener('keyup', (e) => {
    if (e.key === ',' || e.key === '.' || e.key === '/') syncOffset();
  });
  syncOffset();

  // --- Erori din main.js (ex. audioUrl care nu se poate încărca) ---
  window.addEventListener('hs:error', (e) => {
    const { source, message } = e.detail ?? {};
    const target = source === 'track' ? trackStatus : source === 'scene' ? photoStatus : genStatus;
    setStatus(target, message || 'eroare necunoscută (vezi consola)', true);
  });

  cachedList.replaceChildren(el('span', { class: 'hs-muted' }, 'încarcă întâi o melodie'));
  refreshButtons();
}

mountPanel();
