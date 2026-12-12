import * as THREE from 'three';
import { TrussBuilder } from '../../scene/stageStructure.js';
import { PORTAL_STAGE, FRONT_Z } from './portalConfig.js';
import { buildPortalRing } from './portalRing.js';

// THE PORTAL — arhitectura scenei. Faza 2: portalul detaliat (portalRing.js). Aripile au ecran + carcasă +
// platformă pe schelă deschisă (detaliile lor vin în faza 3); truss, boxe, deck și pupitru sunt încă simple.
// Toate ecranele sunt stinse (material negru, fără emisie); nu există lumini de show.

const zAt = (d) => FRONT_Z + d; // adâncime față de marginea din față a deck-ului → z în lume

function makeMaterials(track) {
  const std = (o) => track(new THREE.MeshStandardMaterial(o));
  return {
    silverLight: std({ name: 'portal-cladding', color: 0xa2a6ac, metalness: 0.7, roughness: 0.44 }),
    silver: std({ name: 'portal-silver', color: 0x8e9299, metalness: 0.75, roughness: 0.42 }),
    silverDark: std({ name: 'portal-frame', color: 0x6a6e75, metalness: 0.75, roughness: 0.45 }),
    recess: std({ name: 'portal-recess', color: 0x2b2d31, metalness: 0.6, roughness: 0.55 }),
    insetPanel: std({ name: 'portal-inset', color: 0x4a4d53, metalness: 0.65, roughness: 0.5 }),
    seam: std({ name: 'portal-seam', color: 0x1a1b1e, metalness: 0.4, roughness: 0.7 }),
    bolt: std({ name: 'bolt', color: 0xcfd2d6, metalness: 0.9, roughness: 0.3 }),
    accent: std({ name: 'portal-accent', color: 0x7a2327, metalness: 0.3, roughness: 0.5 }),
    darkMetal: std({ name: 'dark-structural', color: 0x2a2c30, metalness: 0.55, roughness: 0.55 }),
    scaffold: std({ name: 'scaffold-steel', color: 0x7d8187, metalness: 0.7, roughness: 0.45 }),
    black: std({ name: 'matte-black', color: 0x121315, metalness: 0.1, roughness: 0.8 }),
    led: std({ name: 'led-inactive', color: 0x0c0d0f, metalness: 0.15, roughness: 0.32 }),
    deck: std({ name: 'stage-deck', color: 0x161719, metalness: 0.1, roughness: 0.72 }),
    truss: std({ name: 'truss-alu', color: 0xb9bdc3, metalness: 0.8, roughness: 0.35 }),
    speaker: std({ name: 'speaker-black', color: 0x0f1011, metalness: 0.05, roughness: 0.85 }),
    caseBody: std({ name: 'flightcase', color: 0x16171a, metalness: 0.1, roughness: 0.6 }),
  };
}

// Cutie între două colțuri (min, max), cu nume.
function box(name, mat, [x0, y0, z0], [x1, y1, z1], track) {
  const g = track(new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)));
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return m;
}

// Matrice pentru o bară de secțiune s între punctele a și b (cub unitate scalat).
const _up = new THREE.Vector3(0, 1, 0);
const _dir = new THREE.Vector3();
const _q = new THREE.Quaternion();
function beam(a, b, s) {
  _dir.subVectors(b, a);
  const len = _dir.length();
  _q.setFromUnitVectors(_up, _dir.normalize());
  return new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5), _q, new THREE.Vector3(s, len, s));
}

function instancedBeams(name, matrices, mat, track) {
  const m = new THREE.InstancedMesh(track(new THREE.BoxGeometry(1, 1, 1)), mat, matrices.length);
  matrices.forEach((mx, i) => m.setMatrixAt(i, mx));
  m.computeBoundingSphere();
  m.name = name;
  return m;
}

