// Singura legătură dintre randare și export (PLAN.md §4).
import { Vector2 } from 'three';
import { getAudioContext, getAudioOutputNode, setExportClock } from './audioEngine.js';

export { getAudioContext, getAudioOutputNode };
export { startPlayback, stopPlayback, onPlaybackEnded, getSongTime } from './audioEngine.js';

const EXPORT_W = 1280;
const EXPORT_H = 720;
const EXPORT_BLOOM_FACTOR = 0.7;

let target = null; // { renderer, composer, bloomPass, camera? }
let exportMode = false;
let saved = null;
let pngWaiters = [];

export function registerRenderTarget({ renderer, composer, bloomPass, camera = null }) {
  target = { renderer, composer, bloomPass, camera };
}

export function getCanvas() {
  if (!target) throw new Error('getCanvas: registerRenderTarget nu a fost apelat');
  return target.renderer.domElement;
}

export function isExportMode() {
  return exportMode;
}

function applySize(w, h, pixelRatio, updateStyle) {
  const { renderer, composer, camera } = target;
  renderer.setPixelRatio(pixelRatio);
  renderer.setSize(w, h, updateStyle);
  composer.setPixelRatio(pixelRatio);
  composer.setSize(w, h);
  if (camera) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
}

// Formatele de export: 16:9 (implicit) și 9:16 pentru Reels/TikTok (720×1280, pixelRatio 1, ca performanța).
export const EXPORT_SIZES = {
  '16:9': { width: EXPORT_W, height: EXPORT_H },
  '9:16': { width: EXPORT_H, height: EXPORT_W },
};

// 1280×720 (sau `size`), pixelRatio 1, bloom ×0,7, ceas fără outputLatency și fără offset.
export function setExportMode(on, size = EXPORT_SIZES['16:9']) {
  on = !!on;
  if (!target || on === exportMode) {
    setExportClock(on);
    exportMode = on;
    return;
  }
  const { renderer, bloomPass } = target;
  if (on) {
    const cur = renderer.getSize(new Vector2());
    saved = {
      w: cur.x,
      h: cur.y,
      pixelRatio: renderer.getPixelRatio(),
      bloom: bloomPass ? bloomPass.strength : null,
    };
    applySize(size.width, size.height, 1, false); // canvas-ul rămâne întins pe ecran prin CSS
    renderer.domElement.style.objectFit = 'contain'; // 9:16 pe un ecran 16:9: cu benzi, nu turtit
    if (bloomPass) bloomPass.strength = saved.bloom * EXPORT_BLOOM_FACTOR;
  } else if (saved) {
    applySize(saved.w, saved.h, saved.pixelRatio, false);
    renderer.domElement.style.objectFit = '';
    if (bloomPass && saved.bloom !== null) bloomPass.strength = saved.bloom;
    saved = null;
  }
  setExportClock(on);
  exportMode = on;
}

// Imediat după composer.render() în bucla de randare.
export function afterRender() {
  if (pngWaiters.length === 0) return;
  const waiters = pngWaiters;
  pngWaiters = [];
  const canvas = getCanvas();
  canvas.toBlob((blob) => waiters.forEach((resolve) => resolve(blob)), 'image/png');
}

// Promise<Blob> PNG cu frame-ul randat imediat după apel.
export function capturePngAfterRender() {
  return new Promise((resolve) => pngWaiters.push(resolve));
}
