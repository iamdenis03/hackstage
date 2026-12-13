import * as THREE from 'three';
import { PORTAL_STAGE, FRONT_Z } from './portalConfig.js';
import { PIVOT_HEIGHT } from '../../scene/stageStructure.js';
import { BEAM_PROFILES } from '../../scene/beamProfiles.js';

// Rig-ul de lumini al scenei THE PORTAL: DOAR poziții, cadre de montaj și orientări neutre (nicio coregrafie).
// Totul se calculează din portalConfig.js (aceleași cifre din care se construiește arhitectura), deci corpurile
// stau mereu pe structură. Ieșirea are forma unui sceneConfig (fixtures) și intră în buildScene(…, { bare: true }):
// același cue player, aceleași fascicule volumetrice, același buget (max 24 aprinse simultan).
//
// Grupurile din contract (show-cues): front / back / sides / floor. Zonele arhitecturale (portal, wing_level_1 …)
// sunt interne: `zone` (bugetul de fascicule, simetrie) și `tags` (teste, coregrafia viitoare).
//   inel 24 + wash 10 → back · aripi 44 → sides · rândul din față 12 → front · strobe turnuri 8 + față 6 → floor
// (backend-ul pune strobe-ul doar pe floor, sweep-ul pe front/back, iar pe sides doar color/pulse).

const DEG = Math.PI / 180;
const zAt = (d) => FRONT_Z + d;
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

// Scara capului (ca în buildScene): wash-ul are capul pe măsura lentilei.
const headScale = (profile, scale = 1) => Math.max(1, (BEAM_PROFILES[profile].aperture * 1.15) / 0.14) * scale;

// Unghiurile corpurilor de pe inel (grade de la +X), crescător: de jos-dreapta (din public), peste vârf, până jos-stânga.
// Simetrice față de verticală (a ↔ 180 − a), cu golul pentru mănușa astronautului.
export function portalRingAngles(cfg = PORTAL_STAGE) {
  const r = cfg.rig.portal;
  const glove = 90 - (cfg.astronaut.gloveClock[1] % 12) * 30; // ora 2 → 30°
  const gap = 2 * r.gloveGap;
  const usable = r.to - r.from - gap;
  const half = [];
  for (let i = 0; i < r.perSide; i++) {
    let a = r.to - (usable * i) / (r.perSide - 1);
    if (a < glove + r.gloveGap) a -= gap;
    half.push(a);
  }
  return [...half, ...half.map((a) => 180 - a)].sort((a, b) => a - b);
}

// x-urile corpurilor de pe un nivel de aripă (partea +X), de la portal spre exterior: n corpuri împărțite pe
// tronsoanele libere (fără keepOut) proporțional cu lungimea, distribuite uniform în fiecare tronson.
export function wingFixtureXs(levelIndex, cfg = PORTAL_STAGE) {
  const lv = cfg.wing.levels[levelIndex];
  const r = cfg.rig.wing;
  const n = r.counts[levelIndex] ?? 0;
  let spans = [[lv.x0 + r.margin, lv.x1 - r.margin]];
  const [k0, k1] = r.keepOut;
  spans = spans.flatMap(([a, b]) => (b <= k0 || a >= k1 ? [[a, b]] : [[a, Math.min(b, k0)], [Math.max(a, k1), b]]))
    .filter(([a, b]) => b - a > 0.6);
  const total = spans.reduce((s, [a, b]) => s + b - a, 0);
  const exact = spans.map(([a, b]) => (n * (b - a)) / total);
  const counts = exact.map(Math.floor);
  let left = n - counts.reduce((s, c) => s + c, 0);
  [...exact.keys()].sort((i, j) => (exact[j] - counts[j]) - (exact[i] - counts[i])).forEach((i) => { if (left > 0) { counts[i] += 1; left -= 1; } });
  const xs = [];
  spans.forEach(([a, b], i) => { for (let j = 0; j < counts[i]; j++) xs.push(a + ((j + 0.5) * (b - a)) / counts[i]); });
  return xs;
}

// Fața de sus a plăcuței de montaj de pe platforma nivelului i (y) și adâncimea rândului (d).
export function wingMountSurface(levelIndex, cfg = PORTAL_STAGE) {
  const lv = cfg.wing.levels[levelIndex];
  return { y: lv.y0 + lv.h + 0.03 + cfg.wing.platform + 0.02, d: lv.d + cfg.rig.wing.setback };
}

// Inelul: raza canalului și fața suportului (z, lume) pe care stă baza corpului.
export function portalChannelMount(cfg = PORTAL_STAGE) {
  const p = cfg.portal;
  const L = p.layers;
  return { r: (L.channel.r0 + L.channel.r1) / 2, zFace: p.center[2] - p.depth / 2 + L.channel.z - 0.08 };
}

