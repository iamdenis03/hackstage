// Exportul video + captura PNG (PLAN.md §4). Fără ffmpeg, fără alt AudioContext, fără <audio>.
//
//   canvas.captureStream(30).videoTrack ─┐
//   masterGain ─► MediaStreamAudioDestination ─┴─► MediaStream ─► MediaRecorder(mp4 | webm)
//
// Ordinea: setExportMode(true) → recorder pornit → melodia de la 0 → onPlaybackEnded (sau durata dată)
// → recorder oprit → out.disconnect(dest) → setExportMode(false) (și pe eroare / anulare).
// Timpul show-ului vine tot din getSongTime() (în export: fără latență și fără offset). Bucla rAF de aici
// e doar pentru progresul din UI și pentru a observa o oprire neașteptată, nu pentru timing de show.
import {
  getCanvas, getAudioContext, getAudioOutputNode, setExportMode, capturePngAfterRender,
  startPlayback, stopPlayback, onPlaybackEnded,
} from '../engine/exportInterface.js';
import { getTrackDuration, getPlaybackPosition, isPlaying, seekTo } from '../engine/audioEngine.js';

export const EXPORT_FPS = 30; // = EXPORT_FPS din main.js (integrarea strobe-ului)
export const MIN_EXPORT_BYTES = 50 * 1024;
export const MIME_CANDIDATES = [
  'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
  'video/mp4;codecs=avc1,mp4a.40.2',
  'video/mp4',
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
];

let active = null; // exportul în curs: { cancel() }

