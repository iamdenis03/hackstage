import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  loadTrack, startPlayback, pausePlayback, resumePlayback, seekTo, isPlaying, getSongTime, getTrackDuration,
  getPlaybackPosition, onPlaybackEnded, setUserOffsetMs, getUserOffsetMs, getClockInfo, stopPlayback,
} from './engine/audioEngine.js';
import { registerRenderTarget, afterRender, isExportMode } from './engine/exportInterface.js';
import { buildScene } from './scene/buildScene.js';
import { createScreenContent } from './scene/screenContent.js';
import { VolumetricPass, NO_DEPTH_LAYER } from './scene/VolumetricPass.js';
import { FloorReflection } from './scene/floorReflection.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { buildNightEnvironment } from './scene/environment.js';
import { setupVenue } from './venue/venue.js';
import { portalSceneConfig } from './venue/portal/portalRig.js';
import { createCinematicCamera } from './scene/cinematicCamera.js';
import { ATMOSPHERE, BEAM_PROFILES, QUALITY_PRESETS, QUALITY_ORDER, qualityFromParams } from './scene/beamProfiles.js';
import { BEAM_TESTS } from './scene/beamTest.js';
import { createCuePlayer } from './show/cuePlayer.js';
import { LEVELS } from './show/layers.js';
import { createPromoLayer, registerPromoLayer } from './promo/promoLayer.js';
import './ui/panel.js'; // D5: panoul de upload/prompt; emite hs:scene, hs:track, hs:show pe window
import mockSceneConfig from '../../shared/mocks/scene-config.example.json';
import mockShowCues from '../../shared/mocks/show-cues.example.json';

const TRACK_URL = '/demo.mp3';
const params = new URLSearchParams(location.search);
// Scena implicită = THE PORTAL cu show-ul (NIBIRU). `?venue=none` = scena generată clasică;
// `?scene=`, `?beamtest`, `?debug`, `?cam` păstrează și ele scena clasică.
if (!params.has('venue') && !['scene', 'beamtest', 'debug', 'cam'].some((k) => params.has(k))) {
  params.set('venue', 'portal');
  if (!params.has('lights')) params.set('lights', 'show');
}
if (params.get('venue') === 'none') params.delete('venue');
const beamTest = BEAM_TESTS[params.get('beamtest')] ?? null;
const sceneConfig = beamTest ? beamTest.config : mockSceneConfig;
let qualityName = qualityFromParams(params); // ?quality > ?perf=2 > ?perf > medium (vezi beamProfiles.js)

const canvas = document.getElementById('stage');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
// Neutral (Khronos PBR Neutral) păstrează nuanța și saturația; ACES trage roșul spre portocaliu.
renderer.toneMapping = THREE.NeutralToneMapping; // aplicat o singură dată, în OutputPass
renderer.setPixelRatio(Math.min(window.devicePixelRatio, QUALITY_PRESETS[qualityName].maxPixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight, false);

RectAreaLightUniformsLib.init(); // necesar o dată pentru RectAreaLight (lumina ecranelor)
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x05060a);
scene.fog = new THREE.FogExp2(0x05060a, 0.006);

// Coordonate: metri, y în sus, origine la marginea din față a scenei; scena spre +Z, publicul la -Z.
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
camera.layers.enable(NO_DEPTH_LAYER); // zăbrelele truss-ului (vezi VolumetricPass)
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
const CAMERAS = {
  1: { pos: [0, 7, -26], target: [0, 6, 9] },   // din public
  2: { pos: [34, 9, 4], target: [0, 6, 8] },    // din lateral
  3: { pos: [0, 42, -4], target: [0, 0, 8] },   // de sus
  4: { pos: [0, 6.4, 7.4], target: [0, 13, 12] }, // în interiorul fasciculului de test, spre sursă
};
// Camera cinematică: implicit în vizualizarea show-ului și la export; nu în paginile de test/editor
// (?beamtest, ?debug, ?bench) și nu dacă s-a cerut o cameră fixă (?cam). ?cinematic=0|1 forțează.
const cine = createCinematicCamera();
// Portal cu show (implicit): vederea `ref` e la 700 m, unde haze-ul (extincție 0,03/m) stinge complet fasciculele;
// pornim cu camera cinematică (5–60 m). Cu `&view=` rămâne unghiul de inspecție cerut.
const showVenue = params.get('lights') === 'show' && !params.has('view');
let cinematic = params.get('cinematic') === '1' ||
  (params.get('cinematic') !== '0' && !params.has('beamtest') && !params.has('debug') && !params.has('bench') && !params.has('cam') && (!params.has('venue') || showVenue));
