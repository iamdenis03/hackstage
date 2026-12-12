import * as THREE from 'three';

// Env map de noapte pentru materialele PBR (în special aluminiul truss-urilor): cer aproape negru, o dungă
// slabă la orizont și câteva surse mici, moi (alte lumini ale festivalului, în culorile paletei). Dă metalului
// highlight-uri și reflexii colorate fără să lumineze artificial scena: iradianța difuză rămâne foarte mică.
// Generat o dată pe scenă cu PMREMGenerator.fromScene (documentat în three), nu pe frame.
export function buildNightEnvironment(renderer, palette = {}) {
  const env = new THREE.Scene();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vDir;
        void main(){
          float h = vDir.y;
          vec3 zenith = vec3(0.0015, 0.002, 0.004);
          vec3 horizon = vec3(0.018, 0.02, 0.03);
          vec3 c = h > 0.0 ? mix(horizon, zenith, pow(h, 0.45)) : horizon * exp(h * 18.0) * 0.4;
          gl_FragColor = vec4(c, 1.0);
        }`,
    })
  );
  env.add(sky);
  const geo = new THREE.PlaneGeometry(1, 1);
  const add = (color, intensity, w, h, az, el, dist = 40) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    const a = THREE.MathUtils.degToRad(az);
    const e = THREE.MathUtils.degToRad(el);
    m.position.set(Math.sin(a) * Math.cos(e) * dist, Math.sin(e) * dist, -Math.cos(a) * Math.cos(e) * dist);
    m.scale.set(w, h, 1);
    m.lookAt(0, 0, 0);
    env.add(m);
  };
  const primary = palette.primary ?? '#ff2040';
  const accent = palette.accent ?? '#ffffff';
  // surse albe moi deasupra (lumini de lucru / lună): highlight-ul principal pe corzile truss-ului
  add('#dfe6ff', 3.0, 10, 3, 20, 62);
  add('#dfe6ff', 2.0, 6, 2, -150, 55);
  // panouri colorate joase, din paletă: reflexii colorate pe structură
  add(primary, 0.7, 18, 4, -70, 12);
  add(primary, 0.5, 14, 3, 110, 14);
  add(accent, 0.45, 12, 3, 160, 18);
  add(accent, 0.35, 10, 2, -20, 8);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.035);
  pmrem.dispose();
  env.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
  return rt;
}
