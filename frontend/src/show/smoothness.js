// Verificarea de netezime (spec §2): caută salturi între cadre consecutive, pe fiecare canal.
// - pan/tilt: un salt = o schimbare bruscă de viteză (diferența a doua > maxDegPerFrame). O mișcare rapidă dar
//   continuă (sweep de 2 cicluri/măsură) nu e salt; o poziție care sare, da.
// - culoare: diferența RGB liniar între două cadre > maxColorPerFrame (crossfade-ul de 1 beat dă ~0,05).
// - nivel: diferența de intensitate > maxLevelPerFrame, doar pe canalele fără sursă pe grilă (pulse, sweep pe beat)
//   activă în cadrul curent sau anterior: atacurile de puls sunt intenționate, nivelul constant nu are voie să sară.
// Se ignoră cadrele la ±1,5 cadre de tăieturile permise (N5): blackout start/end, startul unui drop, strobe
// start/end, plus canalele cu strobe în cadrul curent sau anterior.
export function findJumps(player, { from = 0, to, fps = 60, complexity, maxDegPerFrame = 4, maxColorPerFrame = 0.2, maxLevelPerFrame = 0.2 } = {}) {
  const dt = 1 / fps;
  const cuts = [];
  for (const c of player.cues) if (c.effect === 'blackout' || c.effect === 'strobe') cuts.push(c.start, c.end);
  for (const s of player.show?.sections ?? []) if (s.type === 'drop') cuts.push(s.start);
  const nearCut = (t) => cuts.some((c) => Math.abs(c - t) <= 1.5 * dt);
  const gridded = player.cues.filter((c) => c.grid && (c.effect === 'pulse' || c.effect === 'sweep'));
  const pulsed = (i, t) => gridded.some((c) => c.start - 2 * dt <= t && t < c.end + 2 * dt && c.targets.preview.includes(i));
  const end = to ?? player.show?.durationSec ?? from;
  const jumps = [];
  let prev = null;
  let prevVel = null;
  for (let k = 0; from + k * dt <= end; k++) {
    const t = from + k * dt;
    const st = player.evaluate(t, { complexity, sampleDt: dt });
    const vel = st.map((c, i) => (prev ? [c.pan - prev[i].pan, c.tilt - prev[i].tilt] : [0, 0]));
    if (prev && !nearCut(t)) {
      st.forEach((c, i) => {
        if (prevVel) {
          for (const [j, kind] of [[0, 'pan'], [1, 'tilt']]) {
            const acc = Math.abs(vel[i][j] - prevVel[i][j]);
            if (acc > maxDegPerFrame) jumps.push({ t, id: c.id, kind, delta: acc });
          }
        }
        if (c.strobe > 0 || prev[i].strobe > 0) return;
        const dc = Math.max(...c.color.map((v, j) => Math.abs(v - prev[i].color[j])));
        if (dc > maxColorPerFrame) jumps.push({ t, id: c.id, kind: 'color', delta: dc });
        const dl = Math.abs(c.intensity - prev[i].intensity);
        if (dl > maxLevelPerFrame && !pulsed(i, t)) jumps.push({ t, id: c.id, kind: 'level', delta: dl });
      });
    }
    prev = st;
    prevVel = nearCut(t) ? null : vel;
  }
  return jumps;
}
