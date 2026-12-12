import test from 'node:test';
import assert from 'node:assert/strict';
import { createCuePlayer } from './cuePlayer.js';
import { makeSceneConfig, makeShow, makeFullShow, fakeSceneApi } from './testShow.js';
import { chaseStep, chaseSteps, pickIndex, blockForLevel, CHASE_PATTERNS, baseBeamSet } from './layers.js';
import { findJumps } from './smoothness.js';

// 120 BPM: beat 0,5 s, măsură 2 s, bloc (4 măsuri) 8 s. 12 beam-uri pe grup → x crescător = index (fx-front-k, rang k).
const scene12 = makeSceneConfig({ beamsPerGroup: 12 });
const api = (cfg = scene12) => fakeSceneApi(cfg);
const ch = (state, id) => state.find((c) => c.id === id);
const base12 = baseBeamSet(scene12.fixtures.map((f) => ({ type: f.type, group: f.group, position: f.position })));
const frontBase = Array.from({ length: 12 }, (_, k) => k).filter((k) => base12[k] === 1);
const litFront = (state, ks, thr = 0.5) => ks.filter((k) => ch(state, `fx-front-${k}`).intensity > thr);

function pulseShow({ bpm = 120, energyLevel = 'high', sync = 'beat', decay = 0.15, bars = 8, extra = [] } = {}) {
  return makeShow({
    bpm,
    sections: [{ type: energyLevel === 'low' ? 'intro' : 'drop', energyLevel, bars }],
    cues: [{ fromBar: 0, toBar: bars, group: 'front', effect: 'pulse', sync, color: '#ff0000', params: { decay } }, ...extra],
  });
}

test('chase pe beat (mediu, high): la fiecare beat se aprinde doar treapta așteptată', () => {
  const p = createCuePlayer(pulseShow(), api(), { complexity: 'mediu' });
  for (let j = 0; j < 32; j++) {
    const block = Math.floor(j / 16);
    const pat = CHASE_PATTERNS[pickIndex('sec-0', blockForLevel(block, 'mediu'), 5)];
    const want = frontBase.filter((k) => chaseStep(pat, k, 12) === j % chaseSteps(pat, 12));
    assert.deepEqual(litFront(p.evaluate(j * 0.5 + 0.01), frontBase), want, `beat ${j} ${pat}`);
  }
});

test('chase pe downbeat: pași doar pe downbeat', () => {
  const p = createCuePlayer(pulseShow({ sync: 'downbeat' }), api(), { complexity: 'mediu' });
  for (let j = 0; j < 32; j++) {
    const lit = litFront(p.evaluate(j * 0.5 + 0.01), frontBase);
    if (j % 4 !== 0) assert.deepEqual(lit, [], `beat ${j}`);
    else assert.ok(lit.length > 0 && lit.length < frontBase.length, `downbeat ${j}: ${lit}`);
  }
});

test('simplu: pulse la unison', () => {
  const p = createCuePlayer(pulseShow(), api(), { complexity: 'simplu' });
  for (let j = 0; j < 16; j++) assert.deepEqual(litFront(p.evaluate(j * 0.5 + 0.01), frontBase), frontBase, `beat ${j}`);
});

test('subdivision: intens/high la 128 BPM pas pe half-beat; la 150 BPM nu', () => {
  for (const [bpm, want] of [[128, true], [150, false]]) {
    const p = createCuePlayer(pulseShow({ bpm, decay: 0.1 }), api(), { complexity: 'intens' });
    const half = 30 / bpm;
    const anyHalf = [1, 3, 5, 7, 9, 11].some((j) => litFront(p.evaluate(j * half + 0.01), [...Array(12).keys()]).length > 0);
    assert.equal(anyHalf, want, `bpm ${bpm}`);
  }
});

test('low energy: fără chase, chiar pe intens', () => {
  const p = createCuePlayer(pulseShow({ energyLevel: 'low' }), api(), { complexity: 'intens' });
  for (let j = 0; j < 8; j++) assert.equal(litFront(p.evaluate(j * 0.5 + 0.01), [...Array(12).keys()]).length, 12, `beat ${j}`);
});

test('grup cu < 3 corpuri și un singur ecran: unison, fără excepții (Review Focus 2)', () => {
  const cfg = makeSceneConfig({ beamsPerGroup: 2, screens: 1 });
  const show = pulseShow({ extra: [{ fromBar: 0, toBar: 8, group: 'screens', effect: 'pulse', sync: 'beat', color: '#ff0000', params: { decay: 0.15 } }] });
  for (const level of ['mediu', 'intens']) {
    const p = createCuePlayer(show, api(cfg), { complexity: level });
    for (let j = 0; j < 8; j++) {
      const s = p.evaluate(j * 0.5 + 0.01);
      assert.equal(litFront(s, [0, 1]).length, 2, `${level} beat ${j}`);
      assert.ok(ch(s, 'scr-center').intensity > 0.3, `${level} ecran beat ${j}`);
    }
  }
});

