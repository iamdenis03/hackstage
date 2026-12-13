// Secțiunea „Show Promo” din panou: artist, dată, loc, stil de lumini, avatar, teaser 9:16 / 16:9.
// Montată din ui/panel.js, care îi dă generate() (același flux AI) și exportTeaser() (același recorder).
import { seekTo, resumePlayback, isPlaying, getTrackDuration } from '../engine/audioEngine.js';
import { EXPORT_SIZES } from '../engine/exportInterface.js';
import { STYLE_PRESETS, DEFAULT_PRESET, presetPrompt } from './presets.js';
import { getPromoLayer } from './promoLayer.js';

const LEAD_BARS = 4; // teaserul începe cu 4 măsuri înaintea primului drop (build → impact)

/** Primul drop minus LEAD_BARS măsuri; fără drop: prima secțiune `high`; altfel 0. */
export function autoTeaserStart(show) {
  const secs = show?.sections ?? [];
  const drop = secs.find((s) => s.type === 'drop') ?? secs.find((s) => s.energyLevel === 'high');
  if (!drop) return 0;
  const bar = show.bpm > 0 ? (4 * 60) / show.bpm : 2;
  return Math.max(0, Math.round((drop.start - LEAD_BARS * bar) * 100) / 100);
}

/**
 * @param {{el: Function, setStatus: Function, generate: (prompt: string) => Promise<void>,
 *   getShow: () => object|null, exportTeaser: (opts: object, statusNode: HTMLElement) => Promise<void>,
 *   isBusy: () => boolean}} deps
 * @returns {{node: HTMLElement, refresh: () => void}} secțiunea (de adăugat în panou) + reîmprospătarea butoanelor,
 *   chemată de panou din refreshButtons (starea busy/exporting/generating e a panoului)
 */
