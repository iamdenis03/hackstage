// Placeholder care se scrie singur: idei de prompt, literă cu literă, apoi se șterg.
// Animație de interfață (setTimeout e permis aici: nu e timing de show). Se oprește cât câmpul are focus sau text.
export const PROMPT_IDEAS = [
  'techno întunecat, roșu și negru, strobe pe drop',
  'festival la apus, auriu și magenta, fascicule spre cer',
  'baladă caldă, fără strobe, mișcări foarte lente',
  'club underground, verde acid, puls pe fiecare beat',
  'pop de arenă, culori saturate, explozie pe refren',
  'house francez, albastru electric, sweep-uri rapide pe drop',
];

/** @param {HTMLInputElement} input @returns {{stop(): void}} */
export function typewriterPlaceholder(input, ideas = PROMPT_IDEAS, { prefix = '', still = 'Descrie show-ul…' } = {}) {
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (reduced) { input.placeholder = `${prefix}${ideas[0]}`; return { stop() {} }; }
  let idea = 0;
  let chars = 0;
  let deleting = false;
  let timer = 0;
  let stopped = false;
  const paused = () => document.activeElement === input || input.value.length > 0;

  function tick() {
    if (stopped) return;
    if (paused()) {
      input.placeholder = still;
      timer = setTimeout(tick, 400);
      return;
    }
    const text = ideas[idea];
    if (!deleting) {
      chars += 1;
      input.placeholder = `${prefix}${text.slice(0, chars)}`;
      if (chars >= text.length) { deleting = true; timer = setTimeout(tick, 1900); return; }
      timer = setTimeout(tick, 38 + Math.random() * 40);
    } else {
      chars -= 2;
      input.placeholder = `${prefix}${text.slice(0, Math.max(0, chars))}`;
      if (chars <= 0) { deleting = false; chars = 0; idea = (idea + 1) % ideas.length; timer = setTimeout(tick, 350); return; }
      timer = setTimeout(tick, 18);
    }
  }
  timer = setTimeout(tick, 600);
  return { stop() { stopped = true; clearTimeout(timer); } };
}
