// Semnul Next Stage (din brand guidelines, slide-ul Logo): țintă din puncte, inel, centru verde, dartul din dreapta sus.
// Varianta principală, pe negru: puncte și dart albe, centrul verde. Dartul nu se rotește altfel (regula de logo).
function ring(n, r, dot) {
  let s = '';
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (n === 24 ? Math.PI / 24 : 0);
    s += `<circle cx="${(100 + Math.cos(a) * r).toFixed(2)}" cy="${(100 + Math.sin(a) * r).toFixed(2)}" r="${dot}"/>`;
  }
  return s;
}

export function logoMark(size = 28) {
  const W = '#F7F7F5';
  const svg = `<svg class="ns-mark" width="${size}" height="${size}" viewBox="0 0 200 200" aria-hidden="true">
<g fill="${W}">${ring(32, 86, 5)}${ring(24, 62, 4)}</g>
<circle cx="100" cy="100" r="38" fill="none" stroke="${W}" stroke-width="12"/>
<circle cx="100" cy="100" r="17" fill="#D1FE17"/>
<g transform="rotate(-38 100 100)" stroke="#141415" stroke-width="6" stroke-linejoin="round" paint-order="stroke" fill="${W}">
<path d="M100 100 L118 95.5 L118 104.5 Z"/><rect x="117" y="92" width="38" height="16" rx="5"/><rect x="154" y="97.5" width="22" height="5"/><path d="M168 100 L198 72 L198 128 Z"/></g></svg>`;
  const t = document.createElement('template');
  t.innerHTML = svg.trim();
  return t.content.firstElementChild;
}