function setCinematic(on) {
  cinematic = !!on;
  // Pe venue, unghiurile fixe își pun singure fov-ul; resetul la 50° ar sări din cadrul cinematic.
  if (!cinematic && !params.has('venue')) { camera.fov = 50; camera.updateProjectionMatrix(); }
}
// Camera cinematică lucrează la 5–60 m de scenă; vederile venue (ex. `ref`, la 700 m) lasă near/far strânse
// (near ≈ 580 m), care ar tăia toată scena. Le refac înainte de fiecare cadru cinematic (și în export).
function cinematicClip() {
  if (camera.near !== 0.1 || camera.far !== 800) { camera.near = 0.1; camera.far = 800; camera.updateProjectionMatrix(); }
}
// Camera în export (fereastra de export: hs:export-camera {mode}): cinematică implicit, sau unghiul de acum.
let exportCamera = params.get('cinematic') === '0' ? 'current' : 'cinematic';
window.addEventListener('hs:export-camera', (e) => { exportCamera = e.detail?.mode === 'current' ? 'current' : 'cinematic'; });
const cinematicActive = () => cinematic || (isExportMode() && exportCamera === 'cinematic');
// Camerele fixe (tastele 1–4): preiau imediat controlul manual.
function setCamera(key) {
  const c = CAMERAS[key];
  setCinematic(false);
  camera.position.fromArray(c.pos);
  controls.target.fromArray(c.target);
  controls.update();
}
setCamera(params.get('cam') ?? 1);
if (params.get('cinematic') !== '0' && !params.has('beamtest') && !params.has('debug') && !params.has('bench') && !params.has('cam') && (!params.has('venue') || showVenue)) setCinematic(true);
controls.addEventListener('start', () => setCinematic(false)); // utilizatorul trage cu mouse-ul → manual
// Zoom out cu mouse-ul: vederile venue fixează near/far în jurul distanței lor (far = dist + 250), iar în rest
// far = 500–800 și ceața exp2 înghite tot peste ~300 m → ecran negru. Planurile urmează distanța camerei,
// iar zoom-ul are o limită (scena rămâne în cadru).
controls.minDistance = 2;
controls.maxDistance = 900;
controls.addEventListener('change', () => {
  if (cinematicActive()) return;
  const d = camera.position.distanceTo(controls.target);
  const near = Math.max(0.1, d - 150);
  const far = d + 300;
  if (near < camera.near || near > camera.near * 2 || far > camera.far || far < camera.far * 0.5) {
    camera.near = near; camera.far = far; camera.updateProjectionMatrix();
  }
  if (scene.fog) scene.fog.density = d > 120 ? 0.006 * 120 / d : 0.006; // ceața nu înnegrește scena de departe
});

// Scenă dedicată (`?venue=portal`): rig-ul ei (104 corpuri) intră în același motor, ca scenă „bare”
// (fără podea/structură generată; arhitectura o aduce src/venue). Fasciculele aprinse rămân max 24.
const venueName = params.get('venue');
const venueLights = params.get('lights') ?? (params.has('bench') ? 'show' : 'off'); // benchmark-ul pe venue rulează show-ul
const startConfig = venueName === 'portal' ? portalSceneConfig(sceneConfig.palette) : sceneConfig;
const atmosphere = { ...ATMOSPHERE, hazeDensity: startConfig.haze.density };
const floorReflection = new FloorReflection(0.05); // planul = fața deck-ului (podeaua e cu 5 cm mai jos)
let sceneApi = buildScene(startConfig, scene, { maxBeams: beamTest?.maxBeams, reflection: floorReflection, bare: venueName === 'portal' });
cine.setScene(sceneApi);
let envMap = buildNightEnvironment(renderer, sceneConfig.palette); // reflexiile metalului (truss, corpuri)
sceneApi.setEnvironment(envMap.texture); // doar pe metal: podeaua are reflexia ei planară
beamTest?.apply(sceneApi);
// Show Promo: avatar + IMAG + text peste video + camera de teaser (src/promo/). Oprit până îl pornește panoul.
const promo = createPromoLayer({ scene, camera });
promo.setScene(sceneConfig);
registerPromoLayer(promo);
window.__hs = { sceneApi, atmosphere, setCamera, promo, cinematic: { setManual: (m) => setCinematic(!m), get on() { return cinematic; }, cine } }; // doar pentru debug în consolă

