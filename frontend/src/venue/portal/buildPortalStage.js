import * as THREE from 'three';
import { TrussBuilder } from '../../scene/stageStructure.js';
import { PORTAL_STAGE, FRONT_Z } from './portalConfig.js';

// THE PORTAL — FAZA 1 (blockout): volumele principale, la proporțiile din referință.
// Detaliile (profilul inelelor, panourile, ramele ecranelor, zăbrelele reale, grilajele) vin în fazele 2–6.
// Toate ecranele sunt stinse (material negru, fără emisie); corpurile de lumină nu există încă.

const zAt = (d) => FRONT_Z + d; // adâncime față de marginea apron-ului → z în lume

function makeMaterials(track) {
  const std = (o) => track(new THREE.MeshStandardMaterial(o));
  return {
    silver: std({ name: 'portal-silver', color: 0xa3a7ad, metalness: 0.7, roughness: 0.4 }),
    silverDark: std({ name: 'portal-recess', color: 0x5d6168, metalness: 0.7, roughness: 0.48 }),
    darkMetal: std({ name: 'dark-structural', color: 0x2a2c30, metalness: 0.55, roughness: 0.55 }),
    black: std({ name: 'matte-black', color: 0x121315, metalness: 0.1, roughness: 0.8 }),
    led: std({ name: 'led-inactive', color: 0x0c0d0f, metalness: 0.15, roughness: 0.32 }),
    deck: std({ name: 'stage-deck', color: 0x1f2124, metalness: 0.1, roughness: 0.72 }),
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

// Inel plat extrudat pe Z (fața spre -Z), centrat pe z = 0 local.
function ringGeometry(rOut, rIn, depth, segments) {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, rOut, 0, Math.PI * 2, false);
  const hole = new THREE.Path();
  hole.absarc(0, 0, rIn, 0, Math.PI * 2, true);
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: segments });
  g.translate(0, 0, -depth / 2);
  return g;
}

function buildPortal(cfg, mats, track) {
  const p = cfg.portal;
  const group = new THREE.Group();
  group.name = 'portal';
  group.position.fromArray(p.center);
  const seg = p.segments / 2; // curveSegments se aplică pe fiecare jumătate de arc
  const frameIn = p.innerR + 0.7;
  const outer = new THREE.Mesh(track(ringGeometry(p.outerR, frameIn, p.depth, seg)), mats.silver);
  outer.name = 'portal-outer-ring';
  const innerDepth = p.ledRecess - 0.3; // peretele interior: de la fața retrasă până la ecran
  const inner = new THREE.Mesh(track(ringGeometry(frameIn, p.innerR, innerDepth, seg)), mats.silverDark);
  inner.name = 'portal-inner-frame';
  inner.position.z = -p.depth / 2 + 0.3 + innerDepth / 2;
  const led = new THREE.Mesh(track(new THREE.CircleGeometry(p.innerR, p.segments)), mats.led);
  led.name = 'screen-portal';
  led.rotation.y = Math.PI; // fața spre public (-Z)
  led.position.z = -p.depth / 2 + p.ledRecess;
  group.add(outer, inner, led);

  // Contraforturi: din inel până pe deck, oglindite.
  const s = cfg.portalSupport;
  const deckY = cfg.deck.height - p.center[1]; // nivelul deck-ului, local
  const f0 = Math.asin(Math.max(-1, deckY / p.outerR));     // unghiul unde inelul atinge deck-ul (partea +X)
  const f1 = -Math.acos(Math.min(1, s.footX / p.outerR));   // unghiul unde inelul atinge verticala footX
  for (const side of [1, -1]) {
    const pts = [new THREE.Vector2(side * s.footX, deckY)];
    for (let i = 0; i <= 24; i++) {
      const f = f0 + (f1 - f0) * (i / 24);
      pts.push(new THREE.Vector2(side * p.outerR * Math.cos(f), p.outerR * Math.sin(f)));
    }
    const g = track(new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: s.depth, bevelEnabled: false }));
    g.translate(0, 0, -s.depth / 2);
    const m = new THREE.Mesh(g, mats.silver);
    m.name = side > 0 ? 'portal-support-L' : 'portal-support-R'; // L/R = văzut din public
    group.add(m);
  }
  return { group, screen: led };
}

function buildWing(cfg, side, mats, track) {
  const w = cfg.wing;
  const group = new THREE.Group();
  group.name = side > 0 ? 'wing-L' : 'wing-R';
  const X = (a, b) => (side > 0 ? [a, b] : [-b, -a]);
  const screens = [];
  const l1 = w.levels[0];
  const [rx0, rx1] = X(l1.x0, l1.x1);
  group.add(box('wing-riser', mats.darkMetal, [rx0, 0, zAt(l1.d)], [rx1, w.riserHeight, zAt(l1.d + w.depth)], track));
  w.levels.forEach((lv, i) => {
    const [x0, x1] = X(lv.x0, lv.x1);
    const zf = zAt(lv.d);
    // carcasa nivelului (de sub ecran până deasupra lui, până în spate) + ecranul în față
    // carcasa coboară până la sol (nivelul 1: până pe scaffold): treptele nu plutesc
    group.add(box(`wing-level${i + 1}-enclosure`, mats.black, [x0, i === 0 ? w.riserHeight : 0, zf + w.screenDepth], [x1, lv.y0 + lv.h, zAt(lv.d + w.depth)], track));
    const scr = box(`screen-wing${side > 0 ? 'L' : 'R'}-${i + 1}`, mats.led, [x0, lv.y0, zf], [x1, lv.y0 + lv.h, zf + w.screenDepth], track);
    group.add(scr);
    screens.push(scr);
  });
  const b = w.backing;
  const [bx0, bx1] = X(b.x0, b.x1);
  group.add(box('wing-backing', mats.darkMetal, [bx0, 0, zAt(b.d0)], [bx1, b.top, zAt(b.d1)], track));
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
  // cadrul de suspendare
  group.add(box('line-array-frame', mats.darkMetal, [-bw / 2 - 0.05, 0, 0], [bw / 2 + 0.05, 0.18, bd], track));
  return group;
}

function buildDecks(cfg, mats, track) {
  const group = new THREE.Group();
  group.name = 'performance-deck';
  const a = cfg.apron;
  const d = cfg.deck;
  group.add(box('apron', mats.deck, [-a.width / 2, 0, zAt(0)], [a.width / 2, a.height, zAt(a.depth)], track));
  group.add(box('main-deck', mats.deck, [-d.width / 2, 0, zAt(a.depth)], [d.width / 2, d.height, zAt(a.depth + d.depth)], track));
  // scări din apron pe deck-ul principal, la centru
  const st = cfg.stairs;
  const rise = (d.height - a.height) / st.steps;
  const tread = 0.32;
  for (let i = 0; i < st.steps; i++) {
    const zf = zAt(a.depth) - tread * (st.steps - i);
    group.add(box(`stairs-step-${i + 1}`, mats.darkMetal, [-st.width / 2, a.height, zf], [st.width / 2, a.height + rise * (i + 1), zAt(a.depth)], track));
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

  const portal = buildPortal(cfg, mats, track);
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
    anchors,
    materials: mats,
    dispose() {
      root.traverse((o) => { if (o.isInstancedMesh) o.geometry.dispose(); });
      disposables.forEach((d) => d.dispose());
    },
  };
}
