import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';

// Turnurile de truss și line array-urile pentru THE PORTAL.
// Truss: box truss din aluminiu, 4 corzi (țevi Ø 60 mm), zăbrele în zig-zag și traverse pe fiecare față
// (Ø 38 mm), tronsoane de 2 m cu cuple conice la îmbinări, placă de bază cu șuruburi, bloc de colț sus și braț
// în consolă. Line array: cabinete cu colțuri rotunjite, grilaj perforat, plăci de rigging laterale, bare de
// legătură în spate, cadru de suspendare (bumper) și două palane cu lanț agățate de braț.
// Totul e instanțiat (o geometrie + un InstancedMesh pe tip de piesă).

const UP = new THREE.Vector3(0, 1, 0);

// Colector de cilindri între două puncte → un InstancedMesh pe (rază, material).
class Tubes {
  constructor() {
    this.lists = new Map();
  }

  add(key, a, b, r) {
    if (!this.lists.has(key)) this.lists.set(key, []);
    this.lists.get(key).push([a.clone(), b.clone(), r]);
  }

  build(group, specs, track) {
    const mid = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    for (const [key, list] of this.lists) {
      const { material, radial } = specs[key];
      const geo = track(new THREE.CylinderGeometry(1, 1, 1, radial, 1, true));
      const mesh = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach(([a, b, r], i) => {
        mid.addVectors(a, b).multiplyScalar(0.5);
        dir.subVectors(b, a);
        const len = dir.length();
        q.setFromUnitVectors(UP, dir.divideScalar(len));
        mesh.setMatrixAt(i, new THREE.Matrix4().compose(mid, q, s.set(r, len, r)));
      });
      mesh.computeBoundingSphere();
      mesh.name = `truss-${key}`;
      group.add(mesh);
    }
  }
}

// Box truss între a și b, latura `size`. Bazele u, v sunt perpendiculare pe axă (u cât mai orizontal).
function boxTruss(tubes, a, b, size, t) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  d.divideScalar(len);
  const u = (Math.abs(d.y) < 0.9 ? UP.clone() : new THREE.Vector3(1, 0, 0)).addScaledVector(d, 0);
  u.addScaledVector(d, -u.dot(d)).normalize();
  const v = new THREE.Vector3().crossVectors(d, u).normalize();
  const h = size / 2 - t.chord;
  const corners = [[h, h], [h, -h], [-h, -h], [-h, h]].map(([cu, cv]) => new THREE.Vector3().addScaledVector(u, cu).addScaledVector(v, cv));
  const at = (s, c) => a.clone().addScaledVector(d, s).add(c);
  for (const c of corners) tubes.add('chord', at(0, c), at(len, c), t.chord);
  const bays = Math.max(1, Math.round(len / (size - 2 * t.chord)));
  const bay = len / bays;
  for (let i = 0; i <= bays; i++) {
    for (let f = 0; f < 4; f++) tubes.add('brace', at(i * bay, corners[f]), at(i * bay, corners[(f + 1) % 4]), t.brace);
  }
  for (let i = 0; i < bays; i++) {
    for (let f = 0; f < 4; f++) {
      const c1 = corners[f];
      const c2 = corners[(f + 1) % 4];
      const [p, q] = (i + f) % 2 ? [c1, c2] : [c2, c1]; // zig-zag alternat pe fețe vecine
      tubes.add('brace', at(i * bay, p), at((i + 1) * bay, q), t.brace);
    }
  }
  // cuple conice la îmbinarea tronsoanelor
  const sections = Math.max(1, Math.round(len / t.section));
  for (let k = 1; k < sections; k++) {
    const s0 = (len * k) / sections;
    for (const c of corners) tubes.add('coupler', at(s0 - 0.07, c), at(s0 + 0.07, c), t.chord * 1.55);
  }
  return { d, u, v, len };
}

