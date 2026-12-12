import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVELS, LAYER_MIN, levelRank, effectiveLevel, layerEnabled, chaseSteps, chaseStep,
  blockAt, blockForLevel, pickIndex, baseBeamSet, sectionPalette,
} from './layers.js';

test('levelRank / effectiveLevel', () => {
  assert.equal(levelRank('simplu'), 0); assert.equal(levelRank('mediu'), 1);
  assert.equal(levelRank('intens'), 2); assert.equal(levelRank('xyz'), 2);
  assert.equal(effectiveLevel('intens', true), 'simplu');
  assert.equal(effectiveLevel('mediu', false), 'mediu');
  assert.equal(effectiveLevel(undefined, false), 'intens');
});

test('layerEnabled: niveluri, energie, BPM', () => {
  assert.equal(layerEnabled('chase', 'simplu', 'high', 128), false);
  assert.equal(layerEnabled('chase', 'mediu', 'high', 128), true);
  assert.equal(layerEnabled('chase', 'intens', 'low', 128), false);
  assert.equal(layerEnabled('motion2d', 'intens', 'low', 128), true);
  assert.equal(layerEnabled('subdivision', 'intens', 'high', 128), true);
  assert.equal(layerEnabled('subdivision', 'intens', 'high', 150), false);
  assert.equal(layerEnabled('bursts', 'intens', 'mid', 128), false);
  assert.equal(layerEnabled('extraBeams', 'intens', 'low', 128), true);
  assert.equal(layerEnabled('extraBeams', 'mediu', 'high', 128), false);
  assert.equal(layerEnabled('chase', 'mediu', undefined, 128), true); // lipsă → ca mid
  assert.equal(layerEnabled('bursts', 'intens', undefined, 128), false);
});

test('subset: simplu ⊆ mediu ⊆ intens, pe orice strat/energie/BPM', () => {
  for (const layer of Object.keys(LAYER_MIN)) for (const e of ['low', 'mid', 'high', undefined]) for (const bpm of [90, 128, 150, 175]) {
    const [s, m, i] = LEVELS.map((l) => layerEnabled(layer, l, e, bpm));
    assert.ok(!s || m, `${layer} ${e} ${bpm}`);
    assert.ok(!m || i, `${layer} ${e} ${bpm}`);
  }
});

test('chaseStep', () => {
  assert.equal(chaseSteps('lr', 12), 4);
  assert.equal(chaseSteps('lr', 3), 3);
  assert.equal(chaseSteps('oddeven', 12), 2);
  assert.equal(chaseStep('lr', 0, 12), 0); assert.equal(chaseStep('lr', 11, 12), 3);
  assert.equal(chaseStep('rl', 0, 12), 3); assert.equal(chaseStep('oddeven', 3, 12), 1);
  assert.equal(chaseStep('out', 6, 12), 0); assert.equal(chaseStep('out', 0, 12), 1);
  assert.equal(chaseStep('in', 0, 12), 0);
  // fiecare treaptă are cel puțin un corp
  for (const p of ['lr', 'rl', 'out', 'in', 'oddeven']) for (const n of [3, 4, 6, 9, 12]) {
    const used = new Set(Array.from({ length: n }, (_, k) => chaseStep(p, k, n)));
    assert.equal(used.size, chaseSteps(p, n), `${p} n=${n}`);
  }
});

test('blockAt + blockForLevel (Mediu ține 8 măsuri)', () => {
  const db = Float64Array.from({ length: 16 }, (_, i) => i * 2); // măsuri de 2 s, de la 0
  assert.deepEqual(blockAt(db, 0, 32, 7.9), { block: 0, start: 0 });
  assert.deepEqual(blockAt(db, 0, 32, 8.0), { block: 1, start: 8 });
  assert.deepEqual(blockAt(db, 16, 32, 25), { block: 1, start: 24 }); // ancorat la începutul secțiunii
  assert.deepEqual(blockAt(new Float64Array(0), 5, 9, 6), { block: 0, start: 5 });
  assert.equal(blockForLevel(3, 'mediu'), 2); assert.equal(blockForLevel(3, 'intens'), 3);
});

test('pickIndex: determinist, fără repetare consecutivă', () => {
  for (let b = 0; b < 20; b++) {
    assert.equal(pickIndex('sec-3', b, 5), pickIndex('sec-3', b, 5));
    assert.notEqual(pickIndex('sec-3', b, 5), pickIndex('sec-3', b + 1, 5));
    assert.ok(pickIndex('sec-3', b, 5) >= 0 && pickIndex('sec-3', b, 5) < 5);
  }
});

function rig(nFront, nBack, extra = true) {
  const row = (n, group) => Array.from({ length: n }, (_, i) => ({
    type: 'beam', group, position: [n === 1 ? 0 : -8 + (16 * i) / (n - 1), 1, 0],
  }));
  const ch = [...row(nFront, 'front'), ...row(nBack, 'back')];
  if (extra) ch.push({ type: 'wash', group: 'sides', position: [-9, 5, 5] }, { type: 'wash', group: 'sides', position: [9, 5, 5] },
    { type: 'screen', group: 'screens', position: [0, 5, 9] });
  return ch;
}
function checkSymmetric(ch, set) {
  ch.forEach((c, i) => {
    if (c.type !== 'beam' || !set[i]) return;
    const mirror = ch.findIndex((d) => d.type === 'beam' && d.group === c.group && Math.abs(d.position[0] + c.position[0]) < 1e-6);
    assert.ok(mirror >= 0 && set[mirror] === 1, `simetrie ${c.group} x=${c.position[0]}`);
  });
}
const countGroup = (ch, set, g) => ch.reduce((a, c, i) => a + (c.type === 'beam' && c.group === g && set[i] ? 1 : 0), 0);

test('baseBeamSet: 2/3, simetric, non-beam mereu inclus', () => {
  const ch = rig(12, 12);
  const set = baseBeamSet(ch);
  assert.equal(countGroup(ch, set, 'front'), 8);
  assert.equal(countGroup(ch, set, 'back'), 8);
  checkSymmetric(ch, set);
  ch.forEach((c, i) => { if (c.type !== 'beam') assert.equal(set[i], 1); });
});

test('baseBeamSet pe scene vechi (Review Focus 5)', () => {
  for (const [n, q] of [[8, 6], [6, 4], [3, 3], [9, 7], [1, 1]]) {
    const ch = rig(n, n, false);
    const set = baseBeamSet(ch);
    assert.equal(countGroup(ch, set, 'front'), q, `n=${n}`);
    assert.equal(countGroup(ch, set, 'back'), q, `n=${n}`);
    checkSymmetric(ch, set);
  }
});

test('sectionPalette', () => {
  const cues = [{ sectionId: 'sec-1', color: '#ff0000' }, { sectionId: 'sec-1', color: '#FF0000' },
    { sectionId: 'sec-1', color: '#00ffff' }, { sectionId: 'sec-1', color: '#1a1a1a' }, { sectionId: 'sec-2', color: '#00ff00' }];
  assert.deepEqual(sectionPalette(cues, 'sec-1'), ['#ff0000', '#00ffff']);
  assert.deepEqual(sectionPalette(cues, 'sec-9'), []);
});
