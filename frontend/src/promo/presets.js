// Preseturi de stil de lumini pe gen (Show Promo). Fiecare = un brief pentru /api/generate-show (același LLM,
// același vocabular închis). Nu ating contractul: presetul e doar textul promptului.
// Cache-ul backend-ului e pe sha1(trackId + prompt), deci același preset + aceleași culori = același fișier din cache.
export const STYLE_PRESETS = {
  'pop-energic': {
    label: 'Pop energic',
    prompt: 'pop dance energic de arenă, culori saturate și calde, intro luminos dar reținut, build care accelerează, impact maxim pe drop cu sweep-uri largi, ecranele pulsează pe refren',
  },
  club: {
    label: 'Club',
    prompt: 'club underground, aproape întuneric la intro, puls strâns pe beat, puțină culoare, impact maxim pe drop cu fasciculele din spate în mișcare',
  },
  ballad: {
    label: 'Baladă',
    prompt: 'baladă intimă, lumină caldă și joasă, fără strobe, sweep-uri foarte lente, culoare constantă, fără schimbări bruște, refrenul doar puțin mai luminos',
  },
  festival: {
    label: 'Festival anthem',
    prompt: 'mainstage de festival, intro cu fascicule spre cer, build cu riser, impact maxim pe drop cu toate luminile, alternanță rapidă de culori pe drop',
  },
};

export const DEFAULT_PRESET = 'pop-energic';

/** Brief-ul final: presetul + culorile artistului (opțional). Rezultatul e ≤ 300 de caractere (limita din panou). */
export function presetPrompt(presetId, artistColors = '') {
  const p = STYLE_PRESETS[presetId] ?? STYLE_PRESETS[DEFAULT_PRESET];
  const colors = artistColors.trim().replace(/\s+/g, ' ').slice(0, 60);
  const text = colors ? `${p.prompt}; culorile artistului: ${colors}` : p.prompt;
  return text.slice(0, 300);
}
