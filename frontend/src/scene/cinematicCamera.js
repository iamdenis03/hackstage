import * as THREE from 'three';

// Camera cinematică: o listă de cadre calculată O DATĂ din structura muzicală (secțiuni + downbeat-uri) și din
// dimensiunile scenei; pe frame, poziția e o funcție pură de timpul melodiei (aceeași ca pentru lumini și ecrane),
// deci exportul și seek-ul dau exact aceleași imagini. Tăieturi doar la începutul secțiunilor și pe downbeat-uri
// (la ~8 măsuri), mișcări lente în interiorul cadrului (dolly, travelling, macara). Fără rotire continuă.
//
// Încadrarea se adaptează la scenă: cutia de interes = lățimea structurii (cu line array-uri) × înălțimea
// acoperișului; distanța se calculează din FOV și aspect ca tot să încapă. Camera stă mereu în fața scenei
// (z < 0) și deasupra podelei, deci nu intră în geometrie.

const SHOTS_BY_SECTION = {
  intro: ['wide', 'elevated'],
  build: ['threeqL', 'hero', 'threeqR'],
  drop: ['wide', 'elevated', 'threeqR', 'hero', 'threeqL'],
  breakdown: ['elevated', 'dollyOut'],
  outro: ['dollyOut'],
};
const BARS_PER_SHOT = 8;
const MIN_BARS = 3;

const ease = (x) => x * x * (3 - 2 * x);

export function createCinematicCamera() {
  let box = { w: 36, h: 16, d: 18 }; // lățimea de încadrat, înălțimea, adâncimea scenei
  let shots = [{ start: 0, end: Infinity, type: 'wide', seed: 0 }];
  const pos = new THREE.Vector3();
  const target = new THREE.Vector3();

  function setScene(sceneApi) {
    const d = sceneApi.dims;
    const st = sceneApi.structure ?? {};
    box = { w: 2 * (st.halfWidth ?? d.width / 2 + 1), h: st.roofY ?? d.height, d: d.depth };
  }

  // Cadrele: începuturile de secțiune sunt tăieturi; o secțiune lungă se împarte pe downbeat-uri la ~8 măsuri.
  function setShow(show) {
    const secs = Array.isArray(show?.sections) ? show.sections.slice().sort((a, b) => a.start - b.start) : [];
    const downs = Array.isArray(show?.downbeats) ? show.downbeats.slice().sort((a, b) => a - b) : [];
    const barLen = downs.length > 1 ? (downs[downs.length - 1] - downs[0]) / (downs.length - 1) : (show?.bpm ? 240 / show.bpm : 2);
    const list = [];
    if (!secs.length) secs.push({ type: 'drop', start: 0, end: show?.durationSec ?? 600 });
    let prevType = null;
    secs.forEach((sec, si) => {
      const seq = SHOTS_BY_SECTION[sec.type] ?? SHOTS_BY_SECTION.drop;
      const cuts = [sec.start];
      const inSec = downs.filter((x) => x > sec.start + MIN_BARS * barLen * 0.98 && x < sec.end - MIN_BARS * barLen * 0.98);
      let last = sec.start;
      for (const x of inSec) if (x - last >= BARS_PER_SHOT * barLen * 0.98) { cuts.push(x); last = x; }
      cuts.forEach((c, k) => {
        let type = seq[k % seq.length];
        if (type === prevType) type = seq[(k + 1) % seq.length] === prevType ? 'elevated' : seq[(k + 1) % seq.length];
        list.push({ start: si === 0 && k === 0 ? 0 : c, end: cuts[k + 1] ?? sec.end, type, seed: si * 7 + k });
        prevType = type;
      });
    });
    list[list.length - 1].end = Infinity;
    shots = list;
  }

  function shotAt(t) {
    let lo = 0, hi = shots.length - 1, r = 0;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (shots[m].start <= t) { r = m; lo = m + 1; } else hi = m - 1; }
    return shots[r];
  }

  // Distanța la care o cutie lată W și înaltă H încape în cadru (FOV vertical în grade, aspect).
  function fitDistance(W, H, fovDeg, aspect, fill) {
    const tv = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2);
    return Math.max(H / 2 / tv, W / 2 / (tv * aspect)) / fill;
  }

  // Pune camera pentru timpul t. Întoarce ținta (pentru OrbitControls, când utilizatorul preia controlul).
  function update(t, camera) {
    const s = shotAt(t);
    const dur = Number.isFinite(s.end) ? Math.max(0.5, s.end - s.start) : 30;
    const u = ease(Math.min(1, Math.max(0, (t - s.start) / dur)));
    const { w: W, h: H, d: D } = box;
    const aspect = camera.aspect || 16 / 9;
    const side = s.seed % 2 ? 1 : -1; // direcția mișcării laterale, alternată între cadre
    let fov = 40;
    let dist, yaw = 0, eyeY, tgtY, fill;
    // Cadrul include și cerul de deasupra acoperișului: acolo se văd evantaiele de fascicule (×1,5 pe înălțime).
    switch (s.type) {
      case 'elevated': // sus, larg: coregrafia luminilor
        fov = 42; fill = 0.95;
        dist = fitDistance(W * 1.05, H * 1.6, fov, aspect, fill);
        eyeY = H * (1.0 + 0.12 * u); tgtY = H * 0.5; yaw = side * (6 - 6 * u);
        break;
      case 'hero': // de jos, aproape: dimensiunea scenei
        fov = 55; fill = 1.15;
        dist = fitDistance(W * 0.85, H * 1.5, fov, aspect, fill) * (1.0 - 0.06 * u);
        eyeY = 1.2; tgtY = H * 0.75; yaw = side * (10 - 4 * u);
        break;
      case 'threeqL':
      case 'threeqR': // trei sferturi: profunzimea și fasciculele
        fov = 40; fill = 0.95;
        dist = fitDistance(W, H * 1.4, fov, aspect, fill);
        eyeY = H * 0.3 + H * 0.06 * u; tgtY = H * 0.58; yaw = (s.type === 'threeqL' ? -1 : 1) * (34 - 5 * u);
        break;
      case 'dollyOut': // îndepărtare lentă
        fov = 40; fill = 1.0;
        dist = fitDistance(W * 1.1, H * 1.5, fov, aspect, fill) * (0.9 + 0.16 * u);
        eyeY = H * 0.18; tgtY = H * 0.6; yaw = side * 3;
        break;
      default: // 'wide': frontal, toată scena, cu un dolly-in foarte lent
        fov = 40; fill = 0.98;
        dist = fitDistance(W * 1.05, H * 1.5, fov, aspect, fill) * (1.0 - 0.07 * u);
        eyeY = 1.7 + H * 0.06; tgtY = H * 0.6; yaw = side * (2.5 - 5 * u);
    }
    const cz = D * 0.45;                  // ținta: puțin în fața ecranelor, pe axa scenei
    const a = THREE.MathUtils.degToRad(yaw);
    target.set(Math.sin(a) * D * 0.05, tgtY, cz);
    pos.set(Math.sin(a) * dist, eyeY, cz - Math.cos(a) * dist);
    pos.y = Math.max(0.9, pos.y);           // deasupra podelei
    pos.z = Math.min(pos.z, -2);            // mereu în fața scenei (nu în structură)
    camera.fov = fov;
    camera.position.copy(pos);
    camera.lookAt(target);
    camera.updateProjectionMatrix();
    return target;
  }

  return { setScene, setShow, update, get shots() { return shots; } };
}