function panTiltTowards(from, to) {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  return { pan: Math.atan2(dx, -dz) / DEG, tilt: Math.atan2(dy, Math.hypot(dx, dz)) / DEG };
}
const round = (v) => Math.round(v * 1000) / 1000;
const STANDING = [0, 0, 0, 1]; // montaj în picioare (baza pe o suprafață orizontală), explicit pentru fiecare corp
const pad = (i) => String(i + 1).padStart(2, '0');

export function buildPortalRig(cfg = PORTAL_STAGE) {
  const rig = cfg.rig;
  const fixtures = [];
  const add = (f) => fixtures.push({ mount: STANDING, ...f, position: f.position.map(round), pan: round(f.pan), tilt: round(f.tilt) });

  // ---- A. Inelul: 24 de corpuri compacte în canal, baza pe fundul canalului, „sus”-ul local spre public (-Z).
  // Cadru de montaj = Rz(a + 90°) · Rx(−90°): pan 0 / tilt 0 = radial spre exterior, tilt 90 = spre public;
  // brațele yoke-ului stau tangențial. Fiecare corp are deci altă rotație în lume, după poziția pe inel.
  const ch = portalChannelMount(cfg);
  const [cx, cy] = cfg.portal.center;
  const kRing = headScale('beam', rig.portal.scale);
  portalRingAngles(cfg).forEach((a, i) => {
    const q = new THREE.Quaternion().setFromAxisAngle(Z, (a + 90) * DEG).multiply(new THREE.Quaternion().setFromAxisAngle(X, -90 * DEG));
    const x = cx + ch.r * Math.cos(a * DEG);
    const y = cy + ch.r * Math.sin(a * DEG);
    add({
      id: `fx-portal-${pad(i)}`, type: 'beam', group: 'back', profile: 'beam', scale: rig.portal.scale,
      position: [x, y, ch.zFace - PIVOT_HEIGHT * kRing], mount: q.toArray().map(round), pan: 0, tilt: rig.portal.tilt,
      zone: 'portal', sortKey: a,
      tags: ['portal', y > cy ? 'portal_upper' : 'portal_lower', x > 0.5 ? 'portal_left' : x < -0.5 ? 'portal_right' : 'portal_center'],
    });
  });

  // ---- B. Aripile: rânduri pe platformele nivelurilor; partea dreaptă = oglinda (x → −x, pan → −pan).
  for (const side of [1, -1]) {
    const tag = side > 0 ? 'l' : 'r';
    cfg.wing.levels.forEach((lv, li) => {
      const { y, d } = wingMountSurface(li, cfg);
      wingFixtureXs(li, cfg).forEach((x, j) => {
        add({
          id: `fx-w${tag}${li + 1}-${pad(j)}`, type: 'beam', group: 'sides', profile: 'beam',
          position: [side * x, y + PIVOT_HEIGHT, zAt(d)], pan: side * rig.wing.pan, tilt: rig.wing.tilt[li],
          zone: `wing_level_${li + 1}`, sortKey: side * x,
          tags: ['wings', side > 0 ? 'wing_left' : 'wing_right', `wing_level_${li + 1}`],
        });
      });
    });
  }

  // ---- E. Rândul din față: pe deck, lângă margine, simetric, cu accesul de la scări liber.
  const fr = rig.front;
  const halfW = cfg.deck.front.width / 2 - fr.margin;
  const frontXs = [];
  for (let j = 0; j < fr.perSide; j++) frontXs.push(fr.gap + ((j + 0.5) * (halfW - fr.gap)) / fr.perSide);
  [...frontXs.map((x) => x).reverse(), ...frontXs.map((x) => -x)].forEach((x, i) => {
    add({
      id: `fx-front-${pad(i)}`, type: 'beam', group: 'front', profile: 'beam',
      position: [x, cfg.deck.height + PIVOT_HEIGHT, zAt(fr.d)], pan: 0, tilt: fr.tilt,
      zone: 'front', sortKey: x, tags: ['front', x > 0 ? 'front_left' : 'front_right'],
    });
  });

  // ---- D. Wash-urile de la baza portalului: pe deck-ul din spate; fiecare țintește banda exterioară a inelului.
  const w = rig.wash;
  const kWash = headScale('wash', w.scale);
  const outerR = (cfg.portal.layers.outer.r0 + cfg.portal.layers.outer.r1) / 2;
  const ringFace = cfg.portal.center[2] - cfg.portal.depth / 2 - 0.1;
  const washes = [];
  for (const side of [1, -1]) {
    w.xs.forEach((x, j) => {
      const pos = new THREE.Vector3(side * x, cfg.deck.height + PIVOT_HEIGHT * kWash, zAt(w.d));
      const a = side > 0 ? w.aim[j] : 180 - w.aim[j];
      const target = new THREE.Vector3(cx + outerR * Math.cos(a * DEG), cy + outerR * Math.sin(a * DEG), ringFace);
      washes.push({ side, x: side * x, pos, ...panTiltTowards(pos, target) });
    });
  }
  washes.sort((p, q) => q.x - p.x).forEach((f, i) => {
    add({
      id: `fx-wash-${pad(i)}`, type: 'wash', group: 'back', profile: 'wash', scale: w.scale,
      position: f.pos.toArray(), pan: f.pan, tilt: f.tilt,
      zone: 'portal_wash', sortKey: f.x, tags: ['portal_wash', f.side > 0 ? 'wash_left' : 'wash_right'],
    });
  });

  // ---- C. Strobe-urile de pe turnuri: pe fața dinspre portal, rotite spre public.
  const t = rig.tower;
  for (const side of [1, -1]) {
    t.heights.forEach((y, j) => {
      add({
        id: `fx-tstrobe-${side > 0 ? 'l' : 'r'}${j + 1}`, type: 'strobe', group: 'floor',
        position: [side * (cfg.truss.x - cfg.truss.size / 2 - t.offset), y, zAt(cfg.truss.d)], pan: -side * t.pan, tilt: 0,
        zone: 'tower_strobes', sortKey: side * 100 + y, tags: ['tower_strobes', side > 0 ? 'tower_left' : 'tower_right', 'strobes'],
      });
    });
  }

  // ---- F. Strobe-urile din față: pe fusta deck-ului, cu fața spre public.
  const fs = rig.frontStrobes;
  [...fs.xs.slice().reverse(), ...fs.xs.map((x) => -x)].forEach((x, i) => {
    add({
      id: `fx-fstrobe-${pad(i)}`, type: 'strobe', group: 'floor',
      position: [x, fs.y, zAt(0) - 0.04 - STROBE_CLAMP], pan: 0, tilt: fs.tilt,
      zone: 'front_strobes', sortKey: x, tags: ['front_strobes', 'strobes'],
    });
  });
  return fixtures;
}

