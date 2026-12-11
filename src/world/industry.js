import * as THREE from 'three';

const M = (color, extra = {}) => new THREE.MeshLambertMaterial({ color, flatShading: true, ...extra });
const mesh = (geo, mat, x = 0, y = 0, z = 0) => {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
};

function shed(w, d, h, wall, roof) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(w, h, d), M(wall), 0, h / 2, 0));
  const r = mesh(new THREE.BoxGeometry(w + 0.8, 0.4, d + 0.8), M(roof), 0, h + 0.2, 0);
  g.add(r);
  return g;
}

const INDUSTRIES = {
  quarry(rng) {
    const g = new THREE.Group();
    const rock = M('#9a948a'), rockD = M('#7d776e');
    for (let i = 0; i < 6; i++) {
      const s = rng.float(2.5, 4.5);
      const r = mesh(new THREE.DodecahedronGeometry(s, 0), i % 2 ? rock : rockD, rng.float(-10, 10), s * 0.5, rng.float(-6, 6));
      r.scale.y = 0.7;
      g.add(r);
    }
    const hopper = mesh(new THREE.CylinderGeometry(3, 1.2, 4, 4), M('#c9a227'), 0, 7, 0);
    hopper.rotation.y = Math.PI / 4;
    g.add(hopper);
    for (const [x, z] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) g.add(mesh(new THREE.BoxGeometry(0.4, 5, 0.4), M('#555'), x, 2.5, z));
    const belt = mesh(new THREE.BoxGeometry(16, 0.5, 1.2), M('#3b3b3b'), -8, 6, 0);
    belt.rotation.z = 0.35;
    g.add(belt);
    return { group: g, name: 'Quarry', color: '#c9a227' };
  },
  farm(rng) {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const x = -6 + i * 4.5;
      g.add(mesh(new THREE.CylinderGeometry(1.9, 1.9, 11, 12), M('#dfe3e6'), x, 5.5, 0));
      g.add(mesh(new THREE.ConeGeometry(2.1, 1.6, 12), M('#9aa4ab'), x, 11.8, 0));
    }
    const barn = shed(10, 8, 5, '#b5442f', '#5b3a2a');
    barn.position.set(9, 0, 3);
    g.add(barn);
    for (let i = 0; i < 5; i++) g.add(mesh(new THREE.CylinderGeometry(0.9, 0.9, 1.2, 10), M('#e5c56a'), rng.float(-8, 8), 0.9, rng.float(5, 9)));
    return { group: g, name: 'Farm', color: '#e5c56a' };
  },
  depot(rng) {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const r = rng.float(3, 4.2);
      g.add(mesh(new THREE.CylinderGeometry(r, r, rng.float(5, 8), 16), M('#eef0f2'), -8 + i * 8, 3.5, rng.float(-2, 2)));
      g.add(mesh(new THREE.CylinderGeometry(r + 0.05, r + 0.05, 0.5, 16), M('#d9442f'), -8 + i * 8, 5.5, 0));
    }
    const pipe = mesh(new THREE.BoxGeometry(24, 0.35, 0.35), M('#6c7177'), 0, 1.2, -5);
    g.add(pipe);
    return { group: g, name: 'Oil depot', color: '#d9442f' };
  },
  lumber(rng) {
    const g = new THREE.Group();
    const wood = M('#9a6b3f'), end = M('#d8b47c');
    for (let s = 0; s < 3; s++) {
      for (let i = 0; i < 6; i++) {
        const row = i < 3 ? 0 : 1;
        const log = mesh(new THREE.CylinderGeometry(0.5, 0.5, 7, 8), i % 2 ? wood : end, -9 + s * 8, 0.5 + row * 0.9, -1 + (i % 3) * 1.05 + row * 0.5);
        log.rotation.x = Math.PI / 2;
        g.add(log);
      }
    }
    const saw = shed(9, 7, 4.5, '#c9b28c', '#6a5a48');
    saw.position.set(4, 0, 6);
    g.add(saw);
    return { group: g, name: 'Sawmill', color: '#9a6b3f' };
  },
};

