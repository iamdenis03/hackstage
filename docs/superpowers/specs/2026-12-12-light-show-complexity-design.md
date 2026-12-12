# Show de lumini complex, cu selector de complexitate — design

Data: 12 dec 2026 · Cerut de: Denis · Zona: `frontend/src/show/` (player), `frontend/src/ui/panel.js`, `frontend/src/main.js`, `backend/app/scene_templates.py`, `backend/app/show_plan.py`

## De ce
Show-ul de acum arată „basic”: toate corpurile dintr-un grup pulsează deodată, mișcarea e doar pe pan, culorile și nivelurile sar la granița frazelor, iar strobe-ul real nu se vede deloc (modul sigur îl transformă în undă lentă). Denis vrea ca show-ul să pară făcut de un light designer adevărat: mult mai complex, cu mai multe fascicule, schimbări mai dese, mult strobe, în tema piesei și a prompt-ului, **fără salturi** între animații.

## Ce vrea, în cuvintele lui (decizii luate în conversație)
1. **Strobe real mereu (varianta C).** Modul sigur nu mai e implicit.
2. **Complexitatea stă în player (varianta A).** Contractul din `shared/` și vocabularul LLM-ului nu se schimbă.
3. **Show-ul se construiește complet din start, iar selectorul doar scade.** Nu „ghicim” straturi peste un show simplu: nivelul maxim e show-ul întreg, nivelurile mai mici ascund straturi din el.
4. **Tema vine întâi din prompt, apoi din BPM și energia secțiunii.** Ce cere prompt-ul (culori, „fără strobe”, „calm”) ajunge la player prin planul LLM-ului: paleta și efectele alese pe secțiune. Fără indicații, decid BPM-ul și energia secțiunii.

## Obiective
- Selector **Simplu / Mediu / Intens** în panou, implicit **Intens**. Schimbarea e instantanee, fără apel la LLM și fără regenerare.
- Pe Intens: chase-uri corp cu corp, mișcare pe pan și tilt, evantaie care respiră, strobe real cu rafale, schimbări de pattern la 4 măsuri, toate fasciculele aprinse.
- Tranziții line pe **toate** nivelurile; tăieturile bruște apar doar acolo unde le face și un show real (vezi „Netezime”).
- Straturile doar dezvoltă ce a ales planul pentru secțiunea respectivă. Fără strobe în plan înseamnă fără strobe la orice nivel.

## Non-obiective
- Nicio schimbare în `shared/` (contracte, mock-uri). Niciun efect nou în vocabularul LLM-ului, nicio schimbare în `PLAN_SYSTEM`.
- Cue sheet-ul CSV nu listează straturile derivate (rămâne lista de cue-uri a planului).
- Nu adăugăm un comutator de siguranță în UI (rămâne doar prin URL / consolă).
- Nu schimbăm camera, look-ul fasciculelor sau exportul, în afară de redarea strobe-ului (vezi „Strobe”).

## Anti-obiective (eșec chiar dacă „merge”)
- Show-ul arată haotic sau aleator: pattern-uri care se schimbă mai des de 4 măsuri sau care nu cad pe beat.
- Orice salt de poziție (pan/tilt) sau de culoare în afara tăieturilor permise.
- Strobe sau culori pe care prompt-ul le-a exclus.
- Seek-ul, pauza sau exportul cadru cu cadru dau altă stare decât redarea live la același `t`.
- MEDIUM coboară sub 60 fps pe MacBook Air M4 (referința din HANDOFF).

## Constrângeri (din CLAUDE.md și cod)
- Player fără stare: starea = f(songTime, show, opțiuni, sampleDt). Fără `setTimeout`/`setInterval`, fără delta time, fără numărare de cadre. Ceasul rămâne `getSongTime()`.
- Maximum 24 de fascicule (`MAX_BEAMS` în `scene_templates.py` și `buildScene.js`). Presetarea de calitate LOW randează în continuare maximum 12 (`beamBudget`).
- Fără dependențe noi. Fără CDN.
- Contractul limitează: 5 efecte, 4 cue-uri pe secțiune, 400 de cue-uri în total, `rateHz` 2–15.

