import * as THREE from 'three';
import { REF } from './refConfig.js';
import { planTimeline, evaluatePose, createPoseBuffers } from './choreography.js';
import { createPerformer } from './performer.js';
import { createRefCamera } from './refCamera.js';
import { createWireframeView } from './wireframe.js';
import { FRONT_Z } from '../venue/portal/portalConfig.js';
import { loadTrack, startPlayback, stopPlayback, getSongTime, getTrackBuffer } from '../engine/audioEngine.js';

// Secvența de referință de 8 s (`?venue=portal&mode=wireframe`), varianta simplă: scena în wireframe, un schelet
// de 1,65 m care se mișcă puțin (deschide brațul, un pas, întinde mâna) și o cameră lentă, continuă.
// Fără show de lumini. Tot ce se vede depinde DOAR de timpul local t (0…8 s): seek = redare.
// Melodia e opțională (fișier ales de utilizator + secunda de start); cu ea, ceasul e getSongTime() − start.

const DECK_TOP = 1.8; // portalConfig.deck.height

export function createReferenceMode({ scene, camera, controls, renderer, venue, renderFrame, setRenderSize }) {
  const D = REF.durationSec;
  const FPS = REF.fps;
  const N = REF.frames; // 240
  const root = new THREE.Vector3(REF.performer.root.x, DECK_TOP, FRONT_Z + REF.performer.root.d);
  const ctx = { root, durationSec: D, plan: planTimeline(null, REF) };
  const pose = createPoseBuffers();
  const performer = createPerformer(REF.performer);
  scene.add(performer.group);
  const cam = createRefCamera(REF.camera, root);
  const wire = createWireframeView({
    scene, roots: [venue.stage.root, venue.hardware, venue.studio], studioFloor: venue.studioFloor,
  });
  wire.setEnabled(true);

  let t = 0;
  let playing = false;
  let wall0 = 0;       // ceasul fără melodie: t = t0 + (acum − wall0)
  let t0 = 0;
  let audio = false;   // e încărcată o melodie
  let start = REF.audio.defaultStart;
  let freeCam = false;
  let exporting = false;

  function evaluate(time) {
    t = Math.min(Math.max(time, 0), D);
    evaluatePose(t, null, REF.performer, ctx, pose);
    performer.apply(pose);
    if (!freeCam || exporting) controls.target.copy(cam.apply(camera, t, D));
  }

  // ---- UI ----
  const el = document.createElement('div');
  el.id = 'ref-panel';
  el.innerHTML = `
    <button data-a="play">Play</button>
    <button data-a="first" title="primul cadru">|‹</button>
    <button data-a="prev" title="cadrul anterior">‹</button>
    <button data-a="next" title="cadrul următor">›</button>
    <button data-a="last" title="ultimul cadru">›|</button>
    <input data-a="slider" type="range" min="0" max="${N - 1}" step="1" value="0">
    <span data-a="time"></span>
    <label><input data-a="wire" type="checkbox" checked> wireframe</label>
    <label><input data-a="free" type="checkbox"> cameră liberă</label>
    <label class="file">melodie <input data-a="file" type="file" accept="audio/*"></label>
    <label>start <input data-a="start" type="number" min="0" step="0.1" value="${start}" style="width:4.5em"> s</label>
    <button data-a="export">Export 1920×1080</button>
    <span data-a="status"></span>`;
  Object.assign(el.style, {
    position: 'fixed', left: '12px', right: '12px', bottom: '12px', zIndex: 20, display: 'flex', flexWrap: 'wrap',
    gap: '8px', alignItems: 'center', padding: '8px 10px', background: 'rgba(10,12,16,0.85)', color: '#dfe6f0',
    font: '13px system-ui, sans-serif', borderRadius: '8px',
  });
  document.body.appendChild(el);
  const $ = (a) => el.querySelector(`[data-a="${a}"]`);
  const status = (s) => { $('status').textContent = s; };

  function pause() {
    if (!playing) return;
    playing = false;
    if (audio) stopPlayback();
  }
  async function play() {
    if (playing) return;
    if (t >= D - 1 / FPS) t = 0;
    playing = true;
    t0 = t;
    wall0 = performance.now();
    if (audio) await startPlayback(start + t);
  }
  function seekFrame(f) {
    pause();
    evaluate(Math.min(Math.max(Math.round(f), 0), N - 1) / FPS);
  }
  const frameOf = () => Math.min(N - 1, Math.floor(t * FPS + 1e-6));

  el.addEventListener('click', (e) => {
    const a = e.target.dataset?.a;
    if (a === 'play') (playing ? pause() : play());
    else if (a === 'first') seekFrame(0);
    else if (a === 'last') seekFrame(N - 1);
    else if (a === 'prev') seekFrame(frameOf() - 1);
    else if (a === 'next') seekFrame(frameOf() + 1);
    else if (a === 'export') exportVideo();
  });
  $('slider').addEventListener('input', (e) => seekFrame(Number(e.target.value)));
  $('wire').addEventListener('change', (e) => wire.setEnabled(e.target.checked));
  $('free').addEventListener('change', (e) => { freeCam = e.target.checked; if (!freeCam) evaluate(t); });
  $('start').addEventListener('change', (e) => { pause(); start = Math.max(0, Number(e.target.value) || 0); });
  $('file').addEventListener('change', async (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    pause();
    status('încarc melodia…');
    try {
      const { durationSec } = await loadTrack(URL.createObjectURL(f));
      audio = true;
      status(`melodie: ${durationSec.toFixed(1)} s`);
    } catch (err) {
      audio = false;
      status(`nu pot încărca melodia (${err.message})`);
    }
  });
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range' && e.target.type !== 'checkbox') return;
    if (e.code === 'Space') { e.preventDefault(); playing ? pause() : play(); }
    else if (e.code === 'ArrowLeft') seekFrame(frameOf() - 1);
    else if (e.code === 'ArrowRight') seekFrame(frameOf() + 1);
  });

  // ---- pe cadru (din bucla principală) ----
  function update(nowMs) {
    if (exporting) return;
    if (playing) {
      const time = audio ? getSongTime() - start : t0 + (nowMs - wall0) / 1000;
      if (time >= D) { pause(); evaluate(D - 1 / FPS); } // se oprește pe ultimul cadru (239)
      else evaluate(time);
    } else if (!freeCam) evaluate(t);
    $('play').textContent = playing ? 'Pauză' : 'Play';
    const f = frameOf();
    $('slider').value = String(f);
    const audioTxt = audio ? ` · melodie ${(start + t).toFixed(2)} s (${start.toFixed(1)}–${(start + D).toFixed(1)})` : '';
    $('time').textContent = `${t.toFixed(3)} s · cadru ${f}/${N - 1}${audioTxt}`;
  }

  // ---- export cadru cu cadru: DOAR la apăsarea butonului ----
  async function exportVideo() {
    if (exporting) return;
    pause();
    exporting = true;
    const btn = $('export');
    btn.disabled = true;
    const { width: W, height: H } = REF.export;
    const restore = setRenderSize(W, H);
    try {
      const mb = await import('mediabunny');
      const mp4 = await mb.canEncodeVideo('avc', { width: W, height: H });
      const output = new mb.Output({
        format: mp4 ? new mb.Mp4OutputFormat() : new mb.WebMOutputFormat(),
        target: new mb.BufferTarget(),
      });
      const video = new mb.CanvasSource(renderer.domElement, { codec: mp4 ? 'avc' : 'vp9', bitrate: mb.QUALITY_HIGH });
      output.addVideoTrack(video, { frameRate: FPS });
      let audioSrc = null;
      let slice = null;
      const buf = audio ? getTrackBuffer() : null;
      if (buf) {
        let codec = null; // AAC (Chrome pe Mac/Windows) sau Opus (merge și în MP4)
        for (const c of mp4 ? ['aac', 'opus'] : ['opus']) if (!codec && await mb.canEncodeAudio(c)) codec = c;
        if (!codec) status('browserul nu poate coda sunetul: exportul iese fără sunet');
        if (codec) {
          const sr = buf.sampleRate;
          const from = Math.min(Math.round(start * sr), buf.length);
          const len = Math.max(1, Math.min(Math.round(D * sr), buf.length - from));
          slice = new AudioBuffer({ length: len, numberOfChannels: buf.numberOfChannels, sampleRate: sr });
          for (let c = 0; c < buf.numberOfChannels; c++) slice.copyToChannel(buf.getChannelData(c).subarray(from, from + len), c);
          audioSrc = new mb.AudioBufferSource({ codec, bitrate: mb.QUALITY_HIGH });
          output.addAudioTrack(audioSrc);
        }
      }
      await output.start();
      for (let f = 0; f < N; f++) {
        evaluate(f / FPS);       // starea exactă a cadrului f
        renderFrame();           // randare sincronă în canvas (preserveDrawingBuffer)
        await video.add(f / FPS, 1 / FPS);
        if (f % 10 === 0) status(`export: cadrul ${f + 1}/${N}`);
      }
      video.close();
      if (audioSrc) { await audioSrc.add(slice); audioSrc.close(); }
      await output.finalize();
      const ext = mp4 ? 'mp4' : 'webm';
      const blob = new Blob([output.target.buffer], { type: `video/${ext}` });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${REF.export.filename}.${ext}`;
      a.click();
      status(`export gata: ${N} cadre, ${ext}${audioSrc ? ' + sunet' : ' fără sunet'}`);
    } catch (err) {
      console.error(err);
      status(`export eșuat: ${err.message}`);
    } finally {
      restore();
      exporting = false;
      btn.disabled = false;
      evaluate(t);
    }
  }

  evaluate(0);
  return {
    update,
    get exporting() { return exporting; },
    get controlsCamera() { return !freeCam; },
    evaluate,
    get time() { return t; },
    pose,
    root,
  };
}
