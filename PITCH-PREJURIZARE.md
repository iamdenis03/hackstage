# Pitch pentru prejurizare: 3 min demo + 2 min întrebări

Video-ul rulează pe fundal, fără voce. Vorbim live peste el, iar video-ul e tăiat pe ritmul textului de mai jos. Repetăm cu video-ul pornit până când fiecare schimbare de vorbitor cade pe cadrul ei.

## Poziționarea nouă (după sfatul mentorilor)
**„Promo pentru următorul tău show, fără buget de producție.”**
- **Pentru cine:** artiștii mici. Vor să-și vadă show-ul, dar nu își permit un designer de scenă și un light designer.
- **La ce folosește:** promovarea unui concert care încă nu există. Artistul anunță data, iar Hackstage îi generează scena, luminile pe piesele lui, avatarul lui pe scenă și un teaser 9:16 gata de postat.
- **Ce rămâne din produsul vechi** (și susține noua poveste): poza scenei → scena 3D, analiza audio → lumini pe beat, prompt → plan de lumini scris de AI, export video, cue sheet CSV pentru light designer.

## Ce s-a schimbat față de versiunea anterioară
- Problema nu mai e „light designerul lucrează în imaginație”, ci „artistul mic nu are cu ce să-și promoveze concertul”.
- Momentul central e demo-ul cu un artist real: poze → avatar → scenă → light show → teaser.
- Slide-ul „Ce urmează” rămâne tăiat. DMX și rider-ul tehnic intră la întrebări (Q5).
- Frazele pe care demo-ul nu le susține rămân scoase („show-ul l-am generat acum un minut”, „alt show în 3 secunde”, „nu pică niciodată”). Fraze noi interzise:
  - „generăm avatarul live”: generarea durează minute, deci clipul e făcut înainte;
  - „îl postăm acum pe TikTok”: nu avem integrare;
  - „cu 3 piese”: MVP-ul face teaser pe o piesă.

## 0. Artistul pentru demo: INNA (acord Global Records)
**Decis (12 dec):** Global Records ne-a dat acordul să folosim artiștii lor. Demo-ul se face cu **INNA**, cu preseturile „Pop energic” sau „Festival anthem” și culorile ei. `[ARTIST]` din script = INNA.

**Înainte de filmare, confirmăm în scris cu GR** (un email sau mesaj e suficient; îl salvăm, pentru că e răspunsul la Q9):
1. **Avatarul e inclus explicit.** Să folosești poze ≠ să generezi un clip în care INNA „cântă”. Cerem o frază clară: „acord pentru avatar generat cu AI, folosit în prezentarea de la Hackstage”.
2. **Care piesă** și care **poze** (ideal pozele le trimit ei: 3–5, față clară, corp întreg; Seedance primește max. 9).
3. **Unde apare:** prezentarea și video-ul de prejurizare. NU postăm teaserul public fără un acord separat.
4. **Persoana de contact de la GR**, ca s-o putem numi dacă întreabă juriul.

Șirul de `--consent` pentru generator: `"INNA, prin Global Records (<nume contact>), acord scris din 12.12.2026, doar pentru prezentarea Hackstage"`.

**Riscul de poziționare:** INNA nu e un artist mic. Îl acoperim în script („ca să vedeți pe cineva pe care îl recunoașteți”) și cu Q11. Dacă GR acceptă și un artist emergent din roster, putem arăta un al doilea teaser de 5 s pe el în S11: dovedește direct „pentru artiștii mici”.

**Rezervă**, dacă avatarul INNEI nu iese bine sau acordul pentru avatar nu vine la timp: același teaser cu INNA, dar cu **silueta stilizată** pe scenă (scena, luminile, piesa, data și locul rămân). Alternative din roster, de verificat cu GR: **Carla's Dreams** (silueta e chiar pe brandul lui), **The Motans** (merg și pop energic, și baladă).

## 1–3. Scriptul de 3 minute

Ritm: ~410 cuvinte (130–150 pe minut) plus o pauză de 5 s pe drop. **D** = Denis (back-end, AI, export), **T** = Teodor (front-end, scena 3D). `[ARTIST]` = numele ales la §0.

