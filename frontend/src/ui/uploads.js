// Bara de upload-uri din dreapta: melodie, inspirații, teren + cer, poza scenei.
// Melodia și poza scenei merg la backend prin panel.js (aceleași endpoint-uri ca înainte). Inspirațiile și fundalul
// NU au backend: inspirațiile rămân în browser (din ele extragem culori pentru prompt), fundalul îl pune main.js
// în spatele scenei (hs:backdrop). Pe scena Portal, poza scenei nu schimbă nimic (hs:scene e ignorat acolo),
// deci cardul spune asta și duce la scena clasică, în loc să pară un buton stricat.
import { el as h, icon } from './dom.js';
import { extractPalette, loadImage } from './palette.js';

const MAX_INSPO = 6;
const COLLAPSE_KEY = 'ns:railCollapsed';

/**
 * @param {{trackStatus: HTMLElement, photoStatus: HTMLElement, pickTrack: () => void, pickPhoto: () => void,
 *   onPalette: (colors: string[]) => void, onBackdrop: (url: string|null) => void, onInspirations: (n: number, thumb: string|null) => void}} deps
 */
export function createUploadsRail({ trackStatus, photoStatus, pickTrack, pickPhoto, onPalette, onBackdrop, onInspirations, onScreenVideo, onScreenMode }) {
  const inspo = []; // {url, colors}
  let backdropUrl = null;

  const inspoInput = h('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
  const backdropInput = h('input', { type: 'file', accept: 'image/*', hidden: true });

  const card = (key, ic, title, sub, ...body) => {
    const dot = h('span', { class: 'ns-dot', 'aria-hidden': 'true' });
    const head = h('button', { type: 'button', class: 'ns-card-head', 'aria-label': title, title },
      h('span', { class: 'ns-card-ic' }, icon(ic)),
      h('span', { class: 'ns-card-tt' }, h('b', {}, title), h('small', {}, sub)),
      dot);
    const node = h('section', { class: 'ns-card', 'data-k': key }, head, h('div', { class: 'ns-card-body' }, ...body));
    head.addEventListener('click', () => { if (rail.classList.contains('is-collapsed')) setCollapsed(false); });
    return { node, dot, head };
  };
  const drop = (label, onFiles, accept) => {
    const b = h('button', { type: 'button', class: 'ns-drop' }, icon('plus'), label);
    b.addEventListener('dragover', (e) => { e.preventDefault(); b.classList.add('is-over'); });
    b.addEventListener('dragleave', () => b.classList.remove('is-over'));
    b.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.remove('is-over');
      const files = [...(e.dataTransfer?.files ?? [])].filter((f) => accept(f));
      if (files.length) onFiles(files);
    });
    return b;
  };
  const isImage = (f) => f.type.startsWith('image/');
  const isAudio = (f) => f.type.startsWith('audio/') || /\.(mp3|wav|ogg|flac)$/i.test(f.name);

  // --- Melodie ---
  const trackDrop = drop('Alege sau trage aici', (files) => api.trackFile?.(files[0]), isAudio);
  trackDrop.addEventListener('click', pickTrack);
  const track = card('track', 'music', 'Melodie', 'mp3 · wav · ogg · flac', trackStatus, trackDrop);

  // --- Inspirații ---
  const grid = h('div', { class: 'ns-thumbs' });
  const swatches = h('div', { class: 'ns-swatches' });
  const useBtn = h('button', { type: 'button', class: 'ns-btn ns-btn--block ns-btn--sm', disabled: true }, icon('spark'), 'Pune culorile în prompt');
  const inspoDrop = drop('Adaugă poze', (files) => addInspo(files), isImage);
  inspoDrop.addEventListener('click', () => inspoInput.click());
  inspoInput.addEventListener('change', () => { addInspo([...inspoInput.files]); inspoInput.value = ''; });
  useBtn.addEventListener('click', () => onPalette(palette()));
  const inspoCard = card('inspo', 'image', 'Inspirații', 'rămân în browser, dau culorile',
    grid, swatches, inspoDrop, useBtn);

  // --- Teren + cer (fundalul scenei) ---
  const bgPreview = h('div', { class: 'ns-bg-preview', hidden: true });
  const bgRemove = h('button', { type: 'button', class: 'ns-btn ns-btn--sm', hidden: true }, icon('trash'), 'Scoate fundalul');
  const bgDrop = drop('Alege imaginea', (files) => setBackdrop(files[0]), isImage);
  bgDrop.addEventListener('click', () => backdropInput.click());
  backdropInput.addEventListener('change', () => { if (backdropInput.files?.[0]) setBackdrop(backdropInput.files[0]); backdropInput.value = ''; });
  bgRemove.addEventListener('click', () => setBackdrop(null));
  const bgCard = card('backdrop', 'landscape', 'Teren + cer', 'fundalul din spatele scenei',
    bgPreview, bgDrop, bgRemove);

  // --- Ecrane: video (mp4) sau conținut generat din culorile show-ului ---
  let videoUrl = null;
  const videoInput = h('input', { type: 'file', accept: 'video/*', hidden: true });
  const videoName = h('p', { class: 'ns-muted ns-card-note', hidden: true });
  const videoRemove = h('button', { type: 'button', class: 'ns-btn ns-btn--sm', hidden: true }, icon('trash'), 'Scoate clipul');
  const isVideo = (f) => f.type.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(f.name);
  const videoDrop = drop('Urcă un clip (mp4)', (files) => setVideo(files[0]), isVideo);
  videoDrop.addEventListener('click', () => videoInput.click());
  videoInput.addEventListener('change', () => { if (videoInput.files?.[0]) setVideo(videoInput.files[0]); videoInput.value = ''; });
  videoRemove.addEventListener('click', () => setVideo(null));
  const modeSeg = h('div', { class: 'ns-seg', role: 'radiogroup', 'aria-label': 'Conținut ecrane' });
  for (const [mode, label] of [['auto', 'Auto'], ['fluid', 'Fluid'], ['shapes', 'Forme'], ['ribbons', 'Panglici']]) {
    const b = h('button', { type: 'button', class: mode === 'auto' ? 'is-on' : '', 'data-mode': mode }, label);
    b.addEventListener('click', () => {
      for (const x of modeSeg.children) x.classList.toggle('is-on', x === b);
      onScreenMode?.(mode);
    });
    modeSeg.append(b);
  }
  const screenCard = card('screens', 'camera', 'Ecrane', 'clip sau generat din culorile luminilor',
    videoName, videoDrop, videoRemove, h('p', { class: 'ns-muted ns-card-note' }, 'Fără clip:'), modeSeg);
  function setVideo(file) {
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    videoUrl = file ? URL.createObjectURL(file) : null;
    videoName.hidden = !file;
    videoName.textContent = file ? `${file.name} · central întreg, lateralele mai strâns` : '';
    videoRemove.hidden = !file;
    screenCard.dot.classList.toggle('is-on', !!file);
    onScreenVideo?.(videoUrl);
  }

  // --- Poza scenei ---
  const photoNote = h('p', { class: 'ns-muted ns-card-note' });
  const photoDrop = drop('Alege poza scenei', (files) => api.photoFile?.(files[0]), isImage);
  photoDrop.addEventListener('click', pickPhoto);
  const classicLink = h('a', { class: 'ns-btn ns-btn--sm ns-btn--block', href: classicUrl() }, icon('stage'), 'Deschide scena clasică');
  const photo = card('photo', 'stage', 'Poza scenei', 'AI-ul construiește scena', photoNote, photoStatus, photoDrop, classicLink);

  const collapseBtn = h('button', { type: 'button', class: 'ns-icon-btn ns-rail-toggle', title: 'Restrânge', 'aria-label': 'Restrânge bara de upload-uri' }, icon('chevron'));
  const rail = h('aside', { class: 'ns-rail ns-glass ns-ui', 'aria-label': 'Upload-uri' },
    h('div', { class: 'ns-rail-head' }, h('p', { class: 'ns-label' }, 'Upload-uri'), collapseBtn),
    track.node, screenCard.node, inspoCard.node, bgCard.node, photo.node, inspoInput, backdropInput, videoInput);
  function setCollapsed(v) {
    rail.classList.toggle('is-collapsed', v);
    collapseBtn.title = v ? 'Deschide' : 'Restrânge';
    collapseBtn.setAttribute('aria-label', v ? 'Deschide bara de upload-uri' : 'Restrânge bara de upload-uri');
    localStorage.setItem(COLLAPSE_KEY, v ? '1' : '0');
  }
  collapseBtn.addEventListener('click', () => setCollapsed(!rail.classList.contains('is-collapsed')));
  setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1' || window.innerWidth < 1100);

  function classicUrl() {
    const p = new URLSearchParams(location.search);
    p.set('venue', 'none');
    p.delete('lights');
    return `${location.pathname}?${p}`;
  }

  async function addInspo(files) {
    for (const f of files.filter(isImage)) {
      if (inspo.length >= MAX_INSPO) break;
      const url = URL.createObjectURL(f);
      try {
        const colors = extractPalette(await loadImage(url), 3);
        inspo.push({ url, colors });
      } catch {
        URL.revokeObjectURL(url);
      }
    }
    renderInspo();
  }
  function palette() {
    // primele culori din fiecare poză, apoi restul, fără dubluri; max 4 (încap în prompt)
    const all = [];
    for (let i = 0; i < 3; i++) for (const it of inspo) if (it.colors[i] && !all.includes(it.colors[i])) all.push(it.colors[i]);
    return all.slice(0, 4);
  }
  function renderInspo() {
    grid.replaceChildren(...inspo.map((it, i) => {
      const rm = h('button', { type: 'button', class: 'ns-thumb-rm', 'aria-label': 'Scoate inspirația' }, icon('close'));
      rm.addEventListener('click', () => { URL.revokeObjectURL(it.url); inspo.splice(i, 1); renderInspo(); });
      return h('div', { class: 'ns-thumb' }, h('img', { src: it.url, alt: '' }), rm);
    }));
    const pal = palette();
    swatches.replaceChildren(...pal.map((c) => h('span', { class: 'ns-swatch', style: `background:${c}`, title: c })));
    useBtn.disabled = !pal.length;
    inspoDrop.hidden = inspo.length >= MAX_INSPO;
    inspoCard.dot.classList.toggle('is-on', inspo.length > 0);
    onInspirations(inspo.length, inspo[0]?.url ?? null);
  }

  function setBackdrop(file) {
    if (backdropUrl) URL.revokeObjectURL(backdropUrl);
    backdropUrl = file ? URL.createObjectURL(file) : null;
    bgPreview.hidden = !backdropUrl;
    bgPreview.style.backgroundImage = backdropUrl ? `url("${backdropUrl}")` : '';
    bgRemove.hidden = !backdropUrl;
    bgCard.dot.classList.toggle('is-on', !!backdropUrl);
    onBackdrop(backdropUrl);
  }

  const api = {
    node: rail,
    trackFile: null, // panel.js: (file) => upload
    photoFile: null,
    addInspirations: addInspo,
    setBackdropFile: setBackdrop,
    open: () => setCollapsed(false),
    setTrackLoaded(on) { track.dot.classList.toggle('is-on', on); },
    setPhotoLoaded(on) { photo.dot.classList.toggle('is-on', on); },
    /** Pe Portal poza nu are efect: card explicat + link spre scena clasică. */
    setVenue(venue) {
      photo.node.classList.toggle('is-locked', !!venue);
      photoNote.textContent = venue
        ? 'Scena Portal e fixă. Poza scenei construiește o scenă nouă doar pe scena clasică.'
        : 'Încarcă o poză cu o scenă reală: AI-ul alege tipul scenei, ecranele și paleta.';
      photoDrop.hidden = !!venue;
      classicLink.hidden = !venue;
    },
    setBusy({ exporting = false, trackBusy = false }) {
      trackDrop.disabled = exporting || trackBusy;
      photoDrop.disabled = exporting;
    },
  };
  return api;
}
