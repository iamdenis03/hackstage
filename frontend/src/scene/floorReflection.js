import * as THREE from 'three';

// Reflexii planare pentru podeaua satinată (tehnica din three/examples/jsm/objects/Reflector.js: camera
// oglindită + plan de tăiere oblic), dar folosite dintr-un MeshStandardMaterial (PBR) prin onBeforeCompile:
// podeaua rămâne materialul fizic (spoturi, roughness) și primește în plus reflexia, cu Fresnel (Schlick,
// F0 = 0,04 pentru un dielectric negru) și blur după roughness, întins pe verticală ca pe o podea reală.
//
// mode 'emissive' (toate nivelurile): în textura de reflexie se randează doar stratul REFLECT_LAYER
//   (lentile, ecrane, panouri strobe): câteva draw call-uri, rezoluție mică.
// mode 'full' (HIGH): toată scena (truss, corpuri, ecrane), fără podea; rezoluție mai mare.
// Ceața: camera oglindită o aplică pe tot drumul ochi → podea → obiect (distanța e aceeași), iar podeaua
// adaugă reflexia DUPĂ propria ceață, deci ceața se aplică o singură dată.
// Fasciculele volumetrice nu sunt în această scenă (au pasul lor), deci nu se reflectă (decizie).

export const REFLECT_LAYER = 1;

export class FloorReflection {
  constructor(planeY = 0) {
    this.planeY = planeY;
    this.enabled = true;
    this.mode = 'emissive';
    this.resolution = 0.25;
    this.strength = 0.8;
    this.target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.target.texture.name = 'FloorReflection';
    this.camera = new THREE.PerspectiveCamera();
    this.textureMatrix = new THREE.Matrix4();
    this.uniforms = {
      reflMap: { value: this.target.texture },
      reflMatrix: { value: this.textureMatrix },
      reflStrength: { value: 0 },
      reflBlur: { value: 1 },
      reflTexel: { value: new THREE.Vector2(1, 1) },
    };
    this.hidden = []; // podeaua și deck-ul: ascunse cât se randează reflexia
    this._size = new THREE.Vector2(4, 4);
    // temporare, refolosite (fără alocări pe frame)
    this._n = new THREE.Vector3(0, 1, 0);
    this._p = new THREE.Vector3();
    this._cam = new THREE.Vector3();
    this._view = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._target = new THREE.Vector3();
    this._rot = new THREE.Matrix4();
    this._plane = new THREE.Plane();
    this._clip = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this._clear = new THREE.Color();
  }

  setQuality({ mode = 'emissive', resolution = 0.25, blur = 1 } = {}) {
    this.mode = mode;
    this.enabled = mode !== 'off';
    this.resolution = resolution;
    this.uniforms.reflBlur.value = blur;
    this.setSize(this._size.x, this._size.y);
  }

  setSize(w, h) {
    this._size.set(w, h);
    const rw = Math.max(16, Math.round(w * this.resolution));
    const rh = Math.max(16, Math.round(h * this.resolution));
    this.target.setSize(rw, rh);
    this.uniforms.reflTexel.value.set(1 / rw, 1 / rh);
  }

