import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getAsset, grade, recolor } from '../assets.js';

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

// ---------- Kenney Nature Kit (CC0) ----------
// The kit's minty palette is graded towards the game's greens so it sits well on the terrain.
const SRGB = THREE.SRGBColorSpace;
const _h = {};
function leafGrade(hueShift = 0, light = 1) {
  return (c) => {
    c.getHSL(_h, SRGB);
    if (_h.h > 0.36 && _h.h < 0.56 && _h.s > 0.25) {
      // teal leaves -> grass/pine green
      const t = (_h.h - 0.36) / 0.2;
      c.setHSL(0.27 + hueShift + t * 0.05, Math.min(1, _h.s * 0.9), _h.l * 0.78 * light, SRGB);
    } else if (_h.h < 0.12 && _h.s > 0.3) {
      // bark / dirt: a touch darker and less orange
      c.setHSL(_h.h * 0.9 + 0.01, _h.s * 0.7, _h.l * 0.72, SRGB);
    }
  };
}
function rockGrade(c) {
  c.getHSL(_h, SRGB);
  if (_h.h < 0.15 && _h.s > 0.2) c.setHSL(0.09, 0.08, 0.5 + (_h.l - 0.6) * 0.8, SRGB);
  else leafGrade()(c);
}
// Kit geometry normalised so that its height (or width, for flat things) is 1.
function kitGeo(name, fn, byWidth = false) {
  const a = getAsset(name);
  if (!a) return null;
  const g = grade(a.all, fn);
  const sz = a.box.getSize(new THREE.Vector3());
  const k = 1 / (byWidth ? Math.max(sz.x, sz.z) : sz.y);
  g.scale(k, k, k);
  return natureDetail(name, g);
}

// ---------- blocky add-ons for the nature kit ----------
// Extra flat-shaded low-poly bits (leaf clumps, branch stubs, root flares, pebbles, berries)
// merged into each model, keeping every model under twice its kit triangle count.
function solid(geo, hex, tf) {
  const g = (geo.index ? geo.toNonIndexed() : geo);
  g.deleteAttribute('uv');
  tf?.(g);
  g.computeVertexNormals();
  const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}
// bounding box and mean colour of the vertices whose colour passes `test` (sRGB HSL)
function region(g, test) {
  const pos = g.attributes.position, col = g.attributes.color;
  const box = new THREE.Box3(), c = new THREE.Color(), sum = new THREE.Color(0, 0, 0), hsl = {};
  let n = 0;
  for (let i = 0; i < pos.count; i++) {
    c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
    c.getHSL(hsl, SRGB);
    if (!test(hsl)) continue;
    box.expandByPoint(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
    sum.r += c.r; sum.g += c.g; sum.b += c.b; n++;
  }
  return n ? { box, color: sum.multiplyScalar(1 / n) } : null;
}
const isLeaf = (h) => h.s > 0.2 && h.h > 0.15 && h.h < 0.5;
const isBark = (h) => h.h < 0.14 && h.s > 0.15;
const hexOf = (c, k = 1) => '#' + c.clone().multiplyScalar(k).getHexString();
function natureDetail(name, g) {
  const add = [];
  const tris = g.attributes.position.count / 3;
  let seed = 0;
  for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const leaf = region(g, isLeaf), bark = region(g, isBark);
  if (name.startsWith('tree_pine') && bark) {
    // root flare around the trunk base and a couple of stones
    const b = bark.box, tw = Math.max(b.max.x - b.min.x, 0.04);
    add.push(solid(new THREE.CylinderGeometry(tw * 0.5, tw * 0.95, 0.04, 5), hexOf(bark.color, 0.85), (q) => q.translate(0, 0.02, 0)));
    for (let i = 0; i < 2; i++) {
      const a = r() * 6.28;
      add.push(solid(new THREE.OctahedronGeometry(0.025 + r() * 0.015, 0), '#8f8b82', (q) => { q.scale(1, 0.6, 1); q.translate(Math.cos(a) * tw * 1.4, 0.01, Math.sin(a) * tw * 1.4); }));
    }
  } else if (/^tree_(default|oak|detailed|fat)/.test(name) && leaf) {
    // two extra leaf clumps on the crown's flanks, each with a branch stub
    const b = leaf.box, c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
    const rad = Math.min(sz.x, sz.z) * 0.27;
    for (let i = 0; i < 2; i++) {
      const a = r() * 6.28 + i * 3.14;
      const x = Math.cos(a) * sz.x * 0.56, z = Math.sin(a) * sz.z * 0.56, y = b.min.y + sz.y * (0.15 + r() * 0.15);
      add.push(solid(new THREE.IcosahedronGeometry(rad, 0), hexOf(leaf.color, i ? 1.12 : 0.9), (q) => { q.rotateY(r() * 3); q.scale(1, 0.85, 1); q.translate(c.x + x, y, c.z + z); }));
      if (bark) {
        // branch from the trunk, rising into the clump
        const bc = bark.box.getCenter(new THREE.Vector3());
        const S = new THREE.Vector3(bc.x, y - sz.y * 0.22, bc.z), E = new THREE.Vector3(c.x + x * 0.8, y, c.z + z * 0.8);
        const d = E.clone().sub(S), len = d.length();
        const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), d.normalize());
        add.push(solid(new THREE.BoxGeometry(len, rad * 0.2, rad * 0.2), hexOf(bark.color), (q) => {
          q.translate(len / 2, 0, 0); q.applyQuaternion(qq); q.translate(S.x, S.y, S.z);
        }));
      }
    }
  } else if (name.startsWith('plant_bush') && leaf) {
    // a few berries / blossoms on the surface
    const pos = g.attributes.position, col = g.attributes.color, hsl = {}, cc = new THREE.Color();
    const tint = r() < 0.5 ? '#d8424a' : '#f3eef6';
    const n = Math.min(6, Math.floor(tris / 4));
    for (let k = 0, tries = 0; k < n && tries < 200; tries++) {
      const i = Math.floor(r() * pos.count);
      cc.setRGB(col.getX(i), col.getY(i), col.getZ(i)); cc.getHSL(hsl, SRGB);
      if (!isLeaf(hsl) || pos.getY(i) < leaf.box.min.y + 0.3 * (leaf.box.max.y - leaf.box.min.y)) continue;
      add.push(solid(new THREE.BoxGeometry(0.05, 0.05, 0.05), tint, (q) => { q.rotateY(r() * 2); q.translate(pos.getX(i), pos.getY(i), pos.getZ(i)); }));
      k++;
    }
  } else if (name.startsWith('rock_')) {
    // a pebble at the foot of the rock
    g.computeBoundingBox();
    const b = g.boundingBox, a = r() * 6.28, d = Math.max(b.max.x, b.max.z) * 0.95;
    add.push(solid(new THREE.DodecahedronGeometry(0.11, 0), '#9b968c', (q) => { q.scale(1.2, 0.6, 1); q.rotateY(a); q.translate(Math.cos(a) * d, b.min.y + 0.03, Math.sin(a) * d); }));
  }
  // keep add-ons in order while the model stays within 2× its kit triangle count
  const keep = [];
  let extra = 0;
  for (const q of add) {
    const t = q.attributes.position.count / 3;
    if (extra + t > tris) continue;
    extra += t; keep.push(q);
  }
  return keep.length ? mergeGeometries([g, ...keep]) : g;
}

