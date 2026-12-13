// Interfața Next Stage peste scenă (D5, refăcută pentru demo): brand stânga sus, Play + preset de cameră sus,
// Export + setări dreapta sus, upload-uri în dreapta (ui/uploads.js), bara de prompt jos. Doar DOM + fetch.
// Emite pe window:
//   'hs:scene' {detail: sceneConfig}
//   'hs:track' {detail: {trackId, audioUrl}}   — înainte de primul 'hs:show' pentru melodia nouă
//   'hs:show'  {detail: showCues}
// Secțiunea Export (D6): video (export/recorder.js) + captură PNG; cue-uri pentru console (USITT ASCII .asc) din show-ul curent.
// Ascultă 'hs:error' {detail: {source: 'track' | 'scene' | 'show', message}} (emis de main.js) și îl afișează.
// Se montează singur la import (`import './ui/panel.js'` în main.js).
// Demo fără dialog de fișiere: ?track=<trackId>&scene=<sceneId> încarcă melodia și scena din cache-ul backend-ului.
// Tasta U ascunde / arată toată interfața (pentru peretele LED). Emite și 'hs:camera', 'hs:quality',
// 'hs:export-camera', 'hs:backdrop' (ascultate de main.js).
import { setUserOffsetMs, getUserOffsetMs, getTrackDuration, getPlaybackPosition } from '../engine/audioEngine.js';
import { exportVideo, exportPng, cancelExport, pickMimeType, downloadBlob } from '../export/recorder.js';
import { usittAscii } from '../export/cuesheet.js';
import { createPromoSection } from '../promo/promoPanel.js';
import { el as h, icon, popover, isTyping, fmtTime } from './dom.js';
import { logoMark } from './logo.js';
import { typewriterPlaceholder } from './typewriter.js';
import { createExportDialog } from './exportDialog.js';
import { EXPORT_SIZES } from '../engine/exportInterface.js';
import { createUploadsRail } from './uploads.js';
import { runPreloader, shouldShowPreloader } from './preloader.js';
import '@fontsource/montserrat/500.css';
import '@fontsource/montserrat/600.css';
import '@fontsource/montserrat/800.css';
import '@fontsource/montserrat/900.css';
import './theme.css';
import './ui.css';

// Dev (npm run dev): back-end-ul local. Build (Vercel): back-end-ul de pe Render. VITE_API_BASE le suprascrie pe amândouă.
const API = (import.meta.env.VITE_API_BASE || (import.meta.env.DEV ? 'http://localhost:8000' : 'https://hackstage-02b4.onrender.com')).replace(/\/+$/, '');
const DEFAULT_SCENE_ID = 'halo-demo'; // sceneId-ul mock-ului; backend-ul cade pe paleta implicită dacă nu are scena
const GENERATOR_LABEL = { llm: 'AI', rules: 'reguli', cache: 'cache' };
const FALLBACK_TEXT = {
  timeout: 'AI-ul n-a răspuns la timp', no_api_key: 'lipsește cheia API', llm_error: 'eroare API sau limită de apeluri',
  invalid_json: 'răspuns AI invalid', schema_invalid: 'răspuns AI invalid',
};
// Backend-ul se oprește singur după ~25 s (HS_LLM_TOTAL_S) cu show din reguli; marja acoperă rețeaua.
const GEN_TIMEOUT_MS = 35000;
const OFFSET_KEY = 'hs:offsetMs';
const CAMERA_KEY = 'ns:cameraPreset';
// Presetările de cameră (id → main.js: unghi fix pe portal / pe scena clasică, sau camera cinematică).
const CAMERA_PRESETS = [
  { id: 'free', label: 'Liberă', sub: 'o miști cu mouse-ul' },
  { id: 'cinematic', label: 'Cinematică', sub: 'taie pe secțiuni și drop-uri' },
  { id: 'audience', label: 'Din public' },
  { id: 'three-quarter', label: 'Trei sferturi' },
  { id: 'close', label: 'Aproape de portal' },
  { id: 'side', label: 'Lateral' },
  { id: 'top', label: 'De sus' },
];
const clampOffset = (ms) => Math.max(-150, Math.min(150, Math.round(ms)));

