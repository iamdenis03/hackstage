// Scene de test pentru fascicule: ?beamtest=<nume>. Nu fac parte din produs (nu trec prin contract).
// Fiecare test: { config, maxBeams, apply(api), animate?(t, api) }.

const STAGE = { width: 36, depth: 18, height: 16 };

function baseConfig(fixtures, extra = {}) {
  return {
    version: '1.0',
    sceneId: 'beam-test',
    stageType: 'festival-main',
    dimensions: STAGE,
    screens: { layout: 'single-center', items: [{ id: 'scr-center', role: 'center', position: [0, 8, 17], size: [16, 9] }] },
    palette: { primary: '#ffffff', secondary: '#1a1a1a', accent: '#ffffff' },
    fixtures,
    haze: { density: 0.45 },
    source: { kind: 'template', templateId: 'festival-main' },
    ...extra,
  };
}

const fx = (id, type, group, position, pan, tilt) => ({ id, type, group, position, pan, tilt });

function setAll(api, colorFor, intensity = 1) {
  let i = 0;
  for (const id of api.fixtures.keys()) api.setFixture(id, { color: colorFor(i++), intensity });
}

function grid(n) {
  const rows = Math.ceil(n / 16);
  const list = [];
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(16, n - r * 16);
    for (let k = 0; k < inRow; k++) {
      const x = -15 + (30 * k) / Math.max(1, inRow - 1);
      list.push(fx(`fx-g${r}-${k}`, 'beam', r % 2 ? 'back' : 'front', [x, 13 - r * 1.5, 14 - r * 3], 0, -30));
    }
  }
  return list;
}

const PALETTE = ['#ff1a1a', '#1a4dff', '#00ffb3', '#ff1ad9', '#ffffff', '#ffb31a'];

function sway(amplitude, speed) {
  return (t, api) => {
    for (const f of api.fixtures.values()) {
      api.setFixture(f.id, {
        pan: f.basePan + amplitude * Math.sin(speed * t + f.index * 0.45),
        tilt: f.baseTilt + amplitude * 0.35 * Math.sin(speed * 0.8 * t + f.index * 0.3),
      });
    }
  };
}

export const BEAM_TESTS = {
  'single-white': {
    config: baseConfig([fx('fx-a', 'beam', 'back', [0, 13, 12], 0, -55)]),
    apply: (api) => setAll(api, () => '#ffffff'),
  },
  'single-red': {
    config: baseConfig([fx('fx-a', 'beam', 'back', [0, 13, 12], 0, -55)]),
    apply: (api) => setAll(api, () => '#ff1a1a'),
  },
  wash: {
    config: baseConfig([fx('fx-a', 'wash', 'back', [0, 13, 12], 0, -65)]),
    apply: (api) => setAll(api, () => '#ffffff'),
  },
  spot: {
    config: baseConfig([fx('fx-a', 'spot', 'back', [-5, 13, 12], 15, -60), fx('fx-b', 'spot', 'back', [5, 13, 12], -15, -60)]),
    apply: (api) => setAll(api, () => '#ffffff'),
  },
  crossing: {
    config: baseConfig([
      fx('fx-a', 'beam', 'back', [-8, 13, 12], 30, -40),
      fx('fx-b', 'beam', 'back', [8, 13, 12], -30, -40),
    ]),
    apply: (api) => setAll(api, () => '#ffffff'),
  },
  colors: {
    config: baseConfig([
      fx('fx-a', 'beam', 'back', [-9, 13, 12], 35, -35),
      fx('fx-b', 'beam', 'back', [-3, 13, 12], 12, -40),
      fx('fx-c', 'beam', 'back', [3, 13, 12], -12, -40),
      fx('fx-d', 'beam', 'back', [9, 13, 12], -35, -35),
    ]),
    apply: (api) => setAll(api, (i) => PALETTE[i % 4]),
  },
  fan8: {
    config: baseConfig(Array.from({ length: 8 }, (_, k) => fx(`fx-f${k}`, 'beam', 'back', [-1.75 + k * 0.5, 13, 12], -49 + k * 14, -20))),
    apply: (api) => setAll(api, () => '#ffffff'),
  },
  moving: {
    config: baseConfig(Array.from({ length: 8 }, (_, k) => fx(`fx-m${k}`, 'beam', 'back', [-14 + k * 4, 13, 12], 0, -45))),
    apply: (api) => setAll(api, (i) => (i % 2 ? '#1a4dff' : '#ff1ad9')),
    animate: sway(28, 0.9),
  },
  n16: { config: baseConfig(grid(16)), maxBeams: 64, apply: (api) => setAll(api, (i) => PALETTE[i % 3]), animate: sway(20, 0.6) },
  n32: { config: baseConfig(grid(32)), maxBeams: 64, apply: (api) => setAll(api, (i) => PALETTE[i % 3]), animate: sway(20, 0.6) },
  n64: { config: baseConfig(grid(64)), maxBeams: 64, apply: (api) => setAll(api, (i) => PALETTE[i % 3]), animate: sway(20, 0.6) },
};