// ---- Show: cue player-ul citește DOAR getSongTime(); o instanță pe show, fără buclă proprie ----
let playbackMode = params.get('mode') === 'strict' ? 'strict' : 'preview';
// Strobe real implicit (decizia lui Denis, 12 dec). Modul sigur (anti-flash, WCAG 2.2 2.3.1) doar cu ?safe=1 sau
// __hs.setSafety(true); el forțează nivelul de complexitate Simplu.
let safety = params.get('safe') === '1';
// Complexitatea luminilor: show-ul complet e Intens; panoul trimite hs:complexity {level}. ?complexity= la pornire.
let complexity = LEVELS.includes(params.get('complexity')) ? params.get('complexity') : 'intens';
const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
const playerOptions = () => ({ mode: playbackMode, safety, complexity, reducedMotion: !!reducedMotionQuery?.matches });
reducedMotionQuery?.addEventListener?.('change', () => player?.setOptions({ reducedMotion: reducedMotionQuery.matches }));
// Contractul cu panoul (D5): hs:error {source: 'track' | 'scene' | 'show', message}, afișat în panou.
function reportError(source, message) {
  window.dispatchEvent(new CustomEvent('hs:error', { detail: { source, message } }));
}
let player = null;
let currentShow = null;
let venueScreenContent = null; // ecranele LED ale scenei Portal (vezi venueScreens mai jos)
let screenVideo = null; // clipul de pe ecrane (hs:screen-video)
let screenVideoTex = null;
let screenMode = 'auto';
let showGeneration = 0;
let lab = null; // laboratorul de efecte (?debug=effects)
function loadShow(show) {
  if (!show || !Array.isArray(show.beats) || !Array.isArray(show.cues)) {
    console.error('hs:show: show invalid (lipsesc beats/cues), îl păstrez pe cel curent');
    reportError('show', 'Show invalid (lipsesc beats/cues); rămâne show-ul anterior.');
    return false;
  }
  currentShow = show;
  lab?.reset();
  player = createCuePlayer(show, sceneApi, playerOptions());
  sceneApi.screenContent.setShow(show);
  venueScreenContent?.setShow(show);
  cine.setShow(show);
  showGeneration += 1;
  window.__hs.player = player;
  window.__hs.showGeneration = showGeneration;
  player.update(getSongTime(), { sampleDt }); // starea corectă imediat, fără să aștepte frame-ul următor
  return true;
}
function setPlaybackMode(m) {
  playbackMode = m === 'strict' ? 'strict' : 'preview';
  player?.setMode(playbackMode);
  lab?.syncFromMain();
}
function setSafety(on) {
  safety = !!on;
  player?.setOptions({ safety });
  lab?.syncFromMain();
}
function setComplexity(level) {
  if (!LEVELS.includes(level)) return;
  complexity = level;
  player?.setOptions({ complexity }); // instantaneu; se păstrează și pentru show-urile următoare (playerOptions)
}
window.addEventListener('hs:complexity', (e) => setComplexity(e.detail?.level));
Object.assign(window.__hs, { setComplexity, setSafety }); // consolă: __hs.setSafety(true) = mod sigur
// Perioada de eșantionare a strobe-ului (integrare pe cadru): media intervalelor dintre cadre în preview,
// 1/EXPORT_FPS în export. Nu e un ceas de show: timpul vine tot din getSongTime().
const EXPORT_FPS = 30;
let sampleDt = 1 / 60;
if (!beamTest && (!venueName || venueLights === 'show')) loadShow(mockShowCues); // venue: testele de rig nu au show
// Contractul cu panoul (D5): detail = ShowCues (acceptăm și { showCues }). Ascultat o singură dată.
window.addEventListener('hs:show', (e) => {
  const d = e.detail;
  loadShow(d && Array.isArray(d.cues) ? d : d?.showCues);
});
window.__hs.loadShow = loadShow;

// MSAA pe target-urile composer-ului (canvas-ul are antialias, dar compunerea randează în target-uri proprii):
// fără el, zăbrelele subțiri ale truss-urilor sclipesc. Numărul de eșantioane vine din presetare.
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(window.innerWidth, window.innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
const volumetricPass = new VolumetricPass(scene, camera, sceneApi.beams);
composer.addPass(volumetricPass);
const bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), atmosphere.bloomStrength, atmosphere.bloomRadius, atmosphere.bloomThreshold);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());
// Bloom la rezoluție redusă (presetarea MEDIUM/LOW): aceleași texturi, mai puțini pixeli. UnrealBloomPass
// lucrează intern la ½ din dimensiunea primită; aici o scalăm suplimentar cu bloomScale.
let bloomScale = 1;
const bloomBaseSize = new THREE.Vector2(1, 1);
const bloomSetSize = bloomPass.setSize.bind(bloomPass);
bloomPass.setSize = (w, h) => {
  bloomBaseSize.set(w, h);
  bloomSetSize(Math.max(2, Math.round(w * bloomScale)), Math.max(2, Math.round(h * bloomScale)));
};

registerRenderTarget({ renderer, composer, bloomPass, camera });
Object.assign(window.__hs, { renderer, composer, bloomPass, volumetricPass, camera, scene, controls, floorReflection }); // debug / benchmark