// Aripa: fiecare nivel = ecran LED + ramă + carcasă îngustă + platformă deasupra, pe o schelă deschisă
// (stâlpi, traverse, contravântuiri în X) și un panou închis la spate. Modul e construit pentru partea +X
// și oglindit prin coordonate (nu prin scale negativ: normalele și UV-urile rămân corecte).
function buildWing(cfg, side, mats, track) {
  const w = cfg.wing;
  const group = new THREE.Group();
  group.name = side > 0 ? 'wing-L' : 'wing-R';
  const X = (a, b) => (side > 0 ? [a, b] : [-b, -a]);
  const V = (x, y, d) => new THREE.Vector3(side * x, y, zAt(d));
  const screens = [];
  const bars = [];
  const fr = 0.08; // lățimea ramei din jurul ecranului
  w.levels.forEach((lv, i) => {
    const [x0, x1] = X(lv.x0, lv.x1);
    const zf = zAt(lv.d);
    const top = lv.y0 + lv.h;
    const tag = `${side > 0 ? 'L' : 'R'}${i + 1}`;
    const depth = lv.depth ?? w.depth;
    const scr = box(`screen-wing${side > 0 ? 'L' : 'R'}-${i + 1}`, mats.led, [x0, lv.y0, zf], [x1, top, zf + w.screenDepth], track);
    group.add(scr);
    screens.push(scr);
    group.add(box(`wing-${tag}-housing`, mats.black, [x0, lv.y0, zf + w.screenDepth], [x1, top, zf + w.housing], track));
    // rama (4 benzi în fața marginilor ecranului)
    for (const [a, b] of [
      [[x0, top - fr, zf - 0.03], [x1, top, zf]],
      [[x0, lv.y0, zf - 0.03], [x1, lv.y0 + fr, zf]],
      [[x0, lv.y0, zf - 0.03], [x0 + fr, top, zf]],
      [[x1 - fr, lv.y0, zf - 0.03], [x1, top, zf]],
    ]) group.add(box(`wing-${tag}-frame`, mats.darkMetal, a, b, track));
    // platforma de deasupra (pe ea vor sta corpurile), cu buză în față
    const py = top + 0.03;
    group.add(box(`wing-${tag}-platform`, mats.deck, [x0 - 0.1, py, zf - 0.12], [x1 + 0.1, py + w.platform, zAt(lv.d + depth)], track));
    // panoul de la spate: ascunde interiorul, de la sol până la platformă
    group.add(box(`wing-${tag}-back`, mats.black, [x0, 0, zAt(lv.d + depth) - 0.05], [x1, py, zAt(lv.d + depth)], track));

    // schela de sub nivel: rânduri de stâlpi (față doar la nivelul 1; altfel imediat în spatele nivelului de dedesubt)
    const below = w.levels[i - 1];
    const rows = [i === 0 ? lv.d + 0.15 : below.d + (below.depth ?? w.depth) + 0.12, lv.d + depth - 0.15];
    const n = Math.max(2, Math.ceil((lv.x1 - lv.x0) / w.postSpacing) + 1);
    const xs = Array.from({ length: n }, (_, k) => lv.x0 + 0.1 + ((lv.x1 - lv.x0 - 0.2) * k) / (n - 1));
    const yTop = lv.y0 - 0.02;
    const levelsY = [0.15];
    for (let y = 1.8; y < yTop - 0.3; y += 1.8) levelsY.push(y);
    levelsY.push(yTop - 0.05);
    for (const d of rows) {
      for (const x of xs) bars.push(beam(V(x, 0, d), V(x, yTop, d), w.post));
      for (const y of levelsY) bars.push(beam(V(xs[0], y, d), V(xs.at(-1), y, d), w.post * 0.8));
      // contravântuiri în X între stâlpi, pe fiecare tronson
      for (let k = 0; k < n - 1; k++) {
        for (let j = 0; j < levelsY.length - 1; j++) {
          const ya = levelsY[j];
          const yb = levelsY[j + 1];
          if (yb - ya < 0.6) continue;
          bars.push(beam(V(xs[k], ya, d), V(xs[k + 1], yb, d), w.post * 0.55));
          bars.push(beam(V(xs[k + 1], ya, d), V(xs[k], yb, d), w.post * 0.55));
        }
      }
    }
    // traverse în adâncime, la capete și din 2 în 2 stâlpi
    for (let k = 0; k < n; k += k === n - 2 ? 1 : 2) {
      for (const y of [0.15, yTop - 0.05]) bars.push(beam(V(xs[k], y, rows[0]), V(xs[k], y, rows[1]), w.post * 0.8));
    }
  });
  group.add(instancedBeams(`wing-${side > 0 ? 'L' : 'R'}-scaffold`, bars, mats.scaffold, track));
  return { group, screens };
}

