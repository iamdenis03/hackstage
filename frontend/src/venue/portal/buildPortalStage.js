import * as THREE from 'three';
import { TrussBuilder } from '../../scene/stageStructure.js';
import { PORTAL_STAGE, FRONT_Z } from './portalConfig.js';
import { buildPortalRing } from './portalRing.js';
import { makeLedTexture, ledPlane } from './ledSurface.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// THE PORTAL — arhitectura scenei. Faza 3: portalul detaliat (portalRing.js) și aripile detaliate (aici);
// truss, boxe, deck și pupitru sunt încă simple (fazele 4–5).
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
    led: std({ name: 'led-inactive', color: 0xffffff, map: track(makeLedTexture()), metalness: 0.1, roughness: 0.38 }),
    cable: std({ name: 'cable', color: 0x1c3550, metalness: 0, roughness: 0.6 }),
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

// Aripa: fiecare nivel = cutie LED (față + retururi laterale, profile de aluminiu pe muchii, nervuri și șine de
// prindere în spate) + platformă de deck cu grinzi dedesubt și puncte de montaj pentru corpuri, pe o schelă
// deschisă (stâlpi, traverse, contravântuiri în X). Nivelul 1 stă pe un cadru cu tălpi, cu cabluri pe jos.
// La capătul dinspre portal: un turn de serviciu și un rack. Modulul e construit pentru partea +X și oglindit
// prin coordonate (nu prin scale negativ: normalele și UV-urile rămân corecte).
function buildWing(cfg, side, mats, track) {
  const w = cfg.wing;
  const sx = side > 0 ? 'L' : 'R';
  const group = new THREE.Group();
  group.name = `wing-${sx}`;
  const P = (x, y, z) => new THREE.Vector3(x, y, z);
  const V = (x, y, d) => P(side * x, y, zAt(d));
  const screens = [];
  const bars = [];
  const trims = [];
  const steel = [];
  const plates = [];
  const cables = [];
  const mounts = new THREE.Group();
  mounts.name = `wing-${sx}-fixture-mounts`;
  const hz = w.housing;

  w.levels.forEach((lv, i) => {
    const tag = `${sx}${i + 1}`;
    const depth = lv.depth ?? w.depth;
    const zf = zAt(lv.d);
    const zb = zAt(lv.d + depth);
    const top = lv.y0 + lv.h;
    const W = lv.x1 - lv.x0;
    const xa = side * lv.x0; // capătul dinspre portal
    const xb = side * lv.x1; // capătul exterior
    const xmin = Math.min(xa, xb);
    const xmax = Math.max(xa, xb);
    const cy = lv.y0 + lv.h / 2;

    // cutia LED: carcasă neagră + fața și retururile LED (stinse)
    group.add(box(`wing-${tag}-housing`, mats.black, [xmin + 0.01, lv.y0 + 0.01, zf + 0.01], [xmax - 0.01, top - 0.01, zf + hz], track));
    const scr = [
      ledPlane(`screen-wing${sx}-${i + 1}`, W, lv.h, P((xa + xb) / 2, cy, zf - 0.003), P(0, 0, -1), mats.led, track),
      ledPlane(`screen-wing${sx}-${i + 1}-return-outer`, hz, lv.h, P(xb + side * 0.003, cy, zf + hz / 2), P(side, 0, 0), mats.led, track),
      ledPlane(`screen-wing${sx}-${i + 1}-return-inner`, hz, lv.h, P(xa - side * 0.003, cy, zf + hz / 2), P(-side, 0, 0), mats.led, track),
    ];
    scr.forEach((m) => group.add(m));
    screens.push(...scr);
    // profile de aluminiu pe muchiile cutiei
    const e = 0.045;
    for (const [a, b] of [
      [P(xmin, top, zf), P(xmax, top, zf)], [P(xmin, lv.y0, zf), P(xmax, lv.y0, zf)],
      [P(xmin, lv.y0, zf), P(xmin, top, zf)], [P(xmax, lv.y0, zf), P(xmax, top, zf)],
      [P(xmin, top, zf), P(xmin, top, zf + hz)], [P(xmax, top, zf), P(xmax, top, zf + hz)],
      [P(xmin, lv.y0, zf + hz), P(xmin, top, zf + hz)], [P(xmax, lv.y0, zf + hz), P(xmax, top, zf + hz)],
    ]) trims.push(beam(a, b, e));
    // spatele cutiei: nervuri verticale la ~1 m și două șine orizontale de prindere
    const nr = Math.max(2, Math.round(W / 1.0) + 1);
    for (let k = 0; k < nr; k++) {
      const x = xmin + 0.12 + ((xmax - xmin - 0.24) * k) / (nr - 1);
      steel.push(beam(P(x, lv.y0 + 0.05, zf + hz + 0.04), P(x, top - 0.05, zf + hz + 0.04), 0.07));
    }
    for (const y of [lv.y0 + 0.45, top - 0.45]) bars.push(beam(P(xmin + 0.05, y, zf + hz + 0.12), P(xmax - 0.05, y, zf + hz + 0.12), 0.07));

    // platforma de deasupra: placă de deck cu profil de aluminiu în față, grinzi de oțel dedesubt
    const py = top + 0.03;
    const pt = py + w.platform;
    group.add(box(`wing-${tag}-platform`, mats.black, [xmin - 0.1, py, zf - 0.12], [xmax + 0.1, pt, zb], track));
    trims.push(beam(P(xmin - 0.1, pt, zf - 0.12), P(xmax + 0.1, pt, zf - 0.12), 0.035));
    trims.push(beam(P(xmin - 0.1, py, zf - 0.12), P(xmax + 0.1, py, zf - 0.12), 0.035));

    // schela de sub nivel: rânduri de stâlpi (față doar la nivelul 1; altfel imediat în spatele nivelului de dedesubt)
    const below = w.levels[i - 1];
    const rows = [i === 0 ? lv.d + 0.15 : below.d + (below.depth ?? w.depth) + 0.12, lv.d + depth - 0.15];
    const n = Math.max(2, Math.ceil(W / w.postSpacing) + 1);
    const xs = Array.from({ length: n }, (_, k) => lv.x0 + 0.1 + ((W - 0.2) * k) / (n - 1));
    if (depth > hz + 0.4) {
      for (const x of xs) steel.push(beam(V(x, py - 0.09, lv.d + hz), V(x, py - 0.09, lv.d + depth - 0.05), 0.16));
    }
    const yTop = lv.y0 - 0.02;
    const levelsY = [0.15];
    for (let y = 1.8; y < yTop - 0.3; y += 1.8) levelsY.push(y);
    levelsY.push(yTop - 0.05);
    for (const d of rows) {
      for (const x of xs) {
        bars.push(beam(V(x, 0, d), V(x, yTop, d), w.post));
        plates.push(new THREE.Matrix4().compose(V(x, 0.012, d), new THREE.Quaternion(), P(0.32, 0.024, 0.32))); // talpa
      }
      for (const y of levelsY) bars.push(beam(V(xs[0], y, d), V(xs.at(-1), y, d), w.post * 0.8));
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
    for (let k = 0; k < n; k += k === n - 2 ? 1 : 2) {
      for (const y of [0.15, yTop - 0.05]) bars.push(beam(V(xs[k], y, rows[0]), V(xs[k], y, rows[1]), w.post * 0.8));
    }

    // puncte de montaj pentru rândul de corpuri de pe platformă (stinse; doar poziții + plăci)
    const nm = Math.max(2, Math.round(W / 2.2));
    for (let k = 0; k < nm; k++) {
      const x = lv.x0 + 0.7 + ((W - 1.4) * k) / (nm - 1);
      plates.push(new THREE.Matrix4().compose(V(x, pt + 0.01, lv.d + 0.35), new THREE.Quaternion(), P(0.42, 0.02, 0.42)));
      const o = new THREE.Object3D();
      o.name = `mount-wing${tag}-${k + 1}`;
      o.position.copy(V(x, pt + 0.02, lv.d + 0.35));
      mounts.add(o);
    }

    if (i === 0) {
      // sub nivelul 1: fundal închis între rânduri + cabluri pe jos (ca în poză)
      group.add(box(`wing-${tag}-under-backing`, mats.black, [xmin, 0.05, zAt(rows[1]) - 0.04], [xmax, lv.y0, zAt(rows[1])], track));
      for (const [d0, wob] of [[lv.d + 0.6, 0.25], [lv.d + 1.1, 0.35], [lv.d + 1.7, 0.2]]) {
        const pts = [];
        for (let k = 0; k <= 8; k++) {
          const x = lv.x0 + 0.4 + ((W - 0.8) * k) / 8;
          pts.push(V(x, 0.035, d0 + Math.sin(k * 1.7 + d0) * wob));
        }
        cables.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, 0.03, 6, false));
      }
    }
  });

  // turnul de serviciu dintre aripă și portal (de pe deck până sub nivelul 2) + un rack de echipament
  const [l1, l2] = w.levels;
  const sv = { x0: l2.x0 + 0.1, x1: l1.x0 - 0.1, d0: l1.d + (l1.depth ?? w.depth) + 0.1, d1: l2.d + (l2.depth ?? w.depth) - 0.1 };
  const yDeck = cfg.deck.height;
  const [sx0, sx1] = side > 0 ? [sv.x0, sv.x1] : [-sv.x1, -sv.x0];
  group.add(box(`wing-${sx}-service-tower`, mats.black, [sx0, yDeck, zAt(sv.d0)], [sx1, l2.y0 - 0.05, zAt(sv.d1)], track));
  for (const x of [sx0, sx1]) trims.push(beam(P(x, yDeck, zAt(sv.d0)), P(x, l2.y0 - 0.05, zAt(sv.d0)), 0.04));
  const rx = side * (sv.x0 + sv.x1) / 2;
  const rz = zAt(sv.d0) - 1.0;
  group.add(box(`wing-${sx}-equipment-rack`, mats.caseBody, [rx - 0.32, yDeck, rz - 0.4], [rx + 0.32, yDeck + 1.9, rz + 0.4], track));
  for (let k = 1; k < 9; k++) trims.push(beam(P(rx - 0.28, yDeck + k * 0.2, rz - 0.41), P(rx + 0.28, yDeck + k * 0.2, rz - 0.41), 0.012));
  for (const x of [rx - 0.32, rx + 0.32]) trims.push(beam(P(x, yDeck, rz - 0.4), P(x, yDeck + 1.9, rz - 0.4), 0.03));

  group.add(instancedBeams(`wing-${sx}-scaffold`, bars, mats.scaffold, track));
  group.add(instancedBeams(`wing-${sx}-steel`, steel, mats.darkMetal, track));
  group.add(instancedBeams(`wing-${sx}-alu-trims`, trims, mats.truss, track));
  group.add(instancedBeams(`wing-${sx}-plates`, plates, mats.darkMetal, track));
  const cableMesh = new THREE.Mesh(track(mergeGeometries(cables)), mats.cable);
  cables.forEach((g) => g.dispose());
  cableMesh.name = `wing-${sx}-cables`;
  group.add(cableMesh, mounts);
  return { group, screens, mounts };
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
  const scr = ledPlane('screen-dj-booth', b.width - 0.3, b.height - 0.35, new THREE.Vector3(0, y0 + 0.15 + (b.height - 0.35) / 2, zf + 0.055), new THREE.Vector3(0, 0, -1), mats.led, track);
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
  const mounts = [];

  const portal = buildPortalRing(cfg, cfg.deck.height, mats, track);
  root.add(portal.group);
  screens.push(portal.screen);
  mounts.push(portal.mounts);
  for (const side of [1, -1]) {
    const wing = buildWing(cfg, side, mats, track);
    root.add(wing.group);
    screens.push(...wing.screens);
    mounts.push(wing.mounts);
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
    mounts, // grupuri de puncte de montaj pentru corpuri (Object3D „mount-…”, fără lumină)
    anchors,
    materials: mats,
    dispose() {
      root.traverse((o) => { if (o.isInstancedMesh) o.geometry.dispose(); });
      disposables.forEach((d) => d.dispose());
    },
  };
}
