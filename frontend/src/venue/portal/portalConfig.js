// THE PORTAL — dimensiunile scenei, într-un singur loc (metri). Convenția aplicației: Y în sus, X = lățimea,
// publicul la -Z (fața scenei spre -Z), solul la Y = 0, axa scenei la X = 0. Văzut din public, +X e în STÂNGA.
//
// Măsurate pe poza de referință (1672×941): scara ≈ 0,034 m/px (portalul = 24 m), camera ridicată ~15°,
// deci tot ce e mai în spate apare mai sus în poză (corectat la ridicarea fiecărui nivel). Distanțele „d”
// sunt adâncimi în spatele marginii din față a scenei (apron).
//
// Abateri față de propunerea din card (după referință):
//  - ecranul rotund: Ø 15,8 m, nu 18,5. În poză raportul interior/exterior e 0,65, nu 0,77.
//  - lățimea totală ≈ 56 m (din poză), nu 60.
//  - turnurile de truss stau pe nivelul 1 al aripii (baza la 6,9 m), cu vârful la ~24,7 m.

export const FRONT_Z = -14.5; // marginea din față a apron-ului; portalul are centrul la z = 0

export const PORTAL_STAGE = {
  portal: {
    center: [0, 12.7, 0],
    outerR: 12,
    innerR: 8.0,     // = raza ecranului LED
    depth: 3.5,      // adâncimea axială (în poză ecranul stă mult în spatele feței: se vede peretele interior jos)
    segments: 192,   // rezoluția unghiulară (silueta nu trebuie să pară poligonală)
    ledRecess: 3.2,  // cât de adânc stă ecranul față de fața ramei
  },
  // Contraforturile din stânga-jos și dreapta-jos (de la inel la deck), conturul pentru partea +X.
  // „Piciorul” umple colțul dintre arcul de jos al inelului, deck și verticala x = footX (silueta din poză).
  portalSupport: { footX: 11.3, depth: 3.0 },
  apron: { width: 31, depth: 4, height: 1.75 },          // platforma joasă din față
  deck: { width: 26.6, depth: 12.5, height: 2.8 },      // deck-ul principal (de la apron până în spatele portalului)
  stairs: { width: 2.8, steps: 4 },                     // din apron pe deck, la centru
  booth: { width: 6, height: 1.5, depth: 1.8, d: 8.5 }, // pupitrul DJ (d = fața lui)
  flightCases: { size: [1.6, 0.9, 1.0], rows: [{ x0: 3.4, n: 3, d: 9.2 }] }, // de oglindit
  // Aripile: 4 niveluri pe fiecare parte, de jos în sus. x0..x1 = de la portal spre exterior (partea +X),
  // y0 = baza ecranului, h = înălțimea ecranului, d = cât de în spate e fața nivelului.
  wing: {
    riserHeight: 3.55, // scaffold-ul de sub nivelul 1
    levels: [
      { x0: 13.3, x1: 27.8, y0: 3.55, h: 3.6, d: 0 },
      { x0: 11.5, x1: 26.6, y0: 7.35, h: 3.45, d: 2 },
      { x0: 12.1, x1: 24.7, y0: 10.85, h: 3.15, d: 4 },
      { x0: 12.1, x1: 18.1, y0: 14.05, h: 3.0, d: 6 },
    ],
    depth: 3.2,        // adâncimea fiecărui nivel (nivelul de deasupra stă pe spatele lui, retras cu 2 m)
    // Structura din spatele treptelor, până la portal: ascunsă din camera de referință (sub nivelul 3),
    // dar leagă aripa de portal în vederile laterale (altfel aripile par lipite pe un fundal gol).
    backing: { x0: 12.1, x1: 24.7, d0: 9.2, d1: 16, top: 10.8 },
    screenDepth: 0.35, // grosimea panoului LED
  },
  truss: { x: 18.9, d: 1, base: 7.15, top: 24.7, size: 1.0, arm: { inner: 18.3, outer: 21.9, rise: 0.6, drop: 1.3, forward: 1.0 } },
  lineArray: { x: 20.0, d: -0.4, top: 21.4, boxes: 10, box: [2.1, 0.92, 1.3], splayDeg: [0, 0.5, 1, 1.5, 2.5, 3.5, 5, 6.5, 8, 9.5] },
  // Puncte de prindere pentru astronautul de mai târziu (doar Object3D, fără geometrie).
  astronaut: { gloveClock: [10, 2], bodyBehind: 4.5, bodyHeight: 26 },
};
