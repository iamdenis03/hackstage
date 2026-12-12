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
  scattering: 1.0,       // multiplicator global al luminii împrăștiate
  extinction: 0.03,      // coeficient de extincție pe metru (de-a lungul fasciculului și al razei de vedere)
  anisotropy: 0.3,       // g din Henyey-Greenstein (>0 = mai luminos când privești spre sursă)
  noiseStrength: 0.85,   // variația de densitate a haze-ului
  noiseScale: 0.3,       // 1/m
  noiseSpeed: 0.25,      // m/s, curgere lentă
  surfaceIntensity: 1.0, // lumina pe podea/truss (SpotLight)
  exposure: 1.0,
  bloomStrength: 0.45,
  bloomRadius: 0.45,
  bloomThreshold: 1.6,   // prag pe luminanța HDR (înainte de tone mapping)
};

// Presetări de calitate: schimbă complexitatea reală a randării.
export const QUALITY_PRESETS = {
  low: {
    steps: 6,            // pași de ray marching per fascicul per pixel
    noise: false,        // fără zgomot 3D (densitate uniformă)
    resolution: 0.35,    // rezoluția pasului volumetric față de canvas
    maxPixelRatio: 1,
    surfaceLights: false,
    bloom: false,
    depthAwareUpsample: true,
  },
  medium: {
    steps: 14,
    noise: true,
    resolution: 0.5,
    maxPixelRatio: 1.5,
    surfaceLights: true,
    bloom: true,
    depthAwareUpsample: true,
  },
  high: {
    steps: 28,
    noise: true,
    resolution: 1.0,
    maxPixelRatio: 2,
    surfaceLights: true,
    bloom: true,
    depthAwareUpsample: false, // rezoluție completă, nu e nevoie
  },
};

export function profileFor(type) {
  return BEAM_PROFILES[type] ?? BEAM_PROFILES.spot;
}