// Distanța de la pivotul panoului strobe (centrul plăcii) până la fața clemei din spate (vezi buildScene).
export const STROBE_CLAMP = 0.34;

// Un sceneConfig „dedicat”: același format ca al contractului pentru corpuri (id, type, group, position, pan,
// tilt) + câmpuri interne pe care schema nu le are (mount, profile, scale, zone, tags, sortKey). Nu trece prin
// backend și nu se validează cu schema (care are max 32 de corpuri): rămâne în front-end.
export function portalSceneConfig(palette) {
  return {
    version: '1.0',
    sceneId: 'the-portal',
    stageType: 'festival-main',
    dimensions: { width: 56, depth: 24, height: 24 },
    screens: { layout: 'center-sides', items: [] }, // ecranele LED ale scenei rămân stinse în acest pas
    palette,
    fixtures: buildPortalRig(),
    haze: { density: 0.45 },
    source: { kind: 'template', templateId: 'festival-main' },
  };
}

// Hardware-ul rig-ului care nu ține de corpuri: țevile cu care strobe-urile de pe turnuri se prind de corzi.
export function buildRigHardware(cfg = PORTAL_STAGE) {
  const group = new THREE.Group();
  group.name = 'rig-hardware';
  const mat = new THREE.MeshStandardMaterial({ name: 'rig-pipe', color: 0x8e9298, metalness: 0.85, roughness: 0.35 });
  const geo = new THREE.CylinderGeometry(0.024, 0.024, 1, 10);
  const pipe = (a, b) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.addVectors(a, b).multiplyScalar(0.5);
    m.scale.set(1, a.distanceTo(b), 1);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(b, a).normalize());
    group.add(m);
  };
  const t = cfg.rig.tower;
  const z = zAt(cfg.truss.d);
  const h = cfg.truss.size / 2;
  for (const side of [1, -1]) {
    const face = side * (cfg.truss.x - h);
    for (const y of t.heights) {
      // clema panoului (în spatele lui, sub punte): pivot + rotația pan · (0, −0,29, 0,28)
      const pan = -side * t.pan * DEG;
      const clamp = new THREE.Vector3(side * (cfg.truss.x - h - t.offset), y - 0.29, z).add(new THREE.Vector3(0.28 * -Math.sin(pan), 0, 0.28 * Math.cos(pan)));
      const onFace = new THREE.Vector3(face, clamp.y, clamp.z);
      pipe(new THREE.Vector3(face, clamp.y, z - h), new THREE.Vector3(face, clamp.y, z + h)); // traversa pe cele două corzi
      pipe(clamp, onFace); // brațul până la clemă
    }
  }
  return { group, dispose: () => { geo.dispose(); mat.dispose(); } };
}
