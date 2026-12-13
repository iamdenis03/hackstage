import * as THREE from 'three';

// Conținut LED procedural pentru ecrane (stil VJ de festival), un singur ShaderMaterial pe ecran, cu uniforme
// comune: toate ecranele desenează ACEEAȘI imagine în coordonate de scenă (x, y în metri), deci compoziția
// continuă de pe un ecran pe altul. Trei stiluri: 0 = liquid flow, 1 = geometric tunnel, 2 = energy ribbons.
// Stilul vine din tipul secțiunii (determinist), cu tranziție de 2 beat-uri la începutul secțiunii; energia
// din curba `energy` a show-ului; accentul pe beat din grila de beat-uri. Totul e funcție de timpul melodiei.
// Cue player-ul controlează luminozitatea și nuanța (setScreen); blackout = 0 = negru (textura nu se pierde,
// conținutul e procedural). Luminanța maximă rămâne sub pragul bloom-ului: fără ecrane care ard tot cadrul.

const STYLE_BY_SECTION = { intro: 0, build: 2, drop: 1, breakdown: 0, outro: 2 };
const STYLE_AVG = [0.3, 0.2, 0.17]; // luminanța medie aproximativă a fiecărui stil (pentru lumina ecranului)
const FADE_BEATS = 2;

const vertexShader = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec2 vWorld;
varying vec2 vLocal;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xy;
  vLocal = position.xy;
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const fragmentShader = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float uTime;
uniform float uBeatPhase;   // 0 la beat, crește până la 1 la beat-ul următor
uniform float uBeatCount;   // număr de beat-uri (continuu), pentru mișcări legate de tempo
uniform float uEnergy;      // 0–1
uniform int uStyleA;
uniform int uStyleB;
uniform float uMix;         // 0 = A, 1 = B
uniform vec3 uPal0;
uniform vec3 uPal1;
uniform vec3 uPal2;
uniform vec2 uCenter;       // centrul compoziției (m)
uniform float uScale;       // jumătate din lățimea compoziției (m)
uniform vec3 uTint;
uniform float uBrightness;
uniform float uGain;
uniform vec2 uSize;         // dimensiunea ecranului (m), pentru rama de module
uniform sampler2D uVideo;   // clipul urcat de utilizator (VideoTexture)
uniform float uVideoOn;     // 0 = conținut generativ, 1 = video
uniform float uVideoAspect;
uniform float uSide;        // 0 = ecran central, 1 = lateral stânga, -1 = lateral dreapta
varying vec2 vWorld;
varying vec2 vLocal;

float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}
// gradient pe paletă: negru → pal1 (secundar) → pal0 (primar) → pal2 (accent, doar în vârfuri)
vec3 palette(float x) {
  x = clamp(x, 0.0, 1.0);
  vec3 c = mix(vec3(0.0), uPal1, smoothstep(0.0, 0.35, x));
  c = mix(c, uPal0, smoothstep(0.25, 0.7, x));
  return mix(c, uPal2, smoothstep(0.78, 1.0, x));
}

float beatAccent() { return exp(-uBeatPhase * 5.0) * smoothstep(0.0, 0.04, uBeatPhase); }

// 0) Liquid flow: fbm cu domain warping, curge lent; energia accelerează și crește contrastul.
vec3 liquid(vec2 p) {
  float t = uTime * (0.05 + 0.1 * uEnergy);
  vec2 q = vec2(fbm(p * 1.2 + vec2(0.0, t)), fbm(p * 1.2 + vec2(5.2, -t)));
  vec2 r = vec2(fbm(p * 1.4 + 3.0 * q + vec2(1.7, 9.2) + t * 0.6), fbm(p * 1.4 + 3.0 * q + vec2(8.3, 2.8) - t * 0.5));
  float f = fbm(p * 1.1 + 3.5 * r);
  float v = smoothstep(0.25, 0.95, f * (0.9 + 0.35 * uEnergy) + 0.1 * length(q));
  float sheen = pow(smoothstep(0.55, 0.9, f), 3.0) * (0.5 + 0.5 * beatAccent());
  return palette(v * 0.85) + uPal2 * sheen * 0.25;
}

