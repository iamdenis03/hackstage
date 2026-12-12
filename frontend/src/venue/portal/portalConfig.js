// THE PORTAL — dimensiunile scenei, într-un singur loc (metri). Convenția aplicației: Y în sus, X = lățimea,
// publicul la -Z (fața scenei spre -Z), solul la Y = 0, axa scenei la X = 0. Văzut din public, +X e în STÂNGA.
//
// Măsurate pe poza de referință (1672×941): scara ≈ 0,0343 m/px (portalul = 24 m); camera aproape ortografică,
// ridicată ~15°, deci ce e mai în spate apare mai sus (+0,259 m aparent pe metru de adâncime). „d” = adâncimea
// față de marginea din față a deck-ului. Pe poză: deck-ul e unul singur, jos (~1,8 m), cu scări de pe sol; aripile
// ating solul la d ≈ 6,6, pupitrul e la d ≈ 10, iar portalul se sprijină pe deck la d ≈ 18,5.
//
// Abateri față de propunerea din card:
//  - lățimea totală ≈ 56 m (din poză), nu 60.
//  - ecranul LED: Ø 18 m + garnitura neagră → deschiderea neagră vizibilă Ø 18,4 m (77% din inel), cum s-a cerut.
//    Măsurat pe poză, discul LED singur are ~0,67–0,70 din inel; partea închisă la culoare a ramei interioare
//    face ca deschiderea să pară mai mare. Valoarea e una singură (portal.ledR) dacă vrem să revenim.

export const FRONT_Z = -20; // marginea din față a deck-ului; centrul portalului e la z = 0 (d = 20)

