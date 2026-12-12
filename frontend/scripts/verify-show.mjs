// Verificarea unui show real pe cele 3 niveluri de complexitate (fără browser):
//   node scripts/verify-show.mjs <show.json | generate-show.response.*.json> <scene-config.json>
// Tipărește, pe nivel: salturile găsite (findJumps, 60 fps, pe tot show-ul), cadrele cu strobe pe beam-uri și câte
// beam-uri se aprind cel puțin o dată. Exit 1 dacă găsește salturi.
import { readFileSync } from 'node:fs';
import { createCuePlayer } from '../src/show/cuePlayer.js';
import { fakeSceneApi } from '../src/show/testShow.js';
import { findJumps } from '../src/show/smoothness.js';
import { LEVELS } from '../src/show/layers.js';

const [showPath, scenePath] = process.argv.slice(2);
if (!showPath || !scenePath) {
  console.error('folosire: node scripts/verify-show.mjs <show.json> <scene-config.json>');
  process.exit(2);
}
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const rawShow = read(showPath);
const show = rawShow.showCues ?? rawShow;
const rawScene = read(scenePath);
const scene = rawScene.sceneConfig ?? rawScene;

const FPS = 60;
let failed = false;
console.log(`${show.trackId} · ${show.bpm} BPM · ${show.durationSec.toFixed(1)} s · ${show.cues.length} cue-uri · prompt: ${show.generator?.prompt ?? '—'}`);
for (const level of LEVELS) {
  const player = createCuePlayer(show, fakeSceneApi(scene), { complexity: level });
  const jumps = findJumps(player, { from: 0, to: show.durationSec, fps: FPS, complexity: level });
  const beams = player.channels.map((c, i) => (c.type === 'beam' ? i : -1)).filter((i) => i >= 0);
  const lit = new Set();
  let strobeFrames = 0;
  for (let t = 0; t <= show.durationSec; t += 1 / FPS) {
    const st = player.evaluate(t, { sampleDt: 1 / FPS });
    if (beams.some((i) => st[i].strobe > 0)) strobeFrames++;
    for (const i of beams) if (st[i].intensity > player.options.baseline + 0.05) lit.add(i);
  }
  console.log(`${level.padEnd(6)}  salturi ${String(jumps.length).padStart(4)}  ·  cadre cu strobe pe beam-uri ${String(strobeFrames).padStart(5)}  ·  beam-uri aprinse ${lit.size}/${beams.length}`);
  for (const j of jumps.slice(0, 5)) console.log(`        ${j.kind} ${j.id} la ${j.t.toFixed(3)} s (Δ ${j.delta.toFixed(3)})`);
  if (jumps.length) failed = true;
}
process.exit(failed ? 1 : 0);
