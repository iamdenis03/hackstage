// Exportul (dreapta sus): butonul + fereastra de configurare. Doar DOM; exportul propriu-zis îl face panel.js
// prin export/recorder.js (același drum ca înainte: video întreg, teaser Show Promo, PNG, cue-uri .asc).
import { el as h, icon, fmtTime } from './dom.js';

const TABS = [
  ['video', 'Video'],
  ['teaser', 'Teaser'],
  ['png', 'Captură'],
  ['asc', 'Consolă'],
];

/**
 * @param {{onVideo: (o: {format: '16:9'|'9:16', camera: 'cinematic'|'current'}) => void, onCancel: () => void,
 *   onPng: () => void, onAsc: () => void, promoNode: HTMLElement, getInfo: () => {durationSec: number, mime: string|null, name: string}}} deps
 */
export function createExportDialog({ onVideo, onCancel, onPng, onAsc, promoNode, getInfo }) {
  const opts = { format: '16:9', camera: 'cinematic' };
  let exporting = false;

  // --- butonul din dreapta sus (devine pastila de progres în timpul exportului) ---
  const btnLabel = h('span', {}, 'Export');
  const btnFill = h('span', { class: 'ns-export-fill' });
  const button = h('button', { type: 'button', class: 'ns-btn ns-export-btn', title: 'Export: video, teaser, PNG, cue-uri' },
    btnFill, icon('export'), btnLabel);

  // --- fereastra ---
  const seg = (name, items, onPick) => {
    const wrap = h('div', { class: 'ns-seg', role: 'radiogroup', 'aria-label': name });
    const btns = items.map(([v, label, sub]) => h('button', { type: 'button', role: 'radio', 'data-v': v },
      label, sub ? h('small', {}, sub) : null));
    const mark = (v) => btns.forEach((b) => { b.classList.toggle('is-on', b.dataset.v === v); b.setAttribute('aria-checked', String(b.dataset.v === v)); });
    btns.forEach((b) => b.addEventListener('click', () => { mark(b.dataset.v); onPick(b.dataset.v); }));
    wrap.append(...btns);
    return { wrap, mark };
  };
  const tabSeg = seg('Tip de export', TABS, (v) => showTab(v));
  const fmtSeg = seg('Format', [['16:9', '16:9', '1280×720'], ['9:16', '9:16', '720×1280 · Reels']], (v) => { opts.format = v; });
  const camSeg = seg('Cameră', [['cinematic', 'Cinematică', 'taie pe secțiuni'], ['current', 'Unghiul curent', 'ca acum']], (v) => { opts.camera = v; });
  fmtSeg.mark(opts.format);
  camSeg.mark(opts.camera);

  const infoDur = h('b', {});
  const infoFile = h('b', {});
  const videoBtn = h('button', { type: 'button', class: 'ns-btn ns-btn--lime ns-btn--block' }, icon('export'), 'Exportă video');
  const pngBtn = h('button', { type: 'button', class: 'ns-btn ns-btn--lime ns-btn--block' }, icon('image'), 'Salvează PNG');
  const ascBtn = h('button', { type: 'button', class: 'ns-btn ns-btn--lime ns-btn--block' }, icon('export'), 'Descarcă cue-urile (.asc)');
  videoBtn.addEventListener('click', () => onVideo({ ...opts }));
  pngBtn.addEventListener('click', onPng);
  ascBtn.addEventListener('click', onAsc);

  const field = (label, control) => h('div', { class: 'ns-field' }, h('p', { class: 'ns-label' }, label), control);
  const panes = {
    video: h('div', { class: 'ns-pane' },
      field('Format', fmtSeg.wrap),
      field('Cameră', camSeg.wrap),
      h('div', { class: 'ns-info' },
        h('span', {}, 'Durată ', infoDur), h('span', {}, 'Fișier ', infoFile)),
      h('p', { class: 'ns-muted' }, 'Melodia întreagă, cu show-ul care rulează acum. Nu schimba tab-ul cât înregistrează.'),
      videoBtn),
    teaser: h('div', { class: 'ns-pane ns-pane--promo' }, promoNode),
    png: h('div', { class: 'ns-pane' },
      h('p', { class: 'ns-muted' }, 'Cadrul de pe ecran, exact cum îl vezi acum, fără interfață.'), pngBtn),
    asc: h('div', { class: 'ns-pane' },
      h('p', { class: 'ns-muted' }, 'Cue-urile show-ului care rulează acum, în USITT ASCII 3.0. Se importă pe consolă (ex. ETC Eos).'), ascBtn),
  };

  const progressFill = h('span', {});
  const progressText = h('span', { class: 'ns-progress-text' });
  const cancelBtn = h('button', { type: 'button', class: 'ns-btn' }, 'Anulează');
  cancelBtn.addEventListener('click', onCancel);
  const progress = h('div', { class: 'ns-progress', hidden: true },
    h('div', { class: 'ns-progress-bar' }, progressFill), h('div', { class: 'ns-progress-row' }, progressText, cancelBtn));
  const status = h('div', { class: 'ns-status', role: 'status', 'aria-live': 'polite' });

  const closeBtn = h('button', { type: 'button', class: 'ns-icon-btn', 'aria-label': 'Închide' }, icon('close'));
  const card = h('div', { class: 'ns-dialog ns-glass', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'ns-export-title' },
    h('div', { class: 'ns-dialog-head' },
      h('div', {},
        h('p', { class: 'ns-keyword ns-dialog-kw' }, 'Export'),
        h('h2', { class: 'ns-title', id: 'ns-export-title' }, 'Show-ul tău, gata de postat.')),
      closeBtn),
    tabSeg.wrap,
    ...Object.values(panes),
    progress,
    status);
  const overlay = h('div', { class: 'ns-overlay ns-ui', hidden: true }, card);

  function showTab(v) {
    tabSeg.mark(v);
    for (const [k, node] of Object.entries(panes)) node.hidden = k !== v;
  }
  showTab('video');

  function refreshInfo() {
    const { durationSec, mime, name } = getInfo();
    infoDur.textContent = durationSec ? fmtTime(durationSec) : '–:––';
    infoFile.textContent = mime ? `${name}.${mime.startsWith('video/mp4') ? 'mp4' : 'webm'}` : 'browserul nu poate înregistra';
  }
  const open = () => { refreshInfo(); overlay.hidden = false; requestAnimationFrame(() => card.classList.add('is-open')); closeBtn.focus(); };
  const close = () => { card.classList.remove('is-open'); overlay.hidden = true; button.focus({ preventScroll: true }); };
  button.addEventListener('click', () => (overlay.hidden ? open() : close()));
  closeBtn.addEventListener('click', close);
  overlay.addEventListener('pointerdown', (e) => { if (e.target === overlay) close(); });
  document.addEventListener('keydown', (e) => { if (!overlay.hidden && e.key === 'Escape') close(); });

  return {
    button,
    overlay,
    open,
    close,
    status,
    /** Butoanele active după starea panoului. */
    refresh({ canVideo, canAsc, canPng = true }) {
      videoBtn.disabled = !canVideo || exporting;
      ascBtn.disabled = !canAsc;
      pngBtn.disabled = !canPng || exporting;
      if (!overlay.hidden) refreshInfo();
    },
    setExporting(on) {
      exporting = on;
      button.classList.toggle('is-rec', on);
      progress.hidden = !on;
      if (!on) { btnLabel.textContent = 'Export'; btnFill.style.width = '0'; progressFill.style.width = '0'; }
    },
    setProgress(sec, total) {
      const pct = total > 0 ? Math.min(100, (sec / total) * 100) : 0;
      btnLabel.textContent = `${fmtTime(sec)} / ${fmtTime(total)}`;
      btnFill.style.width = `${pct}%`;
      progressFill.style.width = `${pct}%`;
      progressText.textContent = `Înregistrez ${fmtTime(sec)} / ${fmtTime(total)}`;
    },
  };
}
