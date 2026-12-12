import * as THREE from 'three';

// Coregrafia interpretului: poza = f(t local, grila muzicală, configurație). Fără stare între cadre: același t
// dă aceeași poză (seek, pauză, export cadru cu cadru). Cinematică: FK pentru bazin, coloană, cap și umeri;
// IK cu două oase (lungimi fixe) pentru picioare și brațe, deci membrele nu se întind niciodată.
// Cadrul corpului: privește spre -Z; dreapta interpretului = +X; unghiurile: yaw pozitiv întoarce spre stânga
// interpretului (-X), pitch pozitiv = spre spate / privire în sus.

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

// ---------- interpolare: Hermite cu tangente Catmull-Rom pe timpi neuniformi, tangentă 0 la capete ----------
export function sampleKeys(keys, t) {
  const n = keys.length;
  if (t <= keys[0].t) return keys[0].v;
  if (t >= keys[n - 1].t) return keys[n - 1].v;
  let i = 0;
  while (i < n - 2 && t >= keys[i + 1].t) i++;
  const k0 = keys[i];
  const k1 = keys[i + 1];
  const h = k1.t - k0.t;
  const s = (t - k0.t) / h;
  const tan = (j) => {
    if (j <= 0 || j >= n - 1) return null;
    return { a: keys[j - 1], b: keys[j + 1] };
  };
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = s3 - 2 * s2 + s;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = s3 - s2;
  const t0 = tan(i);
  const t1 = tan(i + 1);
  const mix = (v0, v1, a0, b0, a1, b1) => {
    const m0 = t0 ? ((b0 - a0) / (t0.b.t - t0.a.t)) * h : 0;
    const m1 = t1 ? ((b1 - a1) / (t1.b.t - t1.a.t)) * h : 0;
    return h00 * v0 + h10 * m0 + h01 * v1 + h11 * m1;
  };
  if (typeof k0.v === 'number') return mix(k0.v, k1.v, t0?.a.v, t0?.b.v, t1?.a.v, t1?.b.v);
  return k0.v.map((v0, c) => mix(v0, k1.v[c], t0?.a.v[c], t0?.b.v[c], t1?.a.v[c], t1?.b.v[c]));
}

const smooth = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * (3 - 2 * c); };
const smoother = (x) => { const c = Math.min(1, Math.max(0, x)); return c * c * c * (c * (c * 6 - 15) + 10); };

// ---------- grila muzicală locală ----------
// music = { beats: [t local], downbeats: [t local] } sau null (fără audio: fără ritm, timpi nominali).
function snap(t, grid, maxDist) {
  if (!grid || grid.length === 0) return t;
  let best = t;
  let bd = maxDist;
  for (const g of grid) { const d = Math.abs(g - t); if (d < bd) { bd = d; best = g; } }
  return best;
}
function nextAtOrAfter(t, grid) {
  if (!grid) return t;
  for (const g of grid) if (g >= t - 1e-6) return g;
  return t;
}
// faza în beat (0…1) și indexul; null fără grilă
function beatInfo(t, beats) {
  if (!beats || beats.length < 2) return null;
  let i = -1;
  for (let k = 0; k < beats.length; k++) if (beats[k] <= t) i = k;
  if (i < 0) { const len = beats[1] - beats[0]; return { i: -1, phase: 1 + (t - beats[0]) / len, len }; }
  const len = i < beats.length - 1 ? beats[i + 1] - beats[i] : beats[i] - beats[i - 1];
  return { i, phase: (t - beats[i]) / len, len };
}
function sinceLast(t, grid) {
  if (!grid) return Infinity;
  let last = -Infinity;
  for (const g of grid) if (g <= t) last = g;
  return t - last;
}

// Timpii cheie, aliniați la accentele reale din fragment (în limite mici), calculați o dată pe grilă.
export function planTimeline(music, cfg) {
  const beats = music?.beats ?? null;
  const downs = music?.downbeats ?? null;
  const g = (t, d = 0.35) => snap(t, beats, d);
  const gd = (t, d = 0.5) => snap(t, downs, d);
  const stepLift = g(4.3);
  const stepPlant = Math.max(stepLift + 0.42, nextAtOrAfter(stepLift + 0.42, beats));
  const plan = {
    open1: g(1.6), open2: gd(2.6), wide: g(3.7), during: (stepLift + stepPlant) / 2,
    reach: gd(6.0), extend: g(7.0), end: cfg.durationSec,
    weightShift: [g(3.6), stepLift], stepLift, stepPlant: Math.min(stepPlant, 5.4), settle: Math.min(stepPlant, 5.4) + 0.8,
  };
  return plan;
}

