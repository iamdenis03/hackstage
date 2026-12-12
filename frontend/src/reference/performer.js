import * as THREE from 'three';
import { JOINTS, SEGMENTS } from './choreography.js';

// Interpretul ca schelet 3D: articulații (sfere mici) + segmente (cilindri subțiri), capul ca oval în wireframe,
// microfonul de mână. 2 InstancedMesh (articulații, segmente) + cap + microfon: 5 draw call-uri.
// Nu calculează nimic: primește poza (choreography.evaluatePose) și o aplică. Lungimile vin din poză.

const Y = new THREE.Vector3(0, 1, 0);
const NEG_Y = new THREE.Vector3(0, -1, 0);

export function createPerformer(P) {
  const group = new THREE.Group();
  group.name = 'reference-performer';
  const st = P.style;
  const mat = new THREE.MeshBasicMaterial({ color: st.color });
  const lineMat = new THREE.LineBasicMaterial({ color: st.color });

  const jointGeo = new THREE.SphereGeometry(1, 12, 8);
  const joints = new THREE.InstancedMesh(jointGeo, mat, JOINTS.length);
  joints.name = 'performer-joints';
  joints.frustumCulled = false;
  const segGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false).translate(0, 0.5, 0);
  const segs = new THREE.InstancedMesh(segGeo, mat, SEGMENTS.length);
  segs.name = 'performer-segments';
  segs.frustumCulled = false;
  group.add(joints, segs);

  // capul: oval (nu sferă mare), cu o calotă interioară închisă care ascunde liniile din spate
  const r = P.headRadii;
  const head = new THREE.Group();
  head.name = 'performer-head';
  const wire = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.SphereGeometry(1, 10, 7)), lineMat);
  wire.scale.set(r[0], r[1], r[2]);
  const inner = new THREE.Mesh(new THREE.SphereGeometry(0.97, 16, 12), new THREE.MeshBasicMaterial({ color: 0x0c0e12 }));
  inner.scale.copy(wire.scale);
  head.add(wire, inner);
  group.add(head);

  // microfonul: capul cu grilă (sferă) la vârf, mânerul conic în jos; originea = vârful, axa = -Y local
  const m = P.mic;
  const mic = new THREE.Group();
  mic.name = 'performer-microphone';
  const micMat = new THREE.MeshBasicMaterial({ color: 0x8a919c });
  const grille = new THREE.Mesh(new THREE.SphereGeometry(m.headRadius, 14, 10), micMat);
  grille.position.y = -m.headRadius;
  const handleLen = m.length - m.headRadius * 1.6;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(m.handleRadius[1], m.handleRadius[0], handleLen, 14), micMat);
  handle.position.y = -m.headRadius * 1.6 - handleLen / 2;
  const grilleWire = new THREE.LineSegments(new THREE.WireframeGeometry(new THREE.SphereGeometry(m.headRadius * 1.01, 8, 6)), lineMat);
  grilleWire.position.copy(grille.position);
  mic.add(grille, handle, grilleWire);
  group.add(mic);

  const radius = { limb: st.limb, spine: st.spine };
  const jointR = (name) => (name.startsWith('wrist') || name.startsWith('hand') || name.startsWith('heel') || name.startsWith('ball') || name.startsWith('toe') ? st.joint * 0.7 : st.joint);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sv = new THREE.Vector3();
  const d = new THREE.Vector3();

  function apply(pose) {
    const J = pose.joints;
    JOINTS.forEach((name, i) => {
      const rr = jointR(name);
      m4.compose(J[name], q.identity(), sv.set(rr, rr, rr));
      joints.setMatrixAt(i, m4);
    });
    SEGMENTS.forEach(([a, b, kind], i) => {
      d.subVectors(J[b], J[a]);
      const len = d.length();
      q.setFromUnitVectors(Y, len > 1e-9 ? d.divideScalar(len) : Y);
      const rr = radius[kind];
      m4.compose(J[a], q, sv.set(rr, len, rr));
      segs.setMatrixAt(i, m4);
    });
    joints.instanceMatrix.needsUpdate = true;
    segs.instanceMatrix.needsUpdate = true;
    head.position.copy(pose.head.center);
    head.quaternion.copy(pose.head.quat);
    mic.position.copy(pose.mic.top);
    mic.quaternion.setFromUnitVectors(NEG_Y, pose.mic.axis);
  }

  function dispose() {
    group.traverse((o) => { o.geometry?.dispose(); });
    mat.dispose(); lineMat.dispose(); micMat.dispose(); inner.material.dispose();
  }

  return { group, apply, dispose, head, mic };
}
