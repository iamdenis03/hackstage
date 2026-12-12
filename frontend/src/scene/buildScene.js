import * as THREE from 'three';

// Coordonate (scene-config.schema.json): metri, y în sus, originea = centrul marginii
// din față a scenei la nivelul podelei; scena se întinde spre +Z, publicul e la -Z.
// pan 0 = spre public (-Z), pan +90 = spre +X; tilt 0 = orizontal, negativ = în jos.

const MAX_BEAMS = 24;
const DEG = Math.PI / 180;

const CONE = {
  beam: { length: 40, radius: 1.2, alpha: 0.12 },
  wash: { length: 22, radius: 6, alpha: 0.05 },
};

// Conul are vârful în origine și se întinde pe -Z local (direcția de pan/tilt 0).
function makeConeGeometry({ length, radius }) {
  const g = new THREE.ConeGeometry(radius, length, 24, 1, true);
  g.translate(0, -length / 2, 0); // vârf în 0, baza la y = -length
  g.rotateX(Math.PI / 2); // y = -length → z = -length
  return g;
}

function applyPanTilt(obj, pan, tilt) {
  obj.rotation.set(tilt * DEG, -pan * DEG, 0, 'YXZ');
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
  const T = 0.4; // grosimea truss-ului
  for (const { y, z, xs } of rows.values()) {
    const top = y + 0.35; // truss-ul stă deasupra capetelor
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
      leg.position.set(lx, top / 2, z);
      group.add(leg);
    }
  }
  return group;
}

export function buildScene(sceneConfig, scene) {
  const root = new THREE.Group();
  root.name = `scene:${sceneConfig.sceneId}`;
  scene.add(root);

  const disposables = [];
  const track = (x) => (disposables.push(x), x);
  const palette = sceneConfig.palette;
  const { width, depth } = sceneConfig.dimensions;

  // Lumină ambientală slabă, doar ca structura să nu fie complet neagră.
  root.add(new THREE.HemisphereLight(0x8090b0, 0x050608, 0.25));

  // Podea: un singur plan închis la culoare (scenă + zona publicului).
  const floorW = Math.max(width + 40, 80);
  const floorD = depth + 60;
  const floor = new THREE.Mesh(
    track(new THREE.PlaneGeometry(floorW, floorD)),
    track(new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.6, metalness: 0 }))
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, depth / 2 - 20);
  root.add(floor);

  // Muchia scenei (deck subțire), ca să se vadă unde începe scena.
  const deck = new THREE.Mesh(
    track(new THREE.BoxGeometry(width, 0.05, depth)),
    track(new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.5 }))
  );
  deck.position.set(0, 0.025, depth / 2);
  root.add(deck);

  // Fixtures (max 24 beam, verificat aici, nu în schemă).
  let beamCount = 0;
  const fixtureDefs = sceneConfig.fixtures.filter((f) => {
    if (f.type !== 'beam') return true;
    beamCount += 1;
    return beamCount <= MAX_BEAMS;
  });
  if (beamCount > MAX_BEAMS) console.warn(`buildScene: ${beamCount} beam-uri, păstrez primele ${MAX_BEAMS}`);

  const trussMat = track(new THREE.MeshStandardMaterial({ color: 0x2a2d35, roughness: 0.7, metalness: 0.4 }));
  const trusses = buildTrusses(fixtureDefs, trussMat);
  trusses.children.forEach((m) => track(m.geometry));
  root.add(trusses);

  // Capete: un singur InstancedMesh pentru toate beam + wash.
  const headed = fixtureDefs.filter((f) => f.type === 'beam' || f.type === 'wash');
  const headGeo = track(new THREE.BoxGeometry(0.45, 0.45, 0.6));
  const headMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const heads = new THREE.InstancedMesh(headGeo, headMat, Math.max(headed.length, 1));
  heads.count = headed.length;
  heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  root.add(heads);

  const coneGeos = { beam: track(makeConeGeometry(CONE.beam)), wash: track(makeConeGeometry(CONE.wash)) };
  const strobeGeo = track(new THREE.BoxGeometry(0.9, 0.35, 0.2));
  const HEAD_BASE = new THREE.Color(0x15171c);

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

    if (def.type === 'beam' || def.type === 'wash') {
      const material = track(new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      }));
      const cone = new THREE.Mesh(coneGeos[def.type], material);
      cone.frustumCulled = false;
      pivot.add(cone);
      entry.cone = cone;
      entry.alpha = CONE[def.type].alpha;
      entry.headIndex = headIndex++;
    } else {
      const material = track(new THREE.MeshBasicMaterial({ color: 0x000000 }));
      const panel = new THREE.Mesh(strobeGeo, material);
      pivot.add(panel);
      entry.panel = panel;
    }
    fixtures.set(def.id, entry);
  }

  const tmpColor = new THREE.Color();

  function render(entry) {
    const { intensity, color, pan, tilt } = entry.state;
    applyPanTilt(entry.object, pan, tilt);
    if (entry.cone) {
      entry.cone.material.color.copy(color);
      entry.cone.material.opacity = intensity * entry.alpha;
      entry.cone.visible = intensity > 0.001;
      entry.object.updateMatrix();
      heads.setMatrixAt(entry.headIndex, entry.object.matrix);
      heads.setColorAt(entry.headIndex, tmpColor.copy(HEAD_BASE).lerp(color, Math.min(1, intensity)));
      heads.instanceMatrix.needsUpdate = true;
      if (heads.instanceColor) heads.instanceColor.needsUpdate = true;
    } else if (entry.panel) {
      entry.panel.material.color.copy(color).multiplyScalar(intensity);
    }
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

  // Ecrane: plane cu MeshBasicMaterial, fața spre public.
  const screens = new Map();
  for (const item of sceneConfig.screens.items) {
    const geo = track(new THREE.PlaneGeometry(item.size[0], item.size[1]));
    const mesh = new THREE.Mesh(geo, track(new THREE.MeshBasicMaterial({ color: 0x0a0d14, side: THREE.DoubleSide })));
    mesh.position.fromArray(item.position);
    mesh.rotation.y = Math.PI; // normala spre -Z (public)
    mesh.userData.role = item.role;
    root.add(mesh);
    screens.set(item.id, mesh);
  }

  // Stare inițială vizibilă (până pornește cue player-ul).
  for (const entry of fixtures.values()) {
    const initial = {
      beam: { intensity: 0.6, color: palette.primary },
      wash: { intensity: 0.4, color: palette.accent },
      strobe: { intensity: 0, color: palette.accent },
    }[entry.type];
    setFixture(entry.id, initial);
  }

  function dispose() {
    scene.remove(root);
    heads.dispose();
    disposables.forEach((d) => d.dispose());
  }

  return { fixtures, setFixture, screens, root, dispose };
}
