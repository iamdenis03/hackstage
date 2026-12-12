import * as THREE from 'three';
import { VolumetricBeams } from './volumetricBeams.js';
import { profileFor } from './beamProfiles.js';

// Coordonate (scene-config.schema.json): metri, y în sus, originea = centrul marginii
// din față a scenei la nivelul podelei; scena se întinde spre +Z, publicul e la -Z.
// pan 0 = spre public (-Z), pan +90 = spre +X; tilt 0 = orizontal, negativ = în jos.

const MAX_BEAMS = 24;
const DEG = Math.PI / 180;
const SURFACE_BASE = 60000; // candela pentru intensitate 1 (SpotLight fizic, decay 2); podeaua e foarte închisă
const STROBE_HDR = 14;     // luminanța panoului de strobe aprins
const DIMMER_GAMMA = 2;    // 1 = liniar, 2 = square law (curba implicită a multor console)
const SCREEN_GAIN = 0.9;   // luminanța liniară a ecranului la 100% (sub pragul bloom-ului)

function applyPanTilt(obj, pan, tilt) {
  obj.rotation.set(tilt * DEG, -pan * DEG, 0, 'YXZ');
}

export function panTiltToDir(pan, tilt, out = new THREE.Vector3()) {
  const p = pan * DEG;
  const t = tilt * DEG;
  return out.set(Math.sin(p) * Math.cos(t), Math.sin(t), -Math.cos(p) * Math.cos(t));
}

function buildTrusses(fixtures, material) {
  const group = new THREE.Group();
  const rows = new Map();
  for (const f of fixtures) {
    const [x, y, z] = f.position;
    if (y < 2) continue; // pe podea, fără truss
    const key = `${y.toFixed(1)}|${z.toFixed(1)}`;
    if (!rows.has(key)) rows.set(key, { y, z, xs: [] });
    rows.get(key).xs.push(x);
  }
  const T = 0.4;
  for (const { y, z, xs } of rows.values()) {
    const top = y + 0.55; // truss-ul stă deasupra capetelor
    const minX = Math.min(...xs) - 1;
    const maxX = Math.max(...xs) + 1;
    const legs = [];
    if (xs.length > 1) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(maxX - minX, T, T), material);
      bar.position.set((minX + maxX) / 2, top, z);
      group.add(bar);
      legs.push(minX, maxX);
    } else {
      legs.push(xs[0]); // turn vertical pentru un corp singur (ex. wash lateral)
    }
    for (const lx of legs) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(T, top, T), material);
      leg.position.set(lx, top / 2, z + (xs.length > 1 ? 0 : 0.6));
      group.add(leg);
    }
  }
  return group;
}

