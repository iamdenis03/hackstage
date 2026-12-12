import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { loadTrack, startPlayback, getSongTime, getTrackDuration } from './engine/audioEngine.js';
import { registerRenderTarget, afterRender, isExportMode } from './engine/exportInterface.js';
import { buildScene } from './scene/buildScene.js';
import { VolumetricPass } from './scene/VolumetricPass.js';
import { ATMOSPHERE, BEAM_PROFILES, QUALITY_PRESETS } from './scene/beamProfiles.js';
import { BEAM_TESTS } from './scene/beamTest.js';
import './ui/panel.js'; // D5: panoul de upload/prompt; emite hs:scene, hs:track, hs:show pe window
import mockSceneConfig from '../../shared/mocks/scene-config.example.json';

const TRACK_URL = '/demo.mp3';
const params = new URLSearchParams(location.search);
const beamTest = BEAM_TESTS[params.get('beamtest')] ?? null;
const sceneConfig = beamTest ? beamTest.config : mockSceneConfig;
let qualityName = QUALITY_PRESETS[params.get('quality')] ? params.get('quality') : (params.has('perf') ? 'low' : 'medium');

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
// Neutral (Khronos PBR Neutral) păstrează nuanța și saturația; ACES trage roșul spre portocaliu.
renderer.toneMapping = THREE.NeutralToneMapping; // aplicat o singură dată, în OutputPass
renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY_PRESETS[qualityName].maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight, false);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060a);
scene.fog = new THREE.FogExp2(0x05060a, 0.006);

// Coordonate: metri, y în sus, origine la marginea din față a scenei; scena spre +Z, publicul la -Z.
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
const CAMERAS = {
  1: { pos: [0, 7, -26], target: [0, 6, 9] },   // din public
  2: { pos: [34, 9, 4], target: [0, 6, 8] },    // din lateral
  3: { pos: [0, 42, -4], target: [0, 0, 8] },   // de sus
  4: { pos: [0, 6.4, 7.4], target: [0, 13, 12] }, // în interiorul fasciculului de test, spre sursă
};
function setCamera(key) {
  const c = CAMERAS[key];
  camera.position.fromArray(c.pos);
  controls.target.fromArray(c.target);
  controls.update();
}
setCamera(params.get('cam') ?? 1);

const atmosphere = { ...ATMOSPHERE, hazeDensity: sceneConfig.haze.density };
const sceneApi = buildScene(sceneConfig, scene, { maxBeams: beamTest?.maxBeams });
beamTest?.apply(sceneApi);
window.__hs = { sceneApi, atmosphere, setCamera }; // doar pentru debug în consolă

const composer = new EffectComposer(renderer);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const volumetricPass = new VolumetricPass(scene, camera, sceneApi.beams);
composer.addPass(volumetricPass);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), atmosphere.bloomStrength, atmosphere.bloomRadius, atmosphere.bloomThreshold);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

registerRenderTarget({ renderer, composer, bloomPass, camera });

function applyAtmosphere() {
  renderer.toneMappingExposure = atmosphere.exposure;
  bloomPass.strength = atmosphere.bloomStrength;
  bloomPass.radius = atmosphere.bloomRadius;
  bloomPass.threshold = atmosphere.bloomThreshold;
}

function applyQuality(name) {
  qualityName = name;
  const q = QUALITY_PRESETS[name];
  sceneApi.beams.setQuality(q);
  volumetricPass.setQuality(q);
  sceneApi.setSurfaceLights(q.surfaceLights);
  bloomPass.enabled = q.bloom;
  if (!isExportMode()) {
    const pr = Math.min(window.devicePixelRatio, q.maxPixelRatio);
    renderer.setPixelRatio(pr);
    composer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    composer.setSize(window.innerWidth, window.innerHeight);
  }
}
applyAtmosphere();
applyQuality(qualityName);

window.addEventListener('resize', () => {
  if (isExportMode()) return; // exportul ține 1280×720 fix
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
});

window.addEventListener('keydown', (e) => {
  if (e.target.closest?.('input, textarea, .lil-gui')) return;
  if (CAMERAS[e.key]) setCamera(e.key);
  const names = Object.keys(QUALITY_PRESETS);
  if (e.key === 'q' || e.key === 'Q') applyQuality(names[(names.indexOf(qualityName) + 1) % names.length]);
  if (e.key === 'p' || e.key === 'P') applyQuality(qualityName === 'low' ? 'medium' : 'low');
});