## Abordări considerate
| Abordare | Ce înseamnă | De ce da / nu |
|---|---|---|
| **A. Straturi în player** (aleasă) | `cuePlayer` derivă straturile din cue-uri + analiza audio, ca funcții de timp; fiecare strat are un nivel minim | Răspuns instant la selector, merge pe show-urile din cache (demo offline), contractul și LLM-ul neatinse. LLM-ul nu controlează detaliile, CSV-ul nu le arată. |
| B. Efecte noi în contract | chase/fan/tilt/burst + `complexity` în request, alese de LLM | Atinge `shared/`, mock-uri, backend, teste, prompt; răspuns LLM mai lung → risc de timeout de 20 s înainte de pitch. Respinsă de Denis. |
| C. Cue-uri mai dese generate în `expand` | chase-uri ca multe cue-uri cu `fixtureIds` | Un chase pe beat depășește plafonul de 400 de cue-uri; contractul nu are câmp de nivel, deci selectorul n-ar avea după ce filtra. Respinsă. |
| D. Timeline precalculat cu keyframe-uri | compilezi tot show-ul în chei la încărcare | Dublează logica de evaluare și face seek-ul o sursă de bug-uri; contrazice arhitectura fără stare. Respinsă. |

## Designul

### 1. Straturi și niveluri
Fiecare strat e o funcție de timp evaluată în `evaluateInto`, cu un nivel minim. Nivelul curent e opțiunea `complexity` a player-ului (`'simplu' | 'mediu' | 'intens'`); straturile de peste nivel nu se evaluează. Intens = toate straturile.

| Strat | Nivel minim | Ce face | Pornește doar dacă secțiunea are în plan |
|---|---|---|---|
| Bază | Simplu | cue-urile planului, ca azi, plus regulile de netezime | — |
| **Chase** | Mediu | un cue `pulse` pe un grup cu ≥ 3 corpuri lovește corpurile pe rând, nu toate deodată. Pattern-uri: stânga→dreapta, dreapta→stânga, centru→margini, margini→centru, par/impar | `pulse` |
| **Mișcare 2D** | Mediu | sweep-urile primesc componentă de tilt (elipsă / opt), iar evantaiul se deschide și se închide o dată pe măsură | `sweep` |
| **Strobe real pe bază** | Simplu | strobe-ul din plan, real, pe corpurile strobe (grupul `floor`) | `strobe` |
| **Subdiviziune** | Intens | chase-ul trece pe half-beat | `pulse`, secțiune `high`, BPM ≤ 140 |
| **Rafale de strobe** | Intens | ultima măsură dinaintea fiecărei granițe de 4 măsuri: strobe alb și pe beam-uri, nu doar pe `floor` | `strobe` |
| **Split de culoare** | Intens | corpurile pare/impare din grup iau `primary`/`accent` din paleta secțiunii | `pulse` sau `color`, iar paleta are ≥ 2 culori distincte (nu `#1a1a1a`) |
| **Ecrane pe chase** | Intens | ecranele stânga/centru/dreapta urmează chase-ul | `pulse` pe `screens` sau pe `all` |
| **Fascicule extra** | Intens | beam-urile din afara setului de bază se aprind (vezi §4) | — |

**Ce înseamnă „doar scade” (decizia mea, după review):** subsetul e la nivel de straturi, nu de canale aprinse. Pe Mediu și Intens, Chase **înlocuiește** pulsul la unison al cue-ului (altfel chase-ul abia s-ar vedea), iar Split de culoare înlocuiește culoarea unică. Coborârea nivelului oprește straturi și revine la redarea literală a cue-ului; nu adaugă nimic ce nu există pe Intens.

**Pe ce grilă merge chase-ul (decizia mea):** pe grila cue-ului (`sync`). Un `pulse` pe `downbeat` face un pas pe măsură, nu pe beat, deci chase-ul nu declanșează mai des decât a ales planul. Subdiviziunea dublează grila doar pentru cue-urile pe `beat`.

**Strobe-ul e legat de cue-ul activ, nu de secțiune (decizia mea):** Rafalele apar doar în intervalul unui cue `strobe` activ, deci respectă alternanța pe fraze din `expand` (strobe doar pe frazele impare).

**Schimbarea pattern-urilor (subset strict):** pe Intens, pattern-ul de chase și forma mișcării se schimbă la fiecare 4 măsuri (pe downbeat). Pe Mediu se păstrează doar schimbările de la granițele de 8 măsuri (pattern-ul blocului de 4 măsuri par ține 8 măsuri). Pattern-ul unui bloc = funcție deterministă de (`sectionId`, indexul blocului), deci același show dă mereu același pattern.

