import * as THREE from 'three';

// Fascicule volumetrice: TOATE corpurile într-un singur draw call instanțiat.
// Fiecare instanță e un trunchi de con proxy (cilindru deformat în vertex shader), randat
// doar cu fețele din spate: proxy-ul nu se vede niciodată, el doar alege pixelii.
// Fragment shader-ul intersectează analitic raza camerei cu conul real, taie segmentul
// la adâncimea scenei și integrează lumina împrăștiată (ray marching) în HDR liniar.
// Rezultatul se acumulează aditiv într-un render target separat (VolumetricPass).

const SEGMENTS = 16;
const PAD = 1.0 / Math.cos(Math.PI / SEGMENTS) + 0.03; // poligonul înscris trebuie să acopere conul
const HALO = 1.7; // volumul integrat = fasciculul × HALO (haloul moale din jurul miezului)

const COMMON = /* glsl */ `
  void beamBasis(vec3 D, out vec3 U, out vec3 W) {
    vec3 up = abs(D.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    U = normalize(cross(up, D));
    W = cross(D, U);
  }
`;

const VERTEX = /* glsl */ `
  attribute vec3 iLens;
  attribute vec3 iDir;
  attribute vec3 iColor;   // culoare liniară × intensitate × multiplicator de tip
  attribute vec4 iShape;   // tan(semi-unghi), range, aperture, edgeSoftness
  attribute vec4 iLook;    // core, lensGlow, attenuation, -
  attribute vec4 iGobo;    // raze, cantitate, viteză, seed

  varying vec3 vWorld;
  flat varying vec3 vLens;
  flat varying vec3 vDir;
  flat varying vec3 vColor;
  flat varying vec4 vShape;
  flat varying vec4 vLook;
  flat varying vec4 vGobo;

  ${COMMON}

  void main() {
    vec3 D = normalize(iDir);
    vec3 U, W;
    beamBasis(D, U, W);
    float z = position.y + 0.5;                       // 0 la lentilă, 1 la capăt
    float r = (iShape.z + z * iShape.y * iShape.x) * ${(PAD * HALO).toFixed(4)};
    vec3 world = iLens + D * (z * iShape.y) + (U * position.x + W * position.z) * r;
    if (iColor.r + iColor.g + iColor.b <= 0.0) world = iLens; // stins: triunghiuri degenerate

    vWorld = world;
    vLens = iLens;
    vDir = D;
    vColor = iColor;
    vShape = iShape;
    vLook = iLook;
    vGobo = iGobo;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

const FRAGMENT = /* glsl */ `
  #include <packing>

  uniform sampler2D uDepth;
  uniform vec2 uResolution;
  uniform float uNear;
  uniform float uFar;
  uniform vec3 uCamForward;
  uniform float uTime;
  uniform float uHaze;
  uniform float uScatter;
  uniform float uExtinction;
  uniform float uG;
  uniform float uNoiseStrength;
  uniform float uNoiseScale;
  uniform float uNoiseSpeed;

  varying vec3 vWorld;
  flat varying vec3 vLens;
  flat varying vec3 vDir;
  flat varying vec3 vColor;
  flat varying vec4 vShape;
  flat varying vec4 vLook;
  flat varying vec4 vGobo;

  ${COMMON}

  // Intervalul [t0, t1] al razei ro + t·rd în interiorul conului (vârf V, axă D, cos² al
  // semi-unghiului) tăiat între planele h = hMin și h = hMax (h măsurat de la vârf).
  vec2 coneInterval(vec3 ro, vec3 rd, vec3 V, vec3 D, float c2, float hMin, float hMax) {
    const float BIG = 1e9;
    vec3 co = ro - V;
    float dv = dot(rd, D);
    float cv = dot(co, D);
    vec2 slab;
    if (abs(dv) < 1e-6) {
      if (cv < hMin || cv > hMax) return vec2(1.0, -1.0);
      slab = vec2(-BIG, BIG);
    } else {
      float a0 = (hMin - cv) / dv;
      float a1 = (hMax - cv) / dv;
      slab = vec2(min(a0, a1), max(a0, a1));
    }
    float a = dv * dv - c2;
    float b = 2.0 * (dv * cv - dot(rd, co) * c2);
    float c = cv * cv - dot(co, co) * c2;
    vec2 I;
    if (abs(a) < 1e-8) {
      if (abs(b) < 1e-9) I = c >= 0.0 ? vec2(-BIG, BIG) : vec2(1.0, -1.0);
      else { float tr = -c / b; I = b > 0.0 ? vec2(tr, BIG) : vec2(-BIG, tr); }
    } else {
      float disc = b * b - 4.0 * a * c;
      if (disc < 0.0) {
        I = a > 0.0 ? vec2(-BIG, BIG) : vec2(1.0, -1.0);
      } else {
        float sq = sqrt(disc);
        float r1 = (-b - sq) / (2.0 * a);
        float r2 = (-b + sq) / (2.0 * a);
        float lo = min(r1, r2);
        float hi = max(r1, r2);
        if (a < 0.0) {
          I = vec2(lo, hi);
        } else {
          // două bucăți; doar una e în pânza din față (cea care atinge slab-ul)
          I = (min(lo, slab.y) > slab.x) ? vec2(-BIG, lo) : vec2(hi, BIG);
        }
      }
    }
    return vec2(max(I.x, slab.x), min(I.y, slab.y));
  }

  // Henyey-Greenstein normalizat astfel încât împrăștierea izotropă (g = 0) = 1.
  float phaseHG(float cosTheta, float g) {
    float g2 = g * g;
    return (1.0 - g2) / pow(max(1.0 + g2 - 2.0 * g * cosTheta, 1e-4), 1.5);
  }

  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float valueNoise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
          mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
          mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }

  float hazeNoise(vec3 p) {
    vec3 flow = vec3(1.0, 0.35, -0.6) * uTime * uNoiseSpeed;
    vec3 q = p * uNoiseScale + flow * uNoiseScale;
    float n = 0.6 * valueNoise(q) + 0.4 * valueNoise(q * 2.37 + 7.1);
    // contrast: value noise stă în jurul lui 0.5; îl întindem ca pânzele de haze să se vadă
    return clamp((n - 0.5) * 3.2, -1.0, 1.0); // [-1, 1]
  }

  // Interleaved gradient noise: jitter pe pași, fără benzi.
  float ign(vec2 px) {
    return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
  }

  void main() {
    vec3 ro = cameraPosition;
    vec3 rd = normalize(vWorld - ro);
    vec3 L = vLens;
    vec3 D = vDir;
    float tanA = vShape.x;
    float range = vShape.y;
    float ap = vShape.z;
    float soft = max(vShape.w, 0.02);
    float core = vLook.x;
    float lensGlow = vLook.y;
    float atten = vLook.z;

    // Intersecția se face cu conul lărgit de HALO (același vârf), ca haloul să nu aibă margine.
    float hL = ap / tanA;               // vârful conului e în spatele lentilei
    vec3 V = L - D * hL;
    float tanH = tanA * HALO;
    float c2 = 1.0 / (1.0 + tanH * tanH);
    vec2 I = coneInterval(ro, rd, V, D, c2, hL, hL + range);

    // Ocluzie: segmentul se oprește la geometria opacă.
    float tScene = 1e9;
    float depth = texture2D(uDepth, gl_FragCoord.xy / uResolution).x;
    if (depth < 1.0) {
      float viewZ = perspectiveDepthToViewZ(depth, uNear, uFar);
      tScene = -viewZ / max(dot(rd, uCamForward), 1e-4);
    }
    float t0 = max(I.x, 0.0);
    float t1 = min(I.y, tScene);
    if (t1 <= t0) discard;
    float clipped = I.y > tScene ? 1.0 : 0.0; // segmentul e tăiat de geometrie → compunerea ține cont de adâncime

    vec3 U, W;
    beamBasis(D, U, W);
    float dt = (t1 - t0) / float(STEPS);
    float jitter = ign(gl_FragCoord.xy);
    float goboPhase = uTime * vGobo.z * 6.2831853 + vGobo.w;

    float acc = 0.0;
    float nz = 1.0;
    for (int i = 0; i < STEPS; i++) {
      float t = t0 + (float(i) + jitter) * dt;
      vec3 p = ro + rd * t;
      vec3 lp = p - L;
      float h = max(dot(lp, D), 0.0);   // distanța de la lentilă pe axă
      vec3 radv = lp - D * h;
      float R = ap + h * tanA;          // raza conului la distanța h
      float x = length(radv) / R;       // 0 = axa, 1 = marginea

      // profil radial: margine moale reglabilă + concentrare în centru
      float radial = smoothstep(1.0, 1.0 - soft, x) * (0.28 + 0.72 * exp(-core * x * x));
      // halou: lumină împrăștiată înainte, se stinge complet înainte de marginea volumului
      radial += 0.07 * exp(-2.2 * x * x) * smoothstep(HALO, HALO * 0.75, x);

      // gobo / raze: striații unghiulare care se deschid spre margine
      #ifdef USE_GOBO
      if (vGobo.y > 0.0) {
        float ang = atan(dot(radv, W), dot(radv, U));
        float s = 0.5 + 0.5 * cos(ang * vGobo.x + goboPhase);
        s = s * s;
        radial *= mix(1.0, 0.25 + 2.2 * s, vGobo.y * smoothstep(0.08, 0.45, x));
      }
      #endif

      // divergență: aceeași energie pe o secțiune tot mai mare (exponent reglabil)
      float spread = pow(ap / R, 2.0 * atten);
      // extincție pe fascicul + stingere moale spre capăt (fără capac vizibil)
      float along = exp(-uExtinction * h) * (1.0 - smoothstep(range * 0.45, range, h));
      // concentrare la lentilă
      float hot = 1.0 + lensGlow * exp(-h * 1.2);

      float dens = uHaze;
      #ifdef USE_NOISE
        // Zgomotul variază lent (structuri de metri): în medium se evaluează la fiecare NOISE_STRIDE pași.
        if (i % NOISE_STRIDE == 0) nz = max(0.0, 1.0 + uNoiseStrength * hazeNoise(p));
        dens *= nz;
      #endif

      // transmitanța pe raza de vedere (camera → punct)
      acc += dens * radial * spread * along * hot * exp(-uExtinction * 0.5 * t);
    }

    float phase = phaseHG(dot(D, -rd), uG);
    vec3 col = vColor * (acc * dt * phase * uScatter * 22.0);
    gl_FragColor = vec4(col, clipped);
  }