// Reglaj de mână: ?gui
if (params.has('gui')) {
  import('three/examples/jsm/libs/lil-gui.module.min.js').then(({ GUI }) => {
    const gui = new GUI({ title: 'Hackstage look' });
    gui.add({ quality: qualityName }, 'quality', Object.keys(QUALITY_PRESETS)).onChange(applyQuality);
    const fa = gui.addFolder('Atmosferă');
    fa.add(atmosphere, 'hazeDensity', 0, 1, 0.01);
    fa.add(atmosphere, 'scattering', 0, 4, 0.01);
    fa.add(atmosphere, 'extinction', 0, 0.1, 0.001);
    fa.add(atmosphere, 'anisotropy', -0.2, 0.9, 0.01);
    fa.add(atmosphere, 'noiseStrength', 0, 1.5, 0.01);
    fa.add(atmosphere, 'noiseScale', 0.02, 1, 0.01);
    fa.add(atmosphere, 'noiseSpeed', 0, 2, 0.01);
    fa.add(atmosphere, 'surfaceIntensity', 0, 4, 0.01).onChange((v) => sceneApi.refreshProfiles({ surface: v }));
    const fp = gui.addFolder('Post');
    fp.add(atmosphere, 'exposure', 0.2, 3, 0.01).onChange(applyAtmosphere);
    fp.add(atmosphere, 'bloomStrength', 0, 2, 0.01).onChange(applyAtmosphere);
    fp.add(atmosphere, 'bloomRadius', 0, 1, 0.01).onChange(applyAtmosphere);
    fp.add(atmosphere, 'bloomThreshold', 0, 5, 0.01).onChange(applyAtmosphere);
    for (const [type, p] of Object.entries(BEAM_PROFILES)) {
      const f = gui.addFolder(`Profil ${type}`);
      f.close();
      const ranges = {
        halfAngle: [0.3, 40, 0.1], range: [2, 80, 0.5], aperture: [0.02, 0.4, 0.005], edgeSoftness: [0, 1, 0.01],
        core: [0, 10, 0.05], attenuation: [0, 1.5, 0.01], lensGlow: [0, 6, 0.05], lensEmission: [0, 40, 0.5],
        goboRays: [0, 40, 1], goboAmount: [0, 1, 0.01], goboSpeed: [0, 1, 0.01], intensity: [0, 4, 0.01], surface: [0, 4, 0.01],
      };
      for (const [k, [min, max, step]] of Object.entries(ranges)) {
        f.add(p, k, min, max, step).onChange(() => sceneApi.refreshProfiles());
      }
    }
  });
}

const playBtn = document.getElementById('play');
const debugEl = document.getElementById('debug');

playBtn.addEventListener('click', async () => {
  playBtn.disabled = true;
  try {
    if (!getTrackDuration()) await loadTrack(TRACK_URL);
    await startPlayback(0);
  } catch (err) {
    console.error(err);
    playBtn.textContent = 'Eroare (vezi consola)';
  } finally {
    playBtn.disabled = false;
  }
});

// Mișcare subtilă în repaus (până există cue player): ?still o oprește.
const idleAnimate = params.has('still')
  ? null
  : beamTest
    ? beamTest.animate ?? null
    : (t, api) => {
        for (const f of api.fixtures.values()) {
          if (f.type === 'strobe') continue;
          api.setFixture(f.id, {
            pan: f.basePan + 6 * Math.sin(0.35 * t + f.index * 0.55),
            tilt: f.baseTilt + 3 * Math.sin(0.27 * t + f.index * 0.8),
          });
        }
      };

let fpsFrames = 0;
let fpsLast = performance.now();
let fps = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const t = now / 1000; // ceas vizual (haze, mișcare în repaus), NU ceasul show-ului
  controls.update();
  idleAnimate?.(t, sceneApi);
  sceneApi.beams.update(t, atmosphere);
  composer.render();
  afterRender();

  fpsFrames += 1;
  if (now - fpsLast >= 1000) {
    fps = (fpsFrames * 1000) / (now - fpsLast);
    fpsFrames = 0;
    fpsLast = now;
  }
  debugEl.textContent = `t = ${getSongTime().toFixed(3)} s · ${fps.toFixed(0)} fps · ${qualityName} · ${sceneApi.beams.count} fascicule`;
}
requestAnimationFrame(frame);