// hs:scene (detail = sceneConfig): reconstruiește scena și repornește player-ul pe show-ul curent.
function loadScene(cfg) {
  if (venueName) {
    console.warn('hs:scene ignorat: scena dedicată (?venue) rămâne');
    return false;
  }
  if (!cfg || !Array.isArray(cfg.fixtures) || !cfg.screens || !cfg.dimensions) {
    console.error('hs:scene: sceneConfig invalid, păstrez scena curentă');
    reportError('scene', 'Scenă invalidă; rămâne scena anterioară.');
    return false;
  }
  lab?.reset();
  sceneApi.dispose();
  sceneApi = buildScene(cfg, scene, { reflection: floorReflection });
  envMap.dispose();
  envMap = buildNightEnvironment(renderer, cfg.palette);
  sceneApi.setEnvironment(envMap.texture);
  window.__hs.sceneApi = sceneApi;
  applyScreenMedia();
  cine.setScene(sceneApi);
  atmosphere.hazeDensity = cfg.haze?.density ?? atmosphere.hazeDensity;
  volumetricPass.setBeams(sceneApi.beams);
  promo.setScene(cfg);
  applyQuality(qualityName);
  if (currentShow) loadShow(currentShow);
  return true;
}
window.addEventListener('hs:scene', (e) => loadScene(e.detail?.fixtures ? e.detail : e.detail?.sceneConfig));
window.__hs.loadScene = loadScene;

// hs:track (detail = {trackId, audioUrl}): oprește redarea și încarcă melodia nouă în același AudioContext.
// Vine înaintea primului hs:show al melodiei. Play-ul așteaptă încărcarea, ca să nu pornească melodia veche.
let trackUrl = TRACK_URL;
let trackLoading = null;
window.addEventListener('hs:track', async (e) => {
  const url = e.detail?.audioUrl;
  if (!url) {
    console.error('hs:track: lipsește audioUrl');
    reportError('track', 'Lipsește adresa melodiei (audioUrl).');
    return;
  }
  stopPlayback();
  trackUrl = url;
  const job = loadTrack(url);
  trackLoading = job;
  try {
    await job;
  } catch (err) {
    console.error(`hs:track: nu pot încărca ${url}`, err);
    reportError('track', `nu pot încărca melodia (${err?.message ?? err})`);
  } finally {
    if (trackLoading === job) trackLoading = null;
  }
});

function applyAtmosphere() {
  renderer.toneMappingExposure = atmosphere.exposure;
  bloomPass.strength = atmosphere.bloomStrength;
  bloomPass.radius = atmosphere.bloomRadius;
  bloomPass.threshold = atmosphere.bloomThreshold;
}

// Aplică o presetare din QUALITY_PRESETS (singura sursă de adevăr). Nu repornește melodia, nu resetează
// cue player-ul și nu reconstruiește scena; recompilează doar variantele de shader care chiar se schimbă,
// apoi le compilează imediat (nu la primul drop).
let beamsRendered = 0;
function applyQuality(name) {
  if (!QUALITY_PRESETS[name]) return;
  qualityName = name;
  const q = QUALITY_PRESETS[name];
  const pr = isExportMode() ? renderer.getPixelRatio() : Math.min(window.devicePixelRatio, q.maxPixelRatio);
  const fx = q.effectsMaxPixelRatio ? Math.min(1, q.effectsMaxPixelRatio / pr) : 1; // fasciculele (moi) nu la DPR 2
  sceneApi.beams.setQuality(q);
  volumetricPass.setQuality(q, fx);
  beamsRendered = sceneApi.setBeamBudget(q.beamBudget);
  sceneApi.setSurfaceLights(q.surfaceLights);
  sceneApi.setScreenLights(q.screenLights);
  floorReflection.setQuality(q.reflection);
  if (composer.renderTarget1.samples !== q.msaa) {
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) { rt.samples = q.msaa; rt.dispose(); }
  }
  bloomPass.enabled = q.bloom;
  bloomScale = q.bloomScale ?? 1; // bloom-ul NU scade cu fx: la rezoluție mică panourile mici pierd strălucirea
  if (!isExportMode()) {
    renderer.setPixelRatio(pr);
    composer.setPixelRatio(pr);
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    composer.setSize(window.innerWidth, window.innerHeight);
  } else {
    bloomPass.setSize(bloomBaseSize.x, bloomBaseSize.y);
  }
  renderer.compile(scene, camera);
  renderer.compile(sceneApi.beams.scene, camera);
  venue?.applyOverrides({ sceneApi, bloomPass, volumetricPass, floorReflection }); // inspecție: show-ul oprit
  window.__hs.quality = name;
}
window.__hs.applyQuality = applyQuality;
// Setările din interfață (hs:quality {name}): aceeași schimbare ca tasta P, cu indicatorul scurt.
window.addEventListener('hs:quality', (e) => {
  if (bench?.running || !QUALITY_PRESETS[e.detail?.name]) return;
  applyQuality(e.detail.name);
  showQualityToast();
});
// Scenă dedicată (`?venue=portal`, `&view=ref|front|elevated|threeq|side|rear|portal|wings|truss`): vezi src/venue/.
const venue = venueName ? setupVenue(venueName, { scene, renderer, camera, controls, lights: venueLights }) : null;
if (venue) { venue.setView(params.get('view') ?? 'ref'); window.__hs.venue = venue; }
// Ecranele LED ale Portal-ului (inel = central, aripi = laterale, booth): același conținut ca ecranele scenei
// clasice (generativ din paleta show-ului, pe beat, sau clipul urcat), în locul materialului LED stins.
if (venue?.stage?.screens?.length) {
  scene.updateMatrixWorld(true);
  const size = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const items = venue.stage.screens.map((m) => {
    m.geometry.computeBoundingBox();
    m.geometry.boundingBox.getSize(size);
    m.getWorldPosition(pos);
    return { id: m.name, role: m.name === 'screen-portal' ? 'center' : 'side', position: pos.toArray(), size: [Math.max(size.x, 0.1), Math.max(size.y, 0.1)], mesh: m };
  });
  venueScreenContent = createScreenContent({ screens: { items }, palette: startConfig.palette });
  for (const it of items) {
    const mat = venueScreenContent.makeMaterial(it);
    mat.uniforms.uBrightness.value = it.role === 'center' ? 0.45 : 0.25; // stinse: fasciculele rămân vedeta
    mat.uniforms.uGain.value = 1.5;
    it.mesh.material = mat;
  }
  if (currentShow) venueScreenContent.setShow(currentShow);
  applyScreenMedia();
}