test('motion2d: tilt pe mediu între 5° și 17° față de baseTilt; pe simplu ≤ 2° (repaus)', () => {
  const show = makeShow({
    sections: [{ type: 'drop', energyLevel: 'high', bars: 8 }],
    cues: [{ fromBar: 0, toBar: 8, group: 'back', effect: 'sweep', sync: 'free', intensity: 0.8, color: '#ffffff', params: { range: 60, phaseSpread: 0.2, speed: 1 } }],
  });
  const dev = (level) => {
    const p = createCuePlayer(show, api(), { complexity: level });
    let mx = 0;
    for (let t = 2; t < 6; t += 1 / 30) mx = Math.max(mx, Math.abs(ch(p.evaluate(t), 'fx-back-0').tilt - -20));
    return mx;
  };
  const m = dev('mediu');
  assert.ok(m >= 5 && m <= 17, `mediu ${m}`);
  assert.ok(dev('simplu') <= 2.01, `simplu ${dev('simplu')}`);
});

function burstShow() {
  return makeShow({
    sections: [{ type: 'drop', energyLevel: 'high', bars: 16 }],
    cues: [
      { fromBar: 0, toBar: 16, group: 'front', effect: 'pulse', sync: 'beat', color: '#ff0000', params: { decay: 0.15 } },
      { fromBar: 8, toBar: 16, group: 'floor', effect: 'strobe', sync: 'free', intensity: 1, color: '#ffffff', params: { rateHz: 8 } },
    ],
  });
}
const frames = (from, to) => Array.from({ length: Math.round((to - from) * 30) }, (_, k) => from + k / 30);

test('bursts: beam-uri cu strobe doar în ultima măsură a blocului, doar pe intens/high', () => {
  const p = createCuePlayer(burstShow(), api(), { complexity: 'intens' });
  const at = (t) => ch(p.evaluate(t, { sampleDt: 1 / 30 }), 'fx-front-0');
  assert.ok(frames(22, 24).some((t) => at(t).strobe === 1 && at(t).color.every((c) => c > 0.99)), 'măsura 11 (ultima din bloc)');
  assert.ok(frames(16, 18).every((t) => at(t).strobe === 0), 'măsura 8 (prima din bloc)');
  assert.ok(frames(6, 8).every((t) => at(t).strobe === 0), 'măsura 3: fără cue de strobe');
  const pm = createCuePlayer(burstShow(), api(), { complexity: 'mediu' });
  assert.ok(frames(22, 24).every((t) => ch(pm.evaluate(t, { sampleDt: 1 / 30 }), 'fx-front-0').strobe === 0), 'mediu');
});

test('regula prompt-ului: secțiune fără strobe în plan → strobe 0 pe toate canalele, pe toate nivelurile', () => {
  for (const level of ['simplu', 'mediu', 'intens']) {
    const p = createCuePlayer(pulseShow({ bars: 16 }), api(), { complexity: level });
    for (const t of frames(0, 32).filter((_, i) => i % 3 === 0)) {
      assert.ok(p.evaluate(t, { sampleDt: 1 / 30 }).every((c) => c.strobe === 0), `${level} t=${t}`);
    }
  }
});

test('colorSplit: intens = corpurile pare/impare în roșu/cyan; mediu = toate roșii', () => {
  const show = pulseShow({ extra: [{ fromBar: 0, toBar: 8, group: 'back', effect: 'sweep', sync: 'beat', intensity: 0.8, color: '#00ffff', params: { range: 60, phaseSpread: 0.2, speed: 1 } }] });
  const isRed = (c) => c[0] > 0.99 && c[1] < 0.01 && c[2] < 0.01;
  const isCyan = (c) => c[0] < 0.01 && c[1] > 0.99 && c[2] > 0.99;
  const si = createCuePlayer(show, api(), { complexity: 'intens' }).evaluate(1.0);
  assert.ok(isCyan(ch(si, 'fx-front-0').color), `k=0 ${ch(si, 'fx-front-0').color}`);
  assert.ok(isRed(ch(si, 'fx-front-1').color), `k=1 ${ch(si, 'fx-front-1').color}`);
  const sm = createCuePlayer(show, api(), { complexity: 'mediu' }).evaluate(1.0);
  for (let k = 0; k < 12; k++) assert.ok(isRed(ch(sm, `fx-front-${k}`).color), `mediu k=${k}`);
});

test('netezime: findJumps gol pe un show complet, pe toate cele 3 niveluri', () => {
  const show = makeFullShow();
  for (const level of ['simplu', 'mediu', 'intens']) {
    const p = createCuePlayer(show, api());
    const jumps = findJumps(p, { from: 0, to: show.durationSec, complexity: level });
    assert.deepEqual(jumps.slice(0, 5), [], `${level}: ${jumps.length} salturi`);
  }
});

test('netezime: pulse care se termină fără nimic dedesubt se estompează spre culoarea de bază', () => {
  const show = makeShow({
    sections: [{ type: 'build', energyLevel: 'mid', bars: 8 }],
    cues: [{ fromBar: 0, toBar: 4, group: 'front', effect: 'pulse', sync: 'beat', color: '#0000ff', params: { decay: 0.2 } }],
  });
  for (const level of ['simplu', 'intens']) {
    assert.deepEqual(findJumps(createCuePlayer(show, api()), { complexity: level }).slice(0, 3), [], level);
  }
});

