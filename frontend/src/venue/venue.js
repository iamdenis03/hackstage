import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildPortalStage } from './portal/buildPortalStage.js';
import { FRONT_Z } from './portal/portalConfig.js';
import { buildRigHardware } from './portal/portalRig.js';
import { applyRigTest, RIG_TESTS } from './portal/rigTests.js';

// Sală / scenă dedicată (`?venue=portal`), separată de scenele generate din sceneConfig (contractul nu se
// schimbă). Mod de inspecție: lumină neutră, ecrane stinse. Rig-ul de lumini (portalRig.js) e construit de main.js
// cu buildScene(…, { bare: true }), deci folosește același motor (cue player, fascicule, buget, calitate).
// `&lights=off` (implicit): totul stins, fără fascicule și bloom. `&lights=<grup|formație>` (rigTests.js): test
// static, lumina de inspecție coborâtă, fascicule + haze + bloom. `&lights=show`: show-ul normal pe rig.

const VIEWS = {
  // el = ridicare (grade), az = rotire în jurul scenei (0 = din public), dist (m), țintă, fov vertical
  ref: { el: 15, az: 0, dist: 700, target: [0, 14.9, FRONT_Z], fov: 2.62 }, // aproape ortografic, ca în poză
  front: { el: 1, az: 0, dist: 700, target: [0, 13.5, FRONT_Z + 9], fov: 2.75 },
  elevated: { el: 28, az: 0, dist: 700, target: [0, 12, FRONT_Z + 9], fov: 3 },
  threeq: { el: 10, az: 38, dist: 85, target: [0, 10, FRONT_Z + 9], fov: 24 },
  side: { el: 5, az: 90, dist: 85, target: [0, 11, FRONT_Z + 9], fov: 24 },
  rear: { el: 14, az: 145, dist: 85, target: [0, 11, FRONT_Z + 9], fov: 24 },
  portal: { el: 6, az: 28, dist: 42, target: [0, 11.5, 0], fov: 34 },
  wings: { el: 8, az: 22, dist: 34, target: [20, 8, FRONT_Z + 9], fov: 32 },
  truss: { el: 4, az: 25, dist: 24, target: [19.5, 15, FRONT_Z + 7.5], fov: 34 },
  portalclose: { el: 3, az: 0, dist: 60, target: [0, 12.3, 0], fov: 26 },
  trussbase: { el: 6, az: 30, dist: 9, target: [19.1, 7.2, FRONT_Z + 8.1], fov: 36 },
  trusstop: { el: 8, az: 62, dist: 21, target: [20.6, 19.2, FRONT_Z + 5.8], fov: 38 },
  laclose: { el: 4, az: -25, dist: 9, target: [20.5, 13.5, FRONT_Z + 5.6], fov: 40 },
  wingdetail: { el: 9, az: 40, dist: 19, target: [21, 4.5, FRONT_Z + 8], fov: 34 },
  wingunder: { el: 2, az: 20, dist: 12, target: [20, 1.6, FRONT_Z + 7], fov: 40 },
  buttress: { el: 6, az: -24, dist: 22, target: [10.5, 5.5, -2], fov: 34 },
  ringdetail: { el: 8, az: 30, dist: 16, target: [-9, 17, -1.5], fov: 32 },
  // rig-ul de lumini
  ringfix: { el: 6, az: -22, dist: 6.5, target: [5.8, 19.4, -1.4], fov: 40 },
  wingrow: { el: 14, az: 28, dist: 11, target: [16.5, 6.3, FRONT_Z + 7.2], fov: 42 },
  frontrow: { el: 12, az: -24, dist: 12, target: [8.5, 2.0, FRONT_Z + 0.2], fov: 42 },
  towerstrobe: { el: 4, az: -38, dist: 9, target: [18.2, 14.8, FRONT_Z + 7.6], fov: 44 },
  washrow: { el: 16, az: -18, dist: 16, target: [5.5, 2.8, -3.5], fov: 44 },
  audience: { el: 3, az: 0, dist: 78, target: [0, 13, FRONT_Z + 9], fov: 38 }, // pentru testele cu fascicule
  audience34: { el: 6, az: 32, dist: 82, target: [0, 13, FRONT_Z + 9], fov: 38 },
};