// Presetările de cameră din interfață (hs:camera {preset, apply}): se aplică la alegere (apply) și la fiecare Play.
// 'free' = nu atinge camera. Pe venue, unghiurile fixe sunt vederi din venue.js; pe scena clasică, camerele 1–4.
const VENUE_VIEWS = { audience: 'audience', 'three-quarter': 'audience34', close: 'portal', side: 'threeq', top: 'elevated' };
const CLASSIC_CAMS = { audience: 1, 'three-quarter': 2, close: 1, side: 2, top: 3 };
let cameraPreset = 'free';
function applyCameraPreset(p = cameraPreset) {
  if (!p || p === 'free') return;
  promo.setCameraOn(false);
  if (p === 'cinematic') { setCinematic(true); return; }
  if (venue && VENUE_VIEWS[p]) { setCinematic(false); venue.setView(VENUE_VIEWS[p]); }
  else if (CLASSIC_CAMS[p]) setCamera(CLASSIC_CAMS[p]);
}
window.addEventListener('hs:camera', (e) => {
  cameraPreset = e.detail?.preset ?? 'free';
  if (e.detail?.apply) applyCameraPreset();
});
Object.assign(window.__hs, { applyCameraPreset });
applyAtmosphere();
applyQuality(qualityName);

// Media ecranelor din interfață: hs:screen-video {url|null} (mp4 local, rămâne în browser) și
// hs:screen-mode {mode: auto|fluid|shapes|ribbons}. Clipul e mut și în buclă: sunetul vine doar din melodie.
// Nu e sincronizat cadru cu cadru cu melodia (merge în timp real, și în export).
function applyScreenMedia() {
  const aspect = screenVideo ? screenVideo.videoWidth / screenVideo.videoHeight : 16 / 9;
  for (const c of [sceneApi.screenContent, venueScreenContent]) {
    if (!c) continue;
    c.setVideo(screenVideoTex, aspect);
    c.setMode(screenMode);
  }
}
window.addEventListener('hs:screen-video', (e) => {
  const url = e.detail?.url;
  if (screenVideo) { screenVideo.pause(); screenVideo.removeAttribute('src'); screenVideo.load(); }
  screenVideoTex?.dispose();
  screenVideo = null; screenVideoTex = null;
  if (!url) { applyScreenMedia(); return; }
  const v = document.createElement('video');
  v.src = url; v.muted = true; v.loop = true; v.playsInline = true; v.crossOrigin = 'anonymous';
  v.addEventListener('loadedmetadata', () => {
    screenVideo = v;
    screenVideoTex = new THREE.VideoTexture(v);
    screenVideoTex.colorSpace = THREE.SRGBColorSpace;
    applyScreenMedia();
    v.play().catch(() => {});
  }, { once: true });
});
window.addEventListener('hs:screen-mode', (e) => { screenMode = e.detail?.mode ?? 'auto'; applyScreenMedia(); });