export function pickMimeType() {
  if (typeof MediaRecorder === 'undefined') return null;
  return MIME_CANDIDATES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

export function isExporting() {
  return active !== null;
}

export function cancelExport() {
  active?.cancel();
}

const extFor = (mime) => (mime.startsWith('video/mp4') ? 'mp4' : 'webm');
const safeName = (s) => String(s || 'hackstage').replace(/[^\w.-]+/g, '_').slice(0, 80);
const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  // Eliberare întârziată (nu e timing de show): unele browsere pierd descărcarea dacă URL-ul dispare imediat.
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Înregistrează melodia de la `startSec` (implicit 0) până la final (sau `durationSec`) și descarcă fișierul.
 * Show Promo: `startSec` + `durationSec` = segmentul teaserului, `size` = EXPORT_SIZES['9:16'] pentru Reels/TikTok.
 * @param {{trackId: string, startSec?: number, durationSec?: number, size?: {width: number, height: number},
 *   filename?: string, onProgress?: (sec: number, total: number) => void}} opts
 * @returns {Promise<{filename: string, mimeType: string, bytes: number, recordedSec: number, trackSec: number}>}
 *   Respinge cu Error (mesaj în română) la eroare sau anulare (`err.cancelled = true`).
 */
export async function exportVideo({ trackId, startSec = 0, durationSec, size, filename: baseName, onProgress } = {}) {
  if (active) throw new Error('un export rulează deja');
  const trackSec = getTrackDuration();
  if (!trackSec) throw new Error('nicio melodie încărcată (apasă Play o dată sau urcă o melodie)');
  const from = Math.max(0, Math.min(Number(startSec) || 0, trackSec - 1));
  const left = trackSec - from;
  const total = durationSec > 0 ? Math.min(durationSec, left) : left; // secunde înregistrate
  const mimeType = pickMimeType();
  if (!mimeType) throw new Error('browserul nu are MediaRecorder pentru mp4/webm (folosește Chrome)');

  const ctx = getAudioContext();
  if (ctx.state === 'suspended') await ctx.resume();

  // Anularea respinge `cancelled`; fiecare așteptare din pornire e în cursă cu ea, ca să nu rămână agățată.
  let cancelFn = () => {};
  const cancelled = new Promise((_, reject) => {
    cancelFn = () => {
      const err = new Error('export anulat');
      err.cancelled = true;
      reject(err);
    };
  });
  cancelled.catch(() => {});
  const guard = (p) => Promise.race([p, cancelled]);
  active = { cancel: () => cancelFn() };

  const out = getAudioOutputNode();
  let dest = null;
  let canvasStream = null;
  let recorder = null;
  let offEnded = () => {};
  let rafId = 0;

  const cleanup = () => {
    cancelAnimationFrame(rafId);
    offEnded();
    stopPlayback();
    if (recorder && recorder.state !== 'inactive') {
      try { recorder.stop(); } catch { /* deja oprit */ }
    }
    if (dest) {
      try { out.disconnect(dest); } catch { /* deja deconectat */ } // NU disconnect(): ar tăia boxele
    }
    canvasStream?.getTracks().forEach((t) => t.stop());
    dest?.stream.getTracks().forEach((t) => t.stop());
    setExportMode(false);
    active = null;
  };

  try {
    stopPlayback();
    await seekTo(from); // în pauză: doar mută poziția, ca primele cadre (înainte de melodie) să fie pe segment
    setExportMode(true, size);
    await guard(nextFrame()); // primul cadru randat la 1280×720 înainte de captură
    await guard(nextFrame());

    canvasStream = getCanvas().captureStream(EXPORT_FPS);
    dest = ctx.createMediaStreamDestination();
    out.connect(dest);
    const videoTracks = canvasStream.getVideoTracks();
    const audioTracks = dest.stream.getAudioTracks();
    if (!videoTracks.length) throw new Error('canvas-ul nu dă pistă video (captureStream)');
    if (!audioTracks.length) throw new Error('lipsește pista audio (MediaStreamAudioDestination)');
    const stream = new MediaStream([...videoTracks, ...audioTracks]);

    recorder = new MediaRecorder(stream, { mimeType });
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data?.size) chunks.push(e.data); };

    const result = new Promise((resolve, reject) => {
      let finished = false;
      const finish = (err) => {
        if (finished) return;
        finished = true;
        if (err) { reject(err); return; }
        resolve();
      };
      cancelled.catch(finish);
      recorder.onerror = (e) => finish(new Error(`MediaRecorder: ${e.error?.message || 'eroare'}`));
      offEnded = onPlaybackEnded(() => finish());

      let started = false;
      const tick = () => {
        rafId = requestAnimationFrame(tick);
        const pos = Math.min(Math.max(0, getPlaybackPosition() - from), total); // secunde din segment
        if (started && !isPlaying() && !finished) {
          // stopPlayback din altă parte (ex. hs:track a încărcat altă melodie, Play/Pauză)
          if (pos < total - 0.25) finish(new Error(`redarea s-a oprit la ${(from + pos).toFixed(1)} s (altă melodie sau Pauză?)`));
        }
        if (isPlaying()) started = true;
        if (started && from + total < trackSec && pos >= total) finish();
        onProgress?.(pos, total);
      };
      rafId = requestAnimationFrame(tick);
    });
    result.catch(() => {}); // respingerea e citită mai jos, cu await

    // Recorder-ul pornește ÎNAINTE de melodie, ca primul beat să fie în fișier.
    // Nu aștept evenimentul `start`: în Chromium-ul din testare nu vine până nu sosesc date pe pista
    // audio (tăcută înainte de melodie), deși state = 'recording' imediat după start().
    recorder.start(1000);
    if (recorder.state !== 'recording') throw new Error(`MediaRecorder nu a pornit (state = ${recorder.state})`);
    const recStart = ctx.currentTime;
    await guard(startPlayback(from));

    await result;

    // Oprire: stop() golește ultimul fragment, apoi onstop.
    const stopped = new Promise((resolve) => { recorder.onstop = () => resolve(); });
    stopPlayback();
    recorder.stop();
    await stopped;
    const recordedSec = ctx.currentTime - recStart; // ceasul audio: cât a stat recorder-ul pornit

    const blob = new Blob(chunks, { type: recorder.mimeType || mimeType });
    if (blob.size < MIN_EXPORT_BYTES) {
      throw new Error(`fișierul exportat are doar ${(blob.size / 1024).toFixed(1)} KB (sub 50 KB): probabil gol`);
    }
    const filename = `${safeName(baseName || trackId)}.${extFor(blob.type || mimeType)}`;
    downloadBlob(blob, filename);
    return { filename, mimeType: blob.type || mimeType, bytes: blob.size, recordedSec, trackSec };
  } finally {
    cleanup();
  }
}

/** PNG cu cadrul randat imediat după apel, la rezoluția curentă; descarcă `{trackId}.png`. */
export async function exportPng({ trackId } = {}) {
  const blob = await capturePngAfterRender();
  if (!blob) throw new Error('captura PNG a eșuat (canvas gol?)');
  const filename = `${safeName(trackId)}.png`;
  downloadBlob(blob, filename);
  return { filename, bytes: blob.size };
}
