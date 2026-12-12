import * as THREE from 'three';
import { VolumetricBeams } from './volumetricBeams.js';
import { profileFor } from './beamProfiles.js';
import { REFLECT_LAYER } from './floorReflection.js';
import { buildStructure, fixtureGeometries, LENS_Z, ignoreSpotLights } from './stageStructure.js';
import { createScreenContent } from './screenContent.js';

// Coordonate (scene-config.schema.json): metri, y în sus, originea = centrul marginii
// din față a scenei la nivelul podelei; scena se întinde spre +Z, publicul e la -Z.
// pan 0 = spre public (-Z), pan +90 = spre +X; tilt 0 = orizontal, negativ = în jos.

const MAX_BEAMS = 24;
const DEG = Math.PI / 180;
const SURFACE_BASE = 60000; // candela pentru intensitate 1 (SpotLight fizic, decay 2); podeaua e foarte închisă
const STROBE_HDR = 14;     // luminanța panoului de strobe aprins
const DIMMER_GAMMA = 2;    // 1 = liniar, 2 = square law (curba implicită a multor console)
const SCREEN_GAIN = 1.5;   // luminanța liniară a ecranului la 100% (sub pragul bloom-ului)
const SCREEN_LIGHT = 6;
const BOUNCE = 0.8;        // lumina împrăștiată de haze, față de media luminii emise de corpuri  // cât luminează ecranul scena (RectAreaLight), față de luminanța lui

function applyPanTilt(obj, pan, tilt) {
  obj.rotation.set(tilt * DEG, -pan * DEG, 0, 'YXZ');
}

export function panTiltToDir(pan, tilt, out = new THREE.Vector3()) {
  const p = pan * DEG;
  const t = tilt * DEG;
  return out.set(Math.sin(p) * Math.cos(t), Math.sin(t), -Math.cos(p) * Math.cos(t));
}

