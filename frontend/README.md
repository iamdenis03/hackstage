# frontend — scena Three.js + light show
- **Ce face:** Vite + Three.js; `src/main.js` = renderer, cameră, OrbitControls, composer (Render → Bloom → Output), buton Play, timpul în colț.
- **Intrări:** `public/demo.mp3` (acum: placeholder sintetic 124 BPM, 64 s, primul beat la 0 s = aceeași grilă ca mock-ul `test-124`; înlocuiește-l cu melodia reală).
- **Ieșiri:** canvas `#stage` înregistrat prin `src/engine/exportInterface.js`.
- **Capcane:** totul din `node_modules` (fără CDN); `preserveDrawingBuffer: true` e necesar pentru export/PNG.
- **Test:** `npm install && npm run dev` → http://localhost:5173 → Play: se aude kick-ul, timpul crește lin.