export const PORTAL_STAGE = {
  portal: {
    center: [0, 11.22, 0],
    outerR: 12,
    depth: 3.0,       // adâncimea axială a inelului
    segments: 256,    // rezoluția unghiulară (silueta nu trebuie să pară poligonală)
    ledR: 9.0,        // ecranul LED (plat, circular)
    ledRecess: 2.0,   // cât stă ecranul în spatele feței inelului (pe poză se vede peretele interior de jos)
    // Straturile inelului, din interior spre exterior (raze în m; z = adâncimea față de fața inelului, spre spate):
    //  garnitură cu fante → bandă interioară luminoasă (plăci teșite) → canal de montaj adânc pentru corpuri →
    //  bandă exterioară (două rânduri de plăci decalate) → buză exterioară proeminentă → cilindrul exterior.
    layers: {
      gasket: { r0: 9.0, r1: 9.25, z: 0.4, slots: 96 },
      inner: { r0: 9.25, r1: 10.0, base: 0.14, tiles: 48, raise: 0.1 },
      channel: { r0: 10.0, r1: 10.45, z: 0.7 },
      outer: { r0: 10.45, r1: 11.7, base: 0.18, rows: 2, tiles: 24, raise: 0.12 },
      rim: { r0: 11.7, z: -0.2, bolts: 96 },
    },
    tileGap: 0.05,       // rostul dintre plăci (m)
    insetEvery: 3,       // pe rândul exterior: fiecare a 3-a placă e mai închisă
    brackets: [0, 180],  // clemele orizontale de la ora 3 și ora 9 (grade de la +X)
    // Canalul cu fâșii roșii din banda exterioară, jos (oglindit), ca în poză.
    accent: { arcs: [[-63, -37]] },
    // Puncte de montaj pentru corpuri (stinse; doar suporturi rotunde + Object3D cu nume).
    mounts: { outer: { from: 8, to: 172, n: 23 } }, // suporturile din canal urmează rig-ul (portalRig.js)
  },
  // Contraforturile de jos: pană care îmbrățișează arcul inelului, cu fața exterioară diagonală până pe deck.
  // Contraforturile de jos: pană din arcul inelului (de la -20° până la deck) cu fața exterioară diagonală până la
  // x = footX; pe față: o curea diagonală în relief, o placă triunghiulară și o nervură pe muchia exterioară.
  buttress: { fromDeg: -20, footX: 12.6, depth: 3.3 },
  // Deck-ul: o singură platformă; partea din față e mai lată (iese în fața aripilor), cea din spate
  // stă între aripi și ajunge până în spatele portalului.
  deck: { height: 1.8, front: { width: 31, d1: 6.6 }, rear: { width: 26.6, d1: 22 } },
  stairs: { width: 2.8, steps: 6, tread: 0.3 },         // de pe sol pe deck, la centru (ca în poză)
  booth: { width: 6, height: 1.3, depth: 1.8, d: 9.9 }, // pupitrul DJ (d = fața lui)
  flightCases: { size: [1.5, 1.0, 1.0], rows: [{ x0: 3.2, n: 3, d: 10.1 }, { x0: 10.4, n: 1, d: 14.5 }] }, // de oglindit
  // Aripile: 4 niveluri pe fiecare parte, de jos în sus. x0..x1 = de la portal spre exterior (partea +X),
  // y0 = baza ecranului, h = înălțimea ecranului, d = fața nivelului. Fiecare nivel: ecran + carcasă
  // îngustă + platformă orizontală deasupra (pe ea vor sta corpurile) + schelă deschisă dedesubt.
  wing: {
    levels: [
      { x0: 13.3, x1: 27.8, y0: 1.78, h: 3.62, d: 6.6 },
      { x0: 11.5, x1: 26.6, y0: 5.57, h: 3.49, d: 8.6 },
      { x0: 12.1, x1: 24.7, y0: 9.24, h: 3.03, d: 10.2, depth: 5.0 },
      { x0: 12.1, x1: 18.1, y0: 12.48, h: 2.98, d: 11.8, depth: 6.9 }, // ajunge până la inel
    ],
    depth: 3.2,        // adâncimea implicită a unui nivel; următorul e retras și stă pe spatele lui
    housing: 1.2,      // adâncimea cutiei LED (și lățimea retururilor laterale)
    platform: 0.15,    // grosimea platformei de deasupra (stă la 3 cm peste ecran)
    postSpacing: 2.5,  // distanța maximă între stâlpii schelei
    post: 0.1,         // secțiunea țevilor de schelă
  },
  // Turnurile: box truss 1 m (corzi Ø 60 mm, zăbrele Ø 38 mm, tronsoane de 2 m), pe platforma nivelului 1;
  // sus, un braț în consolă care coboară spre exterior și vine spre public, deasupra line array-ului.
  truss: { x: 19.1, d: 7.6, base: 5.58, top: 21.5, size: 1.0, tube: { chord: 0.03, brace: 0.019, section: 2.0 },
    arm: { outer: 22.0, drop: 0.9, forward: 3.6, size: 0.8 } },
  lineArray: { x: 20.5, d: 5.6, top: 20.0, boxes: 10, box: [2.1, 0.96, 1.3], splayDeg: [0, 0.5, 1, 1.5, 2.5, 3.5, 5, 6.5, 8, 9.5] },
  // Puncte de prindere pentru astronautul de mai târziu (doar Object3D, fără geometrie).
  astronaut: { gloveClock: [10, 2], bodyBehind: 4.5, bodyHeight: 26 },
  // Rig-ul de lumini (corpuri fizice; vezi portalRig.js). Unghiuri în grade de la +X; „stânga” = din public (+X).
  rig: {
    // Inel: corpuri compacte în canalul de montaj, cu fața spre public. Pe jumătate: de la `to` (sus) la `from`
    // (jos, deasupra deck-ului), cu un gol de ±gloveGap în jurul mănușii astronautului (ora 10 / ora 2 = 150° / 30°).
    portal: { perSide: 12, from: -48, to: 85.5, gloveGap: 12, scale: 0.75, tilt: 75 },
    // Aripi: câte un rând pe platforma fiecărui nivel, la `setback` m în spatele feței. keepOut = intervalul de x
    // ocupat de turnul de truss și de line array (corpurile de acolo ar bate în ele).
    wing: { counts: [8, 6, 4, 4], margin: 0.55, setback: 0.35, keepOut: [18.2, 22.0], tilt: [45, 50, 55, 60], pan: 8 },
    // Turnuri: panouri strobe pe fața dinspre portal, rotite spre public, prinse cu o țeavă pe cele două corzi.
    tower: { heights: [11.0, 13.5, 16.0, 18.5], offset: 0.45, pan: 35 },
    // Wash-uri pe partea din spate a deck-ului, în fața portalului; fiecare țintește un punct de pe banda
    // exterioară a inelului (aim = unghiul punctului, pentru partea +X).
    wash: { d: 16.2, xs: [1.3, 3.8, 6.3, 8.8, 11.2], aim: [80, 62, 42, 22, 4], scale: 0.85 },
    // Rândul din față: pe deck, lângă margine; la centru rămâne liber accesul de pe scări.
    front: { d: 0.5, perSide: 6, gap: 2.2, margin: 0.8, tilt: 65 },
    // Strobe-urile din față: pe fusta deck-ului, prinse cu bride; scările rămân libere.
    frontStrobes: { xs: [3.4, 7.6, 11.8], y: 0.95, tilt: 8 },
  },
};