| Timp | Cine | Ce spunem live | Ce se vede în video |
|---|---|---|---|
| 0:00–0:20 | T | „Un artist mic își anunță concertul: o dată, o sală, câteva piese. Un designer de scenă și un light designer costă mii de euro și săptămâni de lucru, așa că anunțul e o poză statică și un text. Publicul nu vede nimic din show până în seara concertului.” | S1: un afiș static, banal, într-un feed de Instagram (machetă făcută de noi, fără artist real), apoi fade spre scena 3D stinsă. |
| 0:20–0:38 | T | „Hackstage face promo pentru următorul tău show, fără buget de producție. Dai numele, câteva poze, piesa, data și locul. Primești scena, luminile pe muzica ta și un teaser gata de postat.” | S2: formularul „Show Promo” completat (nume, dată, loc), apoi titlul cu sloganul. |
| 0:38–1:00 | D | „Pornim de la sala în care cânți. AI-ul se uită la o poză a scenei ca un tehnician: ce tip de scenă e, cum sunt ecranele, câte lumini are și ce culori. Din asta construim scena 3D. Geometria vine dintr-un șablon potrivit, nu pretindem că măsurăm metri dintr-o poză.” | S3: poza sălii, apoi scena se reconstruiește. S4: poza și scena 3D una lângă alta, cu tipul recunoscut („festival-main · center-sides · high”). |
| 1:00–1:30 | T | „Alegem stilul artistului: pop energic, club sau baladă, plus culorile lui. AI-ul transformă stilul într-un plan de lumini pe secțiunile piesei. Analiza audio pune fiecare efect pe beat: intro întunecat, build care accelerează, un blackout scurt și apoi drop-ul.” *(tăcere 5 s)* | S5: presetul „Pop energic” + „auriu și magenta”, apoi „Aplică stilul (AI)”, cu insigna „AI · generat în X s”. S6: build, cameră laterală. S7: **drop** pe tot ecranul, muzica urcată 5 s. |
| 1:30–1:55 | D | „Acum artistul. Din câteva poze și fragmentul din piesă, Higgsfield generează un clip cu [ARTIST] cântând. Noi îl punem pe scenă și pe ecranul mare, sincronizat cu melodia. Generarea durează câteva minute, așa că am făcut-o înainte, cu acordul scris al artistului.” | S8: 3 poze ale artistului, apoi clipul Higgsfield pe fundal verde (2 s). S9: artistul pe scenă + pe ecranul central, pe drop. |
| 1:55–2:25 | D | „Ultimul pas e teaserul: 15 secunde, de la build la drop, cu numele, data și locul. Îl exportăm în 9:16 pentru Reels și TikTok sau în 16:9. Pe fiecare teaser scrie că e generat cu AI. Un clic, și fișierul e gata de postat.” | S10: „Exportă teaser”, format 9:16. S11: **teaserul exportat, rulat întreg pe o machetă de telefon** (10–12 s), cu cartonașul final: data și locul. |
| 2:25–2:45 | T | „Pentru artist, ăsta e materialul de promo cu săptămâni înainte de concert. Când show-ul chiar se face, același plan iese ca listă de cue-uri cu timecode, pentru light designer. Iar AI-ul nu scrie timpi: alege efecte dintr-un vocabular închis, codul le pune pe beat, iar dacă greșește, show-ul trece pe reguli.” | S12: CSV-ul în Excel (timecode, efect, culoare). S13: schema în trei căsuțe (analiză audio → AI: plan → validare / reguli). |
| 2:45–3:00 | T | „Numele tău, piesele tale, data ta. Promo pentru următorul show, fără buget de producție. Ăsta e Hackstage.” | S14: cartonașul final al teaserului, apoi logo-ul. Rămâne pe ecran în timpul întrebărilor. |

**Sincronizarea cu video-ul:**
- Fiecare plan se termină cu 1–2 s de imagine care ține (luminile merg mai departe), ca imaginea să nu se schimbe înainte să termine vorbitorul.
- Cadre-reper: D pe „poza apare” și pe „pozele artistului”, T pe „formular” și pe „Play”, D pe „butonul Exportă teaser”.
- Muzica stă la ~-20 dB sub voce. Urcă la volum plin doar pe drop (1:25–1:30) și pe teaserul de pe telefon (S11, cu vocea oprită 3 s).

