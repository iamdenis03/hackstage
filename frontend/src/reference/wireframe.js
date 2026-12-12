import * as THREE from 'three';

// Randarea de referință: suprafețe închise, neutre (opace: păstrează ocluzia și adâncimea pentru fascicule) +
// muchiile structurale (EdgesGeometry, prag 28°), nu toate triunghiurile. Tuburile instanțiate (truss, rigging)
// devin linii deschise la culoare: sunt deja subțiri, se citesc ca structură. Corpurile de lumină și lentilele
// rămân neatinse (pozițiile luminilor și emisia se văd ca în aplicație). Comutabil fără reconstrucție.

const EDGE_ANGLE = 28;

export function createWireframeView({ scene, roots, screens = [], studioFloor = null }) {
  const surface = new THREE.MeshStandardMaterial({
    color: 0x16181d, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x0a0d13, roughness: 0.6, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
  });
  const tubeMat = new THREE.MeshBasicMaterial({ color: 0x59616e });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 1, metalness: 0 });
  const lineMat = new THREE.LineBasicMaterial({ color: 0x8b95a6 });
  const screenLineMat = new THREE.LineBasicMaterial({ color: 0x5f6b80 });
  const screenSet = new Set(screens);
  const edgeCache = new Map();
  const items = [];
  for (const root of roots) {
    root?.traverse((o) => {
      if (!o.isMesh) return;
      items.push({ mesh: o, original: o.material, edges: null });
    });
  }
  const grid = new THREE.GridHelper(160, 80, 0x2a2f38, 0x1a1e25);
  grid.name = 'reference-grid';
  grid.position.y = 0.005;
  grid.visible = false;
  scene.add(grid);

  let on = false;
  function ensureEdges(it) {
    if (it.edges || it.mesh.isInstancedMesh || it.mesh === studioFloor) return;
    const g = it.mesh.geometry;
    let eg = edgeCache.get(g.uuid);
    if (!eg) { eg = new THREE.EdgesGeometry(g, EDGE_ANGLE); edgeCache.set(g.uuid, eg); }
    const ls = new THREE.LineSegments(eg, screenSet.has(it.mesh) ? screenLineMat : lineMat);
    ls.name = `${it.mesh.name || 'mesh'}-edges`;
    ls.raycast = () => {};
    ls.visible = false;
    it.mesh.add(ls);
    it.edges = ls;
  }

  function setEnabled(v) {
    on = !!v;
    for (const it of items) {
      if (on) ensureEdges(it);
      const m = it.mesh;
      if (!on) m.material = it.original;
      else if (m === studioFloor) m.material = floorMat;
      else if (m.isInstancedMesh) m.material = tubeMat;
      else if (screenSet.has(m)) m.material = screenMat;
      else m.material = surface;
      if (it.edges) it.edges.visible = on;
    }
    grid.visible = on;
  }

  function dispose() {
    setEnabled(false);
    for (const it of items) if (it.edges) it.mesh.remove(it.edges);
    for (const g of edgeCache.values()) g.dispose();
    scene.remove(grid);
    grid.geometry.dispose();
    for (const m of [surface, screenMat, tubeMat, floorMat, lineMat, screenLineMat]) m.dispose();
  }

  return { setEnabled, get enabled() { return on; }, dispose, edgeCount: () => [...edgeCache.values()].reduce((s, g) => s + g.attributes.position.count / 2, 0) };
}
