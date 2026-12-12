// Cue sheet CSV din show-ul CURENT (cel care rulează în scenă, inclusiv cel generat de AI).
// Același format ca backend `show_plan.cue_sheet_csv` (endpoint-ul acela folosește mereu show-ul din reguli):
// timecode_in,timecode_out,start_s,end_s,section,group,effect,sync,color,intensity + o coloană pe parametru
// (goală dacă efectul nu-l are) — timecode mm:ss.ff la 30 fps. Ordinea parametrilor = PARAM_SPEC din show_plan.py.

export const CUESHEET_FPS = 30;
const PARAMS = ['decay', 'rateHz', 'range', 'phaseSpread', 'speed', 'transitionBeats'];
const HEADER = ['timecode_in', 'timecode_out', 'start_s', 'end_s', 'section', 'group', 'effect', 'sync', 'color',
  'intensity', ...PARAMS];

export function timecode(t) {
  const frames = Math.round(t * CUESHEET_FPS);
  const m = Math.floor(frames / (60 * CUESHEET_FPS));
  const rest = frames % (60 * CUESHEET_FPS);
  const s = Math.floor(rest / CUESHEET_FPS);
  const f = rest % CUESHEET_FPS;
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(m)}:${p2(s)}.${p2(f)}`;
}

// Ca `csv.writer` din Python (QUOTE_MINIMAL): ghilimele doar dacă e nevoie, cu "" pentru ghilimele.
function field(v) {
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

// Ca `f"{v:g}"` din Python pentru numere (8.0 → 8), restul ca text.
const paramValue = (v) => (v === undefined ? '' : String(v));

export function cueSheetCsv(show) {
  const types = Object.fromEntries((show.sections ?? []).map((s) => [s.id, s.type]));
  const cues = [...(show.cues ?? [])].sort((a, b) =>
    a.start - b.start || (a.group < b.group ? -1 : a.group > b.group ? 1 : 0));
  const rows = [HEADER];
  for (const c of cues) {
    rows.push([
      timecode(c.start), timecode(c.end), Number(c.start).toFixed(3), Number(c.end).toFixed(3),
      types[c.sectionId] ?? '', c.group, c.effect, c.sync, c.color, Number(c.intensity).toFixed(2),
      ...PARAMS.map((k) => paramValue(c.params?.[k])),
    ]);
  }
  return rows.map((r) => r.map(field).join(',')).join('\n') + '\n';
}