// opts.maxBeams: doar pentru pagina de test (?beamtest); produsul rămâne la 24.
export function buildScene(sceneConfig, scene, { maxBeams = MAX_BEAMS } = {}) {
  const root = new THREE.Group();
  root.name = `scene:${sceneConfig.sceneId}`;
  scene.add(root);

  const disposables = [];
  const track = (x) => (disposables.push(x), x);
  const palette = sceneConfig.palette;
  const { width, depth } = sceneConfig.dimensions;

  // Lumină ambientală foarte slabă: structura abia se ghicește când totul e stins.
  root.add(new THREE.HemisphereLight(0x8090b0, 0x050608, 0.12));

  // Podea: semi-lucioasă, ca petele de lumină și lentilele să se reflecte.
  const floorW = Math.max(width + 40, 80);
  const floorD = depth + 60;
  const floor = new THREE.Mesh(
    track(new THREE.PlaneGeometry(floorW, floorD)),
    track(new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.38, metalness: 0.15 }))
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, depth / 2 - 20);
  root.add(floor);

  const deck = new THREE.Mesh(
    track(new THREE.BoxGeometry(width, 0.05, depth)),
    track(new THREE.MeshStandardMaterial({ color: 0x15171d, roughness: 0.3, metalness: 0.2 }))
  );
  deck.position.set(0, 0.025, depth / 2);
  root.add(deck);

  // Max 24 beam (verificat aici, nu în schemă).
  let beamCount = 0;
  const fixtureDefs = sceneConfig.fixtures.filter((f) => {
    if (f.type !== 'beam') return true;
    beamCount += 1;
    return beamCount <= maxBeams;
  });
  if (beamCount > maxBeams) console.warn(`buildScene: ${beamCount} beam-uri, păstrez primele ${maxBeams}`);

  const trussMat = track(new THREE.MeshStandardMaterial({ color: 0x3a3e48, roughness: 0.45, metalness: 0.7 }));
  const trusses = buildTrusses(fixtureDefs, trussMat);
  trusses.children.forEach((m) => track(m.geometry));
  root.add(trusses);

  // Corpuri cu fascicul (orice în afară de strobe).
  const lit = fixtureDefs.filter((f) => f.type !== 'strobe');
  const beams = new VolumetricBeams(lit.length);

  // Capete: corp mat închis + lentilă emisivă HDR, câte un InstancedMesh pentru fiecare.
  // Lentila e exact în originea pivotului = punctul din care pleacă fasciculul.
  const bodyGeo = track(new THREE.CylinderGeometry(0.2, 0.24, 0.5, 20));
  bodyGeo.rotateX(Math.PI / 2);
  bodyGeo.translate(0, 0, 0.26);
  const bodies = new THREE.InstancedMesh(bodyGeo, track(new THREE.MeshStandardMaterial({ color: 0x101114, roughness: 0.5, metalness: 0.6 })), Math.max(lit.length, 1));
  const lensGeo = track(new THREE.CircleGeometry(1, 24));
  lensGeo.rotateY(Math.PI); // normala spre -Z local (direcția fasciculului)
  lensGeo.translate(0, 0, -0.005);
  const lenses = new THREE.InstancedMesh(lensGeo, track(new THREE.MeshBasicMaterial({ color: 0xffffff })), Math.max(lit.length, 1));
  for (const m of [bodies, lenses]) {
    m.count = lit.length;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(m);
  }
  lenses.setColorAt(0, new THREE.Color(0)); // creează instanceColor

  const strobeGeo = track(new THREE.BoxGeometry(0.9, 0.35, 0.2));
  const fixtures = new Map();
  const groupCounters = {};
  let headIndex = 0;

  for (const def of fixtureDefs) {
    const index = (groupCounters[def.group] = (groupCounters[def.group] ?? -1) + 1);
    const pivot = new THREE.Object3D();
    pivot.position.fromArray(def.position);
    applyPanTilt(pivot, def.pan, def.tilt);
    root.add(pivot);

    const entry = {
      id: def.id,
      group: def.group,
      type: def.type,
      index,
      basePan: def.pan,
      baseTilt: def.tilt,
      position: def.position.slice(),
      object: pivot,
      state: { intensity: 0, color: new THREE.Color(palette.primary), pan: def.pan, tilt: def.tilt },
    };

    if (def.type !== 'strobe') {
      const profile = profileFor(def.type);
      entry.profile = profile;
      entry.beamIndex = beams.add(profile, index * 1.7 + def.position[0]);
      entry.headIndex = headIndex++;
      entry.dir = new THREE.Vector3();
      // Lumina pe suprafețe: SpotLight separat de scattering-ul volumetric.
      const spot = new THREE.SpotLight(0xffffff, 0, profile.range * 1.4, profile.halfAngle * 1.15 * DEG, Math.min(1, profile.edgeSoftness + 0.15), 2);
      spot.position.fromArray(def.position);
      root.add(spot, spot.target);
      entry.spot = spot;
    } else {
      const panel = new THREE.Mesh(strobeGeo, track(new THREE.MeshBasicMaterial({ color: 0x000000 })));
      pivot.add(panel);
      entry.panel = panel;
    }
    fixtures.set(def.id, entry);
  }

  const tmpColor = new THREE.Color();
  const tmpMat = new THREE.Matrix4();
  const scaleMat = new THREE.Matrix4();
  let surfaceIntensity = 1;
  let lensEmissionScale = 1;
  let dimmerGamma = DIMMER_GAMMA;

  function render(entry) {
    const { color, pan, tilt } = entry.state;
    // Curba de dimmer: intensitatea logică (0–1, din cue-uri) → lumina emisă. Square law ca pe console:
    // 13% logic ≈ 2% lumină, deci între beat-uri scena chiar se odihnește și pulsul are contrast.
    const intensity = Math.pow(entry.state.intensity, dimmerGamma);
    applyPanTilt(entry.object, pan, tilt);
    if (entry.panel) {
      entry.panel.material.color.copy(color).multiplyScalar(intensity * STROBE_HDR);
      return;
    }
    const p = entry.profile;
    entry.object.updateMatrix();
    panTiltToDir(pan, tilt, entry.dir);
    // Bugetul de fascicule (LOW): corpul rămâne în scenă (lentilă, spot, stare); doar volumul nu se mai randează.
    beams.set(entry.beamIndex, entry.object.position, entry.dir, color, entry.volumetric === false ? 0 : intensity * p.intensity);

    bodies.setMatrixAt(entry.headIndex, entry.object.matrix);
    const s = p.aperture * 1.15;
    tmpMat.copy(entry.object.matrix).multiply(scaleMat.makeScale(s, s, 1));
    lenses.setMatrixAt(entry.headIndex, tmpMat);
    tmpColor.copy(color).multiplyScalar(intensity * p.lensEmission * lensEmissionScale);
    lenses.setColorAt(entry.headIndex, tmpColor);
    bodies.instanceMatrix.needsUpdate = true;
    lenses.instanceMatrix.needsUpdate = true;
    lenses.instanceColor.needsUpdate = true;

    const spot = entry.spot;
    spot.color.copy(color);
    spot.intensity = intensity * p.surface * surfaceIntensity * SURFACE_BASE;
    spot.target.position.copy(entry.object.position).addScaledVector(entry.dir, 10);
    spot.target.updateMatrixWorld();
  }

  // Actualizare parțială: doar câmpurile date se schimbă. color = hex string, număr sau THREE.Color.
  function setFixture(id, { intensity, color, pan, tilt } = {}) {
    const entry = fixtures.get(id);
    if (!entry) return;
    const s = entry.state;
    if (intensity !== undefined) s.intensity = Math.max(0, Math.min(1, intensity));
    if (color !== undefined) s.color.set(color);
    if (pan !== undefined) s.pan = pan;
    if (tilt !== undefined) s.tilt = tilt;
    render(entry);
  }

  // După ce se schimbă BEAM_PROFILES (lil-gui) sau setările globale de suprafață/lentilă.
  function refreshProfiles({ surface = surfaceIntensity, lensEmission = lensEmissionScale, dimmer = dimmerGamma } = {}) {
    dimmerGamma = dimmer;
    surfaceIntensity = surface;
    lensEmissionScale = lensEmission;
    for (const e of fixtures.values()) {
      if (e.profile) {
        beams.setProfile(e.beamIndex, e.profile);
        e.spot.angle = e.profile.halfAngle * 1.15 * DEG;
        e.spot.penumbra = Math.min(1, e.profile.edgeSoftness + 0.15);
        e.spot.distance = e.profile.range * 1.4;
      }
      render(e);
    }
  }

  // Luminile pe suprafețe: true = toate, 'budget' = doar corpurile din bugetul de fascicule, false = niciuna.
  // Schimbă numărul de lumini → recompilarea materialelor standard: doar la schimbarea calității, nu în show.
  let surfaceMode = true;
  function setSurfaceLights(mode) {
    surfaceMode = mode;
    for (const e of fixtures.values()) {
      if (e.spot) e.spot.visible = mode === true || (mode === 'budget' && e.volumetric !== false);
    }
  }

  // Bugetul de fascicule volumetrice: n = număr maxim (null = toate). Selecție deterministă și simetrică,
  // calculată o dată (nu pe frame): fiecare grup păstrează întâi o pereche, apoi perechile se împart după
  // fracțiunea lipsă; în grup se aleg poziții simetrice față de centru, după x.
  function selectBeams(n) {
    const lit = [...fixtures.values()].filter((e) => e.profile);
    if (!(n > 0) || lit.length <= n) return new Set(lit.map((e) => e.id));
    const groups = new Map();
    lit.forEach((e, order) => {
      if (!groups.has(e.group)) groups.set(e.group, []);
      groups.get(e.group).push({ e, order });
    });
    const gs = [...groups.values()].map((list) => ({ list: list.sort((a, b) => a.e.position[0] - b.e.position[0] || a.order - b.order), q: 0 }));
    let left = n;
    for (const g of gs) { const k = Math.min(g.list.length, 2, left); g.q = k; left -= k; }
    // Perechi (simetrie); un corp singur doar ca centru al unui grup cu număr impar de corpuri.
    const missing = (g) => (g.list.length - g.q) / g.list.length;
    while (left > 0) {
      const can = (g) => {
        const room = g.list.length - g.q;
        if (left >= 2) return room >= 2 || (room === 1 && g.list.length % 2 === 1);
        return room >= 1 && g.list.length % 2 === 1 && g.q % 2 === 0;
      };
      let best = null;
      for (const g of gs) if (can(g) && (!best || missing(g) > missing(best))) best = g;
      if (!best) break;
      const add = left >= 2 && best.list.length - best.q >= 2 ? 2 : 1;
      best.q += add;
      left -= add;
    }
    const chosen = new Set();
    for (const { list, q } of gs) {
      const m = list.length;
      if (q >= m) { list.forEach(({ e }) => chosen.add(e.id)); continue; }
      for (let j = 0; j < Math.floor(q / 2); j++) {
        const i = Math.floor(((j + 0.5) * m) / q);
        chosen.add(list[i].e.id);
        chosen.add(list[m - 1 - i].e.id);
      }
      if (q % 2 === 1) chosen.add(list[(m - 1) >> 1].e.id);
    }
    return chosen;
  }
  function setBeamBudget(n) {
    const chosen = selectBeams(n);
    for (const e of fixtures.values()) {
      if (!e.profile) continue;
      e.volumetric = chosen.has(e.id);
      render(e);
    }
    setSurfaceLights(surfaceMode);
    return chosen.size;
  }

  // Ecrane: plane cu MeshBasicMaterial, fața spre public. Sunt canale de afișaj, nu corpuri mobile:
  // setScreen moduleză doar nuanța și luminozitatea (material.color înmulțește o eventuală textură,
  // deci conținutul se păstrează). Luminanța maximă 1 (sub pragul bloom-ului de 1,6): fără bloom pe tot ecranul.
  const screens = new Map();
  for (const item of sceneConfig.screens.items) {
    const geo = track(new THREE.PlaneGeometry(item.size[0], item.size[1]));
    const mesh = new THREE.Mesh(geo, track(new THREE.MeshBasicMaterial({ color: 0x07090e, side: THREE.DoubleSide })));
    mesh.position.fromArray(item.position);
    mesh.rotation.y = Math.PI;
    mesh.userData.role = item.role;
    mesh.userData.baseColor = new THREE.Color(palette.secondary);
    mesh.userData.state = { brightness: 0, color: new THREE.Color(palette.secondary) };
    root.add(mesh);
    screens.set(item.id, mesh);
  }

  function setScreen(id, { brightness, color } = {}) {
    const mesh = screens.get(id);
    if (!mesh) return;
    const s = mesh.userData.state;
    if (brightness !== undefined) s.brightness = Math.max(0, Math.min(1, brightness));
    if (color !== undefined) s.color.set(color);
    // Fără textură: ecranul afișează nuanța. Cu textură: aceeași valoare o tentează și o atenuează. 0 = negru.
    mesh.material.color.copy(s.color).multiplyScalar(SCREEN_GAIN * s.brightness);
  }

  // Stare inițială vizibilă (până pornește cue player-ul).
  for (const entry of fixtures.values()) {
    const initial = {
      beam: { intensity: 0.8, color: palette.primary },
      spot: { intensity: 0.8, color: palette.accent },
      wash: { intensity: 0.6, color: palette.accent },
      strobe: { intensity: 0, color: palette.accent },
    }[entry.type] ?? { intensity: 0.8, color: palette.accent };
    entry.baseColor = new THREE.Color(initial.color); // culoarea de bază (fără cue), folosită de cuePlayer
    setFixture(entry.id, initial);
  }
  for (const id of screens.keys()) setScreen(id, { brightness: 0.08 });

  function dispose() {
    scene.remove(root);
    bodies.dispose();
    lenses.dispose();
    beams.dispose();
    for (const e of fixtures.values()) if (e.spot) e.spot.dispose();
    disposables.forEach((d) => d.dispose());
  }

  return {
    fixtures,
    setFixture,
    setScreen,
    screens,
    root,
    beams,
    volumeScene: beams.scene,
    refreshProfiles,
    setSurfaceLights,
    setBeamBudget,
    dispose,
  };
}
