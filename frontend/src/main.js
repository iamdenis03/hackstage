import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { loadTrack, startPlayback, getSongTime, getTrackDuration } from './engine/audioEngine.js';
import { registerRenderTarget, afterRender, isExportMode } from './engine/exportInterface.js';
import { buildScene } from './scene/buildScene.js';
import mockSceneConfig from '../../shared/mocks/scene-config.example.json';

const TRACK_URL = '/demo.mp3';

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight, false);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060a);

// Coordonate: metri, y în sus, origine la marginea din față a scenei; scena spre +Z, publicul la -Z.
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
camera.position.set(0, 7, -26);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, 6, 9);
controls.enableDamping = true;
controls.update();

const sceneApi = buildScene(mockSceneConfig, scene);
window.__hs = { sceneApi }; // doar pentru debug în consolă

const composer = new EffectComposer(renderer);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.8, 0.4, 0.8);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

registerRenderTarget({ renderer, composer, bloomPass, camera });

window.addEventListener('resize', () => {
  if (isExportMode()) return; // exportul ține 1280×720 fix
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
});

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

function frame() {
  requestAnimationFrame(frame);
  controls.update();
  debugEl.textContent = `t = ${getSongTime().toFixed(3)} s`;
  composer.render();
  afterRender();
}
requestAnimationFrame(frame);