**Energia secțiunii limitează straturile, indiferent de nivel** (după câmpul `energyLevel` din analiză, nu după tipul secțiunii; un intro `mid` primește straturile de `mid`):
- `low`: doar Bază + Mișcare 2D lentă (viteza ≤ 0,5 cicluri/măsură). Fără chase, fără rafale, fără subdiviziune.
- `mid`: fără Subdiviziune și fără Rafale.
- `high`: toate.

**BPM:** chase-ul face un pas pe beat (sau pe half-beat cu Subdiviziune). Peste 140 BPM, Subdiviziunea e oprită (half-beat ar trece de ~4,7 pași/s, arată haotic).

**Culorile vin doar din cue-uri și din paleta secțiunii.** Player-ul nu inventează culori. Paleta secțiunii nu e în `ShowCues`; se reconstituie din culorile cue-urilor secțiunii (cue-urile au `sectionId` și `color`). *(Decizia builder-ului dacă e nevoie de altă sursă.)*

### 2. Netezime (pe toate nivelurile)
- **N1. Culoare:** orice schimbare de culoare a unui canal (cue nou de pulse/sweep, swap primary↔accent la granița de frază din `expand`, split de culoare) face crossfade de 1 beat de la culoarea rezolvată anterior. `color` cu `transitionBeats` > 1 își păstrează durata.
- **N2. Nivel constant:** intrarea și ieșirea cue-urilor `color` și a nivelului de bază al sweep-urilor: fade de 1 beat.
- **N3. Mișcare:** pan și tilt nu sar niciodată. Orice trecere între forme de mișcare (sweep → sweep la granița de frază, sweep → repaus, schimbarea formei la 4/8 măsuri) se amestecă pe 2 beat-uri cu smoothstep, fără discontinuitate de poziție.
- **N4. Pattern-urile de chase** se schimbă doar pe downbeat, deci nu au nevoie de crossfade (fiecare pas e deja un puls pe beat).
- **N5. Tăieturi permise (intenționate, ca într-un show real):** începutul și sfârșitul unui `blackout`, primul downbeat al unui drop, pornirea și oprirea strobe-ului. În rest, nimic nu sare.

Criteriu măsurabil: eșantionat la 60 fps pe tot show-ul, pe fiecare canal, (a) variația de pan/tilt între două cadre consecutive ≤ viteza maximă a mișcării curente + o marjă, niciodată salt; (b) variația de culoare între două cadre e mică, cu excepția momentelor din N5. Builder-ul fixează pragurile numerice și le scrie în README.

### 3. Strobe
- **Implicit: strobe real.** În `main.js`, `safety` devine `false` implicit. Modul sigur rămâne în cod: se pornește cu `?safe=1` sau `window.__hs` (`setSafety(true)`). Dispare confirmarea de la `?unsafeflash`. **Cu modul sigur pornit, player-ul forțează nivelul Simplu** (decizia mea): straturile noi adaugă declanșări pe multe corpuri, iar adaptarea fiecăruia la grila sigură de ≤ 3/s ar fi multă muncă pentru un mod care nu mai e implicit.
- **Backend:** în `show_plan.py`, `PARAM_SPEC["strobe"]["rateHz"]` urcă de la `(2.0, 8.0, 6.0)` la `(2.0, 15.0, 8.0)` (maximul din contract). Comentariul despre plafonul de 8 se actualizează.
- **Redare (preview și export):** fiecare flash trebuie să apară în cel puțin un cadru la intensitatea cue-ului. Acum, cu acoperirea integrată pe cadru, un flash de 20% din perioadă apare la 40–60% din intensitate. Rata efectivă se plafonează la `1 / (2·sampleDt)` (15 Hz la exportul de 30 fps), ca un flash să nu cadă între cadre.
- `STROBE_GROUP = "floor"` din `expand` rămâne. Strobe-ul pe beam-uri apare doar prin stratul Rafale (Intens).
- În HANDOFF, decizia „mod sigur implicit” se actualizează, iar prompt-ul A de demo poate cere din nou „strobe agresiv”.

### 4. Mai multe fascicule
- În `scene_templates.py`, numărul de beam-uri crește cu ~50%, plafonat la 24:
  `club-small` 6/12/18 · `stage-medium` 12/18/24 · `festival-main` 18/24/24 (low/mid/high).
