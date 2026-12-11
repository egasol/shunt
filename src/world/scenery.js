import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

function colored(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(hex);
  const arr = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < arr.length; i += 3) { arr[i] = c.r; arr[i + 1] = c.g; arr[i + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  g.deleteAttribute('uv');
  return g;
}

function pineGeo() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.25, 0.35, 2.2, 5); trunk.translate(0, 1.1, 0);
  parts.push(colored(trunk, '#6b4a2f'));
  const c1 = new THREE.ConeGeometry(2.3, 3.6, 6); c1.translate(0, 3.6, 0);
  const c2 = new THREE.ConeGeometry(1.8, 3.0, 6); c2.translate(0, 5.3, 0);
  const c3 = new THREE.ConeGeometry(1.2, 2.4, 6); c3.translate(0, 6.8, 0);
  parts.push(colored(c1, '#2f7a43'), colored(c2, '#358a4b'), colored(c3, '#3e9a54'));
  return mergeGeometries(parts);
}
function roundTreeGeo() {
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.25, 0.35, 2.6, 5); trunk.translate(0, 1.3, 0);
  parts.push(colored(trunk, '#7a5434'));
  const a = new THREE.IcosahedronGeometry(2.2, 0); a.translate(0, 4.0, 0);
  const b = new THREE.IcosahedronGeometry(1.5, 0); b.translate(0.9, 5.0, 0.4);
  parts.push(colored(a, '#6aac3c'), colored(b, '#7cbf47'));
  return mergeGeometries(parts);
}
function rockGeo() {
  const g = new THREE.DodecahedronGeometry(1.2, 0);
  g.scale(1.3, 0.75, 1);
  return colored(g, '#9b968c');
}
function bushGeo() {
  const g = new THREE.IcosahedronGeometry(0.9, 0); g.scale(1.2, 0.8, 1.2); g.translate(0, 0.5, 0);
  return colored(g, '#5d9e3b');
}

export function buildVegetation(rng, terrain) {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const kinds = [
    { geo: pineGeo(), n: 2600, test: (h, sl, f) => h > 6 && h < 48 && sl < 0.65 && f > 0.05, scale: [0.8, 1.5] },
    { geo: roundTreeGeo(), n: 1800, test: (h, sl, f) => h > 2.2 && h < 26 && sl < 0.5 && f > -0.15, scale: [0.8, 1.35] },
    { geo: bushGeo(), n: 1200, test: (h, sl) => h > 1.8 && h < 30 && sl < 0.6, scale: [0.7, 1.6] },
    { geo: rockGeo(), n: 700, test: (h, sl) => h > 0.3 && sl < 1.4, scale: [0.5, 2.4] },
  ];
  const forest = rng.noise2D();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const tint = new THREE.Color();
  const { YX } = terrain.layout.yard;
  for (const k of kinds) {
    const mats = [];
    for (let tries = 0; tries < k.n * 6 && mats.length < k.n; tries++) {
      const x = terrain.x0 + rng.float(0, terrain.n * terrain.cell);
      const z = terrain.z0 + rng.float(0, terrain.n * terrain.cell);
      const h = terrain.height(x, z);
      const sl = terrain.slope(x, z);
      const f = forest(x / 220, z / 220) + forest(x / 60, z / 60) * 0.3;
      if (!k.test(h, sl, f)) continue;
      if (Math.abs(x) < YX + 25 && z > -40 && z < 45) continue;
      const nt = terrain.nearTrack(x, z, k.geo === kinds[3].geo ? 9 : 14);
      if (nt && nt.item.flag !== 1) continue; // allow trees above tunnels
      const sc = rng.float(k.scale[0], k.scale[1]);
      p.set(x, h - 0.25, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.float(0, Math.PI * 2));
      s.set(sc, sc * rng.float(0.85, 1.2), sc);
      m.compose(p, q, s);
      mats.push(m.clone());
    }
    const im = new THREE.InstancedMesh(k.geo, mat, mats.length);
    mats.forEach((mm, i) => {
      im.setMatrixAt(i, mm);
      tint.setHSL(0, 0, 0.85 + rng.float(0, 0.3));
      im.setColorAt(i, tint);
    });
    im.castShadow = k.geo !== kinds[3].geo;
    im.receiveShadow = true;
    group.add(im);
  }
  return group;
}

// ---------- buildings around the yard ----------
function house(w, d, h, wall, roof) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color: wall, flatShading: true }));
  body.position.y = h / 2;
  const rg = new THREE.CylinderGeometry(0.01, d * 0.72, w + 0.6, 4, 1);
  rg.rotateZ(Math.PI / 2); rg.rotateX(Math.PI / 4);
  rg.scale(1, 0.75, 1);
  const r = new THREE.Mesh(rg, new THREE.MeshLambertMaterial({ color: roof, flatShading: true }));
  r.position.y = h + d * 0.27;
  g.add(body, r);
  const win = new THREE.MeshLambertMaterial({ color: '#33475b', emissive: '#1a2533' });
  for (let i = 0; i < Math.floor(w / 2.6); i++) {
    const wx = -w / 2 + 1.6 + i * 2.6;
    for (const z of [d / 2 + 0.02, -d / 2 - 0.02]) {
      const wi = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 1.1), win);
      wi.position.set(wx, h * 0.6, z);
      if (z < 0) wi.rotation.y = Math.PI;
      g.add(wi);
    }
  }
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  return g;
}