// Fundalul scenei (teren + cer) din interfață: hs:backdrop {url|null}. Doar în front-end (contractul nu are fundal):
// scene.background cu imaginea, încadrată „cover” pe raportul canvas-ului (și în export), estompată ca să nu
// concureze cu luminile. Pe venue, peretele închis din spate se ascunde cât e pus un fundal.
const backdropLoader = new THREE.TextureLoader();
let backdrop = null;
let backdropAspect = 0;
let plainBackground = null;
function fitBackdrop(aspect) {
  if (!backdrop?.image || aspect === backdropAspect) return;
  backdropAspect = aspect;
  const ia = backdrop.image.width / backdrop.image.height;
  backdrop.repeat.set(1, 1);
  backdrop.offset.set(0, 0);
  if (ia > aspect) { backdrop.repeat.x = aspect / ia; backdrop.offset.x = (1 - backdrop.repeat.x) / 2; }
  else { backdrop.repeat.y = ia / aspect; backdrop.offset.y = (1 - backdrop.repeat.y) / 2; }
}
window.addEventListener('hs:backdrop', (e) => {
  const url = e.detail?.url;
  if (plainBackground === null) plainBackground = scene.background;
  if (!url) {
    backdrop?.dispose();
    backdrop = null;
    scene.background = plainBackground;
    scene.backgroundIntensity = 1;
    venue?.setBackdrop(false);
    return;
  }
  backdropLoader.load(url, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    backdrop?.dispose();
    backdrop = tex;
    backdropAspect = 0;
    scene.background = tex;
    scene.backgroundIntensity = 0.45;
    venue?.setBackdrop(true);
  }, undefined, () => reportError('scene', 'nu pot citi imaginea de fundal'));
});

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
  if (CAMERAS[e.key]) { promo.setCameraOn(false); setCamera(e.key); }
  if (e.key === 'c' || e.key === 'C') { promo.setCameraOn(false); setCinematic(true); } // înapoi la camera cinematică
  // P (și Q, compatibilitate): HIGH → MEDIUM → LOW → HIGH, cu un indicator scurt.
  if (e.key === 'p' || e.key === 'P' || e.key === 'q' || e.key === 'Q') {
    if (bench?.running) return; // benchmark-ul controlează calitatea
    applyQuality(QUALITY_ORDER[(QUALITY_ORDER.indexOf(qualityName) + 1) % QUALITY_ORDER.length]);
    showQualityToast();
  }
});

// Indicator de calitate: apare doar la schimbarea manuală, dispare după 1,5 s (UI, nu timing de show).
const toastEl = document.createElement('div');
Object.assign(toastEl.style, {
  position: 'fixed', left: '50%', transform: 'translateX(-50%)', zIndex: 30, pointerEvents: 'none',
  font: "600 12px/1 'Montserrat', Arial, sans-serif", letterSpacing: '0.04em', color: '#F7F7F5', background: 'rgba(20,20,21,0.86)',
  border: '1px solid #2A2A2B', padding: '10px 16px', borderRadius: '99px', opacity: 0, transition: 'opacity 0.25s', top: '76px',
});
document.body.appendChild(toastEl);
let toastTimer = 0;
function showQualityToast() {
  const q = QUALITY_PRESETS[qualityName];
  toastEl.textContent = `CALITATE ${q.label} · ${beamsRendered} fascicule volumetrice`;
  toastEl.style.opacity = 1;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.style.opacity = 0; }, 1500);
}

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
    fa.add({ dimmerCurve: 2 }, 'dimmerCurve', 1, 3, 0.05).onChange((v) => sceneApi.refreshProfiles({ dimmer: v }));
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
// Contorul de FPS / timp: ascuns în prezentare; vizibil cu ?dev, ?hud sau ?bench.
const showDev = params.has('dev') || params.has('hud') || params.has('bench');
debugEl.hidden = !showDev;

async function ensureTrack() {
  if (trackLoading) await trackLoading; // hs:track în curs
  if (!getTrackDuration()) await loadTrack(trackUrl);
}
async function togglePlay() {
  try {
    await ensureTrack();
    if (isPlaying()) pausePlayback();
    else {
      applyCameraPreset(); // presetul ales în interfață pornește odată cu melodia
      await resumePlayback(); // de la poziția curentă; de la 0 dacă melodia s-a terminat
    }
  } catch (err) {
    console.error(err);
    playBtn.title = `Eroare: ${err?.message ?? err} (vezi consola)`;
    reportError('track', `nu pot porni melodia (${err?.message ?? err})`);
  }
}
async function seekBy(sec) {
  await seekTo(getPlaybackPosition() + sec);
}
playBtn.addEventListener('click', togglePlay);
onPlaybackEnded(() => { /* starea finală vine din getSongTime() = durata → nicio stare veche */ });
if (params.has('t')) seekTo(Number(params.get('t')) || 0); // dev: poziție inițială, în pauză