export function buildLineFeatures(rng, layout, terrain) {
  const group = new THREE.Group();
  const places = [];
  const kinds = rng.shuffle(Object.keys(INDUSTRIES));
  let ki = 0;
  for (const f of layout.features) {
    const seg = f.seg;
    if (f.kind === 'spur') {
      const s = seg.length - 14;
      const p = seg.pointAt(s), t = seg.tangentAt(s);
      const nx = -t.z * f.side, nz = t.x * f.side;
      const make = INDUSTRIES[kinds[ki++ % kinds.length]];
      const ind = make(rng);
      const x = p.x + nx * 15, z = p.z + nz * 15;
      ind.group.position.set(x, terrain.height(x, z) - 0.3, z);
      ind.group.rotation.y = Math.atan2(-t.z, t.x);
      group.add(ind.group);
      f.name = ind.name; f.color = ind.color;
      places.push({ name: ind.name, x: p.x, z: p.z, color: ind.color });
    } else {
      // station halt beside the passing loop
      const s = seg.length / 2;
      const p = seg.pointAt(s), t = seg.tangentAt(s);
      const nx = -t.z * f.side, nz = t.x * f.side;
      const plat = new THREE.Group();
      plat.add(mesh(new THREE.BoxGeometry(46, 1.1, 4), M('#b9b2a6'), 0, 0.55, 0));
      plat.add(mesh(new THREE.BoxGeometry(46, 0.12, 0.4), M('#f2d24b'), 0, 1.12, -1.6));
      const sh = shed(8, 3, 3, '#e9dcc0', '#3f6e8c');
      sh.position.set(0, 1.1, 0.6);
      plat.add(sh);
      plat.position.set(p.x + nx * 4.6, p.y + 0.2, p.z + nz * 4.6);
      plat.rotation.y = Math.atan2(-t.z, t.x) + (f.side > 0 ? 0 : Math.PI);
      group.add(plat);
      f.name = 'Halt';
      places.push({ name: 'Halt', x: p.x, z: p.z, color: '#3f6e8c' });
    }
  }
  return { group, places };
}

// Departure signals at both yard exits.
export function buildSignals(layout) {
  const group = new THREE.Group();
  const { mW, mE2 } = layout.yard;
  const red = new THREE.MeshBasicMaterial({ color: '#ff3b2f' });
  const redOff = new THREE.MeshLambertMaterial({ color: '#3a1714' });
  const green = new THREE.MeshBasicMaterial({ color: '#3dff7a' });
  const greenOff = new THREE.MeshLambertMaterial({ color: '#12301c' });
  const heads = [];
  for (const [seg, s] of [[mW, 4], [mE2, mE2.length - 4]]) {
    const p = seg.pointAt(s);
    const sig = new THREE.Group();
    sig.add(mesh(new THREE.CylinderGeometry(0.15, 0.2, 6.5, 6), M('#40444a'), 0, 3.25, 0));
    sig.add(mesh(new THREE.BoxGeometry(0.6, 1.9, 0.9), M('#202326'), 0, 6.6, 0));
    const r = mesh(new THREE.SphereGeometry(0.28, 10, 6), red, 0.33, 7.1, 0);
    const gL = mesh(new THREE.SphereGeometry(0.28, 10, 6), greenOff, 0.33, 6.2, 0);
    const r2 = r.clone(); r2.position.x = -0.33;
    const g2 = gL.clone(); g2.position.x = -0.33;
    sig.add(r, gL, r2, g2);
    sig.position.set(p.x, p.y, p.z - 3.6);
    group.add(sig);
    heads.push({ r: [r, r2], g: [gL, g2] });
  }
  const setGreen = (on) => {
    for (const h of heads) {
      h.r.forEach((m) => (m.material = on ? redOff : red));
      h.g.forEach((m) => (m.material = on ? green : greenOff));
    }
  };
  return { group, setGreen };
}
