// Singurul AudioContext al aplicației + ceasul show-ului.
// Ceas live:   ctx.currentTime − startedAt − outputLatency + offset
// Ceas export: ctx.currentTime − startedAt  (sunetul înregistrat nu trece prin boxe)

let ctx = null;
let masterGain = null;
let buffer = null;
let source = null;
let startedAt = 0; // ctx.currentTime la care melodia ar fi fost la 0 s
let playing = false;
let pausedSongTime = 0;
let userOffsetSec = 0;
let exportClock = false;
const endedCallbacks = new Set();

export function getAudioContext() {
  if (!ctx) {
    ctx = new AudioContext();
    masterGain = ctx.createGain();
    masterGain.connect(ctx.destination);
  }
  return ctx;
}

export function getAudioOutputNode() {
  getAudioContext();
  return masterGain;
}

export async function loadTrack(url) {
  const c = getAudioContext();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`loadTrack: ${url} → HTTP ${res.status}`);
  const data = await res.arrayBuffer();
  stopPlayback();
  buffer = await c.decodeAudioData(data);
  pausedSongTime = 0;
  return { durationSec: buffer.duration };
}

export function getTrackDuration() {
  return buffer ? buffer.duration : 0;
}

export async function startPlayback(fromSec = 0) {
  if (!buffer) throw new Error('startPlayback: niciun track încărcat (loadTrack)');
  const c = getAudioContext();
  if (c.state === 'suspended') await c.resume(); // cere gest al utilizatorului
  stopPlayback();
  const src = c.createBufferSource();
  src.buffer = buffer;
  src.connect(masterGain);
  src.onended = () => {
    if (source !== src) return; // oprit manual sau înlocuit
    playing = false;
    source = null;
    pausedSongTime = buffer.duration;
    endedCallbacks.forEach((cb) => cb());
  };
  const when = c.currentTime;
  startedAt = when - fromSec;
  src.start(when, fromSec);
  source = src;
  playing = true;
}

export function stopPlayback() {
  if (!source) return;
  pausedSongTime = rawSongTime();
  const src = source;
  source = null; // înainte de stop(), ca onended să nu trimită „ended”
  playing = false;
  try { src.stop(); } catch { /* deja oprit */ }
  src.disconnect();
}

export function onPlaybackEnded(cb) {
  endedCallbacks.add(cb);
  return () => endedCallbacks.delete(cb);
}

export function isPlaying() {
  return playing;
}

function rawSongTime() {
  return ctx.currentTime - startedAt;
}

function outputLatency() {
  // outputLatency nu există în toate browserele (Safari) → baseLatency → 0
  return ctx.outputLatency || ctx.baseLatency || 0;
}

export function getSongTime() {
  if (!playing || !ctx) return pausedSongTime;
  if (exportClock) return rawSongTime();
  return rawSongTime() - outputLatency() + userOffsetSec;
}

export function setUserOffsetMs(ms) {
  userOffsetSec = (Number(ms) || 0) / 1000;
}

export function getUserOffsetMs() {
  return userOffsetSec * 1000;
}

// Apelat doar din exportInterface.setExportMode.
export function setExportClock(on) {
  exportClock = !!on;
}