// opts.maxBeams: doar pentru pagina de test (?beamtest); produsul rămâne la 24.
export function buildScene(sceneConfig, scene, { maxBeams = MAX_BEAMS, reflection = null } = {}) {
  const root = new THREE.Group();
  root.name = `scene:${sceneConfig.sceneId}`;
  scene.add(root);

  const disposables = [];
  const track = (x) => (disposables.push(x), x);
  const palette = sceneConfig.palette;
  const { width, depth } = sceneConfig.dimensions;

  // Lumină ambientală foarte slabă (cerul de noapte); metalul trăiește din env map (main.js) și din ecrane.
  root.add(new THREE.HemisphereLight(0x6a7896, 0x040506, 0.05));

  // Podea: neagră, satinată (dielectric, roughness mic-mediu). Reflexiile planare vin din floorReflection.js
  // (Fresnel + blur după roughness), petele de lumină din SpotLight-uri, ambele în același material PBR.
  const floorW = Math.max(width * 3, 120);
  const floorD = depth + Math.max(width * 2, 80);
  const floorMat = track(new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.5, metalness: 0, envMapIntensity: 0.2 }));
  reflection?.patch(floorMat, 0.4);
  const floor = new THREE.Mesh(track(new THREE.PlaneGeometry(floorW, floorD)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, depth / 2 - floorD / 2 + depth / 2 + 8);
  root.add(floor);

  const deckMat = track(new THREE.MeshStandardMaterial({ color: 0x0a0b0e, roughness: 0.26, metalness: 0, envMapIntensity: 0.3 }));
  reflection?.patch(deckMat);
  const deck = new THREE.Mesh(track(new THREE.BoxGeometry(width, 0.05, depth)), deckMat);
  deck.position.set(0, 0.025, depth / 2);
  root.add(deck);
  if (reflection) reflection.hidden = [floor, deck];

  // Max 24 beam (verificat aici, nu în schemă).
  let beamCount = 0;
  const fixtureDefs = sceneConfig.fixtures.filter((f) => {
    if (f.type !== 'beam') return true;
    beamCount += 1;
    return beamCount <= maxBeams;
  });
  if (beamCount > maxBeams) console.warn(`buildScene: ${beamCount} beam-uri, păstrez primele ${maxBeams}`);

  const structure = buildStructure(sceneConfig, fixtureDefs, track);
  root.add(structure.group);

  // Corpuri cu fascicul (orice în afară de strobe).
  const lit = fixtureDefs.filter((f) => f.type !== 'strobe');
  const beams = new VolumetricBeams(lit.length);

  // Moving head-uri: yoke + bază (pan) și cap (pan + tilt), plus lentila emisivă HDR: câte un InstancedMesh.
  // Capul e centrat pe axa de tilt (= pivotul = originea fasciculului); lentila stă în fața lui, la LENS_Z.
  const fxGeo = fixtureGeometries(track);
  const housingMat = track(ignoreSpotLights(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.42, metalness: 0.35, envMapIntensity: 0.8 })));
  const bodies = new THREE.InstancedMesh(fxGeo.head, housingMat, Math.max(lit.length, 1));
  const yokes = new THREE.InstancedMesh(fxGeo.yoke, housingMat, Math.max(lit.length, 1));
  const lensGeo = track(new THREE.CircleGeometry(1, 24));
  lensGeo.rotateY(Math.PI); // normala spre -Z local (direcția fasciculului)
  lensGeo.translate(0, 0, -0.005);
  const lenses = new THREE.InstancedMesh(lensGeo, track(new THREE.MeshBasicMaterial({ color: 0xffffff })), Math.max(lit.length, 1));
  lenses.layers.enable(REFLECT_LAYER); // sursele se reflectă în podea pe toate nivelurile de calitate
  for (const m of [bodies, yokes, lenses]) {
    m.count = lit.length;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    root.add(m);
  }
  lenses.setColorAt(0, new THREE.Color(0)); // creează instanceColor

  const strobeGeo = track(new THREE.BoxGeometry(0.9, 0.35, 0.04));
  strobeGeo.translate(0, 0, -0.1);
  const strobeHousing = track(new THREE.BoxGeometry(1.02, 0.46, 0.22));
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
      entry.hanging = def.position[1] >= 2; // pe truss: baza în sus; pe podea: baza în jos
      entry.headScale = Math.max(1, (profile.aperture * 1.15) / 0.14); // wash: cap mai mare, pe măsura lentilei
      entry.dir = new THREE.Vector3();
      // Lumina pe suprafețe: SpotLight separat de scattering-ul volumetric.
      const spot = new THREE.SpotLight(0xffffff, 0, profile.range * 1.4, profile.halfAngle * 1.15 * DEG, Math.min(1, profile.edgeSoftness + 0.15), 2);
      spot.position.fromArray(def.position);
      root.add(spot, spot.target);
      entry.spot = spot;
    } else {
      const panel = new THREE.Mesh(strobeGeo, track(new THREE.MeshBasicMaterial({ color: 0x000000 })));
      panel.layers.enable(REFLECT_LAYER);
      pivot.add(panel, new THREE.Mesh(strobeHousing, housingMat));
      entry.panel = panel;
    }
    fixtures.set(def.id, entry);
  }

  const tmpColor = new THREE.Color();
  const tmpMat = new THREE.Matrix4();
  const scaleMat = new THREE.Matrix4();
  const yokeMat = new THREE.Matrix4();
  const flipMat = new THREE.Matrix4().makeRotationZ(Math.PI);
  const lensOffset = new THREE.Matrix4();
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

    const k = entry.headScale;
    tmpMat.copy(entry.object.matrix).multiply(scaleMat.makeScale(k, k, k));
    bodies.setMatrixAt(entry.headIndex, tmpMat);
    yokeMat.makeRotationY(-pan * DEG).setPosition(entry.object.position);
    if (!entry.hanging) yokeMat.multiply(flipMat);
    yokes.setMatrixAt(entry.headIndex, yokeMat.multiply(scaleMat.makeScale(k, k, k)));
    const s = p.aperture * 1.15;
    tmpMat.copy(entry.object.matrix).multiply(lensOffset.makeTranslation(0, 0, LENS_Z * k - 0.012)).multiply(scaleMat.makeScale(s, s, 1));
    lenses.setMatrixAt(entry.headIndex, tmpMat);
    tmpColor.copy(color).multiplyScalar(intensity * p.lensEmission * lensEmissionScale);
    lenses.setColorAt(entry.headIndex, tmpColor);
    bodies.instanceMatrix.needsUpdate = true;
    yokes.instanceMatrix.needsUpdate = true;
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
  const content = createScreenContent(sceneConfig);
  for (const item of sceneConfig.screens.items) {
    const geo = track(new THREE.PlaneGeometry(item.size[0], item.size[1]));
    const mesh = new THREE.Mesh(geo, track(content.makeMaterial(item)));
    mesh.position.fromArray(item.position);
    mesh.rotation.y = Math.PI;
    mesh.layers.enable(REFLECT_LAYER);
    mesh.userData.role = item.role;
    mesh.userData.baseColor = new THREE.Color(palette.secondary);
    mesh.userData.state = { brightness: 0, color: new THREE.Color(palette.secondary) };
    root.add(mesh);
    screens.set(item.id, mesh);
    // Lumina ecranului pe scenă (podea, truss, corpuri): RectAreaLight spre public, culoarea = media afișată.
    const area = new THREE.RectAreaLight(0x000000, 0, item.size[0], item.size[1]);
    area.position.set(item.position[0], item.position[1], item.position[2] - 0.05);
    area.lookAt(item.position[0], item.position[1], item.position[2] - 1);
    root.add(area);
    mesh.userData.area = area;
  }

  // MEDIUM: o singură RectAreaLight pe dreptunghiul care cuprinde toate ecranele (fluxul total păstrat:
  // culoare = Σ culoare_i·arie_i / arie_totală). LTC costă per lumină, pe fiecare pixel PBR; HIGH păstrează câte una pe ecran.
  let mergedArea = null;
  let mergedAreaSize = 0;
  if (screens.size > 1) {
    const box = new THREE.Box3();
    let zSum = 0;
    for (const item of sceneConfig.screens.items) {
      box.expandByPoint(new THREE.Vector3(item.position[0] - item.size[0] / 2, item.position[1] - item.size[1] / 2, 0));
      box.expandByPoint(new THREE.Vector3(item.position[0] + item.size[0] / 2, item.position[1] + item.size[1] / 2, 0));
      zSum += item.position[2];
    }
    const z = zSum / sceneConfig.screens.items.length;
    const w = box.max.x - box.min.x;
    const h = box.max.y - box.min.y;
    mergedAreaSize = w * h;
    mergedArea = new THREE.RectAreaLight(0x000000, 0, w, h);
    mergedArea.position.set((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, z - 0.05);
    mergedArea.lookAt(mergedArea.position.x, mergedArea.position.y, z - 1);
    mergedArea.visible = false;
    root.add(mergedArea);
  }
  let screenLightMode = 'each';

  function setScreen(id, { brightness, color } = {}) {
    const mesh = screens.get(id);
    if (!mesh) return;
    const s = mesh.userData.state;
    if (brightness !== undefined) s.brightness = Math.max(0, Math.min(1, brightness));
    if (color !== undefined) s.color.set(color);
    // Conținutul procedural e tentat și atenuat de cue (nu înlocuit). 0 = negru, inclusiv lumina ecranului.
    mesh.material.uniforms.uTint.value.copy(s.color);
    mesh.material.uniforms.uBrightness.value = s.brightness;
    mesh.material.uniforms.uGain.value = SCREEN_GAIN;
    updateScreenLight(mesh, content.averageColor(mesh.material));
  }

  // avg = culoarea medie afișată (liniar), dată de conținutul procedural; fără conținut = culoarea plată.
  let screenLightGain = 1;
  function updateScreenLight(mesh, avg = null) {
    const a = mesh.userData.area;
    if (!a) return;
    a.color.copy(avg);
    a.intensity = SCREEN_LIGHT * screenLightGain;
  }
  // Pe frame, înainte de randare, cu același timp ca cue player-ul (getSongTime / ceasul exportului).
  function updateScreens(t) {
    content.update(t);
    for (const m of screens.values()) updateScreenLight(m, content.averageColor(m.material));
    if (mergedArea && screenLightMode === 'merged') {
      mergedArea.color.setRGB(0, 0, 0);
      for (const m of screens.values()) {
        const a = m.userData.area;
        const k = (a.width * a.height) / mergedAreaSize;
        mergedArea.color.r += a.color.r * k; mergedArea.color.g += a.color.g * k; mergedArea.color.b += a.color.b * k;
      }
      mergedArea.intensity = SCREEN_LIGHT * screenLightGain;
    }
    updateBounce();
  }

  // Lumina împrăștiată de haze (fasciculele aprinse luminează slab tot spațiul, în culorile lor): un
  // HemisphereLight a cărui culoare = media luminii emise de corpuri. Blackout total → 0. Fără ea, structura
  // ar dispărea complet în negru; cu ea, truss-ul prinde discret culorile show-ului.
  const bounce = new THREE.HemisphereLight(0x000000, 0x000000, 1);
  root.add(bounce);
  const bounceSum = new THREE.Color();
  let bounceGain = BOUNCE;
  function updateBounce() {
    bounceSum.setRGB(0, 0, 0);
    let n = 0;
    for (const e of fixtures.values()) {
      n += 1;
      const w = Math.pow(e.state.intensity, dimmerGamma) * (e.profile ? e.profile.intensity : 0.4);
      if (w > 0) bounceSum.r += e.state.color.r * w, bounceSum.g += e.state.color.g * w, bounceSum.b += e.state.color.b * w;
    }
    const k = n ? bounceGain / n : 0;
    bounce.color.copy(bounceSum).multiplyScalar(k);
    bounce.groundColor.copy(bounceSum).multiplyScalar(k * 0.35);
  }
  // Env map-ul nopții doar pe metal (truss, carcase, boxe): acolo dă highlight-urile. Podeaua și deck-ul au
  // reflexia planară, iar pe ele (jumătate din ecran) eșantionarea env map-ului costa fără să se vadă.
  function setEnvironment(tex) {
    for (const m of [...Object.values(structure.materials), housingMat]) {
      if (m === structure.materials.drapeMat) continue;
      if (!!m.envMap !== !!tex) m.needsUpdate = true;
      m.envMap = tex;
    }
  }

  // mode: true / 'each' = câte o lumină pe ecran, 'merged' = una pentru toate, false = fără.
  function setScreenLights(mode) {
    screenLightMode = mode === true ? 'each' : mode === 'merged' && !mergedArea ? 'each' : mode || false;
    for (const m of screens.values()) if (m.userData.area) m.userData.area.visible = screenLightMode === 'each';
    if (mergedArea) mergedArea.visible = screenLightMode === 'merged';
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
    yokes.dispose();
    lenses.dispose();
    beams.dispose();
    for (const e of fixtures.values()) if (e.spot) e.spot.dispose();
    if (mergedArea) mergedArea.dispose();
    disposables.forEach((d) => d.dispose());
  }

  return {
    dims: { ...sceneConfig.dimensions },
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
    setScreenLights,
    setEnvironment,
    updateScreens,
    screenContent: content,
    structure,
    dispose,
  };
}