## 4. Shotlist

Toate cadrele cu lumini vin din aplicație (înregistrare de ecran) sau din exportul ei. Pornim cu `http://localhost:5173/?track=<id>&scene=<id>`. Calitatea: **HIGH** dacă laptopul ține 60 fps. Panoul îl ascundem cu U pentru cadrele cu scena pe tot ecranul.

| # | Durată | Ce | Cum se filmează |
|---|---|---|---|
| S1 | 8 s | Afiș static banal într-un feed | Machetă de feed făcută de noi (Figma/Canva), fără logo-uri de rețele sau artiști reali |
| S2 | 10 s | Formularul Show Promo + titlul | Înregistrare cu panoul vizibil: tastăm numele, data, locul; montaj cu sloganul |
| S3 | 10 s | Poza sălii → scena 3D | Upload poză (sau `?scene=` din cache), Chrome pe tot ecranul |
| S4 | 10 s | Poza ↔ scena 3D, tipul recunoscut | Montaj: poza + cadru din aplicație; textul din statusul panoului |
| S5 | 8 s | Preset + culori → Aplică stilul (AI) | Panou vizibil; așteptarea tăiată, latența reală rămâne pe insignă |
| S6 | 8 s | Build, cameră laterală | Tasta 2 |
| S7 | 10 s | **Drop** | Tasta 1 sau C (cinematic); cel mai spectaculos cadru |
| S8 | 6 s | Pozele artistului → clipul Higgsfield (fundal verde) | Pozele (cu acord) + 2 s din clipul brut |
| S9 | 10 s | Artistul pe scenă + pe ecranul central, pe drop | „Previzualizează teaserul”, panou ascuns |
| S10 | 5 s | „Exportă teaser” 9:16 | Panou vizibil, statusul „înregistrez…” |
| S11 | 12 s | **Teaserul 9:16 pe telefon** | Fișierul exportat, rulat pe un telefon real filmat sau într-o machetă |
| S12 | 5 s | CSV în Excel | Butonul „Cue sheet CSV” după presetul AI |
| S13 | 10 s | Schema în 3 căsuțe | Montaj |
| S14 | 8 s | Cartonașul final + logo | Ultimele 3 s din teaser |

**Muzica:** o singură piesă în tot video-ul: piesa INNEI confirmată de Global Records (§0). Ideal una cu drop clar și BPM constant: analiza de beat merge cel mai bine acolo. În video NU folosim Daft Punk: juriul vine parțial dinspre o casă de discuri și nu avem drepturi pe piesă.

### Înainte de filmare (altfel nu filmăm)
1. Acordul GR e salvat în scris și acoperă explicit avatarul, piesa și pozele (§0, punctele 1–4).
2. Piesa e analizată, cu secțiunile verificate (`python -m app.audio_analysis`), iar drop-ul e acolo unde îl aude omul.
3. Presetul ales (+ culorile artistului) e generat o dată cu AI-ul pe piesa de demo, deci e în cache.
4. Clipul avatarului e generat (vezi „Avatarul: cum îl facem”) și **privit cu ochii**: buzele pe versuri, fundal verde curat.
5. Teaserul 9:16 e exportat și **verificat pe telefon**: textul nu e tăiat, lip-sync-ul e ok din prima secundă, sunetul e curat.
6. Back-end-ul e repornit pe codul curent (pe 8000 rula încă o versiune veche, cu `mode: mock` și 404 pe `?track=`).

### Avatarul: cum îl facem (în ordinea preferinței)
1. **Higgsfield API** (`backend/app/higgsfield.py`, Seedance 2.0 reference-to-video): poze + fragmentul din piesă → clip ≤ 15 s pe fundal verde. Cere un cont API cu sold preplătit (separat de abonamentul din aplicația web) și cheile `HF_API_KEY_ID` / `HF_API_KEY_SECRET` în `.env`. Comanda:
   `python -m app.higgsfield --photos p1.jpg p2.jpg p3.jpg --song media/<piesa>.mp3 --start <teaser de la> --duration 10 --consent "<Nume>, acord scris din <data>" --out media/avatars/<artist>.mp4`
   **Nedovedit:** API-ul de acum nu are un endpoint dedicat de lip-sync. Seedance primește audio ca „referință”, dar nu știm cât de bine sincronizează buzele. Primul clip decide.