function buildTrussTower(cfg, side, mats, track) {
  const t = cfg.truss;
  const z = zAt(t.d);
  const tb = new TrussBuilder();
  tb.box(new THREE.Vector3(side * t.x, t.base, z), new THREE.Vector3(side * t.x, t.top, z), t.size);
  // brațul de sus: înclinat spre exterior și ușor spre public; de el atârnă line array-ul
  const a = t.arm;
  tb.box(new THREE.Vector3(side * a.inner, t.top + a.rise, z), new THREE.Vector3(side * a.outer, t.top - a.drop, z - a.forward), t.size * 0.8);
  const { group } = tb.build(mats.truss);
  group.name = side > 0 ? 'truss-tower-L' : 'truss-tower-R';
  return group;
}

function buildLineArray(cfg, side, mats, track) {
  const la = cfg.lineArray;
  const [bw, bh, bd] = la.box;
  const group = new THREE.Group();
  group.name = side > 0 ? 'line-array-L' : 'line-array-R';
  group.position.set(side * la.x, la.top, zAt(la.d));
  const geo = track(new THREE.BoxGeometry(bw, bh, bd));
  // J-curve: articulat în muchia din față-sus; fiecare cutie se înclină în jos, baza se curbează spre scenă.
  const p = new THREE.Vector3();
  const e = new THREE.Euler();
  const off = new THREE.Vector3();
  for (let i = 0; i < la.boxes; i++) {
    const a = THREE.MathUtils.degToRad(la.splayDeg[i] ?? la.splayDeg.at(-1));
    e.set(-a, 0, 0);
    const m = new THREE.Mesh(geo, mats.speaker);
    m.name = `line-array-cabinet-${i + 1}`;
    m.rotation.copy(e);
    m.position.copy(p).add(off.set(0, -bh / 2, bd / 2).applyEuler(e));
    group.add(m);
    p.add(off.set(0, -bh - 0.02, 0).applyEuler(e));
  }
  // cadrul de suspendare + două tije până sub brațul de truss (atârnă vizibil de el)
  group.add(box('line-array-frame', mats.darkMetal, [-bw / 2 - 0.05, 0, 0], [bw / 2 + 0.05, 0.18, bd], track));
  const t = cfg.truss;
  const a = t.arm;
  const rods = [];
  for (const dx of [-0.75, 0.75]) {
    const xw = la.x + dx; // pe partea +X; oglindirea vine din poziția grupului
    const k = (xw - a.inner) / (a.outer - a.inner);
    const yArm = t.top + a.rise + k * (-a.drop - a.rise) - t.size * 0.4;
    const zArm = zAt(t.d) - k * a.forward;
    rods.push(beam(new THREE.Vector3(side * dx, 0.18, bd / 2), new THREE.Vector3(side * dx, yArm - la.top, zArm - zAt(la.d)), 0.04));
  }
  group.add(instancedBeams('line-array-rigging', rods, mats.darkMetal, track));
  return group;
}

function buildDecks(cfg, mats, track) {
  const group = new THREE.Group();
  group.name = 'performance-deck';
  const d = cfg.deck;
  const h = d.height;
  const f = d.front;
  const r = d.rear;
  group.add(box('deck-front', mats.deck, [-f.width / 2, 0, zAt(0)], [f.width / 2, h, zAt(f.d1)], track));
  group.add(box('deck-rear', mats.deck, [-r.width / 2, 0, zAt(f.d1)], [r.width / 2, h, zAt(r.d1)], track));
  // fusta neagră din față (ușor în fața deck-ului)
  group.add(box('deck-skirt', mats.black, [-f.width / 2, 0, zAt(0) - 0.04], [f.width / 2, h - 0.08, zAt(0)], track));
  // scări de pe sol pe deck, la centru (treptele ies în fața deck-ului)
  const st = cfg.stairs;
  const rise = h / st.steps;
  for (let i = 0; i < st.steps; i++) {
    const zf = zAt(0) - st.tread * (st.steps - i);
    group.add(box(`stairs-step-${i + 1}`, mats.darkMetal, [-st.width / 2, 0, zf], [st.width / 2, rise * (i + 1), zAt(0)], track));
  }
  return group;
}

