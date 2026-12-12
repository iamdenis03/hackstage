import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { NO_DEPTH_LAYER } from './VolumetricPass.js';

// Structura scenei, generată DOAR din sceneConfig (dimensiuni, poziția corpurilor, ecrane), deci merge pentru
// orice scenă generată: truss-uri box cu zăbrele (2 InstancedMesh: corzi + zăbrele), turnuri ground-support,
// acoperiș, line array-uri (doar pe scene late), rame de ecran și o draperie neagră în spate.
// Materiale PBR: aluminiu (metalness 1) care trăiește din env map + lumina ecranelor + spoturi.

const UP = new THREE.Vector3(0, 1, 0);

export class TrussBuilder {
  constructor() {
    this.chords = [];
    this.lacing = [];
    this._d = new THREE.Vector3();
    this._u = new THREE.Vector3();
    this._v = new THREE.Vector3();
  }

  // Truss box între a și b (Vector3), latura s (m). Corzi în colțuri, zăbrele în zig-zag pe cele 4 fețe.
  box(a, b, s = 0.4) {
    const d = this._d.subVectors(b, a);
    const len = d.length();
    if (len < 0.05) return;
    d.divideScalar(len);
    const u = this._u.copy(Math.abs(d.y) < 0.9 ? UP : new THREE.Vector3(1, 0, 0));
    u.addScaledVector(d, -u.dot(d)).normalize();
    const v = this._v.crossVectors(d, u).normalize();
    const h = s / 2;
    const corners = [[h, h], [h, -h], [-h, -h], [-h, h]].map(([cu, cv]) => new THREE.Vector3().addScaledVector(u, cu).addScaledVector(v, cv));
    const rc = s * 0.06;
    const rl = s * 0.03;
    for (const c of corners) this.chords.push([a.clone().add(c), b.clone().add(c), rc]);
    const n = Math.max(1, Math.round(len / s));
    const step = len / n;
    for (let f = 0; f < 4; f++) {
      const c1 = corners[f];
      const c2 = corners[(f + 1) % 4];
      for (let i = 0; i < n; i++) {
        const p0 = a.clone().addScaledVector(d, i * step).add(i % 2 ? c2 : c1);
        const p1 = a.clone().addScaledVector(d, (i + 1) * step).add(i % 2 ? c1 : c2);
        this.lacing.push([p0, p1, rl]);
      }
    }
    for (const t of [0, len]) { // ramele de capăt
      for (let f = 0; f < 4; f++) {
        this.lacing.push([a.clone().addScaledVector(d, t).add(corners[f]), a.clone().addScaledVector(d, t).add(corners[(f + 1) % 4]), rl]);
      }
    }
  }

  build(material) {
    const group = new THREE.Group();
    const geos = [];
    const q = new THREE.Quaternion();
    const m = new THREE.Matrix4();
    const mid = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const sc = new THREE.Vector3();
    for (const [list, radial, thin] of [[this.chords, 6, false], [this.lacing, 3, true]]) { // zăbrele: prismă cu 3 fețe, de departe arată la fel
      if (!list.length) continue;
      const geo = new THREE.CylinderGeometry(1, 1, 1, radial, 1, true);
      geos.push(geo);
      const mesh = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach(([p0, p1, r], i) => {
        mid.addVectors(p0, p1).multiplyScalar(0.5);
        dir.subVectors(p1, p0);
        const l = dir.length();
        q.setFromUnitVectors(UP, dir.divideScalar(l));
        m.compose(mid, q, sc.set(r, l, r));
        mesh.setMatrixAt(i, m);
      });
      mesh.computeBoundingSphere();
      if (thin) mesh.layers.set(NO_DEPTH_LAYER);
      group.add(mesh);
    }
    return { group, geos };
  }
}

