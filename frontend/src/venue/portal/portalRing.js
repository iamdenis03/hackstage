import * as THREE from 'three';
import { portalRingAngles } from './portalRig.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { addCabinetUV } from './ledSurface.js';

// Portalul detaliat. Inelul e un profil lathe pe segmente (muchii dure, normale corecte), peste care stau plăci
// reale cu rosturi: o bandă interioară de plăci teșite și o bandă exterioară pe două rânduri decalate. Între ele,
// un canal adânc pentru corpuri. Garnitura neagră cu fante înconjoară ecranul LED plat (retras). Buza exterioară
// iese în față. Jos, contraforturi în pană cu plăci în relief. Tot ce se repetă e unit într-o geometrie pe
// material sau instanțiat: puține draw call-uri, nimic recalculat pe cadru.

const DEG = Math.PI / 180;

// Lathe pe segmente de profil (rază, z). Fiecare segment are normalele lui → muchii dure între segmente.
// Ordinea punctelor dă orientarea: urcând în z, normala iese spre exterior (convenția LatheGeometry).
function latheSegments(points, segments) {
  const parts = [];
  for (let i = 0; i < points.length - 1; i++) {
    const [r0, z0] = points[i];
    const [r1, z1] = points[i + 1];
    const g = new THREE.LatheGeometry([new THREE.Vector2(r0, z0), new THREE.Vector2(r1, z1)], segments);
    g.rotateX(Math.PI / 2); // axa lathe (Y) → Z: adâncimea profilului merge spre spatele portalului
    parts.push(g);
  }
  const merged = mergeGeometries(parts);
  parts.forEach((g) => g.dispose());
  return merged;
}

// Sector de inel (placă) între razele r0..r1 și unghiurile a0..a1 (grade), cu fața la z = zFront și grosimea t.
function sector(r0, r1, a0, a1, zFront, t, bevel = 0) {
  const s = new THREE.Shape();
  s.absarc(0, 0, r1, a0 * DEG, a1 * DEG, false);
  s.absarc(0, 0, r0, a1 * DEG, a0 * DEG, true);
  const g = new THREE.ExtrudeGeometry(s, {
    depth: t, curveSegments: Math.max(3, Math.round((a1 - a0) / 1.5)),
    bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1,
  });
  g.translate(0, 0, zFront + bevel); // extrudarea merge spre +z (spate); fața din față rămâne la zFront
  return g;
}

function polygon(points, zFront, t, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(new THREE.Shape(points), {
    depth: t, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1,
  });
  g.translate(0, 0, zFront + bevel);
  return g;
}

function mergedMesh(name, geos, mat, track) {
  const m = new THREE.Mesh(track(mergeGeometries(geos)), mat);
  geos.forEach((g) => g.dispose());
  m.name = name;
  return m;
}

function instanced(name, geo, mat, matrices) {
  const m = new THREE.InstancedMesh(geo, mat, matrices.length);
  matrices.forEach((mx, i) => m.setMatrixAt(i, mx));
  m.computeBoundingSphere();
  m.name = name;
  return m;
}

// Unghi în (-180, 180]; un arc [a0, a1] definit pe partea +X se aplică și oglindit pe partea -X.
const norm = (a) => a - 360 * Math.floor((a + 180) / 360);
const inArcs = (a, arcs) => {
  const n = norm(a);
  const m = norm(180 - a);
  return arcs.some(([a0, a1]) => (n >= a0 && n <= a1) || (m >= a0 && m <= a1));
};