// HUD de dezvoltare (?hud sau tasta H)
const hudEl = document.createElement('pre');
hudEl.id = 'hud-dev';
hudEl.hidden = !params.has('hud');
Object.assign(hudEl.style, {
  position: 'fixed', left: '12px', bottom: '12px', margin: 0, padding: '8px 10px', zIndex: 10,
  font: '12px/1.35 ui-monospace, monospace', color: '#cfd3dc', background: 'rgba(0,0,0,0.6)', borderRadius: '4px',
  maxWidth: '64ch', whiteSpace: 'pre-wrap', pointerEvents: 'none',
});
document.body.appendChild(hudEl);

// Taste de dezvoltare (temporare): , . offset ±10 ms · / offset 0 · spațiu play/pauză · R restart
// ← → seek ±2 s (Shift: ±0,1 s) · M strict/preview · H HUD
window.addEventListener('keydown', async (e) => {
  if (e.target.closest?.('input, textarea, .lil-gui')) return;
  if (e.key === ',') setUserOffsetMs(getUserOffsetMs() - 10);
  else if (e.key === '.') setUserOffsetMs(getUserOffsetMs() + 10);
  else if (e.key === '/') setUserOffsetMs(0);
  else if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'r' || e.key === 'R') { await ensureTrack(); applyCameraPreset(); await startPlayback(0); }
  else if (e.key === 'ArrowLeft') seekBy(e.shiftKey ? -0.1 : -2);
  else if (e.key === 'ArrowRight') seekBy(e.shiftKey ? 0.1 : 2);
  else if (e.key === 'm' || e.key === 'M') setPlaybackMode(playbackMode === 'strict' ? 'preview' : 'strict');
  else if (e.key === 'h' || e.key === 'H') hudEl.hidden = !hudEl.hidden;
});

const pct = (v) => `${Math.round(v * 100)}%`;
function renderHud(t) {
  const c = getClockInfo();
  const sign = (v) => (v >= 0 ? '+' : '') + v.toFixed(0);
  const lines = [
    `t ${t.toFixed(3)} s · poz ${getPlaybackPosition().toFixed(3)} s · ${c.playing ? 'cântă' : 'pauză'}`,
    `ceas ${c.method} · latență ${c.latencyMs.toFixed(1)} ms · offset ${sign(c.offsetMs)} ms  (, . /)`,
  ];
  if (player) {
    const d = player.debug(t);
    const f3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : '—');
    lines.push(
      `beat #${d.beatIndex} la ${f3(d.lastBeat)} s · +${Number.isFinite(d.sinceBeat) ? (d.sinceBeat * 1000).toFixed(0) : '—'} ms · faza ${Number.isFinite(d.beatPhase) ? d.beatPhase.toFixed(2) : '—'}`,
      `mod ${d.mode} (M) · complexitate ${d.complexity} · show #${showGeneration} · eșantionare ${(sampleDt * 1000).toFixed(1)} ms`,
      `${d.safetyNote}`,
      `activ: ${d.active.join(' | ') || '—'}`,
      `grupuri: ${Object.entries(d.groups).map(([g, v]) => `${g} ${pct(v)}`).join(' · ')}`,
      `corpuri: ${d.fixtureIds.map((id, i) => `${id.replace('fx-', '')} ${pct(d.intensities[i])}`).join(' ')}`,
    );
  }
  hudEl.textContent = lines.join('\n');
}

// Paginile de test au mișcarea lor (ceas vizual); show-ul are mișcarea în cuePlayer (pe songTime).
const testAnimate = params.has('still') ? null : beamTest?.animate ?? null;

// Laboratorul de efecte: ?debug=effects (ceas de debug propriu, același motor, fără buclă proprie).
if (params.get('debug') === 'effects') {
  import('./show/debugEffects.js').then(({ createEffectsLab }) => {
    lab = createEffectsLab({
      getSceneApi: () => sceneApi,
      getProductionPlayer: () => player,
      getSongTime,
      getOptions: playerOptions,
      setMode: setPlaybackMode,
      setSafety,
    });
    window.__hs.lab = lab;
  });
}

