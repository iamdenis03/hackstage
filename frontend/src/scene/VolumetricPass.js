import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

// Între RenderPass și bloom:
//  1. depth prepass al scenei opace (rezoluție completă) → DepthTexture
//  2. fasciculele volumetrice (un draw call) → target HDR la rezoluție redusă, aditiv
//  3. compunere aditivă peste imaginea scenei, cu upsampling care ține cont de adâncime
// Totul în HDR liniar; tone mapping-ul îl face o singură dată OutputPass.

const COMPOSITE_FRAG = /* glsl */ `
  #include <packing>
  uniform sampler2D tVol;
  uniform sampler2D tDepth;
  uniform vec2 uVolSize;
  uniform float uNear;
  uniform float uFar;
  varying vec2 vUv;

  float linDepth(vec2 uv) {
    return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
  }

  void main() {
    vec3 col = texture2D(tVol, vUv).rgb;
    #ifdef DEPTH_AWARE
      // Doar unde un fascicul e tăiat de geometrie (alpha > 0) contează adâncimea; altfel bilinear.
      vec2 px = 1.0 / uVolSize;
      float clipped = max(max(texture2D(tVol, vUv + vec2(-px.x, -px.y)).a, texture2D(tVol, vUv + vec2(px.x, -px.y)).a),
                          max(texture2D(tVol, vUv + vec2(-px.x, px.y)).a, texture2D(tVol, vUv + vec2(px.x, px.y)).a));
      if (clipped > 0.0) {
      // Upsampling bilateral: dintre cei 4 texeli vecini contează cei de la aceeași adâncime.
      vec2 p = vUv * uVolSize - 0.5;
      vec2 f = fract(p);
      vec2 base = (floor(p) + 0.5) / uVolSize;
      float z0 = linDepth(vUv);
      vec3 sum = vec3(0.0);
      float wsum = 0.0;
      for (int j = 0; j < 2; j++) {
        for (int i = 0; i < 2; i++) {
          vec2 o = vec2(float(i), float(j));
          vec2 uv = base + o / uVolSize;
          float wb = (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
          float zi = linDepth(uv);
          float w = wb * exp(-abs(zi - z0) / (0.04 * z0)) + 1e-5 * wb;
          sum += texture2D(tVol, uv).rgb * w;
          wsum += w;
        }
      }
      col = sum / max(wsum, 1e-6);
      }
    #endif
    gl_FragColor = vec4(col, 1.0);
  }
`;

const COMPOSITE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

// Obiectele subțiri (zăbrelele truss-ului) stau pe stratul ăsta: se văd normal, dar nu intră în depth
// prepass-ul fasciculelor (n-ar ocluda vizibil nimic și costă mult: mii de triunghiuri mici).
export const NO_DEPTH_LAYER = 2;

export class VolumetricPass extends Pass {
  constructor(scene, camera, beams) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.beams = beams;
    this.needsSwap = false;
    this.resolutionScale = 0.5;
    this._size = new THREE.Vector2(1, 1);

    this.depthTarget = new THREE.WebGLRenderTarget(1, 1, {
      depthTexture: new THREE.DepthTexture(1, 1),
      depthBuffer: true,
    });
    this.volTarget = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      depthBuffer: false,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
    });
    this.depthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false });

    this.compositeMaterial = new THREE.ShaderMaterial({
      vertexShader: COMPOSITE_VERT,
      fragmentShader: COMPOSITE_FRAG,
      defines: { DEPTH_AWARE: '' },
      uniforms: {
        tVol: { value: this.volTarget.texture },
        tDepth: { value: this.depthTarget.depthTexture },
        uVolSize: { value: new THREE.Vector2(1, 1) },
        uNear: { value: 0.1 },
        uFar: { value: 500 },
      },
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.compositeMaterial);
    this._clearColor = new THREE.Color();
    this._forward = new THREE.Vector3();
  }

  setBeams(beams) {
    this.beams = beams;
  }

  // fx = factor suplimentar din main (ex. 0,5 pe Retina pentru HIGH, ca să nu randăm fasciculele la DPR 2).
  setQuality(q, fx = 1) {
    this.resolutionScale = q.resolution * fx;
    const defs = this.compositeMaterial.defines;
    const has = 'DEPTH_AWARE' in defs;
    const want = q.depthAwareUpsample && this.resolutionScale < 0.999;
    if (has !== want) {
      if (want) defs.DEPTH_AWARE = '';
      else delete defs.DEPTH_AWARE;
      this.compositeMaterial.needsUpdate = true;
    }
    this.setSize(this._size.x, this._size.y);
  }

  setSize(width, height) {
    this._size.set(width, height);
    this.depthTarget.setSize(width, height);
    const w = Math.max(1, Math.round(width * this.resolutionScale));
    const h = Math.max(1, Math.round(height * this.resolutionScale));
    this.volTarget.setSize(w, h);
    this.compositeMaterial.uniforms.uVolSize.value.set(w, h);
  }

  render(renderer, writeBuffer, readBuffer) {
    if (!this.beams || this.beams.count === 0) return;
    const { scene, camera } = this;
    const oldAutoClear = renderer.autoClear;
    const oldAlpha = renderer.getClearAlpha();
    renderer.getClearColor(this._clearColor);
    renderer.autoClear = false;

    // 1. depth prepass (fără fundal, material ieftin fără scriere de culoare)
    const bg = scene.background;
    const fog = scene.fog;
    scene.background = null;
    scene.fog = null;
    scene.overrideMaterial = this.depthMaterial;
    const layerMask = camera.layers.mask;
    camera.layers.disable(NO_DEPTH_LAYER);
    renderer.setRenderTarget(this.depthTarget);
    renderer.clear(true, true, false);
    renderer.render(scene, camera);
    camera.layers.mask = layerMask;
    scene.overrideMaterial = null;
    scene.background = bg;
    scene.fog = fog;

    // 2. fasciculele
    camera.getWorldDirection(this._forward);
    const u = this.beams.material.uniforms;
    u.uDepth.value = this.depthTarget.depthTexture;
    u.uResolution.value.set(this.volTarget.width, this.volTarget.height);
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    u.uCamForward.value.copy(this._forward);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(this.volTarget);
    renderer.clear(true, false, false);
    renderer.render(this.beams.scene, camera);

    // 3. compunere aditivă peste scenă
    const cu = this.compositeMaterial.uniforms;
    cu.uNear.value = camera.near;
    cu.uFar.value = camera.far;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    this.fsQuad.render(renderer);

    renderer.setClearColor(this._clearColor, oldAlpha);
    renderer.autoClear = oldAutoClear;
  }

  dispose() {
    this.depthTarget.dispose();
    this.volTarget.dispose();
    this.depthMaterial.dispose();
    this.compositeMaterial.dispose();
    this.fsQuad.dispose();
  }
}