test('netezime: cue nou peste un split de culoare pornește din culoarea afișată (Intens)', () => {
  const show = makeShow({
    sections: [{ type: 'build', energyLevel: 'mid', bars: 8 }],
    cues: [
      { fromBar: 0, toBar: 8, group: 'all', effect: 'pulse', sync: 'beat', color: '#ffc21a', params: { decay: 0.2 } },
      { fromBar: 0, toBar: 8, group: 'back', effect: 'sweep', sync: 'free', intensity: 0.5, color: '#ff2bd6', params: { range: 40, phaseSpread: 0.2, speed: 0.5 } },
      { fromBar: 6, toBar: 8, group: 'all', effect: 'pulse', sync: 'beat', color: '#ff2bd6', params: { decay: 0.2 } },
    ],
  });
  assert.deepEqual(findJumps(createCuePlayer(show, api()), { complexity: 'intens' }).slice(0, 3), []);
});

test('netezime: două cue-uri care se termină deodată — estomparea pornește din cel afișat', () => {
  const show = makeShow({
    sections: [{ type: 'drop', energyLevel: 'high', bars: 4 }, { type: 'breakdown', energyLevel: 'low', bars: 4 }],
    cues: [
      { section: 0, fromBar: 0, toBar: 4, group: 'all', effect: 'pulse', sync: 'beat', intensity: 1, color: '#ffc21a', params: { decay: 0.2 } },
      { section: 0, fromBar: 0, toBar: 4, group: 'back', effect: 'sweep', sync: 'beat', intensity: 0.5, color: '#1f4bff', params: { range: 40, phaseSpread: 0.2, speed: 1 } },
    ],
  });
  assert.deepEqual(findJumps(createCuePlayer(show, api()), { complexity: 'simplu' }).slice(0, 3), []);
});

test('N2 pentru sweep: nivelul unui sweep free intră și iese în 1 beat', () => {
  const show = makeShow({
    sections: [{ type: 'build', energyLevel: 'mid', bars: 8 }],
    cues: [{ fromBar: 1, toBar: 4, group: 'back', effect: 'sweep', sync: 'free', intensity: 0.9, color: '#ffffff', params: { range: 40, phaseSpread: 0.2, speed: 0.5 } }],
  });
  const p = createCuePlayer(show, api());
  const lvl = (t) => ch(p.evaluate(t), 'fx-back-0').intensity;
  assert.ok(Math.abs(lvl(2.25) - 0.45) <= 0.05, `intrare ${lvl(2.25)}`);
  assert.ok(Math.abs(lvl(7.75) - 0.45) <= 0.05, `ieșire ${lvl(7.75)}`);
  assert.deepEqual(findJumps(p, { complexity: 'simplu' }).slice(0, 3), []);
});

test('N2 la continuare: două cue-uri color/sweep lipite pe aceleași corpuri nu fac „gaură”', () => {
  const show = makeShow({
    sections: [{ type: 'build', energyLevel: 'mid', bars: 8 }],
    cues: [
      { fromBar: 0, toBar: 4, group: 'front', effect: 'color', sync: 'free', intensity: 1, color: '#ff0000', params: { transitionBeats: 0 } },
      { fromBar: 4, toBar: 8, group: 'front', effect: 'color', sync: 'free', intensity: 1, color: '#0000ff', params: { transitionBeats: 0 } },
      { fromBar: 0, toBar: 4, group: 'back', effect: 'sweep', sync: 'free', intensity: 0.8, color: '#ffffff', params: { range: 40, phaseSpread: 0.2, speed: 0.5 } },
      { fromBar: 4, toBar: 8, group: 'back', effect: 'sweep', sync: 'free', intensity: 0.8, color: '#ffffff', params: { range: 40, phaseSpread: 0.2, speed: 1 } },
    ],
  });
  const s = createCuePlayer(show, api()).evaluate(8.25);
  assert.ok(ch(s, 'fx-front-0').intensity > 0.99, `color ${ch(s, 'fx-front-0').intensity}`);
  assert.ok(ch(s, 'fx-back-0').intensity > 0.79, `sweep ${ch(s, 'fx-back-0').intensity}`);
});

test('findJumps prinde un salt de intensitate pe o sursă constantă', () => {
  const show = makeShow({
    sections: [{ type: 'drop', energyLevel: 'high', bars: 2 }, { type: 'build', energyLevel: 'mid', bars: 6 }],
    cues: [{ section: 1, fromBar: 0, toBar: 6, group: 'front', effect: 'color', sync: 'free', intensity: 1, color: '#ff0000', params: { transitionBeats: 0 } }],
  });
  const p = createCuePlayer(show, api());
  const strictP = createCuePlayer(show, api(), { mode: 'strict' });
  assert.ok(findJumps(strictP, { complexity: 'intens' }).some((j) => j.kind === 'level'), 'strict sare (fără fade)');
  assert.deepEqual(findJumps(p, { complexity: 'intens' }).filter((j) => j.kind === 'level'), []);
});
