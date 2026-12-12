// Cue sheet CSV din show-ul CURENT (cel care rulează în scenă, inclusiv cel generat de AI).
// Același format ca backend `show_plan.cue_sheet_csv` (endpoint-ul acela folosește mereu show-ul din reguli):
// timecode_in,timecode_out,section,group,effect,sync,color,intensity,params  — timecode mm:ss.ff la 30 fps.

export const CUESHEET_FPS = 30;
const HEADER = ['timecode_in', 'timecode_out', 'section', 'group', 'effect', 'sync', 'color', 'intensity', 'params'];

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

// Valorile booleene ca în Python (True/False), restul ca text.
const paramValue = (v) => (v === true ? 'True' : v === false ? 'False' : String(v));

export function cueSheetCsv(show) {
  const types = Object.fromEntries((show.sections ?? []).map((s) => [s.id, s.type]));
  const cues = [...(show.cues ?? [])].sort((a, b) =>
    a.start - b.start || (a.group < b.group ? -1 : a.group > b.group ? 1 : 0));
  const rows = [HEADER];
  for (const c of cues) {
    rows.push([
      timecode(c.start), timecode(c.end), types[c.sectionId] ?? '', c.group, c.effect, c.sync, c.color,
      Number(c.intensity).toFixed(2),
      Object.entries(c.params ?? {}).map(([k, v]) => `${k}=${paramValue(v)}`).join(';'),
    ]);
  }
  return rows.map((r) => r.map(field).join(',')).join('\n') + '\n';
}
