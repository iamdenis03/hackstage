# reference — secvența de referință de 8 s (`?venue=portal&mode=wireframe`)
- **Ce face:** scena THE PORTAL în wireframe, un schelet de 1,65 m care se mișcă puțin (deschide brațul, un pas, întinde mâna, microfon în mâna dreaptă) și o cameră lentă, continuă. Fără show de lumini. Totul vine din timpul local t (0…8 s): seek = redare.
- **Intrări:** opțional o melodie (fișier ales în panou) + secunda de start. Fără melodie, ceasul e cel al ferestrei. Constantele sunt în `refConfig.js`.
- **Ieșiri:** preview 16:9 cu play, pauză, slider și cadru cu cadru (săgeți); butonul Export randează 240 de cadre la 1920×1080, 30 fps, cu mediabunny (MP4 h264 + AAC/Opus), DOAR la click.
- **Capcane:** exportul nu e o înregistrare în timp real (nu depinde de fps). Chromium fără AAC → sunet Opus. Panoul D5 și HUD-ul sunt ascunse prin CSS în acest mod.
- **Test:** deschide URL-ul, Play / săgeți; Export → verifică fișierul (8,000 s, 240 de cadre, sunetul corect de la `start`).