function vegetationKinds() {
  const pine = (n) => kitGeo(n, leafGrade(0.04, 0.85));
  const leafy = (n) => kitGeo(n, leafGrade(0));
  const kit = [
    { names: ['tree_pineTallA', 'tree_pineTallB', 'tree_pineDefaultA', 'tree_pineRoundC'], make: pine, n: 2600, h: [7.5, 13], test: (h, sl, f) => h > 6 && h < 48 && sl < 0.65 && f > 0.05 },
    { names: ['tree_default', 'tree_oak', 'tree_detailed', 'tree_fat'], make: leafy, n: 1700, h: [5.5, 9], test: (h, sl, f) => h > 2.2 && h < 26 && sl < 0.5 && f > -0.15 },
    { names: ['tree_palmTall'], make: leafy, n: 160, h: [6.5, 9.5], test: (h, sl) => h > 0.5 && h < 2.6 && sl < 0.35 },
    { names: ['plant_bushLarge', 'plant_bush', 'plant_bushDetailed'], make: (n) => kitGeo(n, leafGrade(0.01), true), n: 1300, h: [2.2, 4.2], test: (h, sl) => h > 1.8 && h < 30 && sl < 0.6 },
    { names: ['flower_yellowA', 'flower_redA', 'grass_large'], make: (n) => kitGeo(n, leafGrade(0.01)), n: 900, h: [0.7, 1.3], test: (h, sl, f) => h > 1.5 && h < 14 && sl < 0.3 && f < 0.1, noShadow: true },
    { names: ['rock_largeA', 'rock_largeC', 'rock_largeE'], make: (n) => kitGeo(n, rockGrade, true), n: 520, h: [2, 7], test: (h, sl) => h > 0.3 && sl < 1.4, noShadow: true },
    { names: ['rock_tallA'], make: (n) => kitGeo(n, rockGrade), n: 140, h: [2, 6], test: (h, sl) => h > 8 && h < 60 && sl > 0.3 && sl < 1.2, noShadow: true },
    { names: ['stump_round', 'log'], make: (n) => kitGeo(n, leafGrade(), true), n: 160, h: [0.9, 2.2], test: (h, sl, f) => h > 4 && h < 40 && sl < 0.5 && f > 0.1, noShadow: true },
  ];
  const kinds = [];
  for (const k of kit) {
    const geos = k.names.map(k.make).filter(Boolean);
    if (!geos.length) return null; // kit missing -> procedural fallback
    for (const geo of geos) kinds.push({ geo, n: Math.round(k.n / geos.length), test: k.test, scale: k.h, uniform: true, noShadow: k.noShadow });
  }
  return kinds;
}