export function buildTrussTower(cfg, side, mats, track, zAt) {
  const t = cfg.truss;
  const tt = t.tube;
  const group = new THREE.Group();
  group.name = side > 0 ? 'truss-tower-L' : 'truss-tower-R';
  const tubes = new Tubes();
  const z = zAt(t.d);
  const x = side * t.x;
  // coloana
  boxTruss(tubes, new THREE.Vector3(x, t.base + 0.05, z), new THREE.Vector3(x, t.top, z), t.size, tt);
  // blocul de colț de sus + brațul în consolă (coboară spre exterior și vine spre public)
  const cy = t.top + t.size / 2;
  // nodul de colț: un tronson scurt deschis, cu cele 8 colțare (sleeve block) din oțel
  boxTruss(tubes, new THREE.Vector3(x, t.top, z), new THREE.Vector3(x, t.top + t.size, z), t.size, { ...tt, section: 99 });
  const blk = track(new THREE.BoxGeometry(0.16, 0.16, 0.16));
  const h = t.size / 2;
  const corners = [];
  for (const yy of [t.top, t.top + t.size]) for (const [bx, bz] of [[h, h], [h, -h], [-h, -h], [-h, h]]) corners.push(new THREE.Matrix4().makeTranslation(x + bx, yy, z + bz));
  const cb = new THREE.InstancedMesh(blk, mats.trussJoint, corners.length);
  corners.forEach((m, i) => cb.setMatrixAt(i, m));
  cb.computeBoundingSphere();
  cb.name = 'truss-corner-sleeves';
  group.add(cb);
  const a = t.arm;
  const armA = new THREE.Vector3(x + side * t.size * 0.52, cy, z);
  const armB = new THREE.Vector3(side * a.outer, cy - a.drop, z - a.forward);
  boxTruss(tubes, armA, armB, a.size, tt);
  // placa de bază cu șuruburi
  const plate = new THREE.Mesh(track(new THREE.BoxGeometry(t.size + 0.35, 0.03, t.size + 0.35)), mats.darkMetal);
  plate.position.set(x, t.base + 0.015, z);
  plate.name = 'truss-base-plate';
  group.add(plate);
  const hb = (t.size + 0.2) / 2;
  for (const [bx, bz] of [[hb, hb], [hb, -hb], [-hb, -hb], [-hb, hb]]) tubes.add('bolt', new THREE.Vector3(x + bx, t.base + 0.03, z + bz), new THREE.Vector3(x + bx, t.base + 0.07, z + bz), 0.03);
  // punctul de pe axa brațului de deasupra unui punct din lume (proiecție în plan orizontal)
  const plan = new THREE.Vector3(armB.x - armA.x, 0, armB.z - armA.z);
  const armPoint = (pw) => {
    const k = ((pw.x - armA.x) * plan.x + (pw.z - armA.z) * plan.z) / plan.lengthSq();
    return armA.clone().lerp(armB, THREE.MathUtils.clamp(k, 0, 1));
  };
  const armDir = plan.clone().normalize();
  tubes.build(group, {
    chord: { material: mats.truss, radial: 10 },
    brace: { material: mats.truss, radial: 6 },
    coupler: { material: mats.trussJoint, radial: 10 },
    bolt: { material: mats.bolt, radial: 6 },
  }, track);
  return { group, armPoint, armDir, armSize: a.size };
}