function buildBooth(cfg, mats, track) {
  const group = new THREE.Group();
  group.name = 'dj-booth';
  const b = cfg.booth;
  const y0 = cfg.deck.height;
  const zf = zAt(b.d);
  group.add(box('dj-booth-body', mats.black, [-b.width / 2, y0, zf + 0.06], [b.width / 2, y0 + b.height, zf + b.depth], track));
  const scr = box('screen-dj-booth', mats.led, [-b.width / 2 + 0.15, y0 + 0.15, zf], [b.width / 2 - 0.15, y0 + b.height - 0.2, zf + 0.06], track);
  group.add(scr);
  group.add(box('dj-booth-top', mats.darkMetal, [-b.width / 2 - 0.05, y0 + b.height, zf - 0.05], [b.width / 2 + 0.05, y0 + b.height + 0.06, zf + b.depth + 0.05], track));
  const fc = cfg.flightCases;
  const [cw, ch, cd] = fc.size;
  for (const row of fc.rows) {
    for (const side of [1, -1]) {
      for (let i = 0; i < row.n; i++) {
        const xa = row.x0 + i * (cw + 0.1);
        const [x0, x1] = side > 0 ? [xa, xa + cw] : [-xa - cw, -xa];
        group.add(box(`flightcase-${side > 0 ? 'L' : 'R'}${i + 1}`, mats.caseBody, [x0, y0, zAt(row.d)], [x1, y0 + ch, zAt(row.d) + cd], track));
      }
    }
  }
  return { group, screen: scr };
}

function buildAnchors(cfg) {
  const p = cfg.portal;
  const a = cfg.astronaut;
  const group = new THREE.Group();
  group.name = 'astronaut-anchors';
  // ora pe cadran → unghi de la 12, în sensul acelor; dreapta ecranului = -X în lume
  const onRing = (clock) => {
    const th = (clock % 12) * (Math.PI / 6);
    return new THREE.Vector3(p.center[0] - p.outerR * Math.sin(th), p.center[1] + p.outerR * Math.cos(th), p.center[2]);
  };
  const body = new THREE.Object3D(); body.name = 'astronaut-body-center';
  body.position.set(0, a.bodyHeight, p.center[2] + a.bodyBehind);
  const gl = new THREE.Object3D(); gl.name = 'astronaut-glove-left'; gl.position.copy(onRing(a.gloveClock[0]));
  const gr = new THREE.Object3D(); gr.name = 'astronaut-glove-right'; gr.position.copy(onRing(a.gloveClock[1]));
  group.add(body, gl, gr);
  return { group, body, gloveLeft: gl, gloveRight: gr };
}

export function buildPortalStage(cfg = PORTAL_STAGE) {
  const disposables = [];
  const track = (x) => (disposables.push(x), x);
  const mats = makeMaterials(track);
  const root = new THREE.Group();
  root.name = 'stage-the-portal';
  const screens = [];

  const portal = buildPortalRing(cfg, cfg.deck.height, mats, track);
  root.add(portal.group);
  screens.push(portal.screen);
  for (const side of [1, -1]) {
    const wing = buildWing(cfg, side, mats, track);
    root.add(wing.group);
    screens.push(...wing.screens);
    root.add(buildTrussTower(cfg, side, mats, track));
    root.add(buildLineArray(cfg, side, mats, track));
  }
  root.add(buildDecks(cfg, mats, track));
  const booth = buildBooth(cfg, mats, track);
  root.add(booth.group);
  screens.push(booth.screen);
  const anchors = buildAnchors(cfg);
  root.add(anchors.group);

  return {
    root,
    screens, // toate stinse; numele încep cu „screen-”
    mounts: portal.mounts, // puncte de montaj pentru corpuri (Object3D, fără lumină)
    anchors,
    materials: mats,
    dispose() {
      root.traverse((o) => { if (o.isInstancedMesh) o.geometry.dispose(); });
      disposables.forEach((d) => d.dispose());
    },
  };
}