export function createPromoSection({ el, setStatus, generate, getShow, exportTeaser, isBusy }) {
  const artist = el('input', { type: 'text', maxlength: '40', placeholder: 'numele artistului' });
  const date = el('input', { type: 'date' });
  const venue = el('input', { type: 'text', maxlength: '60', placeholder: 'locația (ex. Sala Palatului, București)' });
  const preset = el('select', {}, ...Object.entries(STYLE_PRESETS).map(([id, p]) => el('option', { value: id }, p.label)));
  preset.value = DEFAULT_PRESET;
  const colors = el('input', { type: 'text', maxlength: '60', placeholder: 'culorile artistului (opțional), ex. auriu și magenta' });
  const styleBtn = el('button', { type: 'button' }, 'Aplică stilul (AI)');
  const avatarInput = el('input', { type: 'file', accept: 'video/mp4,video/webm,video/*' });
  const consent = el('input', { type: 'checkbox' });
  const chroma = el('input', { type: 'checkbox' });
  chroma.checked = true;
  const avatarStart = el('input', { type: 'number', min: '0', step: '0.01', value: '0' });
  const start = el('input', { type: 'number', min: '0', step: '0.01', value: '0' });
  const duration = el('select', {}, el('option', { value: '15' }, '15 s'), el('option', { value: '30' }, '30 s'));
  const format = el('select', {}, el('option', { value: '9:16' }, '9:16 Reels/TikTok'), el('option', { value: '16:9' }, '16:9'));
  const previewBtn = el('button', { type: 'button' }, 'Previzualizează teaserul');
  const exportBtn = el('button', { type: 'button' }, 'Exportă teaser');
  const offBtn = el('button', { type: 'button' }, 'Închide modul promo');
  const status = el('div', { class: 'hs-status' });
  const avatarStatus = el('div', { class: 'hs-status' }, 'fără clip: siluetă stilizată pe scenă');

  const row = (label, input) => el('div', { class: 'hs-row' }, el('span', { class: 'hs-muted' }, label), input);
  const section = el('section', { class: 'hs-promo' },
    el('label', {}, 'Show Promo'),
    artist, date, venue,
    el('span', { class: 'hs-muted' }, 'Stil de lumini'), preset, colors, styleBtn,
    el('span', { class: 'hs-muted' }, 'Avatar (clip generat cu Higgsfield, fundal verde)'),
    el('label', { class: 'hs-check' }, consent, ' Am acordul scris al artistului pentru avatar'),
    avatarInput,
    el('label', { class: 'hs-check' }, chroma, ' Fundal verde (chroma key)'),
    row('clipul începe la (s)', avatarStart),
    avatarStatus,
    row('teaser de la (s)', start), row('durată', duration), row('format', format),
    previewBtn, exportBtn, offBtn, status,
  );

  let startEdited = false;
  let avatarStartEdited = false;
  let avatarUrl = null;
  start.addEventListener('input', () => { startEdited = true; });
  avatarStart.addEventListener('input', () => { avatarStartEdited = true; applyLayer(); });

  function syncAutoStart(show = getShow()) {
    if (!Array.isArray(show?.sections)) return;
    const t = autoTeaserStart(show);
    if (!startEdited) start.value = String(t);
    if (!avatarStartEdited) avatarStart.value = start.value;
  }
  window.addEventListener('hs:show', (e) => syncAutoStart(Array.isArray(e.detail?.cues) ? e.detail : e.detail?.showCues));

  const teaser = () => ({
    startSec: Math.max(0, Number(start.value) || 0),
    durationSec: Number(duration.value) || 15,
    fmt: format.value,
  });

  function applyLayer() {
    const layer = getPromoLayer();
    if (!layer) return null;
    layer.setInfo({ artist: artist.value.trim(), date: date.value, venue: venue.value.trim(), aiLabel: true });
    const t = teaser();
    layer.setTeaser({ startSec: t.startSec, durationSec: t.durationSec });
    return layer;
  }
  for (const input of [artist, date, venue, start, duration]) input.addEventListener('input', applyLayer);
  duration.addEventListener('change', applyLayer);

  function refresh() {
    const busy = isBusy();
    styleBtn.disabled = busy || !getShow();
    previewBtn.disabled = busy || !getTrackDuration();
    exportBtn.disabled = busy || !getTrackDuration();
    avatarInput.disabled = !consent.checked;
  }
  consent.addEventListener('change', refresh);

  styleBtn.addEventListener('click', () => generate(presetPrompt(preset.value, colors.value)));

  async function loadAvatar() {
    const file = avatarInput.files?.[0];
    const layer = getPromoLayer();
    if (!layer) return;
    if (!file) return;
    if (!consent.checked) {
      setStatus(avatarStatus, 'bifează întâi acordul artistului', true);
      return;
    }
    if (avatarUrl) URL.revokeObjectURL(avatarUrl);
    avatarUrl = URL.createObjectURL(file);
    try {
      const info = await layer.setAvatar(avatarUrl, { startSec: Number(avatarStart.value) || 0, chroma: chroma.checked });
      setStatus(avatarStatus, `clip ${info.width}×${info.height} · ${info.durationSec.toFixed(1)} s, pe scenă și pe ecranul central`);
    } catch (err) {
      setStatus(avatarStatus, err.message, true);
    }
  }
  avatarInput.addEventListener('change', loadAvatar);
  chroma.addEventListener('change', loadAvatar);
  avatarStart.addEventListener('change', loadAvatar);

  function enable() {
    const layer = applyLayer();
    if (!layer) throw new Error('stratul promo nu e pregătit (reîncarcă pagina)');
    layer.setEnabled(true);
    layer.setCameraOn(true);
    return layer;
  }

  previewBtn.addEventListener('click', async () => {
    try {
      enable();
      const t = teaser();
      await seekTo(t.startSec);
      if (!isPlaying()) await resumePlayback();
      setStatus(status, `previzualizare de la ${t.startSec.toFixed(1)} s · ${t.durationSec} s · camera de teaser (tastele 1–4 o opresc)`);
    } catch (err) {
      setStatus(status, err.message, true);
    }
  });

  exportBtn.addEventListener('click', async () => {
    try {
      enable();
      const t = teaser();
      const name = `${(artist.value.trim() || 'teaser').toLowerCase()}-teaser-${t.fmt === '9:16' ? '9x16' : '16x9'}`;
      await exportTeaser({ startSec: t.startSec, durationSec: t.durationSec, size: EXPORT_SIZES[t.fmt], filename: name }, status);
    } catch (err) {
      setStatus(status, err.message, true);
    }
  });

  offBtn.addEventListener('click', () => {
    const layer = getPromoLayer();
    layer?.setEnabled(false);
    layer?.setCameraOn(false);
    window.__hs?.setCamera?.(1);
    setStatus(status, 'mod promo oprit');
  });

  refresh();
  return { node: section, refresh };
}