  // Patch pentru un MeshStandardMaterial / MeshPhysicalMaterial (podea, deck). Uniformele sunt comune.
  // local = cât de reflexiv e materialul (deck 1, podeaua publicului mai puțin: nu vrem aspect de suprafață inundată).
  patch(material, local = 1) {
    const u = this.uniforms;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, u, { reflLocal: { value: local } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 reflMatrix;\nvarying vec4 vReflUv;\nvarying vec3 vReflWorld;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvec4 reflWp = modelMatrix * vec4( transformed, 1.0 );\nvReflUv = reflMatrix * reflWp;\nvReflWorld = reflWp.xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
uniform sampler2D reflMap;
uniform float reflStrength;
uniform float reflLocal;
uniform float reflBlur;
uniform vec2 reflTexel;
varying vec4 vReflUv;
varying vec3 vReflWorld;
float reflHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float reflNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(reflHash(i), reflHash(i + vec2(1, 0)), f.x), mix(reflHash(i + vec2(0, 1)), reflHash(i + vec2(1, 1)), f.x), f.y);
}`)
        .replace('#include <fog_fragment>', `#include <fog_fragment>
if (reflStrength > 0.0) {
  // satinat: micro-variații lente ale normalei (nu oglindă perfectă)
  vec2 wob = vec2(reflNoise(vReflWorld.xz * 0.9), reflNoise(vReflWorld.xz * 0.9 + 17.3)) - 0.5;
  vec2 uv = vReflUv.xy / vReflUv.w + wob * reflTexel * 6.0 * reflBlur;
  vec3 nV = normalize(normal);
  vec3 vV = normalize(vViewPosition);
  float cosT = clamp(dot(nV, vV), 0.0, 1.0);
  float fres = 0.04 + 0.96 * pow(1.0 - cosT, 5.0); // Schlick, dielectric
  // blur întins pe verticală (direcția spre privitor), crește cu roughness
  float lod = 1.2 + 2.2 * reflBlur * roughnessFactor;
  vec2 st = vec2(reflTexel.x * 1.5, reflTexel.y * (3.0 + 10.0 * roughnessFactor)) * reflBlur;
  vec3 r = textureLod(reflMap, uv, lod).rgb * 0.30;
  r += textureLod(reflMap, uv + st, lod + 0.5).rgb * 0.22;
  r += textureLod(reflMap, uv - st, lod + 0.5).rgb * 0.22;
  r += textureLod(reflMap, uv + st * 2.4, lod + 1.0).rgb * 0.13;
  r += textureLod(reflMap, uv - st * 2.4, lod + 1.0).rgb * 0.13;
  // margini: fără cusături unde textura de reflexie nu are informație
  vec2 e = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - uv);
  gl_FragColor.rgb += r * fres * reflStrength * reflLocal * e.x * e.y;
}`);
    };
    material.customProgramCacheKey = () => 'floorReflection';
    material.needsUpdate = true;
  }

  render(renderer, scene, camera) {
    if (!this.enabled) {
      this.uniforms.reflStrength.value = 0;
      return;
    }
    camera.updateMatrixWorld();
    const n = this._n;
    const p = this._p.set(0, this.planeY, 0);
    this._cam.setFromMatrixPosition(camera.matrixWorld);
    if (this._cam.y <= this.planeY + 0.01) { // camera sub podea: nimic de reflectat
      this.uniforms.reflStrength.value = 0;
      return;
    }
    this.uniforms.reflStrength.value = this.strength;
    const rc = this.camera;
    const view = this._view.subVectors(p, this._cam).reflect(n).negate().add(p);
    this._rot.extractRotation(camera.matrixWorld);
    const look = this._look.set(0, 0, -1).applyMatrix4(this._rot).add(this._cam);
    const target = this._target.subVectors(p, look).reflect(n).negate().add(p);
    rc.position.copy(view);
    rc.up.set(0, 1, 0).applyMatrix4(this._rot).reflect(n);
    rc.lookAt(target);
    rc.far = camera.far;
    rc.updateMatrixWorld();
    rc.projectionMatrix.copy(camera.projectionMatrix);
    rc.projectionMatrix.elements[8] *= -1;
    rc.projectionMatrix.elements[12] *= -1;

    this.textureMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
    this.textureMatrix.multiply(rc.projectionMatrix).multiply(rc.matrixWorldInverse);

    // plan de tăiere oblic: nimic de sub podea în reflexie
    this._plane.setFromNormalAndCoplanarPoint(n, p).applyMatrix4(rc.matrixWorldInverse);
    const clip = this._clip.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const pm = rc.projectionMatrix.elements;
    const q = this._q.set((Math.sign(clip.x) + pm[8]) / pm[0], (Math.sign(clip.y) + pm[9]) / pm[5], -1, (1 + pm[10]) / pm[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    pm[2] = clip.x; pm[6] = clip.y; pm[10] = clip.z + 1; pm[14] = clip.w;

    if (this.mode === 'emissive') rc.layers.set(REFLECT_LAYER);
    else rc.layers.enableAll();

    const bg = scene.background;
    scene.background = null; // fundalul nu se adaugă peste podea
    for (const o of this.hidden) o.visible = false;
    const prevTarget = renderer.getRenderTarget();
    renderer.getClearColor(this._clear);
    const prevAlpha = renderer.getClearAlpha();
    renderer.setClearColor(0x000000, 1);
    renderer.setRenderTarget(this.target);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, rc);
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(this._clear, prevAlpha);
    for (const o of this.hidden) o.visible = true;
    scene.background = bg;
  }

  dispose() {
    this.target.dispose();
  }
}
