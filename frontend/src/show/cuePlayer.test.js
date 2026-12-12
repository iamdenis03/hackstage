import test from 'node:test';
import assert from 'node:assert/strict';
import { createCuePlayer } from './cuePlayer.js';
import { makeSceneConfig, makeShow, makeFullShow, fakeSceneApi } from './testShow.js';

// 120 BPM: beat = 0,5 s, măsură = 2 s. Scena implicită: 6 beam-uri pe grup → setul de bază front = 0, 2, 3, 5.
const api = () => fakeSceneApi(makeSceneConfig());
const ch = (state, id) => state.find((c) => c.id === id);
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≉ ${b}`);

function colorShow(type = 'build', energyLevel = 'mid') {
  return makeShow({
    sections: [{ type, energyLevel, bars: 8 }],
    cues: [{ fromBar: 1, toBar: 8, group: 'front', effect: 'color', sync: 'free', intensity: 1, color: '#ff0000', params: { transitionBeats: 0 } }],
  });
}

test('color: fade de 1 beat la intrare (N2)', () => {
  const p = createCuePlayer(colorShow(), api());
  near(ch(p.evaluate(2.25), 'fx-front-0').intensity, 0.5, 0.05, 'la jumătatea beat-ului');
  near(ch(p.evaluate(2.5), 'fx-front-0').intensity, 1, 1e-6, 'după un beat');
});

test('culoare: crossfade de 1 beat între două pulse-uri (N1)', () => {
  const show = makeShow({
    sections: [{ type: 'build', energyLevel: 'mid', bars: 8 }],
    cues: [
      { fromBar: 0, toBar: 4, group: 'front', effect: 'pulse', sync: 'beat', color: '#ff0000', params: { decay: 0.3 } },
      { fromBar: 4, toBar: 8, group: 'front', effect: 'pulse', sync: 'beat', color: '#0000ff', params: { decay: 0.3 } },
    ],
  });
  const c = ch(createCuePlayer(show, api()).evaluate(8.25), 'fx-front-0').color;
  assert.ok(c[0] > 0.2 && c[0] < 0.8, `r=${c[0]}`);
  assert.ok(c[2] > 0.2 && c[2] < 0.8, `b=${c[2]}`);
});

test('culoare: tăietură pe primul downbeat al drop-ului (N5)', () => {
  const show = makeShow({
    sections: [{ type: 'build', energyLevel: 'mid', bars: 4 }, { type: 'drop', energyLevel: 'high', bars: 4 }],
    cues: [
      { section: 0, fromBar: 0, toBar: 4, group: 'front', effect: 'pulse', sync: 'beat', color: '#ff0000', params: { decay: 0.3 } },
      { section: 1, fromBar: 0, toBar: 4, group: 'front', effect: 'pulse', sync: 'beat', color: '#0000ff', params: { decay: 0.3 } },
    ],
  });
  const c = ch(createCuePlayer(show, api()).evaluate(8 + 1 / 60), 'fx-front-0').color;
  near(c[0], 0, 1e-6, 'r'); near(c[2], 1, 1e-6, 'b');
});

function strobeShow(rateHz, bpm = 120) {
  return makeShow({
    bpm,
    sections: [{ type: 'drop', energyLevel: 'high', bars: 8 }],
    cues: [{ fromBar: 0, toBar: 8, group: 'floor', effect: 'strobe', sync: 'free', intensity: 1, color: '#ffffff', params: { rateHz } }],
  });
}
function strobeFrames(show, dt, from = 1, frames = 30) {
  const p = createCuePlayer(show, api());
  return Array.from({ length: frames }, (_, k) => ch(p.evaluate(from + k * dt + 0.001, { sampleDt: dt }), 'fx-strobe-0').strobe);
}
const runs = (vals) => vals.reduce((n, v, i) => n + (v > 0 && !(vals[i - 1] > 0) ? 1 : 0), 0);

test('strobe real: fiecare flash = cadru întreg la intensitatea cue-ului', () => {
  const v10 = strobeFrames(strobeShow(10), 1 / 30);
  assert.ok(v10.every((v) => v === 0 || v === 1), `valori între 0 și 1: ${v10}`);
  assert.equal(runs(v10), 10);
  const v15 = strobeFrames(strobeShow(15), 1 / 30);
  assert.ok(v15.every((v) => v === 0 || v === 1), `${v15}`);
  assert.equal(v15.filter((v) => v === 1).length, 15);
});

test('strobe pe cadrele exacte de export (t = k/30): 15 Hz = un cadru aprins, unul stins', () => {
  const p = createCuePlayer(strobeShow(15), api());
  const v = Array.from({ length: 60 }, (_, k) => ch(p.evaluate((30 + k) / 30, { sampleDt: 1 / 30 }), 'fx-strobe-0').strobe);
  assert.equal(v.filter((x) => x === 1).length, 30, `${v}`);
  assert.equal(runs(v), 30);
});

test('strobe la 175 BPM și 15 Hz în export: doar 0 sau 1 (Review Focus 3)', () => {
  const v = strobeFrames(strobeShow(15, 175), 1 / 30, 1, 60);
  assert.ok(v.every((x) => x === 0 || x === 1), `${v}`);
  assert.ok(runs(v) >= 28, `flash-uri: ${runs(v)}`);
});

test('safety forțează simplu', () => {
  const p = createCuePlayer(colorShow(), api(), { safety: true, complexity: 'intens' });
  assert.equal(p.debug(1).complexity, 'simplu');
  assert.equal(createCuePlayer(colorShow(), api()).debug(1).complexity, 'intens'); // implicit
});

test('fascicule extra: în afara setului de bază, stinse pe simplu/mediu, aprinse pe intens', () => {
  const p = createCuePlayer(colorShow(), api());
  for (const [level, want] of [['simplu', 0], ['mediu', 0], ['intens', 1]]) {
    near(ch(p.evaluate(4, { complexity: level }), 'fx-front-1').intensity, want, 1e-6, `extra ${level}`);
    near(ch(p.evaluate(4, { complexity: level }), 'fx-front-0').intensity, 1, 1e-6, `bază ${level}`);
  }
});

test('schimbarea nivelului e instantanee și se vede în evaluate (Review Focus 4)', () => {
  const p = createCuePlayer(colorShow(), api());
  p.setOptions({ complexity: 'simplu' });
  p.update(4);
  near(ch(p.evaluate(4), 'fx-front-1').intensity, 0, 1e-6);
  assert.equal(p.debug().complexity, 'simplu');
  p.setOptions({ complexity: 'intens' });
  p.update(4);
  near(ch(p.evaluate(4), 'fx-front-1').intensity, 1, 1e-6);
});


function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); }

test('determinism: ordinea seek-urilor nu contează', () => {
  const show = makeFullShow();
  const r = rng(7);
  const times = Array.from({ length: 200 }, () => r() * show.durationSec);
  for (const level of ['simplu', 'mediu', 'intens']) {
    const a = createCuePlayer(show, api(), { complexity: level });
    const b = createCuePlayer(show, api(), { complexity: level });
    const sorted = new Map([...times].sort((x, y) => x - y).map((t) => [t, a.evaluate(t)]));
    for (const t of times) assert.deepEqual(b.evaluate(t), sorted.get(t), `${level} t=${t}`);
  }
});

test('show fără downbeats / fără sections nu aruncă (Review Focus 1)', () => {
  const show = { ...makeFullShow(), downbeats: [], sections: [] };
  for (const level of ['simplu', 'mediu', 'intens']) {
    const p = createCuePlayer(show, api(), { complexity: level });
    for (let k = 0; k < 50; k++) p.update((k / 50) * show.durationSec);
    assert.ok(Array.isArray(p.evaluate(10)));
  }
});