export function buildYardScenery(rng, terrain) {
  const group = new THREE.Group();
  const y = terrain.yardH - 0.4;
  // station building + platform north of the west sidings
  const st = house(16, 7, 5, '#efe1c4', '#b0483a');
  st.position.set(rng.float(-60, -20), y, 37);
  group.add(st);
  const tower = new THREE.Group();
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, 3, 10), new THREE.MeshLambertMaterial({ color: '#7a5c3e', flatShading: true }));
  tank.position.y = 7.5;
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.6, 10), new THREE.MeshLambertMaterial({ color: '#5a4a3d', flatShading: true }));
  cap.position.y = 9.8;
  tower.add(tank, cap);
  for (const [x, z] of [[-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5]]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.35, 6, 0.35), new THREE.MeshLambertMaterial({ color: '#4a3a2c' }));
    l.position.set(x, 3, z);
    tower.add(l);
  }
  tower.position.set(rng.float(10, 60), y, 36);
  tower.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  group.add(tower);
  // warehouse south of the east sidings
  const wh = house(26, 12, 7, '#c9b8a0', '#5a6670');
  wh.position.set(rng.float(-30, 30), y, -30);
  group.add(wh);
  // a little village
  const roofs = ['#b0483a', '#5a6670', '#8b5a3c', '#3f6e8c'];
  const walls = ['#f2e6cf', '#e8d2b0', '#dbe3e8', '#f5f0e6'];
  const vx = rng.chance(0.5) ? -1 : 1;
  for (let i = 0; i < 9; i++) {
    const hx = vx * rng.float(70, 170), hz = rng.float(48, 110);
    const h = terrain.height(hx, hz);
    if (h < 2 || terrain.slope(hx, hz) > 0.35) continue;
    if (terrain.nearTrack(hx, hz, 14)) continue;
    const b = house(rng.float(6, 10), rng.float(5, 7), rng.float(3.5, 5), rng.pick(walls), rng.pick(roofs));
    b.position.set(hx, h - 0.2, hz);
    b.rotation.y = rng.float(-0.4, 0.4) + (rng.chance(0.5) ? Math.PI / 2 : 0);
    group.add(b);
  }
  // lamp posts along the yard
  const lampMat = new THREE.MeshLambertMaterial({ color: '#3b3f44' });
  const bulb = new THREE.MeshBasicMaterial({ color: '#fff3c4' });
  for (let x = -150; x <= 150; x += 50) {
    for (const z of [30, -24]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 7, 6), lampMat);
      post.position.set(x, y + 3.5, z);
      const head = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.3, 0.5), bulb);
      head.position.set(x, y + 7, z);
      group.add(post, head);
    }
  }
  // crates & barrels
  const crate = new THREE.MeshLambertMaterial({ color: '#b08350', flatShading: true });
  for (let i = 0; i < 14; i++) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.4, 1.4), crate);
    c.position.set(st.position.x + rng.float(-14, 30), y + 0.7, rng.float(30, 33));
    c.rotation.y = rng.float(0, 1);
    c.castShadow = true;
    group.add(c);
  }
  return group;
}

// ---------- clouds ----------
export function buildClouds(rng, terrain) {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: '#ffffff', flatShading: true, emissive: '#cfd8e0', emissiveIntensity: 0.35 });
  for (let i = 0; i < 26; i++) {
    const c = new THREE.Group();
    const n = rng.int(3, 6);
    for (let k = 0; k < n; k++) {
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(rng.float(6, 11), 0), mat);
      s.position.set(k * 9 - n * 4.5, rng.float(-2, 3), rng.float(-4, 4));
      s.scale.y = 0.6;
      c.add(s);
    }
    c.position.set(terrain.cx + rng.float(-700, 700), rng.float(95, 150), terrain.cz + rng.float(-700, 700));
    c.userData.speed = rng.float(1.5, 4);
    group.add(c);
  }
  group.userData.update = (dt) => {
    for (const c of group.children) {
      c.position.x += c.userData.speed * dt;
      if (c.position.x > terrain.cx + 800) c.position.x = terrain.cx - 800;
    }
  };
  return group;
}

// ---------- water ----------
export function buildWater(terrain) {
  const size = 2600;
  const geo = new THREE.PlaneGeometry(size, size, 130, 130);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: '#2f9fc4', roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.86, flatShading: true,
  });
  const uniforms = { uTime: { value: 0 } };
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 wp = modelMatrix * vec4(transformed, 1.0);
        transformed.y += sin(wp.x * 0.07 + uTime * 1.1) * 0.35 + cos(wp.z * 0.09 + uTime * 0.8) * 0.3 + sin((wp.x + wp.z) * 0.03 + uTime * 0.5) * 0.25;`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(terrain.cx, -0.35, terrain.cz);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#2f9fc4' }));
  outer.position.y = -0.9;
  mesh.add(outer);
  mesh.receiveShadow = true;
  mesh.userData.update = (t) => (uniforms.uTime.value = t);
  return mesh;
}

// ---------- sky ----------
export function buildSky() {
  const geo = new THREE.SphereGeometry(3000, 24, 12);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color('#5aa9e6') }, bottom: { value: new THREE.Color('#d8eef5') } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying vec3 vP; void main(){ float h = clamp(vP.y*1.6+0.08,0.0,1.0); gl_FragColor = vec4(mix(bottom, top, pow(h,0.8)),1.0);\n#include <colorspace_fragment>\n}',
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.renderOrder = -1;
  return sky;
}