`;

const DEG = Math.PI / 180;

export class VolumetricBeams {
  constructor(capacity) {
    this.capacity = Math.max(1, capacity);
    this.count = 0;
    this.scene = new THREE.Scene(); // scena separată, randată doar de VolumetricPass

    const base = new THREE.CylinderGeometry(1, 1, 1, SEGMENTS, 1, false);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.instanceCount = 0;

    const make = (name, size) => {
      const attr = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * size), size);
      attr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute(name, attr);
      return attr;
    };
    this.attrs = {
      iLens: make('iLens', 3),
      iDir: make('iDir', 3),
      iColor: make('iColor', 3),
      iShape: make('iShape', 4),
      iLook: make('iLook', 4),
      iGobo: make('iGobo', 4),
    };
    this.geometry = geo;
    this._baseGeometry = base;

    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      defines: { STEPS: 14, USE_NOISE: '', USE_GOBO: '', NOISE_STRIDE: 1, HALO: HALO.toFixed(3) },
      uniforms: {
        uDepth: { value: null },
        uResolution: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.1 },
        uFar: { value: 500 },
        uCamForward: { value: new THREE.Vector3(0, 0, -1) },
        uTime: { value: 0 },
        uHaze: { value: 0.4 },
        uScatter: { value: 1 },
        uExtinction: { value: 0.018 },
        uG: { value: 0.35 },
        uNoiseStrength: { value: 0.5 },
        uNoiseScale: { value: 0.2 },
        uNoiseSpeed: { value: 0.25 },
      },
      side: THREE.BackSide,
      transparent: true,
      // ONE, ONE: radianța se adună liniar (HDR), alpha = câte fascicule au fost tăiate de geometrie
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      depthTest: false,
      depthWrite: false,
    });

    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this._dirty = true;
  }

  // Rezervă o instanță pentru un corp. Întoarce indexul.
  add(profile, seed = Math.random() * 100) {
    if (this.count >= this.capacity) throw new Error('VolumetricBeams: capacitate depășită');
    const i = this.count++;
    this.geometry.instanceCount = this.count;
    this.setProfile(i, profile, seed);
    return i;
  }

  setProfile(i, p, seed) {
    const { iShape, iLook, iGobo } = this.attrs;
    iShape.setXYZW(i, Math.tan(p.halfAngle * DEG), p.range, p.aperture, p.edgeSoftness);
    iLook.setXYZW(i, p.core, p.lensGlow, p.attenuation, 0);
    iGobo.setXYZW(i, p.goboRays, p.goboAmount, p.goboSpeed, seed ?? iGobo.getW(i));
    this._dirty = true;
  }

  // position: Vector3 (lentila), dir: Vector3 normalizat, color: THREE.Color liniar, intensity ≥ 0
  set(i, position, dir, color, intensity) {
    const { iLens, iDir, iColor } = this.attrs;
    iLens.setXYZ(i, position.x, position.y, position.z);
    iDir.setXYZ(i, dir.x, dir.y, dir.z);
    iColor.setXYZ(i, color.r * intensity, color.g * intensity, color.b * intensity);
    this._dirty = true;
  }

  // Schimbă varianta de shader doar dacă presetarea o cere (recompilare la schimbarea calității, nu în show).
  setQuality(q) {
    const d = this.material.defines;
    const want = { STEPS: q.steps, NOISE_STRIDE: q.noiseStride ?? 1, USE_NOISE: !!q.noise, USE_GOBO: q.gobo !== false };
    const changed = d.STEPS !== want.STEPS || d.NOISE_STRIDE !== want.NOISE_STRIDE
      || ('USE_NOISE' in d) !== want.USE_NOISE || ('USE_GOBO' in d) !== want.USE_GOBO;
    if (!changed) return;
    d.STEPS = want.STEPS;
    d.NOISE_STRIDE = want.NOISE_STRIDE;
    for (const k of ['USE_NOISE', 'USE_GOBO']) {
      if (want[k]) d[k] = '';
      else delete d[k];
    }
    this.material.needsUpdate = true;
  }

  // Apelat o dată pe frame, înainte de randare.
  update(time, atmosphere) {
    const u = this.material.uniforms;
    u.uTime.value = time;
    u.uHaze.value = atmosphere.hazeDensity;
    u.uScatter.value = atmosphere.scattering;
    u.uExtinction.value = atmosphere.extinction;
    u.uG.value = atmosphere.anisotropy;
    u.uNoiseStrength.value = atmosphere.noiseStrength;
    u.uNoiseScale.value = atmosphere.noiseScale;
    u.uNoiseSpeed.value = atmosphere.noiseSpeed;
    if (this._dirty) {
      for (const a of Object.values(this.attrs)) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.count * a.itemSize);
        a.needsUpdate = true;
      }
      this._dirty = false;
    }
  }

  dispose() {
    this.geometry.dispose();
    this._baseGeometry.dispose();
    this.material.dispose();
  }
}