export function setupVenue(name, ctx) {
  const lightsMode = ctx.lights ?? 'off';
  const lightsOn = lightsMode !== 'off';
  if (name !== 'portal') {
    console.warn(`venue necunoscut: ${name}`);
    return null;
  }
  const { scene, renderer, camera, controls } = ctx;
  const stage = buildPortalStage();
  scene.add(stage.root);

  // Lumină de inspecție: env neutru (RoomEnvironment) + o cheie și un fill direcționale, slabe.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(new RoomEnvironment(), 0.04);
  pmrem.dispose();
  const lights = new THREE.Group();
  lights.name = 'inspection-lights';
  // cu luminile aprinse, inspecția coboară mult (altfel fasciculele nu se văd), dar structura rămâne lizibilă
  const dim = lightsOn ? 0.12 : 1;
  lights.add(new THREE.HemisphereLight(0xdfe4ea, 0x2a2826, 0.35 * dim));
  const key = new THREE.DirectionalLight(0xffffff, 1.3 * dim);
  key.position.set(30, 45, FRONT_Z - 60);
  const fill = new THREE.DirectionalLight(0xffffff, 0.5 * dim);
  fill.position.set(-50, 20, FRONT_Z - 30);
  const rim = new THREE.DirectionalLight(0xffffff, 0.35 * dim);
  rim.position.set(0, 30, 60);
  lights.add(key, fill, rim);
  scene.add(lights);
  // Studio de inspecție: podea de beton până puțin în spatele scenei, apoi un fundal închis (ca în referință).
  const ground = new THREE.Group();
  ground.name = 'inspection-studio';
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(200, 90), new THREE.MeshStandardMaterial({ color: 0x6f7072, roughness: 0.92, metalness: 0 }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, -0.01, 4 - 90 / 2); // se termină imediat în spatele portalului
  const bg = lightsOn ? 0x050608 : 0x1d1f23;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(400, 200), new THREE.MeshBasicMaterial({ color: bg, toneMapped: false }));
  wall.position.set(0, 90, 4);
  wall.rotation.y = Math.PI;
  ground.add(floor, wall);
  scene.add(ground);
  const hardware = buildRigHardware();
  scene.add(hardware.group);

  const prev = { background: scene.background, environment: scene.environment, fog: scene.fog, envI: scene.environmentIntensity };
  scene.background = new THREE.Color(bg);
  scene.environment = env.texture;
  scene.environmentIntensity = lightsOn ? 0.18 : 1;
  scene.fog = null; // inspecție: fără atmosferă (ceața show-ului întuneca totul de la distanța camerei de referință)

  // După fiecare applyQuality: rig-ul vizibil; fasciculele și bloom-ul doar cu luminile aprinse; testul static
  // se reaplică (bugetul de fascicule se recalculează la schimbarea calității).
  function applyOverrides({ sceneApi, bloomPass, volumetricPass, floorReflection }) {
    if (sceneApi) sceneApi.root.visible = true;
    if (bloomPass && !lightsOn) bloomPass.enabled = false;
    if (volumetricPass) volumetricPass.enabled = lightsOn;
    floorReflection?.setQuality({ mode: 'off' });
    if (sceneApi && lightsMode !== 'show') {
      if (!RIG_TESTS.includes(lightsMode)) console.warn(`venue: test de rig necunoscut „${lightsMode}”, încerc ca tag`);
      applyRigTest(lightsMode, sceneApi);
    }
  }

  const _t = new THREE.Vector3();
  function setView(v = 'ref') {
    const view = VIEWS[v] ?? VIEWS.ref;
    const el = THREE.MathUtils.degToRad(view.el);
    const az = THREE.MathUtils.degToRad(view.az);
    _t.fromArray(view.target);
    camera.fov = view.fov;
    // near/far strânse în jurul scenei: la 700 m, cu near = 0,5, suprafețele la < 6 cm una de alta clipeau (z-fighting)
    camera.near = Math.max(0.5, view.dist - 120);
    camera.far = view.dist + 250;
    camera.position.set(
      _t.x + view.dist * Math.cos(el) * Math.sin(az),
      _t.y + view.dist * Math.sin(el),
      _t.z - view.dist * Math.cos(el) * Math.cos(az),
    );
    camera.updateProjectionMatrix();
    controls.target.copy(_t);
    controls.update();
  }

  // Fundal din interfață (teren + cer, scene.background în main.js): peretele închis din spatele scenei l-ar acoperi.
  function setBackdrop(on) { wall.visible = !on; }

  return {
    stage,
    views: Object.keys(VIEWS),
    setView,
    setBackdrop,
    applyOverrides,
    lights: lightsMode,
    tests: RIG_TESTS,
    dispose() {
      scene.remove(stage.root, lights, ground, hardware.group);
      hardware.dispose();
      stage.dispose();
      ground.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
      env.dispose();
      scene.background = prev.background;
      scene.environment = prev.environment;
      scene.fog = prev.fog;
      scene.environmentIntensity = prev.envI;
    },
  };
}