export function buildPortalRing(cfg, deckHeight, mats, track) {
  const p = cfg.portal;
  const L = p.layers;
  const gap = p.tileGap;
  const R = p.outerR;
  const group = new THREE.Group();
  group.name = 'portal';
  group.position.set(p.center[0], p.center[1], p.center[2] - p.depth / 2); // fața inelului la z local 0
  const seg = p.segments;
  const layer = (pts, mat, name) => {
    const m = new THREE.Mesh(track(latheSegments(pts, seg)), mat);
    m.name = name;
    group.add(m);
  };

  // 1. Corpul inelului (lathe), pe materiale.
  layer([[L.gasket.r0, p.ledRecess], [L.gasket.r0, L.gasket.z]], mats.silverDark, 'portal-inner-wall');
  layer([[L.gasket.r0, L.gasket.z], [L.gasket.r1, L.gasket.z], [L.gasket.r1, L.inner.base]], mats.recess, 'portal-gasket');
  layer([[L.inner.r0, L.inner.base], [L.inner.r1, L.inner.base]], mats.seam, 'portal-inner-band-base');
  layer([[L.channel.r0, L.inner.base], [L.channel.r0, L.channel.z], [L.channel.r1, L.channel.z], [L.channel.r1, L.outer.base]], mats.recess, 'portal-fixture-channel');
  layer([[L.outer.r0, L.outer.base], [L.outer.r1, L.outer.base]], mats.seam, 'portal-outer-band-base');
  layer([[L.rim.r0, L.outer.base], [L.rim.r0, L.rim.z + 0.08], [L.rim.r0 + 0.08, L.rim.z], [R - 0.08, L.rim.z], [R, L.rim.z + 0.08]], mats.silverLight, 'portal-outer-rim');
  layer([[R, L.rim.z + 0.08], [R, p.depth]], mats.silver, 'portal-outer-shell');
  layer([[R, p.depth], [0, p.depth]], mats.darkMetal, 'portal-back');

  // 2. Ecranul LED plat (UV-urile CircleGeometry sunt deja 0..1 pe disc, pentru conținutul viitor).
  const led = new THREE.Mesh(track(addCabinetUV(new THREE.CircleGeometry(L.gasket.r0, seg), 2 * L.gasket.r0, 2 * L.gasket.r0)), mats.led);
  led.name = 'screen-portal';
  led.rotation.y = Math.PI; // fața spre public
  led.position.z = p.ledRecess;
  group.add(led);

  const unit = track(new THREE.BoxGeometry(1, 1, 1));
  const q = new THREE.Quaternion();
  const Z = new THREE.Vector3(0, 0, 1);
  const v = new THREE.Vector3();
  const at = (r, aDeg, z, sx, sy, sz) => {
    const a = aDeg * DEG;
    q.setFromAxisAngle(Z, a);
    return new THREE.Matrix4().compose(v.set(r * Math.cos(a), r * Math.sin(a), z), q, new THREE.Vector3(sx, sy, sz));
  };

  // 3. Fantele garniturii (bare scurte radiale, ca în poză).
  const slots = [];
  for (let i = 0; i < L.gasket.slots; i++) {
    slots.push(at((L.gasket.r0 + L.gasket.r1) / 2, (360 * i) / L.gasket.slots, L.gasket.z - 0.03, L.gasket.r1 - L.gasket.r0 - 0.06, 0.07, 0.06));
  }
  group.add(instanced('portal-gasket-slots', unit, mats.silverDark, slots));

  // 4. Plăcile benzii interioare (teșite, luminoase).
  const inner = [];
  const di = 360 / L.inner.tiles;
  const gi = gap / ((L.inner.r0 + L.inner.r1) / 2) / DEG; // rostul, în grade
  for (let i = 0; i < L.inner.tiles; i++) {
    const a0 = i * di + gi / 2;
    inner.push(sector(L.inner.r0 + gap / 2, L.inner.r1 - gap / 2, a0, a0 + di - gi, L.inner.base - L.inner.raise, L.inner.raise, 0.025));
  }
  group.add(mergedMesh('portal-inner-tiles', inner, mats.silverLight, track));

  // 5. Plăcile benzii exterioare: rânduri decalate; fiecare a n-a placă mai închisă; canalul de accent rămâne liber.
  const outer = [];
  const insets = [];
  const rowH = (L.outer.r1 - L.outer.r0) / L.outer.rows;
  const dt = 360 / L.outer.tiles;
  for (let row = 0; row < L.outer.rows; row++) {
    const r0 = L.outer.r0 + row * rowH + gap / 2;
    const r1 = r0 + rowH - gap;
    const go = gap / ((r0 + r1) / 2) / DEG;
    for (let i = 0; i < L.outer.tiles; i++) {
      const a0 = i * dt + (row % 2) * (dt / 2) + go / 2;
      const a1 = a0 + dt - go;
      if (inArcs((a0 + a1) / 2, p.accent.arcs)) continue;
      const g = sector(r0, r1, a0, a1, L.outer.base - L.outer.raise, L.outer.raise, 0.03);
      (row === L.outer.rows - 1 && i % p.insetEvery === 1 ? insets : outer).push(g);
    }
  }
  group.add(mergedMesh('portal-outer-tiles', outer, mats.silver, track));
  group.add(mergedMesh('portal-outer-tiles-dark', insets, mats.insetPanel, track));

  // 6. Canalul de accent: fund închis + două fâșii roșii cu margini deschise (ca în poză), oglindit stânga/dreapta.
  const accDark = [];
  const accRed = [];
  const accWhite = [];
  for (const [a0, a1] of p.accent.arcs) {
    for (const [b0, b1] of [[a0, a1], [180 - a1, 180 - a0]]) {
      accDark.push(sector(L.outer.r0 + 0.04, L.outer.r1 - 0.04, b0, b1, L.outer.base - 0.03, 0.03));
      for (const rc of [L.outer.r0 + rowH * 0.5, L.outer.r0 + rowH * 1.5]) {
        accWhite.push(sector(rc - 0.2, rc + 0.2, b0 + 1, b1 - 1, L.outer.base - 0.06, 0.03));
        accRed.push(sector(rc - 0.12, rc + 0.12, b0 + 1, b1 - 1, L.outer.base - 0.08, 0.02));
      }
    }
  }
  group.add(mergedMesh('portal-accent-channel', accDark, mats.recess, track));
  group.add(mergedMesh('portal-accent-white', accWhite, mats.silverLight, track));
  group.add(mergedMesh('portal-accent-red', accRed, mats.accent, track));

  // 7. Șuruburi pe buza exterioară și cusături pe cilindrul exterior.
  const boltGeo = track(new THREE.CylinderGeometry(0.035, 0.035, 0.04, 8));
  boltGeo.rotateX(Math.PI / 2);
  const bolts = [];
  for (let i = 0; i < L.rim.bolts; i++) bolts.push(at((L.rim.r0 + R) / 2, (360 * (i + 0.5)) / L.rim.bolts, L.rim.z - 0.015, 1, 1, 1));
  group.add(instanced('portal-bolts', boltGeo, mats.bolt, bolts));
  const shellSeams = [];
  for (let i = 0; i < L.outer.tiles; i++) shellSeams.push(at(R + 0.005, i * dt, p.depth / 2, 0.03, 0.06, p.depth - 0.4));
  group.add(instanced('portal-shell-seams', unit, mats.seam, shellSeams));

  // 8. Clemele orizontale de la ora 3 și 9: traversează benzile și ies puțin în afara inelului.
  const brackets = [];
  for (const a of p.brackets) {
    brackets.push(at((L.channel.r0 + R + 0.5) / 2, a, -0.12, R + 0.5 - L.channel.r0, 0.5, 0.3));
    brackets.push(at(R + 0.2, a, p.depth / 2, 0.45, 0.7, p.depth * 0.8));
  }
  group.add(instanced('portal-brackets', unit, mats.silverDark, brackets));

  // 9. Suporturi de montaj (stinse): discuri în canal și pe banda exterioară + Object3D cu nume pentru lumini.
  const puck = track(new THREE.CylinderGeometry(0.15, 0.17, 0.08, 16));
  puck.rotateX(Math.PI / 2);
  const pucks = [];
  const mounts = new THREE.Group();
  mounts.name = 'portal-fixture-mounts';
  const addMount = (name, r, aDeg, z) => {
    pucks.push(at(r, aDeg, z, 1, 1, 1));
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(r * Math.cos(aDeg * DEG), r * Math.sin(aDeg * DEG), z - 0.05);
    mounts.add(o);
  };
  const mo = p.mounts.outer;
  const outerTop = L.outer.base - L.outer.raise;
  for (let i = 0; i < mo.n; i++) addMount(`mount-portal-outer-${i + 1}`, (L.outer.r0 + L.outer.r1) / 2, mo.from + ((mo.to - mo.from) * i) / (mo.n - 1), outerTop - 0.04);
  // suporturile din canal: exact sub corpurile rig-ului (portalRig.js), ca ele să stea pe ceva
  portalRingAngles().forEach((a, i) => addMount(`mount-portal-channel-${i + 1}`, (L.channel.r0 + L.channel.r1) / 2, a, L.channel.z - 0.04));
  group.add(instanced('portal-mount-pucks', puck, mats.darkMetal, pucks));
  group.add(mounts);

  // 10. Contraforturile: pană care urmează arcul exterior de jos, cu muchia exterioară diagonală până pe deck.
  // Pe față: o curea diagonală în relief (cu șanț și șuruburi), o placă triunghiulară și o nervură pe muchie.
  const b = cfg.buttress;
  const deckY = deckHeight - p.center[1];
  const fDeck = Math.asin(Math.max(-1, deckY / R));
  const fTop = b.fromDeg * DEG;
  const body = [];
  const plates = [];
  const darkPlates = [];
  const ribs = [];
  const bBolts = [];
  for (const side of [1, -1]) {
    const S = (x, y) => new THREE.Vector2(side * x, y);
    const top = S(R * Math.cos(fTop), R * Math.sin(fTop));
    const foot = S(b.footX, deckY);
    const edge = (t) => top.clone().lerp(foot, t);
    const outline = [];
    for (let i = 0; i <= 24; i++) {
      const f = fDeck + (fTop - fDeck) * (i / 24);
      outline.push(S(R * Math.cos(f), R * Math.sin(f)));
    }
    outline.push(foot);
    body.push(polygon(outline, -0.08, b.depth, 0.05));
    // cureaua diagonală: de pe muchia exterioară, sus, până pe deck, aproape de inel
    plates.push(polygon([edge(0.12), edge(0.34), S(9.7, deckY), S(8.3, deckY)], -0.26, 0.18, 0.04));
    const c0 = edge(0.23);
    const c1 = S(9.0, deckY);
    const mid = c0.clone().add(c1).multiplyScalar(0.5);
    const groove = new THREE.BoxGeometry(c0.distanceTo(c1) * 0.86, 0.1, 0.04);
    groove.rotateZ(Math.atan2(c1.y - c0.y, c1.x - c0.x));
    groove.translate(mid.x, mid.y, -0.28);
    ribs.push(groove);
    const nrm = new THREE.Vector2(-(c1.y - c0.y), c1.x - c0.x).normalize();
    for (let k = 1; k <= 6; k++) {
      const pt = c0.clone().lerp(c1, k / 7);
      for (const off of [-0.42, 0.42]) bBolts.push(new THREE.Matrix4().makeTranslation(pt.x + nrm.x * off, pt.y + nrm.y * off, -0.3));
    }
    // placa triunghiulară dintre curea și colțul de jos
    darkPlates.push(polygon([S(10.1, deckY), S(b.footX - 0.25, deckY), edge(0.42)], -0.16, 0.08, 0.03));
    // nervura de pe muchia exterioară
    const em = top.clone().add(foot).multiplyScalar(0.5);
    const rib = new THREE.BoxGeometry(top.distanceTo(foot), 0.3, 0.22);
    rib.rotateZ(Math.atan2(foot.y - top.y, foot.x - top.x));
    rib.translate(em.x - side * 0.12, em.y, -0.18);
    ribs.push(rib);
  }
  group.add(mergedMesh('portal-buttresses', body, mats.silver, track));
  group.add(mergedMesh('portal-buttress-straps', plates, mats.silverLight, track));
  group.add(mergedMesh('portal-buttress-plates', darkPlates, mats.insetPanel, track));
  group.add(mergedMesh('portal-buttress-ribs', ribs, mats.silverDark, track));
  group.add(instanced('portal-buttress-bolts', boltGeo, mats.bolt, bBolts));

  return { group, screen: led, mounts };
}
