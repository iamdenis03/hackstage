// Singurul AudioContext al aplicației + ceasul show-ului.
// Ceas live:   poziția AUDIBILĂ a melodiei + offset
//              audibil = ctx.currentTime − startedAt − latența ieșirii, latența fiind luată din
//              getOutputTimestamp() (unde există), altfel din outputLatency/baseLatency. O SINGURĂ scădere.
// Ceas export: ctx.currentTime − startedAt  (sunetul înregistrat nu trece prin boxe)
// Convenția offset-ului: pozitiv = show-ul vizual vine MAI DEVREME față de sunet.
// Pe pauză timpul îngheață exact unde era (fără salt), pe seek sare imediat la noua poziție.

let ctx = null;
let masterGain = null;
let buffer = null;
let source = null;
let startedAt = 0; // ctx.currentTime la care melodia ar fi fost la 0 s
let playing = false;
let pausedPos = 0;       // poziția în melodie (s) când nu cântă
let lastLatency = 0;     // latența de ieșire estimată (s), netezită
let clockMethod = 'none';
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
  pausedPos = 0;
  return { durationSec: buffer.duration };
}

// Bufferul decodat (pentru exportul cadru-cu-cadru al secvenței de referință: felia de 8 s a sunetului).
export function getTrackBuffer() {
  return buffer;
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
    pausedPos = buffer.duration;
    endedCallbacks.forEach((cb) => cb());
  };
  const when = c.currentTime;
  startedAt = when - fromSec;
  src.start(when, fromSec);
  source = src;
  playing = true;
}

// Oprește și păstrează poziția (= pauză). Exportul o folosește la final.
export function stopPlayback() {
  if (!source) return;
  pausedPos = rawSongTime();
  const src = source;
  source = null; // înainte de stop(), ca onended să nu trimită „ended”
  playing = false;
  try { src.stop(); } catch { /* deja oprit */ }
  src.disconnect();
}

export const pausePlayback = stopPlayback;

export function resumePlayback() {
  return startPlayback(pausedPos >= getTrackDuration() ? 0 : pausedPos);
}

// Seek: cântând → repornește de la poziție; în pauză → doar mută poziția (merge și fără track).
export async function seekTo(sec) {
  const dur = getTrackDuration();
  const pos = Math.max(0, dur ? Math.min(sec, dur) : sec);
  if (playing) await startPlayback(pos);
  else pausedPos = pos;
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

// Latența dintre ctx.currentTime și ce iese acum din boxe.
// getOutputTimestamp(): contextTime = momentul din context prezentat de dispozitiv la performanceTime;
// îl extrapolăm la performance.now(). Rezervă: outputLatency (lipsește în Safari) → baseLatency → 0.
function measureLatency() {
  let lat = null;
  if (typeof ctx.getOutputTimestamp === 'function') {
    const ts = ctx.getOutputTimestamp();
    if (ts.contextTime > 0 && ts.performanceTime > 0) {
      const audibleCtxTime = ts.contextTime + (performance.now() - ts.performanceTime) / 1000;
      const l = ctx.currentTime - audibleCtxTime;
      if (l >= 0 && l < 0.5) { lat = l; clockMethod = 'outputTimestamp'; }
    }
  }
  if (lat === null) {
    lat = ctx.outputLatency || ctx.baseLatency || 0;
    clockMethod = ctx.outputLatency ? 'outputLatency' : (ctx.baseLatency ? 'baseLatency' : 'none');
  }
  // netezire: valoarea brută sare cu câte un bloc audio; latența reală e practic constantă
  lastLatency = lastLatency === 0 ? lat : lastLatency + (lat - lastLatency) * 0.05;
  return lastLatency;
}

export function getSongTime() {
  if (exportClock) return playing ? rawSongTime() : pausedPos;
  if (!playing || !ctx) return pausedPos - lastLatency + userOffsetSec; // îngheață fără salt
  return rawSongTime() - measureLatency() + userOffsetSec;
}

// Poziția redării (fără latență și offset), pentru UI de seek.
export function getPlaybackPosition() {
  return playing ? rawSongTime() : pausedPos;
}

export function getClockInfo() {
  return { method: clockMethod, latencyMs: lastLatency * 1000, offsetMs: userOffsetSec * 1000, playing };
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