- **Set de bază:** ~2/3 din beam-uri, selecție simetrică (aceeași idee ca `selectBeams` din `buildScene.js`). Pe Simplu și Mediu, beam-urile din afara setului de bază stau la intensitate 0. Pe Intens se aprind toate.
- `MAX_BEAMS = 24` și `beamBudget` de pe LOW rămân neschimbate.
- **Dacă fps-ul pică** (presetarea de calitate MEDIUM sub 60 fps pe M4, măsurat pe Intens cu 24 de beam-uri aprinse): presetarea MEDIUM primește `beamBudget: 18`. Numărul de beam-uri din șabloane nu se reduce (decizia mea; Intens rămâne complet pe HIGH).
- Scenele deja salvate în `backend/cache/scenes/` și mock-ul din `shared/` (16 beam-uri) păstrează numărul vechi până se regenerează scena. Pentru demo: scena HALO se regenerează după schimbare.

### 5. Selectorul
- În `panel.js`, o secțiune nouă „Complexitate lumini” cu 3 butoane (Simplu / Mediu / Intens), implicit Intens. La clic emite `hs:complexity` cu `{ level }` pe `window`, ca restul evenimentelor din panou.
- `main.js` ține `complexity` în `playerOptions()` (deci supraviețuiește la show nou) și apelează `player.setOptions({ complexity })`. Parametrul `?complexity=simplu|mediu|intens` setează valoarea la pornire (pentru demo din URL).
- Schimbarea e instantanee. E o setare, nu parte din show, așa că nu face crossfade. *(Decizia mea: un crossfade ar cere ținerea momentului schimbării, adică stare.)*
- HUD-ul de debug arată nivelul curent.
- Exportul folosește nivelul selectat.

### 6. Fișiere atinse
- `frontend/src/show/cuePlayer.js`: opțiunea `complexity`, straturile, netezimea, redarea strobe-ului. Dacă fișierul crește mult, straturile pot sta într-un modul nou, `frontend/src/show/layers.js` *(decizia builder-ului)*.
- `frontend/src/main.js`: `safety` implicit `false`, `?safe`, `complexity` în opțiuni, ascultă `hs:complexity`, HUD.
- `frontend/src/ui/panel.js`: selectorul.
- `backend/app/show_plan.py`: plafonul `rateHz`.
- `backend/app/scene_templates.py`: numărul de beam-uri.
- `backend/tests/`: testele care depind de numărul de beam-uri sau de `rateHz` (`test_scene.py`, eventual `test_phrases.py`).
- README-urile din `frontend/src/show/` și `backend/`, plus `HANDOFF.md`.

**Coordonare:** `cuePlayer.js` și `main.js` sunt zona lui Teodor. Înainte de implementare, verifică cu el că nu lucrează în paralel în aceleași fișiere.

### 7. Verificare
- `./scripts/check.sh` trece (pytest + build).
- **Script de verificare pentru player** *(decizia mea)*: un script Node, fără dependențe noi (folosește `three` din `node_modules`), care încarcă un show din `backend/cache/` cu un `sceneApi` fals și, pe toate cele 3 niveluri:
  - verifică determinismul: `evaluate(t)` dă aceeași stare indiferent de ordinea în care se cer momentele (seek înainte/înapoi);
  - verifică subsetul la nivel de straturi: straturile active pe Simplu ⊆ Mediu ⊆ Intens la orice `t`, iar pe Mediu nu e activ niciun strat de nivel Intens;
  - verifică netezimea (criteriul din §2) și listează orice salt în afara tăieturilor permise;
  - verifică regula prompt-ului: într-o secțiune fără `strobe` în plan, intensitatea de strobe e 0 pe toate nivelurile.
- **De verificat cu ochii și urechile (om):**
  - drop-ul pe fiecare nivel arată ca un show real, nu haotic, iar trecerile nu sar;
  - strobe-ul se vede ca flash-uri clare în mp4-ul exportat la 30 fps (deschis și redat, nu doar generat);
  - fps-ul pe M4 cu 24 de beam-uri pe MEDIUM, în HUD;
  - prompt-ul B („fără strobe”) nu are strobe pe niciun nivel.

## Ce rămâne la builder
- Valorile exacte: amplitudinea tilt-ului (propunere: ≤ 15°), vitezele, lista și ponderile pattern-urilor, pragurile de netezime.
- Dacă straturile stau în `cuePlayer.js` sau în `layers.js`.
- Cum se aleg simetric beam-urile din setul de bază.
- Dacă scriptul de verificare intră în `scripts/check.sh` sau rulează separat.
