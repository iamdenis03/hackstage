// Ajutoare DOM pentru interfață (fără framework): el(), icon(), meniuri ancorate, closeOnOutside.
const ICONS = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" stroke="none"/>',
  camera: '<path d="M4 8h3l1.5-2h7L17 8h3v11H4z"/><circle cx="12" cy="13.5" r="3.5"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bookmark: '<path d="M7 4h10v16l-5-4-5 4z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5"/>',
  export: '<path d="M12 4v11M7 10l5 5 5-5M5 19h14"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  music: '<path d="M9 18V6l11-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  image: '<rect x="3.5" y="5" width="17" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-5 4 4 2.5-2.5L20 18"/>',
  landscape: '<path d="M3 18l6-8 4 5 3-3 5 6z"/><circle cx="17" cy="7" r="2"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
  stage: '<path d="M3 20h18M5 20v-6h14v6M8 14V9a4 4 0 0 1 8 0v5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
  trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13"/>',
};

/** <svg> 24×24 cu traseu din ICONS, culoare = currentColor. */
export function icon(name, cls = 'ns-icon') {
  const span = document.createElement('span');
  span.innerHTML = `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] ?? ''}</svg>`;
  return span.firstElementChild;
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  node.append(...children.filter((c) => c != null && c !== false));
  return node;
}

/**
 * Meniu/popover deschis de `trigger`; se închide la click în afară sau Escape.
 * @returns {{open(): void, close(): void, toggle(): void, isOpen(): boolean}}
 */
export function popover(trigger, panel, { onOpen } = {}) {
  let open = false;
  const set = (v) => {
    open = v;
    panel.classList.toggle('is-open', v);
    trigger.setAttribute('aria-expanded', String(v));
    if (v) onOpen?.();
  };
  trigger.setAttribute('aria-haspopup', 'true');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.addEventListener('click', (e) => { e.stopPropagation(); set(!open); });
  document.addEventListener('pointerdown', (e) => {
    if (open && !panel.contains(e.target) && !trigger.contains(e.target)) set(false);
  });
  document.addEventListener('keydown', (e) => { if (open && e.key === 'Escape') set(false); });
  return { open: () => set(true), close: () => set(false), toggle: () => set(!open), isOpen: () => open };
}

/** Câmpurile de text nu trebuie să declanșeze tastele scenei (spațiu, U, săgeți…). */
export const isTyping = (e) => !!e.target?.closest?.('input, textarea, select, [contenteditable], .lil-gui');

export const fmtTime = (sec) => {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