// ---------- IK cu două oase ----------
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
function twoBone(a, target, l1, l2, pole, outElbow, outEnd) {
  _u.subVectors(target, a);
  let d = _u.length();
  _u.divideScalar(d || 1);
  d = Math.min(Math.max(d, Math.abs(l1 - l2) + 1e-4), l1 + l2 - 1e-5);
  const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  _v.copy(pole).addScaledVector(_u, -pole.dot(_u));
  if (_v.lengthSq() < 1e-8) _v.set(0, -1, 0).addScaledVector(_u, -_u.y);
  _v.normalize();
  outElbow.copy(a).addScaledVector(_u, l1 * cosA).addScaledVector(_v, l1 * sinA);
  outEnd.copy(a).addScaledVector(_u, d);
  return d;
}

const qTmp = new THREE.Quaternion();
const eTmp = new THREE.Euler();
function quatYPR(yaw, pitch, roll, out = new THREE.Quaternion()) {
  return out.setFromEuler(eTmp.set(pitch * DEG, yaw * DEG, roll * DEG, 'YXZ'));
}

export const JOINTS = [
  'neckTop', 'neckBase', 'chest', 'pelvis', 'barL', 'barR', 'hipL', 'hipR',
  'shoulderL', 'shoulderR', 'elbowL', 'elbowR', 'wristL', 'wristR', 'handL', 'handR',
  'kneeL', 'kneeR', 'ankleL', 'ankleR', 'heelL', 'heelR', 'ballL', 'ballR', 'toeL', 'toeR',
];
export const SEGMENTS = [
  ['pelvis', 'chest', 'spine'], ['chest', 'neckBase', 'spine'], ['neckBase', 'neckTop', 'spine'],
  ['barL', 'barR', 'limb'], ['barL', 'hipL', 'limb'], ['barR', 'hipR', 'limb'], ['hipL', 'hipR', 'limb'],
  ['neckBase', 'shoulderL', 'limb'], ['neckBase', 'shoulderR', 'limb'],
  ['shoulderL', 'elbowL', 'limb'], ['elbowL', 'wristL', 'limb'], ['wristL', 'handL', 'limb'],
  ['shoulderR', 'elbowR', 'limb'], ['elbowR', 'wristR', 'limb'], ['wristR', 'handR', 'limb'],
  ['hipL', 'kneeL', 'limb'], ['kneeL', 'ankleL', 'limb'], ['hipR', 'kneeR', 'limb'], ['kneeR', 'ankleR', 'limb'],
  ['ankleL', 'heelL', 'limb'], ['ankleL', 'ballL', 'limb'], ['heelL', 'ballL', 'limb'], ['ballL', 'toeL', 'limb'],
  ['ankleR', 'heelR', 'limb'], ['ankleR', 'ballR', 'limb'], ['heelR', 'ballR', 'limb'], ['ballR', 'toeR', 'limb'],
];

// Oferturile brațului stâng față de umărul stâng (cadrul pieptului), pe cheile coregrafiei.
const LEFT_ARM = {
  rest: [-0.05, -0.535, -0.03],
  open1: [-0.16, -0.42, -0.14],
  open2: [-0.32, -0.27, -0.22],
  wide: [-0.44, -0.13, -0.17],
  during: [-0.37, -0.22, -0.24],
  reach: [-0.22, -0.06, -0.4],
  extend: [-0.11, 0.06, -0.5],
  end: [-0.13, 0.03, -0.48],
};

/**
 * Poza la timpul local t (0…8 s).
 * @param {number} t
 * @param {{beats:number[], downbeats:number[]}|null} music  grila în timp LOCAL
 * @param {object} P   REF.performer
 * @param {{root: THREE.Vector3, durationSec:number, plan:object, neutral?:boolean}} ctx
 * @returns {{joints: Record<string, THREE.Vector3>, head: {center: THREE.Vector3, quat: THREE.Quaternion},
 *   mic: {top: THREE.Vector3, axis: THREE.Vector3}}}
 */