// Benchmark: ?bench (?bench=2 = două rulări). Aceeași scenă, același renderer, același cue player.
let bench = null;
if (params.has('bench')) {
  import('./bench/benchmark.js').then(({ createBenchmark }) => {
    bench = createBenchmark({
      renderer, controls, volumetricPass,
      setCamera: venue ? () => venue.setView(params.get('view') ?? 'audience') : setCamera, // venue: cadrul publicului, nu camerele scenei mici
      getSceneApi: () => sceneApi,
      getPlayer: () => player,
      getShow: () => currentShow ?? mockShowCues,
      applyQuality,
      getQualityName: () => qualityName,
      getBeamsRendered: () => beamsRendered,
      presets: QUALITY_PRESETS,
      order: QUALITY_ORDER,
      repeats: Math.max(1, Math.min(3, Number(params.get('bench')) || 1)),
    });
    window.__hs.bench = bench;
  });
}

let playShown = null;
let fpsFrames = 0;
let fpsLast = performance.now();
let fps = 0;
let prevNow = NaN;
const drawSize = new THREE.Vector2();
const reflSize = new THREE.Vector2();

// Rig-ul mare (venue): max 24 de fascicule volumetrice din ~90 de corpuri cu fascicul. Selecția (simetrică, pe
// zone) preferă grupurile care au cue-uri active acum; se recalculează doar când se schimbă setul de grupuri
// (la granițele cue-urilor), nu pe frame și nu pe beat, deci fasciculele nu „sar” pe pulsuri.
const GROUP_BIT = { all: 1, front: 2, back: 4, sides: 8, floor: 16, screens: 0 };
let venueMask = -1;
function venueBeamPreference(t) {
  let mask = 0;
  for (const c of player.cues) if (c.start <= t && t < c.end && c.effect !== 'blackout') mask |= GROUP_BIT[c.group] ?? 0;
  if (mask === venueMask) return;
  venueMask = mask;
  beamsRendered = sceneApi.setBeamPreference(mask === 0 || mask & 1 ? null : (e) => (GROUP_BIT[e.group] & mask) !== 0);
}

function frame(now) {
  requestAnimationFrame(frame);
  const t = now / 1000; // ceas vizual: doar curgerea haze-ului și paginile de test, NU show-ul
  const songT = bench?.songTime() ?? getSongTime(); // singura sursă de timp pentru lumini (benchmark: ceasul lui)
  if (isExportMode()) sampleDt = 1 / EXPORT_FPS;
  else if (Number.isFinite(prevNow)) {
    const d = Math.min(1 / 24, Math.max(1 / 240, (now - prevNow) / 1000)); // un cadru pierdut nu umflă perioada
    sampleDt += (d - sampleDt) * 0.05;
  }
  prevNow = now;
  if (promo.isCameraOn()) { /* camera de teaser e o funcție de songTime */ }
  else if (cinematicActive()) { cinematicClip(); controls.target.copy(cine.update(songT, camera)); } // același timp ca luminile
  else controls.update();
  promo.update(songT, { playing: isPlaying() });
  const benchState = bench ? bench.update(sampleDt) : 'idle';
  const labState = lab ? lab.update(sampleDt) : 'idle';
  if (labState === 'expired' || benchState === 'expired') player?.invalidate(); // starea show-ului, imediat
  if (labState !== 'active' && benchState !== 'active') player?.update(songT, { sampleDt }); // înainte de randare
  if (venue && player) venueBeamPreference(songT);
  testAnimate?.(t, sceneApi);
  sceneApi.updateScreens(songT); // conținutul ecranelor: același timp ca luminile
  venueScreenContent?.update(songT);
  sceneApi.beams.update(t, atmosphere);
  renderer.getDrawingBufferSize(drawSize);
  if (drawSize.x !== reflSize.x || drawSize.y !== reflSize.y) { reflSize.copy(drawSize); floorReflection.setSize(drawSize.x, drawSize.y); }
  if (backdrop) fitBackdrop(drawSize.x / drawSize.y);
  bench?.beforeRender();
  floorReflection.render(renderer, scene, camera); // înainte de scenă: podeaua citește textura în același cadru
  composer.render();
  promo.renderOverlay(renderer, songT); // textul peste imagine, înainte de captura PNG
  bench?.afterRender(now);
  afterRender();

  fpsFrames += 1;
  if (now - fpsLast >= 1000) {
    fps = (fpsFrames * 1000) / (now - fpsLast);
    fpsFrames = 0;
    fpsLast = now;
  }
  if (showDev) debugEl.textContent = `t = ${songT.toFixed(3)} s · ${fps.toFixed(0)} fps · ${QUALITY_PRESETS[qualityName].label} · ${beamsRendered}/${sceneApi.beams.count} fascicule`;
  const playing = isPlaying();
  if (playing !== playShown) { // butonul din interfață: iconița play/pauză vine din clasă
    playShown = playing;
    playBtn.classList.toggle('is-playing', playing);
    playBtn.setAttribute('aria-label', playing ? 'Pauză' : 'Play');
  }
  if (!hudEl.hidden) renderHud(songT);
}
requestAnimationFrame(frame);