// Structura nu primește lumina SpotLight-urilor de suprafață: corpurile stau pe ea și bat în altă parte,
// deci contribuția e aproape nulă, dar bucla de spoturi (până la 24) costa ~30% din cadru pe MEDIUM.
// Rămân: env map, lumina ecranelor (RectAreaLight) și bounce-ul din haze. Podeaua și deck-ul păstrează spoturile.
const NO_SPOTS_CHUNK = THREE.ShaderChunk.lights_fragment_begin.replace('#if ( NUM_SPOT_LIGHTS > 0 ) && defined( RE_Direct )', '#if 0');
export function ignoreSpotLights(material) {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', NO_SPOTS_CHUNK);
  };
  material.customProgramCacheKey = () => 'nospots';
  return material;
}

export function buildStructure(sceneConfig, fixtureDefs, track) {
  const group = new THREE.Group();
  group.name = 'structure';
  const { width: w, depth: dpt, height: H } = sceneConfig.dimensions;
  // aluminiu periat/eloxat mat: nu metal pur (metalness 1 n-ar prinde deloc lumina difuză împrăștiată de haze)
  const alu = track(ignoreSpotLights(new THREE.MeshStandardMaterial({ color: 0xaeb3bc, metalness: 0.6, roughness: 0.38, envMapIntensity: 1.4 })));
  const blackMetal = track(ignoreSpotLights(new THREE.MeshStandardMaterial({ color: 0x17191d, metalness: 0.6, roughness: 0.5, envMapIntensity: 0.7 })));
  const speakerMat = track(ignoreSpotLights(new THREE.MeshStandardMaterial({ color: 0x0d0e11, metalness: 0.1, roughness: 0.75, envMapIntensity: 0.5 })));
  const drapeMat = track(new THREE.MeshStandardMaterial({ color: 0x060607, metalness: 0, roughness: 1, envMapIntensity: 0.1 }));
  const tb = new TrussBuilder();
  const scale = THREE.MathUtils.clamp(w / 36, 0.35, 1); // club mic → truss mai subțire
  const S = 0.4 * Math.max(0.75, scale);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // 1) Rândurile de corpuri agățate (y ≥ 2): truss orizontal deasupra capetelor, cu turnuri la capete.
  const rows = new Map();
  for (const f of fixtureDefs) {
    const [x, y, z] = f.position;
    if (y < 2) continue;
    const key = `${y.toFixed(1)}|${z.toFixed(1)}`;
    if (!rows.has(key)) rows.set(key, { y, z, xs: [] });
    rows.get(key).xs.push(x);
  }
  let topMax = 0;
  const rowTrusses = [];
  // Un rând se rupe în grupuri unde distanța dintre corpuri vecine e mare (ex. două wash-uri laterale la
  // capete opuse): altfel ar apărea un truss care traversează scena prin fața ecranelor.
  const clusters = [];
  for (const { y, z, xs } of rows.values()) {
    const sorted = xs.slice().sort((a, b) => a - b);
    const gapMax = Math.max(6, w * 0.25);
    let cur = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i] - sorted[i - 1] > gapMax) { clusters.push({ y, z, xs: cur }); cur = []; }
      cur.push(sorted[i]);
    }
    clusters.push({ y, z, xs: cur });
  }
  for (const { y, z, xs } of clusters) {
    const top = y + 0.55 + S / 2; // baza corpului e la +0,54 deasupra pivotului
    topMax = Math.max(topMax, top);
    if (xs.length > 1) {
      const minX = Math.min(...xs) - 1;
      const maxX = Math.max(...xs) + 1;
      tb.box(V(minX - S / 2, top, z), V(maxX + S / 2, top, z), S);
      rowTrusses.push({ minX, maxX, top, z });
    } else {
      tb.box(V(xs[0], 0, z + 0.6), V(xs[0], top + S / 2, z + 0.6), S); // turn vertical pentru un corp singur
      tb.box(V(xs[0], top, z + 0.6 - S / 2), V(xs[0], top, z - S / 2), S);
    }
  }

  // 2) Acoperiș ground-support: 4 turnuri, header față/spate și laterale, deasupra celui mai înalt rând.
  const roofY = Math.max(H, topMax + S * 2.5);
  const rx = w / 2 + S * 1.5;
  const zf = Math.min(0.4, dpt * 0.05);
  const zb = dpt - 0.4;
  const paOut = w >= 16 ? 1.6 + 1.3 * scale : 0; // line array în afara turnurilor
  for (const sx of [-1, 1]) {
    for (const z of [zf, zb]) tb.box(V(sx * rx, 0, z), V(sx * rx, roofY + S / 2, z), S * 1.25);
    tb.box(V(sx * rx, roofY, zf), V(sx * rx, roofY, zb), S);
  }
  tb.box(V(-rx - paOut - S, roofY, zf), V(rx + paOut + S, roofY, zf), S);
  tb.box(V(-rx - S / 2, roofY, zb), V(rx + S / 2, roofY, zb), S);
  // rândurile atârnă de acoperiș (picioare verticale scurte), nu stau pe turnuri proprii în mijlocul scenei
  for (const r of rowTrusses) {
    for (const x of [r.minX, r.maxX]) {
      if (Math.abs(x) < rx - S) tb.box(V(x, r.top + S / 2, r.z), V(x, roofY - S / 2, r.z), S * 0.6);
    }
  }
  // Baze pentru turnuri
  const baseGeo = track(new THREE.BoxGeometry(S * 3, 0.06, S * 3));
  for (const sx of [-1, 1]) for (const z of [zf, zb]) {
    const b = new THREE.Mesh(baseGeo, blackMetal);
    b.position.set(sx * rx, 0.03, z);
    group.add(b);
  }

  const { group: trussGroup, geos } = tb.build(alu);
  geos.forEach(track);
  group.add(trussGroup);

  // 3) Line array-uri (sunetul), doar pe scene late: cutii ușor curbate (J), agățate de header-ul din față.
  if (paOut > 0) {
    const n = Math.round(8 + 4 * scale);
    const bw = 1.1 * scale + 0.3;
    const bh = 0.32 * scale + 0.1;
    const bd = 0.6 * scale + 0.15;
    const boxGeo = track(new THREE.BoxGeometry(bw, bh, bd));
    const pa = new THREE.InstancedMesh(boxGeo, speakerMat, n * 2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    let k = 0;
    for (const sx of [-1, 1]) {
      let y = roofY - 0.8;
      let z = zf - 0.2;
      let ang = 0;
      for (let i = 0; i < n; i++) {
        ang += i < n * 0.4 ? 0.6 : 2.4; // curbura crește spre jos (deg)
        const a = THREE.MathUtils.degToRad(ang);
        m.compose(V(sx * (rx + paOut), y - bh / 2, z), q.setFromEuler(e.set(a, sx * -0.12, 0)), V(1, 1, 1));
        pa.setMatrixAt(k++, m);
        y -= bh * Math.cos(a) + 0.01;
        z -= bh * Math.sin(a);
      }
    }
    pa.computeBoundingSphere();
    group.add(pa);
    // suspensia (bumper) de deasupra
    const bumper = track(new THREE.BoxGeometry(bw * 1.05, 0.08, bd));
    for (const sx of [-1, 1]) {
      const b = new THREE.Mesh(bumper, blackMetal);
      b.position.set(sx * (rx + paOut), roofY - 0.74, zf - 0.2);
      group.add(b);
    }
  }

  // 4) Rame de ecran (carcasa LED, în spatele planului emisiv) și draperia din spate.
  for (const item of sceneConfig.screens.items) {
    const [sw, sh] = item.size;
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(sw + 0.24, sh + 0.24, 0.22)), blackMetal);
    frame.position.set(item.position[0], item.position[1], item.position[2] + 0.13);
    group.add(frame);
  }
  const drape = new THREE.Mesh(track(new THREE.PlaneGeometry(2 * rx + 2, roofY + 1)), drapeMat);
  drape.position.set(0, (roofY + 1) / 2, dpt + 0.3);
  drape.rotation.y = Math.PI;
  group.add(drape);

  return { group, roofY, halfWidth: rx + paOut, materials: { alu, blackMetal, speakerMat, drapeMat } };
}