// 1) Geometric tunnel: inele hexagonale în perspectivă (adâncime ~ 1/r) care vin spre privitor, legate de beat;
// umple toată compoziția (ecranele laterale prind marginile tunelului).
vec3 tunnel(vec2 p) {
  float n = 6.0;
  float seg = 6.2831853 / n;
  float rot = uBeatCount * 0.015;
  float a = atan(p.y, p.x) + rot;
  float r = length(p);
  float pr = max(r * cos(mod(a, seg) - seg * 0.5), 0.015); // distanța până la centru în metrica hexagonului (apotemă)
  float z = 0.55 / pr + uBeatCount * (0.5 + 0.5 * uEnergy);
  float fz = fract(z);
  float px = fwidth(z);                   // anti-aliasing pe linii, la orice distanță
  float line = 1.0 - smoothstep(0.0, px * 1.5 + 0.02 + 0.05 * uEnergy, min(fz, 1.0 - fz));
  float edge = abs(mod(a + seg * 0.5, seg) - seg * 0.5); // unghiul până la cel mai apropiat vârf
  float spoke = 1.0 - smoothstep(0.0, fwidth(edge) * 1.5 + 0.004, edge * r);
  float idx = floor(z);
  float fog = exp(-max(0.0, 0.55 / pr - 0.3) * 0.22);  // inelele adânci se pierd în centru
  vec3 ringCol = mod(idx, 3.0) < 1.0 ? uPal2 : uPal0;
  float pulse = 0.65 + 0.7 * beatAccent() * step(mod(idx, 4.0), 0.5);
  vec3 c = palette(0.12 + 0.18 * fog) * 0.55;
  c += ringCol * line * pulse * fog * 1.3;
  c += uPal0 * spoke * 0.35 * fog;
  return c;
}

// 2) Energy ribbons: panglici sinusoidale luminoase pe toată compoziția, în straturi (cele din spate mai subțiri).
vec3 ribbons(vec2 p) {
  vec3 acc = palette(0.08 + 0.05 * fbm(p * 0.8 + uTime * 0.03)) * 0.5;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float k = 1.1 + fi * 0.35;
    float sp = (0.25 + fi * 0.07) * (0.6 + 0.8 * uEnergy);
    float y = 0.35 * sin(p.x * k + uTime * sp + fi * 1.7) + 0.12 * sin(p.x * k * 2.3 - uTime * sp * 1.3 + fi) + (fi - 2.0) * 0.12;
    float d = abs(p.y - y);
    float w = 0.012 + 0.02 * (1.0 - fi / 5.0) + 0.02 * uEnergy;
    float core = exp(-d * d / (w * w));
    float halo = exp(-d / (w * 6.0)) * 0.25;
    float travel = 0.6 + 0.4 * sin(p.x * 3.0 - uTime * 2.0 * sp + fi);
    vec3 c = i == 2 ? uPal2 : (mod(fi, 2.0) < 1.0 ? uPal0 : mix(uPal0, uPal1, 0.5));
    acc += c * (core * travel * (0.8 + 0.5 * beatAccent()) + halo) * (1.0 - fi * 0.12);
  }
  return acc;
}

vec3 styleColor(int s, vec2 p) {
  if (s == 0) return liquid(p);
  if (s == 1) return tunnel(p);
  return ribbons(p);
}

// Video: „cover” pe fiecare ecran. Centralul arată tot cadrul; lateralele arată clipul mai strâns (zoom 1,4×),
// și puțin mai stinse (neoglindite: textul din clip rămâne lizibil) (centralul rămâne punctul focal).
vec3 videoColor() {
  vec2 uv = vLocal / uSize + 0.5;
  float side = abs(uSide);
  float sa = uSize.x / uSize.y;
  vec2 s = sa > uVideoAspect ? vec2(1.0, uVideoAspect / sa) : vec2(sa / uVideoAspect, 1.0);
  s /= mix(1.0, 1.4, side);
  uv = (uv - 0.5) * s + 0.5;
  return texture2D(uVideo, uv).rgb * mix(1.0, 0.7, side);
}

