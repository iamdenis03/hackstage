// Configurația secvenței de referință de 8 s (`?venue=portal&mode=wireframe`). Singura sursă pentru constante.
// Unități: metri, secunde, grade. Lumea: y în sus, publicul la -Z; din public, +X e în STÂNGA (convenția src/venue).
// Interpretul privește spre public (-Z): mâna lui DREAPTĂ e spre +X.

export const REF = {
  durationSec: 8,
  fps: 30,
  get frames() { return Math.round(this.durationSec * this.fps); }, // 240: cadrele 0…239, fără un cadru la 8,000 s
  export: { width: 1920, height: 1080, filename: 'hackstage-referinta-8s' },

  audio: { defaultStart: 0 }, // opțional: melodia aleasă de utilizator, începând de la `start` s

  performer: {
    // Înălțimi față de fața deck-ului, în poziția neutră (picioare drepte, brațe relaxate). Include ~5 cm de toc.
    headTop: 1.65,
    chin: 1.43,
    shoulder: 1.36,
    elbow: 1.04,
    wrist: 0.82,
    hip: 0.85,             // centrul articulației șoldului
    knee: 0.47,
    ankle: 0.09,           // gleznă ridicată de tocul cizmei
    shoulderWidth: 0.38,   // între articulațiile umerilor
    hipWidth: 0.34,        // lățimea bazinului (creste iliace), desenată ca bara bazinului
    hipJointHalf: 0.11,    // articulațiile șoldului, față de axa corpului (sub bara bazinului)
    pelvisBarY: 0.92,
    chestY: 1.22,
    neckTopY: 1.45,
    headCenterY: 1.54,
    headRadii: [0.075, 0.11, 0.09], // x, y, z (oval, nu sferă mare)
    handLen: 0.08,         // anvergura: 2·(0,19 + 0,32 + 0,22 + 0,08) = 1,62 m
    foot: { heelBack: 0.03, ball: 0.15, toe: 0.21 },

    // Poziția pe scenă: pe axa centrală, la `d` m în spatele marginii din față a deck-ului.
    root: { x: 0, d: 1.75 },
    gesture: 1,            // amplitudinea gesturilor brațului liber (1 = coregrafia de bază)
    stepLength: 0.3,       // un singur pas spre public
    sway: 1,               // legănarea pe beat
    bounce: 0.012,         // m, flexia genunchilor pe beat
    softKnee: 0.012,       // m, genunchi ușor îndoiți în animație (în poza neutră: 0)

    mic: {
      length: 0.2,
      handleRadius: [0.017, 0.021], // jos, sus
      headRadius: 0.026,
      mouth: [0, -0.07, -0.135],    // vârful microfonului, în cadrul capului (în fața gurii, ~1,50 m)
      axis: [0.22, -0.86, -0.46],   // de la vârf spre capătul de jos, în cadrul capului
      grip: 0.11,                   // m de la vârf până la mână
    },

    style: { color: 0xe9eef6, joint: 0.02, limb: 0.011, spine: 0.013 },
  },

  camera: {
    fov: 35,
    // Puncte de control relative la poziția inițială a interpretului (x, y deasupra deck-ului, z); publicul la -Z.
    path: [
      [-4.6, 1.5, -12.8],
      [-3.0, 1.38, -11.2],
      [-0.9, 1.2, -9.5],
      [1.5, 1.02, -8.1],
    ],
    // Ținta privirii (relativă la interpret, în același fel): urcă ținta ca interpretul să stea în treimea de jos.
    target: [
      [0.2, 3.25, 0],
      [0.15, 2.9, 0],
      [0.05, 2.45, 0],
      [0, 2.05, 0],
    ],
    ease: 0.35,            // 0 = viteză constantă, 1 = smootherstep (pornire/oprire de pe loc)
    near: 0.1,
    framing: { min: 0.2, max: 0.35, hardMax: 0.5 }, // fracțiunea din înălțimea cadrului ocupată de interpret
  },

};
