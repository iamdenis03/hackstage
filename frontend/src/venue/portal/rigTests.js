// Teste TEMPORARE de rig (`?venue=portal&lights=…`): stări statice, aplicate direct prin setFixture, ca să
// verificăm plasarea, montajul și alinierea optică (fascicul ↔ lentilă ↔ cap). Nu e coregrafie de show și nu
// trece prin cue player; `lights=show` pornește show-ul normal. Strobe-urile: lumină continuă, slabă, fără flash.

export const RIG_TESTS = [
  'off', 'all',
  // grupuri
  'portal', 'wing_left', 'wing_right', 'wings', 'front', 'portal_wash', 'tower_strobes', 'front_strobes',
  // formații simple (statice)
  'radial', 'fan', 'columns', 'cross', 'washup',
];

export function applyRigTest(name, sceneApi) {
  const fx = [...sceneApi.fixtures.values()];
  const on = new Map();
  const set = (tag, patch = () => ({})) => {
    for (const e of fx) {
      if (tag !== 'all' && !e.tags.includes(tag)) continue;
      on.set(e.id, { intensity: e.type === 'strobe' ? 0.45 : 0.55, color: '#ffffff', pan: e.basePan, tilt: e.baseTilt, ...patch(e) });
    }
  };
  const side = (e) => Math.sign(e.position[0]);
  // poziția relativă pe rând (0 = spre centru, 1 = spre exterior), pe zonă
  const spread = new Map();
  for (const e of fx) {
    const r = spread.get(e.zone) ?? [Infinity, -Infinity];
    spread.set(e.zone, [Math.min(r[0], Math.abs(e.position[0])), Math.max(r[1], Math.abs(e.position[0]))]);
  }
  const u = (e) => { const [a, b] = spread.get(e.zone); return b > a ? (Math.abs(e.position[0]) - a) / (b - a) : 0; };

  switch (name) {
    case 'off': break;
    case 'radial': set('portal', () => ({ tilt: 30, color: '#d8ecff', intensity: 0.7 })); break; // soare: raze radiale
    case 'fan': set('wings', (e) => ({ pan: side(e) * (6 + 40 * u(e)), tilt: 38 + 7 * Number(e.zone.slice(-1)), color: '#ff2f6a', intensity: 0.65 })); break;
    case 'columns': set('front', () => ({ pan: 0, tilt: 88, color: '#ffffff', intensity: 0.7 })); break;
    case 'cross':
      set('front', (e) => ({ pan: -side(e) * 28, tilt: 58, color: '#3ec8ff', intensity: 0.7 }));
      set('wing_level_1', (e) => ({ pan: -side(e) * 24, tilt: 42, color: '#ff3fb0', intensity: 0.7 }));
      break;
    case 'washup': set('portal_wash', () => ({ color: '#ff7a2a', intensity: 0.85 })); break;
    default: set(name); // un grup / o zonă (tag) sau 'all'
  }
  for (const e of fx) sceneApi.setFixture(e.id, on.get(e.id) ?? { intensity: 0, pan: e.basePan, tilt: e.baseTilt });
  // fasciculele volumetrice (max 24) merg întâi la corpurile testate
  sceneApi.setBeamPreference(on.size ? (e) => on.has(e.id) : null);
  return on.size;
}
