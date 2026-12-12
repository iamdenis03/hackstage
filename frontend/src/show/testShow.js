// Ajutoare pentru teste și pentru scripts/verify-show.mjs: scenă și show sintetice, sceneApi fals (fără WebGL).
// Nu se importă din main.js (nu intră în bundle).
import * as THREE from 'three';

// Beam-uri front/back simetrice pe x, 2 wash (sides), 2 strobe (floor), ecrane stânga/centru/dreapta (sau doar centru).
export function makeSceneConfig({ beamsPerGroup = 6, screens = 3 } = {}) {
  const xs = (n) => Array.from({ length: n }, (_, i) => (n === 1 ? 0 : -8 + (16 * i) / (n - 1)));
  const fixtures = [];
  xs(beamsPerGroup).forEach((x, i) => fixtures.push({ id: `fx-front-${i}`, type: 'beam', group: 'front', position: [x, 0.5, 0.5], pan: 0, tilt: 30 }));
  xs(beamsPerGroup).forEach((x, i) => fixtures.push({ id: `fx-back-${i}`, type: 'beam', group: 'back', position: [x, 8, 8], pan: 0, tilt: -20 }));
  [-1, 1].forEach((sx, i) => fixtures.push({ id: `fx-side-${i}`, type: 'wash', group: 'sides', position: [sx * 9, 5, 5], pan: -90 * sx, tilt: -10 }));
  [-1, 1].forEach((sx, i) => fixtures.push({ id: `fx-strobe-${i}`, type: 'strobe', group: 'floor', position: [sx * 4, 0.2, 2], pan: 0, tilt: 10 }));
  const items = screens === 1
    ? [{ id: 'scr-center', role: 'center', position: [0, 5, 9], size: [8, 6] }]
    : [{ id: 'scr-left', role: 'side-left', position: [-8, 5, 9], size: [3, 6] },
      { id: 'scr-center', role: 'center', position: [0, 5, 9], size: [8, 6] },
      { id: 'scr-right', role: 'side-right', position: [8, 5, 9], size: [3, 6] }];
  return { fixtures, screens: { items }, palette: { primary: '#ff0000', secondary: '#1a1a1a', accent: '#ffffff' } };
}

// Aceleași câmpuri pe care cuePlayer le citește din buildScene (fixtures + screens), fără randare.
export function fakeSceneApi(sceneConfig) {
  const base = new THREE.Color(sceneConfig.palette?.primary ?? '#ffffff');
  const fixtures = new Map();
  for (const f of sceneConfig.fixtures) {
    fixtures.set(f.id, {
      id: f.id, type: f.type, group: f.group, basePan: f.pan, baseTilt: f.tilt, position: f.position,
      baseColor: base.clone(), state: { color: base.clone() },
    });
  }
  const screens = new Map();
  for (const s of sceneConfig.screens?.items ?? []) {
    screens.set(s.id, { position: new THREE.Vector3(...s.position), userData: { baseColor: new THREE.Color(sceneConfig.palette?.secondary ?? '#202838') } });
  }
  return { fixtures, screens, setFixture() {}, setScreen() {} };
}

// Show sintetic: beat-uri de la 0, downbeat la fiecare 4 beat-uri. sections[i] = {type, energyLevel, bars} consecutive;
// cues[j] = {section, fromBar, toBar, group, effect, sync, intensity, color, params} (măsuri relative la secțiune).
export function makeShow({ bpm = 120, sections, cues = [] }) {
  const beat = 60 / bpm;
  const bar = 4 * beat;
  const totalBars = sections.reduce((a, s) => a + s.bars, 0);
  const beats = Array.from({ length: totalBars * 4 + 1 }, (_, i) => +(i * beat).toFixed(6));
  const downbeats = beats.filter((_, i) => i % 4 === 0);
  let b0 = 0;
  const secs = sections.map((s, i) => {
    const out = { id: `sec-${i}`, type: s.type, start: b0 * bar, end: (b0 + s.bars) * bar, energyLevel: s.energyLevel, startBar: b0 };
    b0 += s.bars;
    return out;
  });
  const outCues = cues.map((c, j) => {
    const s = secs[c.section ?? 0];
    return {
      id: `cue-${j}`, sectionId: s.id, start: (s.startBar + c.fromBar) * bar, end: (s.startBar + c.toBar) * bar,
      group: c.group, effect: c.effect, sync: c.sync ?? 'beat', intensity: c.intensity ?? 1, color: c.color ?? '#ff0000',
      params: c.params ?? {},
    };
  });
  return {
    version: '1.0', trackId: 'test', durationSec: totalBars * bar, bpm, beats, downbeats,
    energy: { rateHz: 10, values: [] },
    sections: secs.map(({ startBar, ...s }) => s),
    cues: outCues, generator: { kind: 'rules' },
  };
}

// Show complet cu toate efectele (intro low, build mid cu blackout la final, drop high cu strobe pe a doua frază, breakdown low).
export function makeFullShow() {
  return makeShow({
    bpm: 128,
    sections: [{ type: 'intro', energyLevel: 'low', bars: 8 }, { type: 'build', energyLevel: 'mid', bars: 8 },
      { type: 'drop', energyLevel: 'high', bars: 16 }, { type: 'breakdown', energyLevel: 'low', bars: 8 }],
    cues: [
      { section: 0, fromBar: 0, toBar: 8, group: 'back', effect: 'color', sync: 'free', intensity: 0.3, color: '#ff0000', params: { transitionBeats: 8 } },
      { section: 0, fromBar: 0, toBar: 8, group: 'back', effect: 'sweep', sync: 'free', intensity: 0.4, color: '#ffffff', params: { range: 40, phaseSpread: 0.3, speed: 1 } },
      { section: 1, fromBar: 0, toBar: 8, group: 'front', effect: 'pulse', sync: 'beat', color: '#ff0000', params: { decay: 0.25 } },
      { section: 1, fromBar: 0, toBar: 8, group: 'back', effect: 'sweep', sync: 'downbeat', intensity: 0.6, color: '#ffffff', params: { range: 60, phaseSpread: 0.25, speed: 1 } },
      { section: 1, fromBar: 7.75, toBar: 8, group: 'all', effect: 'blackout', sync: 'free', params: {} },
      { section: 2, fromBar: 0, toBar: 16, group: 'front', effect: 'pulse', sync: 'beat', color: '#ff0000', params: { decay: 0.15 } },
      { section: 2, fromBar: 0, toBar: 8, group: 'back', effect: 'sweep', sync: 'beat', intensity: 0.9, color: '#00ffff', params: { range: 90, phaseSpread: 0.2, speed: 2 } },
      { section: 2, fromBar: 8, toBar: 16, group: 'back', effect: 'sweep', sync: 'beat', intensity: 0.9, color: '#ffffff', params: { range: 90, phaseSpread: 0.2, speed: 1 } },
      { section: 2, fromBar: 8, toBar: 16, group: 'floor', effect: 'strobe', sync: 'free', intensity: 0.8, color: '#ffffff', params: { rateHz: 8 } },
      { section: 2, fromBar: 0, toBar: 16, group: 'screens', effect: 'pulse', sync: 'downbeat', intensity: 0.9, color: '#ff0000', params: { decay: 0.4 } },
      { section: 3, fromBar: 0, toBar: 8, group: 'sides', effect: 'color', sync: 'free', intensity: 0.25, color: '#00ffff', params: { transitionBeats: 8 } },
    ],
  });
}
