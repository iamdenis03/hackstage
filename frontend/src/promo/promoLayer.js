// Stratul „Show Promo”: avatarul artistului pe scenă + pe ecranul central (IMAG), textul peste video
// (artist, dată, loc, eticheta AI) și camera de teaser. Totul e randat în canvas, deci intră în export.
//
// Timp: DOAR songTime (getSongTime() din main.js). Clipul avatarului e un <video> MUT (doar imagine;
// sunetul vine din AudioContext) și e ținut pe songTime: la o abatere > DRIFT_S îi mutăm currentTime.
// Camera de teaser e o funcție de songTime (push-in lent), fără ceas propriu.
import * as THREE from 'three';

const DRIFT_S = 0.12;          // abaterea maximă clip ↔ melodie înainte de corecție
const FIGURE_H = 2.1;          // înălțimea avatarului pe scenă (m), cadru întreg cap–picioare
const FADE_IN_S = 0.8;
const END_CARD_S = 3.0;        // ultimele secunde ale teaserului: cartonaș cu data și locul

// Chroma key pe verde + despill. Ieșire liniară (RenderPass → OutputPass face conversia).
const chromaVert = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const chromaFrag = /* glsl */`
uniform sampler2D map;
uniform float useKey;
uniform float similarity;
uniform float smoothness;
uniform float opacity;
uniform vec3 bgColor;
uniform float bgMix;     // 0 = fundal transparent (pe scenă), 1 = fundal colorat (ecran)
uniform float gain;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(map, vUv);
  float keyness = c.g - max(c.r, c.b);
  float a = useKey > 0.5 ? 1.0 - smoothstep(similarity, similarity + smoothness, keyness) : 1.0;
  vec3 rgb = c.rgb;
  if (useKey > 0.5) rgb.g = min(rgb.g, max(rgb.r, rgb.b)); // despill
  rgb *= gain;
  vec3 outRgb = mix(rgb, mix(bgColor, rgb, a), bgMix);
  float outA = mix(a, 1.0, bgMix) * opacity;
  if (outA < 0.02) discard;
  gl_FragColor = vec4(outRgb, outA);
}`;

function chromaMaterial(texture, { onScreen }) {
  return new THREE.ShaderMaterial({
    uniforms: {
      map: { value: texture },
      useKey: { value: 1 },
      similarity: { value: 0.08 },
      smoothness: { value: 0.12 },
      opacity: { value: 1 },
      bgColor: { value: new THREE.Color(0x07090e) },
      bgMix: { value: onScreen ? 1 : 0 },
      gain: { value: onScreen ? 0.9 : 1.0 },
    },
    vertexShader: chromaVert,
    fragmentShader: chromaFrag,
    transparent: !onScreen,
    depthWrite: true,
    side: THREE.DoubleSide,
  });
}

