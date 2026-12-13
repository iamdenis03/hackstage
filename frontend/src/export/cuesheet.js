// Export pentru console de lumini: USITT ASCII 3.0 (.asc) din show-ul CURENT (inclusiv cel generat de AI).
// Port 1:1 al lui backend `show_plan.usitt_ascii` (endpoint-ul acela folosește show-ul din reguli); aceeași rotunjire
// „jumătate în sus”, deci același fișier pe același show. Sintaxa: Strand Fact Sheet 8 (1992): linii ≤ 80, „!” = comentariu,
// CHAN 0–100 (canalele nelistate merg la 0), FOLLOWON = cue-ul următor pornește după N secunde.
// Grupurile = canale virtuale 1–5 (fără patch-ul sălii); pulse/sweep/strobe apar doar în TEXT.

export const CUESHEET_FPS = 30;
const CHANNELS = { front: 1, back: 2, sides: 3, floor: 4, screens: 5 };
const LINE = 80;

const r2 = (t) => Math.floor(t * 100 + 0.5) / 100;

export function timecode(t) {
  const frames = Math.floor(t * CUESHEET_FPS + 0.5);
  const m = Math.floor(frames / (60 * CUESHEET_FPS));
  const rest = frames % (60 * CUESHEET_FPS);
  const s = Math.floor(rest / CUESHEET_FPS);
  const f = rest % CUESHEET_FPS;
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(m)}:${p2(s)}.${p2(f)}`;
}

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

function state(show, t) {
  const active = show.cues.filter((c) => c.start <= t && t < c.end);
  const levels = Object.fromEntries(Object.values(CHANNELS).map((ch) => [ch, 0]));
  const dark = new Set();
  for (const c of active) {
    const chans = c.group === 'all' ? Object.values(CHANNELS) : [CHANNELS[c.group]];
    for (const ch of chans) {
      if (c.effect === 'blackout') dark.add(ch);
      else levels[ch] = Math.max(levels[ch], Math.floor(c.intensity * 100 + 0.5));
    }
  }
  for (const ch of dark) levels[ch] = 0;
  return { levels, active };
}

function text(t, section, active) {
  const parts = [...active].sort((a, b) => cmp(a.group, b.group)).map((c) => `${c.group} ${c.effect} ${c.color}`);
  const s = parts.length ? `Text ${timecode(t)} ${section} ${parts.join(', ')}` : `Text ${timecode(t)} ${section} dark`;
  return s.length <= LINE ? s : `${s.slice(0, LINE - 3)}...`;
}

export function usittAscii(show) {
  const types = Object.fromEntries(show.sections.map((s) => [s.id, s.type]));
  const dur = r2(show.durationSec);
  const set = new Set([0]);
  for (const c of show.cues) { set.add(r2(c.start)); set.add(r2(c.end)); }
  const points = [...[...set].sort((a, b) => a - b).filter((t) => t < dur), dur];

  const lines = ['Ident 3:0', 'Manufacturer Hackstage', 'Console Hackstage', 'Clear All',
    `! trackId ${show.trackId}, ${(Math.floor(show.bpm * 10 + 0.5) / 10).toFixed(1)} BPM, ${dur.toFixed(2)} s`,
    '! GO pe cue 1 la start; restul ruleaza singure (Followon).',
    '! Canale virtuale: repatchati-le pe aparatele salii.'];
  for (const [name, ch] of Object.entries(CHANNELS)) lines.push(`Group ${ch}`, `Chan ${ch} 100`, `Text ${name}`);

  const cues = [];
  let prevKey = null;
  for (const t of points) {
    const { levels, active } = state(show, t);
    const key = JSON.stringify([levels, active.map((c) => c.id).sort(cmp)]);
    if (key === prevKey) continue;
    prevKey = key;
    const sec = show.sections.find((s) => s.start <= t && t < s.end);
    cues.push({ t, levels, text: text(t, sec ? types[sec.id] : 'end', active) });
  }

  cues.forEach((c, i) => {
    lines.push(`Cue ${i + 1}`, 'Up 0', 'Down 0');
    const on = Object.entries(c.levels).filter(([, l]) => l > 0).map(([ch, l]) => `${ch} ${l}`);
    if (on.length) lines.push(`Chan ${on.join(' ')}`);
    lines.push(c.text);
    if (i + 1 < cues.length) lines.push(`Followon ${(cues[i + 1].t - c.t).toFixed(2)}`);
  });
  lines.push('EndData');
  if (lines.some((l) => l.length > LINE)) throw new Error('linie USITT peste 80 de caractere');
  return `${lines.join('\r\n')}\r\n`;
}
