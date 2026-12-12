# engine — audio + interfața de export
- **Ce face:** `audioEngine.js` ține singurul AudioContext (masterGain → boxe) și ceasul show-ului; `exportInterface.js` e singura legătură cu exportul (canvas, audio, mod export 1280×720).
- **Intrări:** `loadTrack(url)`, `startPlayback(fromSec)`, `setUserOffsetMs(ms)`, `registerRenderTarget({renderer, composer, bloomPass, camera?})`.
- **Ieșiri:** `getSongTime()` (live: `currentTime − startedAt − outputLatency + offset`; export: fără latență/offset), `getCanvas()`, `getAudioOutputNode()`, `capturePngAfterRender()`.
- **Capcane:** fără `<audio>`, fără alt AudioContext, fără `setTimeout` pentru timing; `afterRender()` imediat după `composer.render()`; `resume()` cere click (Play); `outputLatency` lipsește în Safari → `baseLatency` → 0.
- **Test:** `npm run dev` → Play → timpul din colț crește lin; în consolă `(await import('/src/engine/exportInterface.js')).setExportMode(true)` → canvas 1280×720.