// Silueta stilizată (fallback fără avatar): contur negru cu microfon, pe canvas 2D.
function silhouetteTexture() {
  const W = 256;
  const H = 512;
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  g.fillStyle = '#000';
  g.beginPath(); g.ellipse(128, 62, 30, 38, 0, 0, Math.PI * 2); g.fill();          // cap
  g.fillRect(116, 92, 24, 22);                                                     // gât
  g.beginPath();                                                                   // trunchi
  g.moveTo(70, 118); g.lineTo(186, 118); g.lineTo(172, 300); g.lineTo(84, 300); g.closePath(); g.fill();
  g.lineCap = 'round';
  g.lineWidth = 24;
  g.strokeStyle = '#000';
  g.beginPath(); g.moveTo(80, 128); g.lineTo(52, 230); g.lineTo(60, 300); g.stroke();   // brațul liber
  g.beginPath(); g.moveTo(176, 128); g.lineTo(190, 190); g.lineTo(146, 108); g.stroke(); // brațul cu microfonul
  g.lineWidth = 12;
  g.beginPath(); g.moveTo(150, 112); g.lineTo(138, 84); g.stroke();                      // microfonul
  g.lineWidth = 30;
  g.beginPath(); g.moveTo(104, 296); g.lineTo(92, 498); g.stroke();                       // picioare
  g.beginPath(); g.moveTo(152, 296); g.lineTo(170, 498); g.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Legătura main.js → panou: main.js creează stratul (are scena și camera), panoul îl cere la click.
let registered = null;
export function registerPromoLayer(layer) { registered = layer; }
export function getPromoLayer() { return registered; }

const fmtDate = (iso) => {
  if (!iso) return '';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric' }).toUpperCase();
};

/**
 * @param {{scene: THREE.Scene, camera: THREE.PerspectiveCamera}} deps
 */
export function createPromoLayer({ scene, camera }) {
  const root = new THREE.Group();
  root.name = 'promo';
  root.visible = false;
  scene.add(root);

  const state = {
    enabled: false,
    cameraOn: false,
    teaserStart: 0,
    teaserDur: 15,
    avatarStart: 0,     // secunda din melodie la care începe clipul avatarului
    chroma: true,
    info: { artist: '', date: '', venue: '', aiLabel: true },
    dims: { width: 20, depth: 12, height: 10 },
    screenItem: null,   // ecranul pe care apare avatarul (IMAG)
  };

  // --- avatarul pe scenă: siluetă implicit, clip video dacă există ---
  const silTex = silhouetteTexture();
  const silMat = new THREE.MeshBasicMaterial({ map: silTex, transparent: true, alphaTest: 0.5, color: 0x000000, side: THREE.DoubleSide });
  const figureGeo = new THREE.PlaneGeometry(1, 1);
  const figure = new THREE.Mesh(figureGeo, silMat);
  figure.rotation.y = Math.PI; // fața spre public (-Z)
  root.add(figure);

  const screenGeo = new THREE.PlaneGeometry(1, 1);
  const imag = new THREE.Mesh(screenGeo, new THREE.MeshBasicMaterial({ color: 0x000000 }));
  imag.rotation.y = Math.PI;
  imag.visible = false;
  root.add(imag);

  let video = null;
  let videoTex = null;
  let figureMat = null;
  let imagMat = null;

  function layoutFigure(aspect) {
    const h = FIGURE_H;
    figure.scale.set(h * aspect, h, 1);
    const z = Math.min(3, state.dims.depth * 0.25);
    figure.position.set(0, 0.05 + h / 2, z);
  }
  layoutFigure(0.5);

  function layoutImag() {
    const s = state.screenItem;
    if (!s || !video) { imag.visible = false; return; }
    const [sw, sh] = s.size;
    const vAspect = (video.videoWidth || 9) / (video.videoHeight || 16);
    // clipul încape în ecran (letterbox pe culoarea de fundal a ecranului)
    let w = sh * vAspect;
    let h = sh;
    if (w > sw) { w = sw; h = sw / vAspect; }
    imag.scale.set(w, h, 1);
    imag.position.set(s.position[0], s.position[1], s.position[2] - 0.06); // puțin în fața ecranului
    imag.visible = true;
  }

  function setScene(cfg) {
    if (!cfg?.dimensions) return;
    state.dims = { ...cfg.dimensions };
    const items = cfg.screens?.items ?? [];
    const byRole = (r) => items.find((i) => i.role === r);
    state.screenItem = byRole('center') ?? byRole('wall')
      ?? [...items].sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1])[0] ?? null;
    if (imagMat) imagMat.uniforms.bgColor.value.set(cfg.palette?.secondary ?? 0x07090e).multiplyScalar(0.25);
    layoutFigure(video ? (video.videoWidth || 9) / (video.videoHeight || 16) : 0.5);
    layoutImag();
  }

  function clearAvatar() {
    if (video) {
      video.pause();
      video.removeAttribute('src');
      video.load();
    }
    videoTex?.dispose();
    figureMat?.dispose();
    imagMat?.dispose();
    video = null;
    videoTex = null;
    figureMat = null;
    imagMat = null;
    figure.material = silMat;
    imag.visible = false;
    layoutFigure(0.5);
  }

  /** url = blob: sau /media/...; null = siluetă. Promise rezolvat când clipul are dimensiuni. */
  function setAvatar(url, { startSec = 0, chroma = true } = {}) {
    clearAvatar();
    state.avatarStart = startSec;
    state.chroma = chroma;
    if (!url) return Promise.resolve(null);
    const v = document.createElement('video');
    v.muted = true;          // DOAR imagine; sunetul e melodia din AudioContext
    v.playsInline = true;
    v.preload = 'auto';
    v.crossOrigin = 'anonymous';
    v.src = url;
    video = v;
    return new Promise((resolve, reject) => {
      v.addEventListener('loadedmetadata', () => {
        if (video !== v) return;
        videoTex = new THREE.VideoTexture(v);
        videoTex.colorSpace = THREE.SRGBColorSpace;
        figureMat = chromaMaterial(videoTex, { onScreen: false });
        imagMat = chromaMaterial(videoTex, { onScreen: true });
        figureMat.uniforms.useKey.value = chroma ? 1 : 0;
        imagMat.uniforms.useKey.value = chroma ? 1 : 0;
        figure.material = figureMat;
        imag.material = imagMat;
        layoutFigure(v.videoWidth / v.videoHeight);
        layoutImag();
        resolve({ width: v.videoWidth, height: v.videoHeight, durationSec: v.duration });
      }, { once: true });
      v.addEventListener('error', () => reject(new Error('clipul avatarului nu se poate citi (mp4/webm?)')), { once: true });
    });
  }

  // --- textul peste video: ortho, randat după composer, fără tone mapping ---
  const ovScene = new THREE.Scene();
  const ovCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const ovCanvas = document.createElement('canvas');
  const endCanvas = document.createElement('canvas');
  const ovTex = new THREE.CanvasTexture(ovCanvas);
  const endTex = new THREE.CanvasTexture(endCanvas);
  ovTex.colorSpace = THREE.SRGBColorSpace;
  endTex.colorSpace = THREE.SRGBColorSpace;
  const quad = new THREE.PlaneGeometry(2, 2);
  const ovMat = new THREE.MeshBasicMaterial({ map: ovTex, transparent: true, toneMapped: false, depthTest: false, depthWrite: false });
  const endMat = new THREE.MeshBasicMaterial({ map: endTex, transparent: true, toneMapped: false, depthTest: false, depthWrite: false });
  ovScene.add(new THREE.Mesh(quad, ovMat), new THREE.Mesh(quad, endMat));
  let drawnKey = '';

  function drawOverlay(w, h) {
    const { artist, date, venue, aiLabel } = state.info;
    const key = `${w}x${h}|${artist}|${date}|${venue}|${aiLabel}`;
    if (key === drawnKey) return;
    drawnKey = key;
    const portrait = h > w;
    const u = Math.min(w, h) / 100; // unitate: 1% din latura mică

    for (const cv of [ovCanvas, endCanvas]) { cv.width = w; cv.height = h; }
    const g = ovCanvas.getContext('2d');
    g.clearRect(0, 0, w, h);
    // umbre ca textul să se citească peste fascicule
    const top = g.createLinearGradient(0, 0, 0, h * 0.22);
    top.addColorStop(0, 'rgba(0,0,0,0.55)'); top.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = top; g.fillRect(0, 0, w, h * 0.22);
    const bot = g.createLinearGradient(0, h * 0.78, 0, h);
    bot.addColorStop(0, 'rgba(0,0,0,0)'); bot.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = bot; g.fillRect(0, h * 0.78, w, h * 0.22);

    // textul se micșorează până încape în 90% din lățime (nume lungi, 9:16)
    const fit = (ctx, text, weight, sizePx) => {
      let s = sizePx;
      ctx.font = `${weight} ${Math.round(s)}px system-ui, sans-serif`;
      while (s > 8 && ctx.measureText(text).width > w * 0.9) {
        s *= 0.92;
        ctx.font = `${weight} ${Math.round(s)}px system-ui, sans-serif`;
      }
    };
    const name = (artist || 'ARTIST').toUpperCase();
    const when = fmtDate(date);
    const where = (venue || '').toUpperCase();
    g.textAlign = 'center';
    g.fillStyle = '#fff';
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = u * 1.5;
    fit(g, name, 800, u * (portrait ? 11 : 9));
    g.fillText(name, w / 2, h * (portrait ? 0.12 : 0.15));
    g.font = `600 ${Math.round(u * 3.6)}px system-ui, sans-serif`;
    g.fillText('LIVE', w / 2, h * (portrait ? 0.12 : 0.15) + u * 5.5);
    if (portrait) { // două rânduri: data, apoi locul
      fit(g, when, 700, u * 5);
      g.fillText(when, w / 2, h - u * 20);
      fit(g, where, 700, u * 4.4);
      g.fillText(where, w / 2, h - u * 13);
    } else {
      const line = [when, where].filter(Boolean).join('  ·  ');
      fit(g, line, 700, u * 4.2);
      g.fillText(line, w / 2, h - u * 7);
    }
    if (aiLabel) {
      g.shadowBlur = 0;
      g.textAlign = portrait ? 'center' : 'right';
      g.font = `500 ${Math.round(u * 2.2)}px system-ui, sans-serif`;
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillText('Previzualizare generată cu AI · Hackstage', portrait ? w / 2 : w - u * 2, h - u * 2.5);
    }
    ovTex.needsUpdate = true;

    const e = endCanvas.getContext('2d');
    e.clearRect(0, 0, w, h);
    e.fillStyle = 'rgba(0,0,0,0.62)';
    e.fillRect(0, 0, w, h);
    e.textAlign = 'center';
    e.fillStyle = '#fff';
    fit(e, name, 800, u * (portrait ? 12 : 10));
    e.fillText(name, w / 2, h * 0.42);
    fit(e, when || 'DATA', 700, u * (portrait ? 6 : 5.5));
    e.fillText(when || 'DATA', w / 2, h * 0.42 + u * 11);
    fit(e, where || 'LOCAȚIA', 600, u * (portrait ? 4.8 : 4.4));
    e.fillText(where || 'LOCAȚIA', w / 2, h * 0.42 + u * 18);
    if (aiLabel) {
      e.font = `500 ${Math.round(u * 2.2)}px system-ui, sans-serif`;
      e.fillStyle = 'rgba(255,255,255,0.75)';
      e.fillText('Previzualizare generată cu AI · Hackstage', w / 2, h - u * 3);
    }
    endTex.needsUpdate = true;
  }

  // --- camera de teaser: push-in lent pe durata teaserului (funcție de songTime) ---
  const camFrom = new THREE.Vector3();
  const camTo = new THREE.Vector3();
  const look = new THREE.Vector3();
  function updateCamera(songT) {
    const { width: w, depth: d, height: h } = state.dims;
    const portrait = camera.aspect < 1;
    const dist = portrait ? Math.max(9, w * 0.42) : Math.max(11, w * 0.55);
    const p = THREE.MathUtils.clamp((songT - state.teaserStart) / Math.max(1, state.teaserDur), 0, 1);
    const ease = p * p * (3 - 2 * p);
    camFrom.set(0, portrait ? 1.6 : 2.2, -dist);
    camTo.set(0, portrait ? 1.9 : 2.6, -dist * 0.72);
    camera.position.lerpVectors(camFrom, camTo, ease);
    look.set(0, h * (portrait ? 0.42 : 0.36), d * 0.45);
    camera.lookAt(look);
  }

  // --- pe fiecare cadru, înainte de composer.render() ---
  function update(songT, { playing }) {
    root.visible = state.enabled;
    if (!state.enabled) return;
    if (state.cameraOn) updateCamera(songT);
    if (!video || video.readyState < 1) return;
    const local = songT - state.avatarStart;
    const dur = video.duration || 0;
    const inside = local >= 0 && local < dur;
    const target = THREE.MathUtils.clamp(local, 0, Math.max(0, dur - 0.05));
    if (playing && inside) {
      if (Math.abs(video.currentTime - target) > DRIFT_S) video.currentTime = target;
      if (video.paused) video.play().catch(() => {});
    } else {
      if (!video.paused) video.pause();
      if (Math.abs(video.currentTime - target) > 0.04) video.currentTime = target;
    }
  }

  // --- după composer.render(): textul peste imagine ---
  function renderOverlay(renderer, songT) {
    if (!state.enabled) return;
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    drawOverlay(size.x, size.y);
    const tt = songT - state.teaserStart;
    const fadeIn = THREE.MathUtils.clamp(tt / FADE_IN_S, 0, 1);
    const endIn = THREE.MathUtils.clamp((tt - (state.teaserDur - END_CARD_S)) / 0.6, 0, 1);
    ovMat.opacity = fadeIn * (1 - endIn);
    endMat.opacity = endIn;
    const auto = renderer.autoClear;
    const tm = renderer.toneMapping;
    renderer.autoClear = false;
    renderer.setRenderTarget(null);
    renderer.render(ovScene, ovCam);
    renderer.autoClear = auto;
    renderer.toneMapping = tm;
  }

  return {
    setScene,
    setAvatar,
    clearAvatar,
    setInfo(info) { Object.assign(state.info, info); drawnKey = ''; },
    setTeaser({ startSec, durationSec }) {
      if (Number.isFinite(startSec)) state.teaserStart = Math.max(0, startSec);
      if (Number.isFinite(durationSec)) state.teaserDur = Math.max(1, durationSec);
    },
    setEnabled(on) { state.enabled = !!on; root.visible = state.enabled; },
    setCameraOn(on) { state.cameraOn = !!on; },
    isEnabled: () => state.enabled,
    isCameraOn: () => state.enabled && state.cameraOn,
    hasVideo: () => !!video,
    update,
    renderOverlay,
    getState: () => ({ ...state, info: { ...state.info } }),
  };
}