export function evaluatePose(t, music, P, ctx, out = createPoseBuffers()) {
  const J = out.joints;
  const neutral = !!ctx.neutral;
  const plan = ctx.plan;
  const beats = music?.beats ?? null;
  const downs = music?.downbeats ?? null;
  const root = ctx.root;
  const thigh = P.hip - P.knee;
  const shin = P.knee - P.ankle;
  const upper = P.shoulder - P.elbow;
  const fore = P.elbow - P.wrist;

  // ---- ritm ----
  const bi = neutral ? null : beatInfo(t, beats);
  const beatPulse = bi ? 0.5 + 0.5 * Math.cos(2 * Math.PI * Math.min(1, Math.max(0, bi.phase))) : 0;
  const swayPhase = bi ? Math.PI * (bi.i + Math.min(1, Math.max(0, bi.phase))) : 0;
  const downAgo = neutral ? Infinity : sinceLast(t, downs);
  const nod = Number.isFinite(downAgo) ? Math.exp(-downAgo / 0.18) : 0;
  const after4 = neutral ? 0 : smooth((t - plan.stepLift) / 0.6);

  // ---- pasul: piciorul stâng înainte, o singură dată ----
  const stepS = neutral ? 0 : smoother((t - plan.stepLift) / (plan.stepPlant - plan.stepLift));
  const lift = neutral ? 0 : Math.sin(Math.PI * Math.min(1, Math.max(0, (t - plan.stepLift) / (plan.stepPlant - plan.stepLift)))) * 0.07;
  const L = P.stepLength;
  // greutatea: spre dreapta înainte de pas, apoi înapoi la mijloc între picioare
  const wIn = neutral ? 0 : smooth((t - plan.weightShift[0]) / (plan.weightShift[1] - plan.weightShift[0]));
  const wOut = neutral ? 0 : smooth((t - plan.stepPlant) / (plan.settle - plan.stepPlant));
  const weightX = 0.045 * (wIn - wOut);
  const pelvisZ = neutral ? 0 : -L * 0.5 * smooth((t - plan.stepLift) / (plan.settle - plan.stepLift));

  // ---- picioarele (ținte fixe pe deck = fără alunecare) ----
  const footY = root.y + P.ankle;
  const ankleR = out.tmp.ankleR.set(root.x + P.hipJointHalf, footY, root.z + 0.02);
  const ankleL = out.tmp.ankleL.set(root.x - P.hipJointHalf, footY, root.z);
  if (!neutral) {
    ankleL.x -= 0.03 * stepS;
    ankleL.z -= L * stepS;
    ankleL.y += lift;
  }

  // ---- bazinul ----
  const sway = neutral ? 0 : P.sway * 0.016 * Math.sin(swayPhase);
  const pelvisYaw = neutral ? 0 : 2 * smooth((t - plan.open1) / 1.5) - 6 * after4;
  const pelvisRoll = neutral ? 0 : -3 * (wIn - wOut) + 1.2 * Math.sin(swayPhase);
  const qPelvis = quatYPR(pelvisYaw, 0, pelvisRoll, out.q.pelvis);
  const drop = neutral ? 0 : P.softKnee + P.bounce * P.sway * beatPulse;
  const pelvisCenter = out.tmp.pelvis.set(root.x + weightX + sway, root.y + P.hip - drop, root.z + pelvisZ);
  // coborâre automată dacă un picior n-ar ajunge (fără glezne care se desprind de pe deck)
  const reach = (thigh + shin) * (neutral ? 1 : 0.997);
  for (let it = 0; it < 3; it++) {
    let need = 0;
    for (const [sx, ank] of [[-1, ankleL], [1, ankleR]]) {
      const hip = _v.set(sx * P.hipJointHalf, 0, 0).applyQuaternion(qPelvis).add(pelvisCenter);
      const dx = hip.x - ank.x;
      const dz = hip.z - ank.z;
      const h2 = dx * dx + dz * dz;
      const vMax = Math.sqrt(Math.max(0, reach * reach - h2));
      need = Math.max(need, hip.y - ank.y - vMax);
    }
    if (need <= 1e-5) break;
    pelvisCenter.y -= need;
  }
  J.hipL.set(-P.hipJointHalf, 0, 0).applyQuaternion(qPelvis).add(pelvisCenter);
  J.hipR.set(P.hipJointHalf, 0, 0).applyQuaternion(qPelvis).add(pelvisCenter);
  J.barL.set(-P.hipWidth / 2, P.pelvisBarY - P.hip, 0).applyQuaternion(qPelvis).add(pelvisCenter);
  J.barR.set(P.hipWidth / 2, P.pelvisBarY - P.hip, 0).applyQuaternion(qPelvis).add(pelvisCenter);
  J.pelvis.set(0, P.pelvisBarY - P.hip, 0).applyQuaternion(qPelvis).add(pelvisCenter);

  // genunchi spre înainte, ușor în afară
  const kneePoleL = out.tmp.poleA.set(-0.15, 0, -1).applyQuaternion(qPelvis);
  const kneePoleR = out.tmp.poleB.set(0.15, 0, -1).applyQuaternion(qPelvis);
  twoBone(J.hipL, ankleL, thigh, shin, kneePoleL, J.kneeL, J.ankleL);
  twoBone(J.hipR, ankleR, thigh, shin, kneePoleR, J.kneeR, J.ankleR);
  // labele: călcâi, pernuță, vârf, rigide față de gleznă; talpa la raza segmentului deasupra nivelului ei
  // (pe deck când piciorul stă: fără să intre în deck și fără să plutească)
  const r = P.style.limb;
  for (const [s, yawDeg] of [['L', 8 - 2 * stepS], ['R', -8]]) {
    const ank = J[`ankle${s}`];
    const q = quatYPR(yawDeg, 0, 0, qTmp);
    const sole = ank.y - P.ankle + r;
    J[`heel${s}`].set(0, 0, P.foot.heelBack).applyQuaternion(q).add(ank).setY(sole);
    J[`ball${s}`].set(0, 0, -P.foot.ball).applyQuaternion(q).add(ank).setY(sole);
    J[`toe${s}`].set(0, 0, -P.foot.toe).applyQuaternion(q).add(ank).setY(sole);
  }

  // ---- coloana, pieptul, capul ----
  const chestYaw = neutral ? 0 : 7 * smooth((t - plan.open1) / 1.6) * (1 - 0.6 * after4) + 4 * Math.sin(swayPhase * 0.5) * 0.3;
  const lean = neutral ? 0 : -4 * smooth((t - plan.reach) / 1.2);
  const chestRoll = neutral ? 0 : -0.8 * Math.sin(swayPhase);
  const qChest = quatYPR(pelvisYaw + chestYaw, lean, pelvisRoll * 0.4 + chestRoll, out.q.chest);
  J.chest.set(0, P.chestY - P.pelvisBarY, 0).applyQuaternion(qChest).add(J.pelvis);
  J.neckBase.set(0, P.shoulder - P.chestY, 0).applyQuaternion(qChest).add(J.chest);
  const headYaw = neutral ? 0 : 0.5 * chestYaw + 7 * (smooth((t - plan.open1) / 1.2) - smooth((t - plan.during) / 1.4)) - 2 * after4;
  const headPitch = neutral ? 0 : -2.5 * nod + 3 * smooth((t - plan.reach) / 1.4);
  const headRoll = neutral ? 0 : 1.6 * Math.sin(swayPhase + 0.6);
  const qHead = quatYPR(pelvisYaw + chestYaw + headYaw, lean + headPitch, headRoll, out.q.head);
  J.neckTop.set(0, P.neckTopY - P.shoulder, 0).applyQuaternion(qChest).add(J.neckBase);
  out.head.center.set(0, P.headCenterY - P.neckTopY, 0.0).applyQuaternion(qHead).add(J.neckTop);
  out.head.quat.copy(qHead);

  // ---- umerii ----
  const halfS = P.shoulderWidth / 2;
  J.shoulderL.set(-halfS, 0, 0).applyQuaternion(qChest).add(J.neckBase);
  J.shoulderR.set(halfS, 0, 0).applyQuaternion(qChest).add(J.neckBase);

  // ---- brațul drept: microfonul la gură (IK spre mâna care ține microfonul) ----
  const m = P.mic;
  const micTop = out.mic.top.set(...m.mouth).applyQuaternion(qHead).add(out.head.center);
  const micAxis = out.mic.axis.set(...m.axis).normalize().applyQuaternion(qHead);
  const grip = out.tmp.grip.copy(micTop).addScaledVector(micAxis, m.grip);
  const towardElbow = out.tmp.dir.set(halfS + 0.06, -0.3, 0.12).applyQuaternion(qChest).add(J.neckBase).sub(grip).normalize();
  const wristTargetR = out.tmp.wristT.copy(grip).addScaledVector(towardElbow, P.handLen);
  const poleR = out.tmp.poleC.set(0.55, -1, 0.35).applyQuaternion(qChest);
  twoBone(J.shoulderR, wristTargetR, upper, fore, poleR, J.elbowR, J.wristR);
  J.handR.copy(J.wristR).addScaledVector(_v.subVectors(grip, J.wristR).normalize(), P.handLen);

  // ---- brațul stâng: gesturi spre public ----
  const keys = neutral ? null : out.leftKeys ?? (out.leftKeys = buildLeftKeys(plan, P));
  const off = neutral ? LEFT_ARM.rest : sampleKeys(keys, t);
  const wristOff = out.tmp.off.set(off[0], off[1], off[2]);
  if (!neutral && bi) wristOff.y -= 0.012 * after4 * beatPulse; // micro-accent pe beat, după pas
  const wristTargetL = out.tmp.wristL.copy(wristOff).applyQuaternion(qChest).add(J.shoulderL);
  const poleL = out.tmp.poleD.set(-0.6, -0.8, 0.5).applyQuaternion(qChest);
  twoBone(J.shoulderL, wristTargetL, upper, fore, poleL, J.elbowL, J.wristL);
  const foreDir = _u.subVectors(J.wristL, J.elbowL).normalize();
  J.handL.copy(J.wristL).addScaledVector(foreDir.add(out.tmp.up.copy(UP).multiplyScalar(0.25)).normalize(), P.handLen);
  if (neutral) {
    // brațele relaxate: încheietura la 0,82 m, cotul la 1,04 m (ușor în afară)
    J.handR.copy(J.wristR).add(_v.set(0, -P.handLen, 0));
    J.handL.copy(J.wristL).add(_v.set(0, -P.handLen, 0));
  }
  return out;
}

