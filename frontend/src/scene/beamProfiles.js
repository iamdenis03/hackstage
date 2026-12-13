// Parametrii de randare pentru fascicule. Tot ce e aici se poate schimba la runtime
// (lil-gui cu ?gui) fără recompilare de shader: valorile ajung în atribute/uniforme.

// Per tip de corp. Unghiurile sunt semi-unghiuri (grade), distanțele în metri.
export const BEAM_PROFILES = {
  beam: {
    halfAngle: 1.6,      // fascicul foarte îngust
    range: 48,           // lungimea vizibilă maximă
    aperture: 0.085,     // raza lentilei
    edgeSoftness: 0.35,  // 0 = margine tăiată, 1 = complet difuz
    core: 3.2,           // concentrarea în centru (gaussiană)
    attenuation: 0.75,   // exponentul de divergență: 1 = fizic (energie conservată), 0 = fără
    lensGlow: 1.6,       // pata intensă de lângă lentilă
    lensEmission: 14,    // luminanța HDR a lentilei (pentru bloom)
    goboRays: 0,         // număr de raze în secțiune (0 = fără gobo)
    goboAmount: 0,
    goboSpeed: 0,
    intensity: 1.0,      // multiplicator de scattering pe tip
    surface: 1.0,        // multiplicator pentru lumina pe suprafețe
  },
  spot: {
    halfAngle: 7,
    range: 32,
    aperture: 0.11,
    edgeSoftness: 0.3,
    core: 1.4,
    attenuation: 0.8,
    lensGlow: 1.0,
    lensEmission: 9,
    goboRays: 14,
    goboAmount: 0.55,
    goboSpeed: 0.08,
    intensity: 1.0,
    surface: 0.2,
  },
  wash: {
    halfAngle: 16,
    range: 22,
    aperture: 0.17,
    edgeSoftness: 0.75,
    core: 0.9,
    attenuation: 0.9,
    lensGlow: 0.8,
    lensEmission: 6,
    goboRays: 16,
    goboAmount: 0.4,
    goboSpeed: 0.05,
    intensity: 1.0,
    surface: 0.04,
  },
};

// Atmosferă (globală, comună tuturor fasciculelor).
export const ATMOSPHERE = {
  hazeDensity: 0.4,      // suprascris de sceneConfig.haze.density
  scattering: 2.2,       // multiplicator global al luminii împrăștiate (2,2: fascicule vizibile lângă ecranele aprinse)
  extinction: 0.018,     // coeficient de extincție pe metru (de-a lungul fasciculului și al razei de vedere)
  anisotropy: 0.3,       // g din Henyey-Greenstein (>0 = mai luminos când privești spre sursă)
  noiseStrength: 0.85,   // variația de densitate a haze-ului
  noiseScale: 0.3,       // 1/m
  noiseSpeed: 0.25,      // m/s, curgere lentă
  surfaceIntensity: 1.0, // lumina pe podea/truss (SpotLight)
  exposure: 1.0,
  bloomStrength: 0.7,
  bloomRadius: 0.45,
  bloomThreshold: 1.6,   // prag pe luminanța HDR (înainte de tone mapping)
};

// Presetări de calitate: schimbă complexitatea reală a randării.
// Presetările de calitate: SINGURA sursă de adevăr pentru complexitatea randării (main.js le aplică).
// Schimbă doar randarea; show-ul (cue-uri, timp, culori, mișcare) e identic în toate.
export const QUALITY_PRESETS = {
  high: {
    label: 'HIGH',
    steps: 28,           // pași de ray marching per fascicul per pixel
    noise: true,         // zgomot 3D în haze
    noiseStride: 1,      // zgomotul evaluat la fiecare pas
    gobo: true,          // striații unghiulare (wash/spot)
    resolution: 1.0,     // rezoluția pasului volumetric față de canvas
    depthAwareUpsample: true, // contează doar când rezoluția efectivă e < 1 (ecrane Retina, vezi mai jos)
    maxPixelRatio: 2,    // geometria și lentilele rămân clare pe Retina
    effectsMaxPixelRatio: 1, // fasciculele volumetrice (moi oricum) la cel mult 1 pixel / pixel CSS: pe DPR 2 = ¼ din cost; bloom-ul rămâne complet
    surfaceLights: true, // true = toate spoturile, 'budget' = doar fasciculele randate, false = niciunul
    bloom: true,
    bloomScale: 1,       // rezoluția bloom-ului față de canvas (UnrealBloomPass lucrează oricum la ½ din ea)
    beamBudget: null,    // null = toate fasciculele volumetrice
    msaa: 4,             // eșantioane MSAA pe target-ul scenei (zăbrelele truss-ului nu sclipesc)
    screenLights: true,  // lumina ecranelor pe scenă (RectAreaLight)
    reflection: { mode: 'full', resolution: 0.5, blur: 1 }, // podea: toată scena se reflectă (B), ½ rezoluție
  },
  medium: {
    label: 'MEDIUM',
    steps: 14,
    noise: true,
    noiseStride: 2,      // zgomotul variază lent: la fiecare al doilea pas (−~15% cost, diferență invizibilă)
    gobo: true,
    resolution: 0.5,
    depthAwareUpsample: true,
    maxPixelRatio: 1.25,  // după look: la 1,5 MEDIUM avea cadre de 33 ms pe M4 (56 fps mediu); 1,25 = −30% pixeli
    surfaceLights: true,
    bloom: true,
    bloomScale: 0.5,
    beamBudget: null,
    msaa: 2,             // DPR 1,5 + 2 eșantioane: zăbrelele nu sclipesc, la jumătate din cost
    screenLights: 'merged', // o singură RectAreaLight pentru toate ecranele (HIGH: câte una pe ecran)
    reflection: { mode: 'emissive', resolution: 0.35, blur: 1 }, // doar sursele și ecranele (A)
  },
  low: {
    label: 'LOW',
    steps: 8,
    noise: false,        // densitate uniformă
    noiseStride: 1,
    gobo: false,
    resolution: 0.35,
    depthAwareUpsample: true,
    maxPixelRatio: 1,
    surfaceLights: false, // spoturile costă ~25% din cadru aici; podeaua rămâne luminată doar de lentile și bloom
    bloom: true,
    bloomScale: 0.35,    // bloom ieftin: păstrează strălucirea lentilelor
    beamBudget: 12,      // maxim 12 fascicule volumetrice randate (selecție simetrică, fixă)
    msaa: 0,
    screenLights: false,
    reflection: { mode: 'emissive', resolution: 0.2, blur: 1.3 },
  },
};
export const QUALITY_ORDER = ['high', 'medium', 'low'];

// Precedența din URL (deterministă): ?quality=high|medium|low  >  ?perf=2 (low)  >  ?perf / ?perf=1 (medium)  >  medium.
export function qualityFromParams(params) {
  const q = params.get('quality');
  if (q && QUALITY_PRESETS[q]) return q;
  if (params.has('perf')) return params.get('perf') === '2' ? 'low' : 'medium';
  return 'medium';
}

export function profileFor(type) {
  return BEAM_PROFILES[type] ?? BEAM_PROFILES.spot;
}
