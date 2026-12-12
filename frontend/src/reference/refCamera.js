import * as THREE from 'three';

// Camera „dronă” stabilizată: un singur cadru continuu de 8 s, fără tăieturi. Poziția și ținta sunt curbe
// Catmull-Rom (C1: viteză continuă) prin punctele din REF.camera, relative la poziția inițială a interpretului.
// Parametrul pe curbă: amestec între viteză constantă și smootherstep (ease), deci viteza nu e 0 la capete și
// accelerația rămâne continuă. Fără roll (up = +Y), fără tremur.

const smoother = (x) => x * x * x * (x * (x * 6 - 15) + 10);

export function createRefCamera(C, origin) {
  const toWorld = (p) => new THREE.Vector3(origin.x + p[0], origin.y + p[1], origin.z + p[2]);
  const path = new THREE.CatmullRomCurve3(C.path.map(toWorld), false, 'centripetal');
  const target = new THREE.CatmullRomCurve3(C.target.map(toWorld), false, 'centripetal');
  const pos = new THREE.Vector3();
  const tgt = new THREE.Vector3();

  function param(t, dur) {
    const x = Math.min(1, Math.max(0, t / dur));
    return (1 - C.ease) * x + C.ease * smoother(x);
  }

  // Aplică pe cameră starea la timpul local t. Întoarce ținta (pentru OrbitControls la trecerea pe manual).
  function apply(camera, t, dur) {
    const u = param(t, dur);
    path.getPointAt(u, pos);
    target.getPointAt(u, tgt);
    camera.position.copy(pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(tgt);
    if (camera.fov !== C.fov || camera.near !== C.near) {
      camera.fov = C.fov;
      camera.near = C.near;
      camera.far = 400;
      camera.updateProjectionMatrix();
    }
    camera.updateMatrixWorld(true);
    return tgt;
  }

  return { apply, path, target, param };
}
