# scene — buildScene(sceneConfig, scene)
- **Ce face:** construiește podeaua, truss-urile (deduse din corpurile aflate la y ≥ 2 m), ecranele și corpurile de lumină (beam/wash: cap în InstancedMesh + con aditiv; strobe: panou).
- **Intrări:** un `sceneConfig` valid pe `scene-config.schema.json`; un `THREE.Scene`. Se păstrează max 24 de beam-uri (restul se aruncă, cu warn).
- **Ieșiri:** `{ fixtures: Map(id → {id, group, type, index, basePan, baseTilt, position, object, state}), setFixture(id, {intensity, color, pan, tilt}), screens: Map(id → mesh), root, dispose() }`. `group` = grupul din contract (`front/back/floor/sides`), `index` = poziția în grup.
- **Capcane:** publicul e la **-Z** (pan 0 = spre public, +90 = spre +X, tilt negativ = în jos); `setFixture` e parțial (doar câmpurile date) și ține starea curentă în `state` (o folosește tranziția de culoare din T4); la rebuild apelează `dispose()`.
- **Test:** `npm run dev`; în consolă `__hs.sceneApi.setFixture('fx-back-0', {color:'#00ffcc', pan:30, tilt:-50, intensity:1})`.