// Moving head: bază + yoke (pan) și cap (tilt), în coordonatele pivotului (lentila = originea fasciculului).
// Capul e centrat pe axa de tilt; lentila stă în fața lui, la LENS_Z (spre -Z = direcția fasciculului).
export const LENS_Z = -0.2;
// Distanța de la suprafața de montaj (talpa bazei) până la axa de tilt, pentru scara 1.
export const PIVOT_HEIGHT = 0.6;

// Moving head generic, în cadrul de montaj „în picioare” (baza în jos, -Y; axa de tilt la origine, pe X):
//  - head: carcasă ușor conică cu aripioare de răcire, ramă frontală, capac spate cu grilă, butuci pe axa de tilt;
//  - yoke: brațele (se rotesc cu pan) + motoarele de tilt + rulmentul de pan;
//  - base: baza fixă (nu se rotește cu pan) cu mânere, afișaj și tălpi.
// Corpul agățat folosește aceleași geometrii rotite π în jurul lui Z.
export function fixtureGeometries(track) {
  const merged = (parts) => {
    const g = track(mergeGeometries(parts.map((x) => (x.index ? x.toNonIndexed() : x))));
    parts.forEach((x) => x.dispose());
    return g;
  };
  const cyl = (rt, rb, h, seg, rot, pos) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg);
    if (rot === 'x') g.rotateX(Math.PI / 2);
    if (rot === 'z') g.rotateZ(Math.PI / 2);
    g.translate(...pos);
    return g;
  };
  const rbox = (w, h, d, r, pos) => new RoundedBoxGeometry(w, h, d, 2, r).translate(...pos);

  const hp = [];
  hp.push(cyl(0.165, 0.19, 0.4, 24, 'x', [0, 0, 0]));            // carcasa (îngustă spre lentilă)
  hp.push(cyl(0.205, 0.205, 0.05, 32, 'x', [0, 0, LENS_Z + 0.02])); // rama frontală
  hp.push(cyl(0.185, 0.2, 0.03, 32, 'x', [0, 0, LENS_Z + 0.055]));
  for (let i = 0; i < 5; i++) hp.push(cyl(0.196, 0.196, 0.012, 24, 'x', [0, 0, -0.06 + i * 0.045])); // aripioare
  hp.push(rbox(0.3, 0.3, 0.14, 0.03, [0, 0, 0.24]));              // capacul din spate (electronică)
  for (let i = 0; i < 4; i++) hp.push(new THREE.BoxGeometry(0.24, 0.012, 0.02).translate(0, -0.09 + i * 0.06, 0.315)); // grila spate
  hp.push(cyl(0.075, 0.075, 0.5, 16, 'z', [0, 0, 0]));            // butucii pe axa de tilt
  const head = merged(hp);

  const yp = [];
  for (const sx of [-1, 1]) {
    yp.push(rbox(0.06, 0.52, 0.18, 0.025, [sx * 0.26, -0.19, 0]));  // brațul
    yp.push(cyl(0.095, 0.095, 0.05, 20, 'z', [sx * 0.3, 0, 0]));    // motorul de tilt
    yp.push(cyl(0.05, 0.05, 0.02, 12, 'z', [sx * 0.335, 0, 0]));
  }
  yp.push(rbox(0.6, 0.06, 0.2, 0.02, [0, -0.43, 0]));               // puntea
  yp.push(cyl(0.13, 0.13, 0.03, 24, null, [0, -0.47, 0]));          // rulmentul de pan
  const yoke = merged(yp);

  const bp = [];
  bp.push(rbox(0.48, 0.12, 0.42, 0.03, [0, -0.54, 0]));             // corpul bazei
  bp.push(new THREE.BoxGeometry(0.16, 0.05, 0.01).translate(0, -0.54, -0.215)); // afișajul
  for (const sx of [-1, 1]) {
    bp.push(new THREE.BoxGeometry(0.02, 0.025, 0.24).translate(sx * 0.265, -0.53, 0)); // mânerele
    for (const sz of [-1, 1]) bp.push(cyl(0.03, 0.03, 0.02, 10, null, [sx * 0.19, -0.59, sz * 0.16])); // tălpi
  }
  const base = merged(bp);
  return { head, yoke, base };
}