let grilleTexture = null;
function makeGrilleTexture(track) {
  if (grilleTexture) return grilleTexture;
  const px = 64;
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  g.fillStyle = '#44474d'; // tabla grilajului
  g.fillRect(0, 0, px, px);
  g.fillStyle = '#0b0c0e'; // găurile
  const n = 8;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      g.beginPath();
      g.arc(((x + (y % 2) * 0.5) % n + 0.5) * (px / n), (y + 0.5) * (px / n), px / n * 0.36, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  grilleTexture = track(tex);
  return grilleTexture;
}

export function buildLineArray(cfg, side, mats, track, zAt, tower) {
  const la = cfg.lineArray;
  const [bw, bh, bd] = la.box;
  const group = new THREE.Group();
  group.name = side > 0 ? 'line-array-L' : 'line-array-R';
  const origin = new THREE.Vector3(side * la.x, la.top, zAt(la.d));
  group.position.copy(origin);

  // geometrii comune
  const body = track(new RoundedBoxGeometry(bw, bh - 0.02, bd, 2, 0.035));
  const grilleW = bw - 0.12;
  const grilleH = bh - 0.12;
  const grille = track(new THREE.PlaneGeometry(grilleW, grilleH));
  const tex = makeGrilleTexture(track);
  const grilleMat = track(new THREE.MeshStandardMaterial({ name: 'speaker-grille', color: 0xffffff, map: tex, metalness: 0.35, roughness: 0.6 }));
  tex.repeat.set(grilleW / 0.04, grilleH / 0.04); // găuri de ~5 mm la o placă de 4 cm
  const sidePlate = track(new THREE.BoxGeometry(0.025, bh * 0.92, 0.5));
  const link = track(new THREE.BoxGeometry(0.06, 0.32, 0.06));

  const bodies = [];
  const grilles = [];
  const plates = [];
  const links = [];
  const p = new THREE.Vector3(); // articulația din față-sus a cabinetului curent (local)
  const e = new THREE.Euler();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const off = new THREE.Vector3();
  const mk = (pos, rot) => new THREE.Matrix4().compose(pos, q.setFromEuler(rot), one);
  for (let i = 0; i < la.boxes; i++) {
    const a = THREE.MathUtils.degToRad(la.splayDeg[i] ?? la.splayDeg.at(-1));
    e.set(-a, 0, 0);
    const local = (x, y, zz) => p.clone().add(off.set(x, y, zz).applyEuler(e));
    bodies.push(mk(local(0, -bh / 2, bd / 2), e));
    grilles.push(mk(local(0, -bh / 2, -0.004), new THREE.Euler(-a, Math.PI, 0)));
    for (const sx of [-1, 1]) {
      plates.push(mk(local(sx * (bw / 2 + 0.013), -bh / 2, bd - 0.3), e));
      links.push(mk(local(sx * (bw / 2 + 0.04), -bh, bd - 0.12), e)); // bara de legătură spre cabinetul de dedesubt
    }
    p.add(off.set(0, -bh, 0).applyEuler(e));
  }
  const inst = (name, geo, mat, list) => {
    const m = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((mx, i) => m.setMatrixAt(i, mx));
    m.computeBoundingSphere();
    m.name = name;
    group.add(m);
  };
  inst('line-array-cabinets', body, mats.speaker, bodies);
  inst('line-array-grilles', grille, grilleMat, grilles);
  inst('line-array-rigging-plates', sidePlate, mats.silverDark, plates);
  inst('line-array-links', link, mats.darkMetal, links);

  // cadrul de suspendare (bumper): două lonjeroane, două traverse, două urechi de prindere
  const bump = new THREE.Group();
  bump.name = 'line-array-bumper';
  const rail = track(new THREE.BoxGeometry(0.08, 0.12, bd + 0.3));
  const cross = track(new THREE.BoxGeometry(bw + 0.3, 0.1, 0.08));
  for (const sx of [-1, 1]) {
    const r = new THREE.Mesh(rail, mats.darkMetal);
    r.position.set(sx * (bw / 2 + 0.1), 0.08, bd / 2);
    bump.add(r);
  }
  for (const zz of [0.05, bd - 0.05]) {
    const c = new THREE.Mesh(cross, mats.darkMetal);
    c.position.set(0, 0.08, zz);
    bump.add(c);
  }
  group.add(bump);

  // două palane cu lanț, agățate de braț deasupra urechilor bumper-ului
  const hoistGeo = track(new RoundedBoxGeometry(0.34, 0.5, 0.3, 2, 0.05));
  const chainGeo = track(new THREE.CylinderGeometry(0.012, 0.012, 1, 5, 1, true));
  // urechile bumper-ului stau pe direcția brațului (în plan), ca lanțurile să coboare vertical
  for (const s0 of [-0.6, 0.6]) {
    const pick = new THREE.Vector3(tower.armDir.x * s0, 0.14, bd * 0.5 + tower.armDir.z * s0); // local
    const armW = tower.armPoint(pick.clone().add(origin));
    const hookY = armW.y - tower.armSize / 2 - origin.y; // sub coarda de jos a brațului
    const hoist = new THREE.Mesh(hoistGeo, mats.hoist);
    hoist.name = 'line-array-hoist';
    hoist.position.set(armW.x - origin.x, hookY - 0.3, armW.z - origin.z);
    group.add(hoist);
    // lanțul: de sub palan până la urechea bumper-ului; cârligul: de pe braț până pe palan
    for (const [from, to] of [
      [new THREE.Vector3(hoist.position.x, hookY - 0.55, hoist.position.z), pick],
      [new THREE.Vector3(hoist.position.x, hookY, hoist.position.z), new THREE.Vector3(hoist.position.x, hookY - 0.05, hoist.position.z)],
    ]) {
      const dir = new THREE.Vector3().subVectors(to, from);
      const ch = new THREE.Mesh(chainGeo, mats.darkMetal);
      ch.position.addVectors(from, to).multiplyScalar(0.5);
      ch.scale.set(1, Math.max(0.01, dir.length()), 1);
      ch.quaternion.setFromUnitVectors(UP, dir.normalize());
      group.add(ch);
    }
  }
  return group;
}