const DEFAULT_TRACK_ID = 'demo'; // public/demo.mp3, încărcat de main.js la primul Play
const params0 = new URLSearchParams(location.search);
const state = {
  trackId: null, sceneId: DEFAULT_SCENE_ID, busy: false, exporting: false, show: null,
  rulesShow: null,       // show-ul din reguli al melodiei (butonul de comparație „fără AI”)
  generating: false,     // cerere generate-show în curs (NU blochează butoanele din cache)
  genSeq: 0, genAbort: null,
  cachedInfo: new Map(), // prompt → {latencyMs, model} ale generării AI originale
};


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
  if (document.querySelector('.ns-dock')) return;
  if (shouldShowPreloader(params0)) runPreloader(); // intro ≤ 2,8 s, se sare cu click/tastă

  const photoInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const photoStatus = h('div', { class: 'ns-status' });
  const trackInput = h('input', { type: 'file', accept: '.mp3,.wav,.ogg,.flac,audio/*', hidden: true });
  const trackStatus = h('div', { class: 'ns-status' }, 'Încarcă melodia show-ului: o analizăm pe beat-uri și secțiuni.');
  // --- Dock de prompt (jos): bară lungă, idei care se scriu singure, buton de trimis, prompturi salvate ---
  const promptBox = h('input', { type: 'text', maxlength: '300', 'aria-label': 'Promptul show-ului', autocomplete: 'off', spellcheck: 'false' });
  const promptCount = h('span', { class: 'ns-count', hidden: true }, '0/300');
  const generateBtn = h('button', { type: 'submit', class: 'ns-send', title: 'Generează show-ul (Enter)', 'aria-label': 'Generează show-ul' }, icon('send'));
  const genStatus = h('div', { class: 'ns-status', role: 'status', 'aria-live': 'polite' });
  const cachedList = h('div', { class: 'ns-menu ns-glass ns-saved-menu', role: 'menu' });
  const savedBtn = h('button', { type: 'button', class: 'ns-icon-btn ns-saved-btn', title: 'Prompturi salvate (merg și offline)', 'aria-label': 'Prompturi salvate' }, icon('bookmark'));
  const attachBtn = h('button', { type: 'button', class: 'ns-icon-btn', title: 'Atașează melodie, inspirații, fundal', 'aria-label': 'Atașează' }, icon('plus'));
  const attachMenu = h('div', { class: 'ns-menu ns-glass ns-attach-menu', role: 'menu' });
  const chips = h('div', { class: 'ns-chips' });
  const bar = h('form', { class: 'ns-bar ns-glass', autocomplete: 'off' }, attachBtn, chips, promptBox, promptCount, savedBtn, generateBtn);
  const badge = h('span', { class: 'ns-gen', title: 'Cine a scris show-ul care rulează' }, 'demo');
  const metaLine = h('span', { class: 'ns-gen-meta' });
  const dock = h('div', { class: 'ns-dock ns-ui' },
    h('div', { class: 'ns-dock-meta' }, badge, metaLine, genStatus),
    attachMenu, cachedList, bar);
  // --- Setări (rotița din dreapta sus): offset, complexitate, calitate, interfață, taste ---
  const offsetSlider = h('input', { type: 'range', min: '-150', max: '150', step: '5', class: 'ns-range', 'aria-label': 'Offset sincronizare (ms)' });
  const offsetValue = h('b', { class: 'ns-set-value' });
  const offsetReset = h('button', { type: 'button', class: 'ns-btn ns-btn--sm', title: 'Înapoi la 0 ms (tasta /)' }, '0');
  // Complexitatea luminilor: show-ul complet e Intens; nivelurile mai mici doar opresc straturi. Instantaneu, fără
  // regenerare; rămâne activ și în timpul exportului (se aplică imediat). main.js ascultă hs:complexity.
  const LEVEL_LABELS = [['simplu', 'Simplu'], ['mediu', 'Mediu'], ['intens', 'Intens']];
  const urlLevel = new URLSearchParams(location.search).get('complexity');
  let level = LEVEL_LABELS.some(([v]) => v === urlLevel) ? urlLevel : 'intens';
  const levelSeg = h('div', { class: 'ns-seg', role: 'radiogroup', 'aria-label': 'Complexitate lumini' });
  const levelBtns = LEVEL_LABELS.map(([value, label]) => h('button', { type: 'button', role: 'radio', 'data-level': value }, label));
  levelSeg.append(...levelBtns);
  const markLevel = () => levelBtns.forEach((b) => b.classList.toggle('is-on', b.dataset.level === level));
  levelBtns.forEach((b) => b.addEventListener('click', () => {
    level = b.dataset.level;
    markLevel();
    emit('hs:complexity', { level });
  }));
  markLevel();
  // Calitatea grafică (aceleași presetări ca tasta P): main.js ascultă hs:quality {name}.
  const QUALITY = [['high', 'Înaltă'], ['medium', 'Medie'], ['low', 'Rapidă']];
  const qualitySeg = h('div', { class: 'ns-seg', role: 'radiogroup', 'aria-label': 'Calitate grafică' });
  const qualityBtns = QUALITY.map(([v, label]) => h('button', { type: 'button', role: 'radio', 'data-q': v, onclick: () => { emit('hs:quality', { name: v }); markQuality(v); } }, label));
  qualitySeg.append(...qualityBtns);
  const markQuality = (v = window.__hs?.quality) => qualityBtns.forEach((b) => b.classList.toggle('is-on', b.dataset.q === v));
  const uiBtn = h('button', { type: 'button', class: 'ns-btn ns-btn--block', onclick: () => { settings.close(); togglePanel(); } }, 'Ascunde interfața', h('kbd', {}, 'U'));
  const KEYS = [['Spațiu', 'play / pauză'], ['R', 'de la început'], ['← →', '±2 s'], ['C', 'camera cinematică'], ['1–4', 'unghiuri fixe'],
    [', . /', 'offset −10 / +10 / 0 ms'], ['E', 'export'], ['U', 'ascunde interfața'], ['P', 'calitate'], ['H', 'HUD tehnic']];
  const setRow = (label, value, ...controls) => h('div', { class: 'ns-set' },
    h('div', { class: 'ns-set-head' }, h('p', { class: 'ns-label' }, label), value), ...controls);
  const settingsBtn = h('button', { type: 'button', class: 'ns-icon-btn', title: 'Setări', 'aria-label': 'Setări' }, icon('gear'));
  const settingsPanel = h('div', { class: 'ns-menu ns-glass ns-settings', role: 'dialog', 'aria-label': 'Setări' },
    h('p', { class: 'ns-keyword ns-settings-kw' }, 'Setari'),
    setRow('Offset sincronizare', offsetValue, h('div', { class: 'ns-set-line' }, offsetSlider, offsetReset),
      h('p', { class: 'ns-muted' }, 'Reglează pe boxele sălii: luminile mai devreme (−) sau mai târziu (+).')),
    setRow('Complexitate lumini', null, levelSeg),
    setRow('Calitate grafică', null, qualitySeg),
    uiBtn,
    h('details', { class: 'ns-keys' }, h('summary', { class: 'ns-label' }, 'Taste'),
      h('dl', {}, ...KEYS.flatMap(([k, d]) => [h('dt', {}, k), h('dd', {}, d)]))));
  const settings = popover(settingsBtn, settingsPanel, { onOpen: () => markQuality() });

  // --- Upload-uri (dreapta): melodie, inspirații, teren + cer, poza scenei ---
  const rail = createUploadsRail({
    trackStatus,
    photoStatus,
    pickTrack: () => trackInput.click(),
    pickPhoto: () => photoInput.click(),
    onPalette: (colors) => addToPrompt(`culori din inspirație: ${colors.join(', ')}`),
    onBackdrop: (url) => {
      emit('hs:backdrop', { url }); // main.js: imaginea din spatele scenei (doar front-end, intră și în export)
      toast(url ? 'fundal nou în spatele scenei' : 'fundalul a fost scos');
    },
    onInspirations: (n, thumb) => { state.inspo = { n, thumb }; renderChips(); },
    onScreenVideo: (url) => {
      emit('hs:screen-video', { url }); // main.js: clipul pe ecranele LED (doar front-end)
      toast(url ? 'clipul rulează pe ecrane' : 'ecranele revin la conținutul generat');
    },
    onScreenMode: (mode) => emit('hs:screen-mode', { mode }),
  });
  rail.trackFile = (file) => uploadTrack(file);
  rail.photoFile = (file) => uploadPhoto(file);
  // main.js pune window.__hs.venue după importul panoului: starea Portal se citește într-un microtask.
  rail.setVenue(params0.get('venue') !== 'none' && !['scene', 'beamtest', 'debug', 'cam'].some((k) => params0.has(k)));
  queueMicrotask(() => rail.setVenue(!!window.__hs?.venue));
  const toastEl = h('div', { class: 'ns-toast ns-glass ns-ui', role: 'status', 'aria-live': 'polite', hidden: true });
  const topRight = h('div', { class: 'ns-topright ns-ui' }, settingsBtn, settingsPanel);
  document.body.append(buildBrand(), buildTransport(), topRight, rail.node, toastEl, dock, photoInput, trackInput);
  // Mesaj scurt în dreapta sus (rezultatul exportului, al capturii…). Ascunderea întârziată e UI, nu timing de show.
  let toastTimer = 0;
  function toast(text, isError = false) {
    toastEl.textContent = text;
    toastEl.classList.toggle('is-err', isError);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, isError ? 9000 : 5000);
  }

  // Bara de prompt: Enter / butonul de trimis = Generează; ideile se scriu singure cât bara e liberă.
  typewriterPlaceholder(promptBox);
  bar.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!generateBtn.disabled) generate(promptBox.value.trim());
  });
  const savedMenu = popover(savedBtn, cachedList);
  const attach = popover(attachBtn, attachMenu);
  const photoMenuItem = h('button', { type: 'button', role: 'menuitem', onclick: () => { attach.close(); rail.open(); if (!window.__hs?.venue) photoInput.click(); } },
    icon('stage'), 'Poza scenei', h('span', { class: 'ns-menu-sub' }, 'doar pe scena clasică'));
  attachMenu.append(
    h('div', { class: 'ns-menu-title ns-label' }, 'Atașează'),
    h('button', { type: 'button', role: 'menuitem', onclick: () => { attach.close(); trackInput.click(); } }, icon('music'), 'Melodie', h('span', { class: 'ns-menu-sub' }, 'mp3 · wav · ogg · flac')),
    h('button', { type: 'button', role: 'menuitem', onclick: () => { attach.close(); rail.open(); rail.node.querySelector('[data-k="inspo"] .ns-drop')?.click(); } }, icon('image'), 'Inspirații', h('span', { class: 'ns-menu-sub' }, 'culori pentru prompt')),
    h('button', { type: 'button', role: 'menuitem', onclick: () => { attach.close(); rail.open(); rail.node.querySelector('[data-k="backdrop"] .ns-drop')?.click(); } }, icon('landscape'), 'Teren + cer', h('span', { class: 'ns-menu-sub' }, 'fundalul scenei')),
    photoMenuItem,
  );
  // Fișiere trase oriunde peste aplicație: audio → melodie, imagine → inspirație.
  window.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); bar.classList.add('is-drop'); } });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) bar.classList.remove('is-drop'); });
  window.addEventListener('drop', (e) => {
    bar.classList.remove('is-drop');
    const files = [...(e.dataTransfer?.files ?? [])];
    if (!files.length) return;
    e.preventDefault();
    const audio = files.find((f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac)$/i.test(f.name));
    if (audio) uploadTrack(audio);
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length) { rail.open(); rail.addInspirations(images); }
  });

  function addToPrompt(text) {
    const cur = promptBox.value.trim();
    const next = cur ? `${cur}; ${text}` : text;
    promptBox.value = next.slice(0, 300);
    promptBox.dispatchEvent(new Event('input'));
    promptBox.focus();
  }
  // Chip-urile din bară: ce e atașat acum (melodia, inspirațiile). Click = deschide bara de upload-uri.
  function renderChips() {
    const list = [];
    if (state.trackLabel) list.push(h('button', { type: 'button', class: 'ns-chip', title: state.trackLabel, onclick: () => rail.open() }, icon('music'), h('span', {}, state.trackLabel)));
    if (state.inspo?.n) list.push(h('button', { type: 'button', class: 'ns-chip', title: 'Inspirații', onclick: () => rail.open() }, h('img', { src: state.inspo.thumb, alt: '' }), h('span', {}, `${state.inspo.n} inspirați${state.inspo.n === 1 ? 'e' : 'i'}`)));
    chips.replaceChildren(...list);
  }

  function setStatus(node, text, isError = false) {
    node.textContent = text;
    node.classList.toggle('err', isError);
    node.classList.toggle('is-err', isError);
  }

  // kind = meta.generator (cum a fost servit); show = showCues (showCues.generator.kind = cine l-a scris).
  // Un show AI din cache apare ca „AI · din cache”, cu latența generării originale, nu ca „cache 20 ms”.
  function showGenerator(kind, meta = {}, show = null) {
    const fromCacheAi = kind === 'cache' && show?.generator?.kind === 'llm';
    badge.textContent = fromCacheAi ? 'AI · din cache' : (GENERATOR_LABEL[kind] ?? kind ?? 'demo');
    badge.className = `ns-gen ${fromCacheAi ? 'llm' : (kind ?? '')}`;
    const parts = [];
    if (fromCacheAi) {
      const orig = state.cachedInfo.get(show.generator.prompt);
      if (orig?.latencyMs != null) parts.push(`generat de AI în ${(orig.latencyMs / 1000).toFixed(1)} s`);
      if (orig?.model ?? meta.model) parts.push(orig?.model ?? meta.model);
      if (meta.latencyMs != null) parts.push(`redat din cache în ${Math.round(meta.latencyMs)} ms`);
    } else {
      if (meta.latencyMs != null) parts.push(`${Math.round(meta.latencyMs)} ms`);
      if (meta.model && kind === 'llm') parts.push(meta.model);
      if (meta.attempts != null) parts.push(`încercări: ${meta.attempts}`);
      if (meta.fallbackReason) parts.push(`fallback: ${FALLBACK_TEXT[meta.fallbackReason] ?? meta.fallbackReason}`);
    }
    metaLine.textContent = parts.join(' · ');
  }

  function refreshButtons() {
    const canGenerate = !state.busy && !!state.trackId;
    generateBtn.disabled = !canGenerate || state.generating || !promptBox.value.trim();
    bar.classList.toggle('is-busy', state.generating);
    generateBtn.title = !state.trackId ? 'Încarcă întâi o melodie (+)' : state.generating ? 'AI-ul generează…' : 'Generează show-ul (Enter)';
    // Prompturile salvate și „fără AI” rămân active și cât timp o generare live e în curs: o înlocuiesc.
    for (const b of cachedList.querySelectorAll('button')) b.disabled = !canGenerate;
    photoInput.disabled = state.exporting;
    trackInput.disabled = state.exporting || state.busy;
    rail.setBusy({ exporting: state.exporting, trackBusy: state.busy });
    // „melodie încărcată” = urcată din panou sau demo.mp3 deja decodat de main.js (după primul Play)
    const hasTrack = !!state.trackId || getTrackDuration() > 0;
    // un show nou ar schimba exportul din mers: video blocat cât se generează
    exportUi?.refresh({ canVideo: !(state.exporting || state.busy || state.generating || !hasTrack), canAsc: !!state.show });
    promoSection?.refresh();
  }
  let promoSection = null; // Show Promo, montată mai jos, în fereastra de export (fila Teaser)
  let exportUi = null;

  // --- 1. Poza (doar pe scena clasică; pe Portal cardul explică de ce nu are efect) ---
  photoInput.addEventListener('change', () => {
    const file = photoInput.files?.[0];
    photoInput.value = '';
    if (file) uploadPhoto(file);
  });
  async function uploadPhoto(file) {
    if (window.__hs?.venue || state.exporting) return;
    setStatus(photoStatus, 'se analizează poza…');
    const form = new FormData();
    form.append('file', file);
    try {
      const { sceneConfig, meta } = await api('/api/scene-from-photo', { method: 'POST', body: form });
      state.sceneId = sceneConfig.sceneId;
      emit('hs:scene', sceneConfig);
      showGenerator(meta?.generator, meta);
      setStatus(photoStatus, `scena „${sceneConfig.sceneId}” (${sceneConfig.stageType})`);
      rail.setPhotoLoaded(true);
    } catch (err) {
      setStatus(photoStatus, err.message, true);
    }
  }

  // --- 2. Melodia ---
  trackInput.addEventListener('change', () => {
    const file = trackInput.files?.[0];
    trackInput.value = '';
    if (file) uploadTrack(file);
  });
  async function uploadTrack(file) {
    if (state.busy || state.exporting) return;
    const ext = (file.name.match(/\.[^.]+$/)?.[0] ?? '').toLowerCase();
    setStatus(trackStatus, 'se analizează melodia…');
    state.busy = true;
    refreshButtons();
    const form = new FormData();
    form.append('file', file);
    try {
      const showCues = await api('/api/analyze-track', { method: 'POST', body: form });
      await useTrack(showCues, `${API}/media/${showCues.trackId}${ext}`);
    } catch (err) {
      setStatus(trackStatus, err.message, true);
    } finally {
      state.busy = false;
      refreshButtons();
    }
  }

  // Melodie nouă (upload sau ?track=): show-ul din reguli devine și referința „fără AI”.
  async function useTrack(showCues, audioUrl) {
    supersedeGeneration();
    state.trackId = showCues.trackId;
    state.rulesShow = showCues;
    emit('hs:track', { trackId: showCues.trackId, audioUrl });
    emit('hs:show', showCues);
    showGenerator('rules');
    setStatus(trackStatus, `„${showCues.trackId}” · ${Math.round(showCues.bpm)} BPM · ${fmtTime(showCues.durationSec)} · ${showCues.sections.length} secțiuni`);
    state.trackLabel = `${showCues.trackId} · ${Math.round(showCues.bpm)} BPM`;
    rail.setTrackLoaded(true);
    renderChips();
    await loadCached();
  }

  // --- 3. Prompt + Generează ---
  // O singură generare contează: cea mai nouă. Una nouă (sau un prompt salvat, sau „fără AI”) o anulează pe cea veche;
  // răspunsul întârziat al celei vechi se ignoră. Backend-ul poate termina totuși apelul (se plătește, nu se vede).
  function supersedeGeneration() {
    state.genSeq += 1;
    state.genAbort?.abort();
    state.genAbort = null;
    state.generating = false;
  }

  async function generate(prompt) {
    if (state.busy || !state.trackId) return;
    supersedeGeneration();
    const seq = state.genSeq;
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, GEN_TIMEOUT_MS); // timeout de rețea, nu timing de show
    state.genAbort = ctrl;
    state.generating = true;
    refreshButtons();
    setStatus(genStatus, state.cachedInfo.has(prompt) ? 'încarc show-ul salvat…' : 'AI-ul generează show-ul (5–25 s)…');
    try {
      const { showCues, meta } = await api('/api/generate-show', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trackId: state.trackId, sceneId: state.sceneId, prompt }),
        signal: ctrl.signal,
      });
      if (seq !== state.genSeq) return; // între timp s-a cerut alt show
      emit('hs:show', showCues);
      showGenerator(meta.generator, meta, showCues);
      if (meta.generator === 'rules') {
        const why = FALLBACK_TEXT[meta.fallbackReason] ?? meta.fallbackReason ?? 'AI indisponibil';
        setStatus(genStatus, `${why}: show GENERIC din reguli, promptul NU a fost aplicat`, true);
      } else {
        setStatus(genStatus, `show nou: ${showCues.cues.length} cue-uri`);
        await loadCached();
      }
    } catch (err) {
      if (seq !== state.genSeq) return; // anulat de o cerere mai nouă: nimic de afișat
      setStatus(genStatus, timedOut
        ? `AI-ul n-a răspuns în ${GEN_TIMEOUT_MS / 1000} s; show-ul curent rămâne. Încearcă un prompt salvat.`
        : err.message, true);
    } finally {
      clearTimeout(timer);
      if (seq === state.genSeq) {
        state.generating = false;
        state.genAbort = null;
        refreshButtons();
      }
    }
  }

  promptBox.addEventListener('input', () => {
    promptCount.textContent = `${promptBox.value.length}/300`;
    promptCount.hidden = promptBox.value.length < 200; // contorul apare doar aproape de limită
    refreshButtons();
  });

  // --- 4. Prompturi din cache ---
  async function loadCached() {
    if (!state.trackId) return;
    try {
      const { prompts, items = [] } = await api(`/api/generate-show/cached?trackId=${encodeURIComponent(state.trackId)}`);
      for (const it of items) state.cachedInfo.set(it.prompt, { latencyMs: it.latencyMs, model: it.model });
      // Comparația „fără AI”: același track, show-ul din reguli (paleta implicită, ignoră orice prompt).
      const rulesBtn = h('button', { type: 'button', role: 'menuitem', class: 'ns-rules-btn', title: 'Show-ul din reguli, fără AI: referință pentru comparație' },
        'Fără AI (doar reguli): comparație');
      rulesBtn.addEventListener('click', () => {
        if (!state.rulesShow) return;
        savedMenu.close();
        supersedeGeneration();
        emit('hs:show', state.rulesShow);
        showGenerator('rules');
        setStatus(genStatus, 'show din reguli, fără AI: aceleași secțiuni, efecte fixe pe tipul secțiunii');
        refreshButtons();
      });
      cachedList.replaceChildren(h('div', { class: 'ns-menu-title ns-label' }, 'Prompturi salvate · merg și fără internet'), ...prompts.map((p) => {
        const b = h('button', { type: 'button', role: 'menuitem', title: p }, p);
        b.addEventListener('click', () => {
          savedMenu.close();
          promptBox.value = p;
          promptCount.textContent = `${p.length}/300`;
          generate(p);
        });
        return b;
      }), rulesBtn);
      if (!prompts.length) cachedList.append(h('div', { class: 'ns-menu-title ns-muted' }, 'niciun prompt salvat încă'));
      if (prompts.length) savedBtn.dataset.count = String(prompts.length);
      else delete savedBtn.dataset.count;
    } catch (err) {
      cachedList.replaceChildren(h('div', { class: 'ns-menu-title ns-status is-err' }, err.message));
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
  offsetReset.addEventListener('click', () => { setUserOffsetMs(0); syncOffset(); });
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

  // --- 6. Export (D6) ---
  const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  // Play / spațiu / R / săgețile din main.js ar opri sau muta redarea în mijlocul exportului:
  // le blochez în faza de captură (window, capture = înaintea listener-elor din main.js).
  const blockKeys = (e) => {
    if (!state.exporting || e.target.closest?.('input, textarea')) return;
    e.stopImmediatePropagation();
    if (e.key === ' ') e.preventDefault();
  };
  window.addEventListener('keydown', blockKeys, true);
  const playBtn = document.getElementById('play');

  // Un singur drum de export: video întreg (fila Video) sau teaser (fila Teaser, Show Promo: segment + format).
  // Fereastra se închide la pornire (scena rămâne vizibilă); progresul e pe butonul din dreapta sus.
  async function runExport(opts, statusNode = exportUi.status) {
    if (state.exporting) return;
    state.exporting = true;
    state.busy = true;
    if (playBtn) playBtn.disabled = true;
    exportUi.setExporting(true);
    exportUi.close();
    refreshButtons();
    const mime = pickMimeType();
    setStatus(statusNode, `pornesc exportul (${mime ?? 'fără MediaRecorder'})…`);
    try {
      const r = await exportVideo({
        trackId: state.trackId ?? DEFAULT_TRACK_ID,
        ...opts,
        onProgress: (sec, total) => {
          setStatus(statusNode, `înregistrez ${fmt(sec)} / ${fmt(total)} · nu schimba tab-ul`);
          exportUi.setProgress(sec, total);
        },
      });
      const msg = `salvat „${r.filename}” · ${(r.bytes / 1048576).toFixed(1)} MB · ${r.recordedSec.toFixed(1)} s înregistrate`;
      setStatus(statusNode, msg);
      toast(msg);
    } catch (err) {
      console.error('export', err);
      const msg = err.cancelled ? 'export anulat' : `export eșuat: ${err.message}`;
      setStatus(statusNode, msg, !err.cancelled);
      toast(msg, !err.cancelled);
    } finally {
      state.exporting = false;
      state.busy = false;
      if (playBtn) playBtn.disabled = false;
      exportUi.setExporting(false);
      refreshButtons();
    }
  }

  // --- Show Promo: artist + dată + loc + stil + avatar → teaser 9:16 / 16:9 (src/promo/) ---
  promoSection = createPromoSection({
    el,
    setStatus,
    generate: (prompt) => {
      promoBox(prompt);
      return generate(prompt);
    },
    getShow: () => state.show,
    exportTeaser: (opts, node) => runExport(opts, node),
    isBusy: () => state.busy || state.exporting || state.generating || !state.trackId,
  });
  exportUi = createExportDialog({
    promoNode: promoSection.node,
    getInfo: () => ({ durationSec: getTrackDuration(), mime: pickMimeType(), name: state.trackId ?? DEFAULT_TRACK_ID }),
    onVideo: ({ format, camera }) => {
      emit('hs:export-camera', { mode: camera }); // main.js: cinematică sau unghiul curent în timpul exportului
      const tid = state.trackId ?? DEFAULT_TRACK_ID;
      runExport(format === '9:16' ? { size: EXPORT_SIZES['9:16'], filename: `${tid}-9x16` } : {});
    },
    onCancel: () => cancelExport(),
    onPng: () => exportPngNow(),
    onAsc: () => exportAscNow(),
  });
  topRight.prepend(exportUi.button);
  document.body.append(exportUi.overlay);
  window.addEventListener('keydown', (e) => { // E = fereastra de export
    if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'e' || e.key === 'E') exportUi.button.click();
  });
  // Promptul presetului apare în caseta de prompt: se vede ce i-a cerut aplicația AI-ului.
  function promoBox(prompt) {
    promptBox.value = prompt;
    promptCount.textContent = `${prompt.length}/300`;
  }

  async function exportPngNow() {
    exportUi.close(); // captura e după randare: fereastra nu apare în ea (canvas-ul nu conține DOM), dar așa se vede cadrul
    try {
      const r = await exportPng({ trackId: state.trackId ?? DEFAULT_TRACK_ID });
      toast(`captură salvată „${r.filename}” · ${(r.bytes / 1024).toFixed(0)} KB`);
    } catch (err) {
      toast(`captura PNG a eșuat: ${err.message}`, true);
    }
  }
  // Cue sheet-ul = show-ul care rulează acum (ultimul hs:show: reguli, AI sau cache), nu cel din reguli
  // de pe backend. Show-ul mock de la pornire nu trece prin hs:show, deci butonul așteaptă o melodie.
  window.addEventListener('hs:show', (e) => {
    if (Array.isArray(e.detail?.cues)) state.show = e.detail;
    refreshButtons();
  });
  function exportAscNow() {
    if (!state.show) return;
    try {
      const name = `${state.show.trackId ?? state.trackId ?? DEFAULT_TRACK_ID}-cues.asc`;
      const text = usittAscii(state.show);
      downloadBlob(new Blob([text], { type: 'text/plain' }), name);
      const gen = GENERATOR_LABEL[state.show.generator?.kind] ?? state.show.generator?.kind ?? '?';
      const n = (text.match(/\r\nCue /g) ?? []).length;
      setStatus(exportUi.status, `cue-uri salvate „${name}” · ${n} cue-uri de consolă · ${gen}`);
    } catch (err) {
      setStatus(exportUi.status, `export .asc eșuat: ${err.message}`, true);
    }
  }

  // Butonul de export se activează și după primul Play pe demo.mp3 (main.js îl decodează atunci).
  window.addEventListener('pointerup', refreshButtons);
  window.addEventListener('pointermove', refreshButtons); // decodarea se termină după click; ieftin (doar proprietăți DOM)
  window.addEventListener('keyup', refreshButtons);
  window.addEventListener('hs:track', refreshButtons);

  // --- 7. Ascunde panoul (U sau butonul din antet): scena pe tot ecranul pe peretele LED ---
  const togglePanel = () => { document.body.classList.toggle('ns-ui-hidden'); };
  window.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input, textarea, .lil-gui') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'u' || e.key === 'U') togglePanel();
  });

  // --- Brand (stânga sus): semnul + NEXT STAGE + „by DART” (Amsterdam Two) ---
  function buildBrand() {
    return h('div', { class: 'ns-brand ns-glass ns-ui', 'aria-label': 'Next Stage by DART' },
      logoMark(30), h('span', { class: 'ns-brand-word' }, 'NEXT STAGE'), h('span', { class: 'ns-brand-by ns-keyword' }, 'by DART'));
  }

  // --- Transport (centru sus): Play (butonul #play din index.html, condus de main.js) + timp + preset de cameră ---
  // Presetul se trimite ca hs:camera {preset, apply}; main.js îl aplică la alegere și la fiecare Play.
  function buildTransport() {
    const play = document.getElementById('play') ?? h('button', { id: 'play', type: 'button' });
    play.className = 'ns-play';
    play.replaceChildren(icon('play', 'ns-icon ns-i-play'), icon('pause', 'ns-icon ns-i-pause'));
    play.title = 'Play / pauză (spațiu)';
    play.setAttribute('aria-label', 'Play');
    const time = h('span', { class: 'ns-time', 'aria-label': 'Poziția în melodie' });
    const camName = h('span', { class: 'ns-cam-name' });
    const camBtn = h('button', { type: 'button', class: 'ns-btn ns-cam-btn', title: 'Presetare de cameră: pornește odată cu Play' },
      icon('camera'), camName, icon('chevronDown'));
    const camMenu = h('div', { class: 'ns-menu ns-glass', role: 'menu' }, h('div', { class: 'ns-menu-title ns-label' }, 'Cameră la Play'));
    const menu = popover(camBtn, camMenu);
    const items = CAMERA_PRESETS.map((p) => h('button', {
      type: 'button', role: 'menuitemradio', 'data-id': p.id,
      onclick: () => { setPreset(p.id, true); menu.close(); },
    }, p.label, p.sub ? h('span', { class: 'ns-menu-sub' }, p.sub) : null));
    camMenu.append(...items);
    function setPreset(id, apply) {
      const p = CAMERA_PRESETS.find((c) => c.id === id) ?? CAMERA_PRESETS[0];
      localStorage.setItem(CAMERA_KEY, p.id);
      camName.textContent = p.id === 'free' ? 'Cameră' : p.label;
      camBtn.classList.toggle('is-set', p.id !== 'free');
      items.forEach((b) => {
        b.classList.toggle('is-on', b.dataset.id === p.id);
        b.setAttribute('aria-checked', String(b.dataset.id === p.id));
      });
      emit('hs:camera', { preset: p.id, apply });
    }
    // main.js își pune listener-ul după ce se termină importul panoului: presetul salvat pleacă într-un microtask.
    queueMicrotask(() => setPreset(localStorage.getItem(CAMERA_KEY) ?? 'free', false));
    let shown = '';
    const tickTime = () => { // doar afișaj (rAF de UI), timpul show-ului rămâne getSongTime() în main.js
      const dur = getTrackDuration();
      const txt = dur ? `<b>${fmtTime(getPlaybackPosition())}</b> / ${fmtTime(dur)}` : '<b>0:00</b> / –:––';
      if (txt !== shown) { time.innerHTML = txt; shown = txt; }
      requestAnimationFrame(tickTime);
    };
    requestAnimationFrame(tickTime);
    return h('div', { class: 'ns-transport ns-glass ns-ui' }, play, time, h('span', { class: 'ns-sep' }), camBtn, camMenu);
  }

  cachedList.replaceChildren(h('div', { class: 'ns-menu-title ns-muted' }, 'Încarcă întâi o melodie: prompturile salvate sunt pe melodie.'));
  refreshButtons();
  preloadFromUrl();

  // --- 8. Demo din URL: ?track=<trackId>&scene=<sceneId>, din cache, fără dialog de fișiere ---
  async function preloadFromUrl() {
    const params = new URLSearchParams(location.search);
    const sceneId = params.get('scene');
    const trackId = params.get('track');
    const valid = (id) => /^[a-z0-9-]{1,64}$/.test(id);
    if (sceneId && valid(sceneId)) {
      try {
        const { sceneConfig, meta } = await api(`/api/scenes/${sceneId}`);
        state.sceneId = sceneConfig.sceneId;
        emit('hs:scene', sceneConfig);
        showGenerator(meta?.generator, meta);
        setStatus(photoStatus, `scena „${sceneConfig.sceneId}” (${sceneConfig.stageType}) · din cache`);
      } catch (err) {
        setStatus(photoStatus, `?scene=${sceneId}: ${err.message}`, true);
      }
    } else if (sceneId) setStatus(photoStatus, `?scene invalid: „${sceneId}”`, true);
    if (trackId && valid(trackId)) {
      state.busy = true;
      refreshButtons();
      setStatus(trackStatus, 'încarc melodia din cache…');
      try {
        const { showCues, audioPath } = await api(`/api/tracks/${trackId}/show`);
        await useTrack(showCues, `${API}${audioPath}`);
      } catch (err) {
        setStatus(trackStatus, `?track=${trackId}: ${err.message}`, true);
      } finally {
        state.busy = false;
        refreshButtons();
      }
    } else if (trackId) setStatus(trackStatus, `?track invalid: „${trackId}”`, true);
  }
}

mountPanel();
