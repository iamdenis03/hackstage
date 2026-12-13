// Culorile dominante dintr-o imagine de inspirație, calculate local (canvas 2D, fără backend).
// Histogramă pe 4 biți / canal, ponderată cu saturația, fără aproape-negru / aproape-alb; culori distincte.

/** @param {HTMLImageElement|ImageBitmap} img @returns {string[]} până la `count` culori #rrggbb */
export function extractPalette(img, count = 3) {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, S, S);
  const { data } = g.getImageData(0, 0, S, S);
  const bins = new Map();
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i], gr = data[i + 1], b = data[i + 2];
    const max = Math.max(r, gr, b), min = Math.min(r, gr, b);
    if (max < 40 || min > 225) continue; // fundaluri negre / albe nu sunt culori de lumină
    const sat = max ? (max - min) / max : 0;
    const key = ((r >> 4) << 8) | ((gr >> 4) << 4) | (b >> 4);
    const e = bins.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
    const w = 0.25 + sat * sat * 2;
    e.w += w; e.r += r * w; e.g += gr * w; e.b += b * w;
    bins.set(key, e);
  }
  const sorted = [...bins.values()].sort((a, z) => z.w - a.w).map((e) => [e.r / e.w, e.g / e.w, e.b / e.w]);
  const out = [];
  for (const col of sorted) {
    if (out.every((o) => Math.hypot(o[0] - col[0], o[1] - col[1], o[2] - col[2]) > 70)) out.push(col);
    if (out.length >= count) break;
  }
  return out.map((col) => `#${col.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`);
}

export function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('imaginea nu se poate citi'));
    img.src = url;
  });
}
