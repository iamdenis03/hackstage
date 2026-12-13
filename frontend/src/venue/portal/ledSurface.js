import * as THREE from 'three';

// Ecran LED stins: negru cu o grilă discretă de pixeli și rosturi între cabinete, dintr-o textură mică repetată.
// Grila stă pe al doilea set de UV-uri (uv1, `texture.channel = 1`), scalat în metri: `uv` rămâne 0..1 pe
// tot ecranul, pentru conținutul de mai târziu. Mipmap-urile + anizotropia estompează grila la distanță (fără moiré).

export const LED_CABINET = 0.5; // m: o placă de textură = un cabinet LED

export function makeLedTexture(px = 128, dots = 16) {
  const c = document.createElement('canvas');
  c.width = c.height = px;
  const g = c.getContext('2d');
  g.fillStyle = '#121316';
  g.fillRect(0, 0, px, px);
  const cell = px / dots;
  g.fillStyle = '#202227'; // pixelii stinși: puțin mai deschiși decât masca neagră
  for (let y = 0; y < dots; y++) {
    for (let x = 0; x < dots; x++) {
      g.beginPath();
      g.arc((x + 0.5) * cell, (y + 0.5) * cell, cell * 0.28, 0, Math.PI * 2);
      g.fill();
    }
  }
  g.fillStyle = '#08090a'; // rostul dintre cabinete
  g.fillRect(0, 0, px, 2);
  g.fillRect(0, 0, 2, px);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8; // WebGL o limitează la maximul plăcii video
  t.channel = 1;
  return t;
}

// Copiază uv în uv1, scalat ca o placă de textură să acopere un cabinet (w, h = dimensiunile suprafeței, m).
export function addCabinetUV(geometry, w, h) {
  const uv = geometry.attributes.uv;
  const uv1 = uv.clone();
  for (let i = 0; i < uv1.count; i++) uv1.setXY(i, uv.getX(i) * (w / LED_CABINET), uv.getY(i) * (h / LED_CABINET));
  geometry.setAttribute('uv1', uv1);
  return geometry;
}

// Suprafață LED dreptunghiulară, centrată în `center`, cu normala spre `normal` (vector unitate pe o axă).
export function ledPlane(name, w, h, center, normal, mat, track) {
  const g = track(addCabinetUV(new THREE.PlaneGeometry(w, h), w, h));
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.position.copy(center);
  m.lookAt(center.clone().add(normal)); // PlaneGeometry privește spre +Z; lookAt o întoarce spre normală
  return m;
}