2. **Aplicația web Higgsfield** (Lipsync / Speak, manual): dacă API-ul nu e accesibil sau sincronizarea e slabă, facem clipul în aplicația lor și îl încărcăm în panou. Pentru demo, efectul e același.
3. **Silueta stilizată**: fără clip, aplicația pune o siluetă neagră cu microfon pe scenă. E fallback-ul garantat.

## 5. Întrebări probabile (2 minute)

| # | Întrebarea | Cine | Răspuns (20–30 s) |
|---|---|---|---|
| Q1 | „Ce parte e de fapt AI?” | D | „Trei lucruri. Citește poza scenei și recunoaște tipul, ecranele, luminile și paleta. Transformă stilul artistului într-un plan de lumini pe secțiuni. Și, prin Higgsfield, generează avatarul. Beat-urile și timpii vin din analiză audio clasică, nu din AI, pentru că acolo un model ar greși.” |
| Q2 | „Înțelege poza sau alege un template?” | D | „Alege și parametrizează un șablon: 3 tipuri de scenă, 3 aranjamente de ecrane, 3 densități de lumini, plus paleta. Nu reconstruim sala la metru și nu pretindem asta.” |
| Q3 | „Ce e nou? Există deja vizualizatoare de lumini și generatoare video.” | T | „Vizualizatoarele pornesc de la un sistem de lumini real și cer un light designer. Generatoarele video fac clipuri de 5–15 secunde fără să știe nimic de piesa ta. Noi legăm scena, luminile pe beat și artistul într-un teaser pentru un concert anume, cu data și locul lui.” |
| Q4 | „Cât de precisă e sincronizarea?” | T | „Luminile folosesc ceasul plăcii de sunet, iar latența de ieșire se scade automat. Restul se reglează cu un slider de offset. Avatarul e ținut pe același ceas. Pe muzică cu beat clar merge bine, pe piese fără beat, mai slab.” |
| Q5 | „Merge pe o consolă de lumini reală?” | D | „Azi exportăm cue-urile cu timecode. DMX nu e implementat, dar vocabularul e cel al unei console: grupuri, puls, sweep, strobe, culoare, blackout. Când artistul își permite un light designer, pornește de la planul ăsta.” |
| Q6 | „Cine plătește?” | T | „Artistul mic sau managementul lui, pe teaser: când anunță un concert, are nevoie de 3–5 clipuri de promo în câteva săptămâni. Al doilea client sunt casele de discuri, pentru artiștii din roster care nu au buget de producție. Piața n-am validat-o încă: e primul lucru după hackathon.” |
| Q7 | „Cât costă un teaser?” | D | „Planul de lumini a costat ~1 cent pe piesă, măsurat. Randarea și exportul se fac în browser, deci gratis. Costul real e avatarul: Higgsfield taxează pe generare din sold preplătit, iar prețul pe apel nu l-am măsurat încă. Ce scrie public pentru clipuri de 10 secunde e de ordinul a 1–2 dolari. Deci un teaser e sub câțiva dolari, față de mii de euro pentru o producție.” |
| Q8 | „De ce n-ar folosi artistul direct Higgsfield?” | D | „Higgsfield îi face un clip cu el cântând, atât. Nu știe unde e drop-ul în piesă, nu-i construiește scena sălii în care cântă, nu-i sincronizează luminile pe beat, nu pune data și locul și nu dă light designerului lista de cue-uri. Noi folosim Higgsfield pentru o singură piesă din puzzle: interpretul. Show-ul e al nostru.” |
| Q9 | „Și drepturile de imagine? Cum știți că artistul e de acord cu avatarul?” | D | „Fără acord nu se generează nimic. Generatorul refuză să pornească fără un acord declarat și salvează lângă clip cine l-a dat, când și ce poze s-au folosit. În panou, încărcarea avatarului e blocată până bifezi acordul. Pe fiecare teaser scrie că e generat cu AI, cum cere și AI Act-ul european pentru conținut sintetic cu persoane reale. Pasul următor: contul artistului verificat, ca doar artistul sau casa lui de discuri să poată face un avatar cu fața lui.” |
| Q10 | „Și drepturile pe muzică?” | T | „Artistul își urcă propriile piese. Le folosim doar pentru analiză și pentru teaserul lui, care ajunge tot la el. Nu le distribuim și nu antrenăm nimic pe ele. Pentru demo am folosit [piesa X] a INNEI, cu acordul Global Records, doar pentru prezentarea de azi.” |
| Q11 | „De ce artiști mici, dacă demo-ul e cu INNA?” | T | „Ca să vedeți rezultatul pe cineva pe care îl recunoașteți. INNA are echipă de producție. Artistul care deschide concertul ei nu are: pentru el e produsul.” |
| Q12 | „Ce ați făcut voi, dacă ați lucrat cu agenți de cod?” | D | „Contractul de date, specificațiile și regulile, testarea și reglajul look-ului. Agenții au scris codul după specificații și fiecare bucată are teste: 99 pe back-end, inclusiv clientul Higgsfield pe un server fals. Deciziile de design sunt ale noastre, de exemplu ca AI-ul să nu atingă timpii.” |