function buildLeftKeys(plan, P) {
  const g = P.gesture;
  const rest = LEFT_ARM.rest;
  const amp = (k) => k.map((v, i) => rest[i] + g * (v - rest[i]));
  return [
    { t: 0, v: rest },
    { t: plan.open1, v: amp(LEFT_ARM.open1) },
    { t: plan.open2, v: amp(LEFT_ARM.open2) },
    { t: plan.wide, v: amp(LEFT_ARM.wide) },
    { t: plan.during, v: amp(LEFT_ARM.during) },
    { t: plan.reach, v: amp(LEFT_ARM.reach) },
    { t: plan.extend, v: amp(LEFT_ARM.extend) },
    { t: plan.end, v: amp(LEFT_ARM.end) },
  ].sort((a, b) => a.t - b.t);
}

export function createPoseBuffers() {
  const joints = {};
  for (const j of JOINTS) joints[j] = new THREE.Vector3();
  const tmp = {};
  for (const k of ['ankleL', 'ankleR', 'pelvis', 'poleA', 'poleB', 'poleC', 'poleD', 'grip', 'dir', 'wristT', 'off', 'wristL', 'up']) tmp[k] = new THREE.Vector3();
  return {
    joints, tmp,
    q: { pelvis: new THREE.Quaternion(), chest: new THREE.Quaternion(), head: new THREE.Quaternion() },
    head: { center: new THREE.Vector3(), quat: new THREE.Quaternion() },
    mic: { top: new THREE.Vector3(), axis: new THREE.Vector3() },
    leftKeys: null,
  };
}

// Poza neutră pentru verificarea scării: picioare drepte, brațele atârnă (cot 1,04 m, încheietură 0,82 m).
export function evaluateNeutral(P, ctx, out = createPoseBuffers()) {
  evaluatePose(0, null, P, { ...ctx, neutral: true }, out);
  const J = out.joints;
  for (const s of ['L', 'R']) {
    J[`elbow${s}`].copy(J[`shoulder${s}`]).add(_v.set(0, -(P.shoulder - P.elbow), 0));
    J[`wrist${s}`].copy(J[`elbow${s}`]).add(_v.set(0, -(P.elbow - P.wrist), 0));
    J[`hand${s}`].copy(J[`wrist${s}`]).add(_v.set(0, -P.handLen, 0));
  }
  // microfonul în pumnul drept, vertical
  out.mic.axis.set(0, -1, 0);
  out.mic.top.copy(J.handR).add(_v.set(0, P.mic.grip, 0));
  return out;
}