void main() {
  vec2 p = (vWorld - uCenter) / uScale; // coordonate comune tuturor ecranelor
  vec3 col = styleColor(uStyleA, p);
  if (uMix > 0.001) col = mix(col, styleColor(uStyleB, p), uMix);
  if (uVideoOn > 0.001) col = mix(col, videoColor() * 1.4, uVideoOn);
  // nuanța cue-ului: păstrează structura, mută culoarea spre tint
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float tmax = max(uTint.r, max(uTint.g, uTint.b));
  float tmin = min(uTint.r, min(uTint.g, uTint.b));
  float tsat = tmax > 0.001 ? (tmax - tmin) / tmax : 0.0; // nuanța gri/neagră nu schimbă conținutul
  col = mix(col, (uTint / max(tmax, 0.001)) * lum * 1.6, 0.35 * tsat);
  // look LED: grilă de pixeli (dispare când pixelul e mai mic decât un pixel de ecran: fără moiré) + rosturi de module
  vec2 led = vLocal / 0.06;
  vec2 fw = fwidth(led);
  float pitchVis = 1.0 - smoothstep(0.25, 0.6, max(fw.x, fw.y));
  vec2 g = abs(fract(led) - 0.5);
  float dotMask = mix(1.0, 0.55 + 0.45 * smoothstep(0.5, 0.25, max(g.x, g.y)), pitchVis);
  vec2 mod5 = abs(fract((vLocal + uSize * 0.5) / 0.5) - 0.5);
  vec2 fwm = fwidth(vLocal / 0.5);
  float seam = 1.0 - 0.18 * (1.0 - smoothstep(0.0, max(fwm.x, fwm.y) * 1.5 + 0.004, 0.5 - max(mod5.x, mod5.y)));
  col *= dotMask * seam;
  // luminanța finală sub pragul bloom-ului (1,6): ecranul nu înflorește peste tot cadrul
  float bright = max(uBrightness, 0.55 * uVideoOn); // clipul nu dispare în secțiunile cu ecranele stinse
  gl_FragColor = vec4(min(col * bright * uGain, vec3(1.45)) + vec3(0.0025), 1.0);
  #include <fog_fragment>
}`;

export function createScreenContent(sceneConfig) {
  const items = sceneConfig.screens.items;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const it of items) {
    minX = Math.min(minX, it.position[0] - it.size[0] / 2); maxX = Math.max(maxX, it.position[0] + it.size[0] / 2);
    minY = Math.min(minY, it.position[1] - it.size[1] / 2); maxY = Math.max(maxY, it.position[1] + it.size[1] / 2);
  }
  const pal = sceneConfig.palette ?? {};
  const shared = {
    uTime: { value: 0 }, uBeatPhase: { value: 1 }, uBeatCount: { value: 0 }, uEnergy: { value: 0.4 },
    uStyleA: { value: 0 }, uStyleB: { value: 0 }, uMix: { value: 0 },
    uPal0: { value: new THREE.Color(pal.primary ?? '#ff2040') },
    uPal1: { value: new THREE.Color(pal.secondary ?? '#202020') },
    uPal2: { value: new THREE.Color(pal.accent ?? '#ffffff') },
    uCenter: { value: new THREE.Vector2((minX + maxX) / 2, (minY + maxY) / 2) },
    uScale: { value: Math.max(1, (maxX - minX) / 2) },
    uVideo: { value: null }, uVideoOn: { value: 0 }, uVideoAspect: { value: 16 / 9 },
  };
  let forcedStyle = -1; // -1 = după secțiune; 0 fluid, 1 forme, 2 panglici (ales din interfață)
  // secundarul aproape negru (ex. #1a1a1a) ar face gradientul plat: îl ridicăm puțin spre primar
  if (shared.uPal1.value.getHSL({}).l < 0.05) shared.uPal1.value.copy(shared.uPal0.value).multiplyScalar(0.18);

  const materials = [];
  const cx = (minX + maxX) / 2;
  // central = rolul center/wall sau ecranul care acoperă mijlocul; altfel lateral după x (x mare = stânga publicului)
  function sideOf(item) {
    if (item.role === 'center' || item.role === 'wall' || items.length === 1) return 0;
    if (Math.abs(item.position[0] - cx) < item.size[0] / 2) return 0;
    return item.position[0] > cx ? 1 : -1;
  }
  function makeMaterial(item) {
    const m = new THREE.ShaderMaterial({
      vertexShader, fragmentShader, fog: true, side: THREE.DoubleSide,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...shared,
        uTint: { value: new THREE.Color(1, 1, 1) }, uBrightness: { value: 0 }, uGain: { value: 0.9 },
        uSize: { value: new THREE.Vector2(item.size[0], item.size[1]) },
        uSide: { value: sideOf(item) },
      },
    });
    materials.push(m);
    return m;
  }

  // ---- stare din show: precalculată la încărcare, căutare binară pe frame (fără alocări) ----
  let beats = [];
  let sections = [];
  let energy = null;
  let energyPrefix = null;
  function setShow(show) {
    beats = Array.isArray(show?.beats) ? show.beats.filter(Number.isFinite).slice().sort((a, b) => a - b) : [];
    sections = Array.isArray(show?.sections) ? show.sections.slice().sort((a, b) => a.start - b.start) : [];
    const v = show?.energy?.values;
    energy = Array.isArray(v) && v.length ? v : null;
    if (energy) {
      energyPrefix = new Float64Array(energy.length + 1);
      for (let i = 0; i < energy.length; i++) energyPrefix[i + 1] = energyPrefix[i] + energy[i];
    }
  }
  function lastBeat(t) {
    let lo = 0, hi = beats.length - 1, r = -1;
    while (lo <= hi) { const mid = (lo + hi) >> 1; if (beats[mid] <= t) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r;
  }
  function energyAt(t) { // media pe ultimele ~0,8 s (determinist), combinată cu nivelul secțiunii
    if (!energy) return null;
    const i1 = Math.min(energy.length, Math.max(1, Math.floor(t * 10) + 1));
    const i0 = Math.max(0, i1 - 8);
    return (energyPrefix[i1] - energyPrefix[i0]) / Math.max(1, i1 - i0);
  }
  const LEVEL = { low: 0.25, mid: 0.55, high: 0.95 };
  const avgColor = new THREE.Color();
  const tmp = new THREE.Color();
  let avgLum = 0.25;

  function update(t) {
    const u = shared;
    u.uTime.value = t;
    // beat
    const bi = lastBeat(t);
    let beatLen = 0.5;
    if (bi >= 0) {
      const next = beats[bi + 1];
      beatLen = next !== undefined ? next - beats[bi] : (bi > 0 ? beats[bi] - beats[bi - 1] : 0.5);
      const ph = Math.min(1, (t - beats[bi]) / Math.max(0.05, beatLen));
      u.uBeatPhase.value = ph;
      u.uBeatCount.value = bi + ph;
    } else {
      u.uBeatPhase.value = 1;
      u.uBeatCount.value = t * 2;
    }
    // secțiune → stil, cu tranziție la început
    let si = -1;
    for (let i = 0; i < sections.length; i++) if (sections[i].start <= t) si = i;
    const sec = sections[si] ?? sections[0];
    const styleOf = (s, i) => (s ? (STYLE_BY_SECTION[s.type] ?? 0) : 0) + (s && s.type === 'drop' && i % 2 === 1 ? 0 : 0);
    const cur = styleOf(sec, si);
    const prev = si > 0 ? styleOf(sections[si - 1], si - 1) : cur;
    const fade = FADE_BEATS * beatLen;
    const since = sec ? t - sec.start : Infinity;
    if (forcedStyle >= 0) {
      u.uStyleA.value = forcedStyle; u.uStyleB.value = forcedStyle; u.uMix.value = 0;
    } else if (si > 0 && since < fade && prev !== cur) {
      const x = Math.max(0, since / fade);
      u.uStyleA.value = prev; u.uStyleB.value = cur; u.uMix.value = x * x * (3 - 2 * x);
    } else {
      u.uStyleA.value = cur; u.uStyleB.value = cur; u.uMix.value = 0;
    }
    const e = energyAt(t);
    const lvl = sec ? LEVEL[sec.energyLevel] ?? 0.5 : 0.5;
    u.uEnergy.value = e === null ? lvl : THREE.MathUtils.clamp(0.5 * e + 0.5 * lvl, 0, 1);
    const sA = STYLE_AVG[u.uStyleA.value], sB = STYLE_AVG[u.uStyleB.value];
    avgLum = (sA + (sB - sA) * u.uMix.value) * (0.7 + 0.6 * u.uEnergy.value);
    if (u.uVideoOn.value > 0) avgLum = avgLum * (1 - u.uVideoOn.value) + 0.3 * u.uVideoOn.value;
  }

  // Media de pe ecrane (din interfață): texture = VideoTexture sau null; mode = 'auto' | 'fluid' | 'shapes' | 'ribbons'.
  function setVideo(texture, aspect = 16 / 9) {
    shared.uVideo.value = texture;
    shared.uVideoOn.value = texture ? 1 : 0;
    shared.uVideoAspect.value = aspect || 16 / 9;
  }
  function setMode(mode) { forcedStyle = { fluid: 0, shapes: 1, ribbons: 2 }[mode] ?? -1; }

  // culoarea medie afișată de un ecran (liniar), pentru lumina lui pe scenă
  function averageColor(material, out = avgColor) {
    const u = shared;
    out.copy(u.uPal0.value).multiplyScalar(0.6).add(tmp.copy(u.uPal1.value).multiplyScalar(0.25)).add(tmp.copy(u.uPal2.value).multiplyScalar(0.15));
    const lum = 0.2126 * out.r + 0.7152 * out.g + 0.0722 * out.b;
    const tint = material.uniforms.uTint.value;
    const tmax = Math.max(tint.r, tint.g, tint.b);
    const tsat = tmax > 0.001 ? (tmax - Math.min(tint.r, tint.g, tint.b)) / tmax : 0;
    out.lerp(tmp.copy(tint).multiplyScalar((lum * 1.6) / Math.max(tmax, 0.001)), 0.35 * tsat);
    return out.multiplyScalar(avgLum * material.uniforms.uBrightness.value * material.uniforms.uGain.value / Math.max(0.05, lum));
  }

  return { makeMaterial, setShow, update, averageColor, setVideo, setMode, materials, shared };
}