Regulă: dacă nu știm ceva, spunem „nu am măsurat asta” și o singură frază despre cum am măsura.

**Răspunsul scurt despre consimțământ** (dacă e o singură întrebare și avem 10 s): „Fără acordul scris al artistului nu se generează niciun avatar. Acordul se salvează lângă clip, iar fiecare teaser poartă eticheta «generat cu AI».”

## 6. MVP (ce arătăm) și roadmap (doar în pitch)

| Ce | Stare |
|---|---|
| Formular Show Promo: artist, dată, loc, stil, culori | **MVP, merge** (panou, secțiunea „Show Promo”) |
| Preseturi de lumini: pop energic, club, baladă, festival anthem (+ culorile artistului) | **MVP, merge** (prompturi pentru același LLM; se pun în cache înainte de demo) |
| Avatarul pe scenă (chroma key) + pe ecranul central, ținut pe ceasul melodiei | **MVP, merge** cu un clip de test; lip-sync-ul real e neverificat |
| Text peste video: nume, dată, loc, „generat cu AI”, cartonaș final | **MVP, merge** (intră în export) |
| Export teaser pe segment (build → drop), 9:16 (720×1280) și 16:9 (1280×720), cameră de teaser | **MVP, merge** (verificat 720×1280 mp4 în Chromium) |
| Client Higgsfield (upload, generare, polling, descărcare, înregistrarea acordului) | **Cod + 9 teste pe server fals**; nerulat pe API-ul real (fără cont/sold) |
| Avatar generat din panou (fără linie de comandă) | Roadmap: generarea durează minute, deci are nevoie de job în fundal |
| Teaser din 2–3 piese (montaj) | Roadmap: MVP-ul face o piesă pe teaser |
| Postare directă pe TikTok/Instagram, programare de campanie | Roadmap |
| Cont de artist verificat, watermark invizibil | Roadmap (răspunsul la Q9) |
| DMX / consolă reală, rider tehnic | Roadmap (Q5) |

## 7. Plan B

**Regula de 5 secunde:** dacă video-ul nu pornește în 5 s, nu-l mai depanăm.

**B1. Demo live pe laptop (de preferat).** Aplicația e deschisă în alt tab pe `?track=…&scene=…`, cu formularul Show Promo deja completat și clipul avatarului încărcat.
1. 0:38: arăt poza și statusul „scena … (tip)”.
2. 1:00: click pe presetul salvat (din cache, instant), apoi U și „Previzualizează teaserul”: camera de teaser pornește cu 4 măsuri înainte de drop.
3. 1:30: avatarul e deja pe scenă.
4. 1:55: Alt-Tab spre teaserul 9:16 exportat dinainte. NU exportăm live: exportul ține cât teaserul, iar tab-ul nu are voie să-și piardă focusul.
5. 2:25: Alt-Tab spre CSV.

**B2. Doar vorbit (dacă nici laptopul nu merge).** Același text, cu teaserul pe telefon (descărcat local), arătat juriului de aproape la S11. Ultima frază: „Restul demo-ului vi-l arătăm după prezentare, pe laptop.”

Video-ul de prejurizare și teaserul stau pe laptopul de demo, pe al doilea laptop, pe telefon (local) și pe stick.