export function buildVegetation(rng, terrain) {
  const group = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const kinds = vegetationKinds() || [
    { geo: pineGeo(), n: 2600, test: (h, sl, f) => h > 6 && h < 48 && sl < 0.65 && f > 0.05, scale: [0.8, 1.5] },
    { geo: roundTreeGeo(), n: 1800, test: (h, sl, f) => h > 2.2 && h < 26 && sl < 0.5 && f > -0.15, scale: [0.8, 1.35] },
    { geo: bushGeo(), n: 1200, test: (h, sl) => h > 1.8 && h < 30 && sl < 0.6, scale: [0.7, 1.6] },
    { geo: rockGeo(), n: 700, test: (h, sl) => h > 0.3 && sl < 1.4, scale: [0.5, 2.4], noShadow: true },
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
    im.castShadow = !k.noShadow;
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

// Kenney City Kit Suburban (CC0) houses, with the roofs repainted for variety.
const HOUSES = ['building-type-a', 'building-type-b', 'building-type-c', 'building-type-d', 'building-type-e',
  'building-type-f', 'building-type-g', 'building-type-h', 'building-type-k'];
const houseCache = new Map();
let houseMat = null;
function kitHouse(rng, roofs) {
  const name = rng.pick(HOUSES), roof = rng.pick(roofs);
  const a = getAsset(name);
  if (!a) return null;
  const key = name + roof;
  if (!houseCache.has(key)) {
    const body = recolor(a.all, (h) => h.h > 0.3 && h.h < 0.5 && h.s > 0.3, roof);
    houseCache.set(key, mergeGeometries([body, houseDetail(name, a.all)]));
  }
  houseMat ||= new THREE.MeshLambertMaterial({ vertexColors: true });
  const m = new THREE.Mesh(houseCache.get(key), houseMat);
  m.scale.setScalar(rng.float(6.5, 7.5));
  m.castShadow = true; m.receiveShadow = true;
  const g = new THREE.Group();
  g.add(m);
  return g;
}

// Blocky extras for a kit house: a chimney on the roof, an AC box and rain barrel against the
// walls, and a mailbox out front. Positions are found by casting rays at the house itself.
const houseDetailCache = new Map();
function houseDetail(name, geo) {
  if (houseDetailCache.has(name)) return houseDetailCache.get(name);
  let seed = 7;
  for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  const r = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster();
  const hit = (o, d) => { ray.set(o, d); return ray.intersectObject(mesh)[0]?.point || null; };
  geo.computeBoundingBox();
  const bb = geo.boundingBox;
  const add = [];
  const box = (w, h, d, x, y, z, hex) => add.push(solid(new THREE.BoxGeometry(w, h, d), hex, (q) => q.translate(x, y, z)));
  // chimney: on the highest roof point among a few candidates
  let best = null;
  for (let i = 0; i < 6; i++) {
    const x = (r() - 0.5) * (bb.max.x - bb.min.x) * 0.6, z = (r() - 0.5) * (bb.max.z - bb.min.z) * 0.5;
    const p = hit(new THREE.Vector3(x, bb.max.y + 1, z), new THREE.Vector3(0, -1, 0));
    if (p && p.y < bb.max.y - 0.04 && (!best || p.y > best.y)) best = p;
  }
  if (best) {
    box(0.09, 0.2, 0.09, best.x, best.y + 0.06, best.z, '#a5523f');
    box(0.11, 0.025, 0.11, best.x, best.y + 0.17, best.z, '#5b5f66');
  }
  // AC unit on one side wall, rain barrel at a back corner
  const sx = r() < 0.5 ? -1 : 1;
  const w = hit(new THREE.Vector3(sx * (bb.max.x + 1), 0.16, 0), new THREE.Vector3(-sx, 0, 0));
  if (w) {
    box(0.06, 0.08, 0.12, w.x + sx * 0.03, 0.16, w.z, '#d9dde2');
    box(0.005, 0.06, 0.09, w.x + sx * 0.061, 0.16, w.z, '#5b5f66');
  }
  const bz = hit(new THREE.Vector3(-sx * 0.3, 0.05, bb.min.z - 1), new THREE.Vector3(0, 0, 1));
  if (bz) add.push(solid(new THREE.CylinderGeometry(0.045, 0.04, 0.1, 6), '#3f6e8c', (q) => q.translate(-sx * 0.3, 0.05, bz.z - 0.05)));
  // mailbox on a post by the front
  const mx = (r() - 0.5) * (bb.max.x - bb.min.x) * 0.8, mz = bb.max.z + 0.12;
  box(0.02, 0.12, 0.02, mx, 0.06, mz, '#6b4a2f');
  box(0.05, 0.04, 0.08, mx, 0.13, mz, '#c8402e');
  const out = mergeGeometries(add);
  houseDetailCache.set(name, out);
  return out;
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
  for (let i = 0; i < 14; i++) {
    const hx = vx * rng.float(70, 170), hz = rng.float(48, 110);
    const h = terrain.height(hx, hz);
    if (h < 2 || terrain.slope(hx, hz) > 0.35) continue;
    if (terrain.nearTrack(hx, hz, 14)) continue;
    const b = kitHouse(rng, roofs) || house(rng.float(6, 10), rng.float(5, 7), rng.float(3.5, 5), rng.pick(walls), rng.pick(roofs));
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
