import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getAsset, recolor } from '../assets.js';

export const CARGO_TYPES = ['box', 'tank', 'hopper', 'container'];
export const CARGO_NAMES = { box: 'Box car', tank: 'Tanker', hopper: 'Coal hopper', container: 'Container' };
export const CARGO_COLORS = [
  { id: 'red', hex: '#e2523b', name: 'Red' },
  { id: 'blue', hex: '#3a7ee0', name: 'Blue' },
  { id: 'yellow', hex: '#f4c32f', name: 'Yellow' },
  { id: 'green', hex: '#45b05a', name: 'Green' },
  { id: 'purple', hex: '#9259d9', name: 'Purple' },
];

const matCache = new Map();
function mat(color, opts = {}) {
  const k = color + JSON.stringify(opts);
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshLambertMaterial({ color, flatShading: true, ...opts }));
  return matCache.get(k);
}
const box = (w, h, d, m, x = 0, y = 0, z = 0) => {
  const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  o.position.set(x, y, z);
  return o;
};
const cyl = (r1, r2, h, seg, m) => new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), m);

const DARK = '#2f3134';
const STEEL = '#5c6066';

function chassis(g, len, wheels) {
  g.add(box(len - 0.4, 0.45, 2.6, mat(DARK), 0, 1.2, 0));
  const bogieX = len / 2 - 2.0;
  for (const bx of [-bogieX, bogieX]) {
    g.add(box(2.6, 0.45, 2.0, mat(STEEL), bx, 0.8, 0));
    for (const wx of [-0.75, 0.75]) {
      for (const wz of [-0.72, 0.72]) {
        const w = cyl(0.42, 0.42, 0.16, 10, mat('#222'));
        w.rotation.x = Math.PI / 2;
        const holder = new THREE.Group();
        holder.position.set(bx + wx, 0.44, wz);
        holder.add(w);
        const spoke = box(0.6, 0.1, 0.18, mat('#777'), 0, 0, 0);
        holder.add(spoke);
        g.add(holder);
        wheels.push(holder);
      }
    }
  }
  // buffers
  for (const ex of [-len / 2, len / 2]) {
    for (const z of [-0.85, 0.85]) {
      const b = cyl(0.2, 0.2, 0.45, 8, mat('#3d3d3d'));
      b.rotation.z = Math.PI / 2;
      b.position.set(ex - Math.sign(ex) * 0.1, 1.25, z);
      g.add(b);
      const pad = cyl(0.3, 0.3, 0.08, 10, mat('#888'));
      pad.rotation.z = Math.PI / 2;
      pad.position.set(ex + Math.sign(ex) * 0.12, 1.25, z);
      g.add(pad);
    }
    const hook = box(0.4, 0.2, 0.25, mat('#555'), ex, 1.15, 0);
    g.add(hook);
  }
}

// Player colours: loco bodies in multiplayer, and the dots on the map. P1 keeps the kit's orange.
export const PLAYER_COLORS = ['#f2a33a', '#2f6fd9', '#2c9e4b', '#8a45cf'];

export function makeLoco(bodyHex = PLAYER_COLORS[0]) {
  if (getAsset('train-diesel-a')) return kitLoco(bodyHex);
  const g = new THREE.Group();
  const wheels = [];
  const len = 11.4;
  chassis(g, len, wheels);
  const body = mat(bodyHex);
  const grille = '#' + new THREE.Color(bodyHex).multiplyScalar(0.55).getHexString();
  const cream = mat('#f3e7c9');
  const glass = mat('#1d2b38', { emissive: '#0b1218' });
  // long hood (front = +x)
  g.add(box(6.2, 2.0, 2.0, body, 1.9, 2.45, 0));
  g.add(box(6.25, 0.25, 2.05, cream, 1.9, 2.0, 0));
  // grilles
  for (let i = 0; i < 5; i++) g.add(box(0.5, 1.2, 0.05, mat(grille), -0.2 + i * 1.05, 2.6, 1.02));
  for (let i = 0; i < 5; i++) g.add(box(0.5, 1.2, 0.05, mat(grille), -0.2 + i * 1.05, 2.6, -1.02));
  // cab
  g.add(box(3.0, 3.2, 2.7, body, -2.85, 3.05, 0));
  g.add(box(3.3, 0.25, 2.95, mat('#e9e3d6'), -2.85, 4.75, 0));
  g.add(box(0.06, 1.0, 2.1, glass, -1.33, 3.85, 0));
  g.add(box(0.06, 1.0, 2.1, glass, -4.37, 3.85, 0));
  g.add(box(1.8, 1.0, 0.06, glass, -2.85, 3.85, 1.36));
  g.add(box(1.8, 1.0, 0.06, glass, -2.85, 3.85, -1.36));
  g.add(box(3.05, 0.25, 2.75, cream, -2.85, 2.0, 0));
  // nose stripes
  const stripe = new THREE.CanvasTexture(makeStripes());
  stripe.colorSpace = THREE.SRGBColorSpace;
  const nose = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.0), new THREE.MeshLambertMaterial({ map: stripe }));
  nose.position.set(5.01, 2.25, 0); nose.rotation.y = Math.PI / 2;
  g.add(nose);
  const rear = nose.clone(); rear.position.set(-4.36, 2.0, 0); rear.rotation.y = -Math.PI / 2; rear.scale.set(1.3, 0.6, 1);
  g.add(rear);
  // exhaust
  const stack = cyl(0.22, 0.26, 0.7, 8, mat('#333'));
  stack.position.set(3.2, 3.75, 0);
  g.add(stack);
  // handrails
  g.add(box(6.2, 0.06, 0.06, mat('#eeeeee'), 1.9, 2.75, 1.3));
  g.add(box(6.2, 0.06, 0.06, mat('#eeeeee'), 1.9, 2.75, -1.3));
  for (let i = 0; i < 5; i++) {
    g.add(box(0.06, 1.3, 0.06, mat('#eeeeee'), -1.1 + i * 1.5, 2.1, 1.3));
    g.add(box(0.06, 1.3, 0.06, mat('#eeeeee'), -1.1 + i * 1.5, 2.1, -1.3));
  }
  // lights
  const lightMat = new THREE.MeshBasicMaterial({ color: '#fff6d8' });
  for (const z of [-0.6, 0.6]) {
    const l = cyl(0.16, 0.16, 0.1, 10, lightMat); l.rotation.z = Math.PI / 2; l.position.set(5.05, 3.1, z); g.add(l);
  }
  const top = cyl(0.18, 0.18, 0.1, 10, lightMat); top.rotation.z = Math.PI / 2; top.position.set(-4.4, 4.4, 0); g.add(top);
  // beacon
  const beacon = cyl(0.16, 0.16, 0.25, 8, new THREE.MeshBasicMaterial({ color: '#ffae00' }));
  beacon.position.set(-2.85, 5.0, 0);
  g.add(beacon);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; } });
  return { mesh: g, wheels, len, stackPos: new THREE.Vector3(3.2, 4.2, 0), beacon };
}

function makeStripes() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f5c518'; g.fillRect(0, 0, 128, 64);
  g.fillStyle = '#222';
  for (let i = -4; i < 10; i++) {
    g.beginPath(); g.moveTo(i * 24, 64); g.lineTo(i * 24 + 12, 64); g.lineTo(i * 24 + 44, 0); g.lineTo(i * 24 + 32, 0); g.fill();
  }
  return c;
}

export function makeWagon(type, colorHex) {
  if (getAsset(KIT_WAGON[type])) return kitWagon(type, colorHex);
  const g = new THREE.Group();
  const wheels = [];
  const len = 9.2;
  chassis(g, len, wheels);
  const c = mat(colorHex);
  const darker = mat(new THREE.Color(colorHex).multiplyScalar(0.72).getStyle());
  const lighter = mat(new THREE.Color(colorHex).lerp(new THREE.Color('#ffffff'), 0.35).getStyle());
  if (type === 'box') {
    g.add(box(8.4, 2.7, 2.7, c, 0, 2.8, 0));
    g.add(box(8.6, 0.2, 2.9, lighter, 0, 4.25, 0));
    g.add(box(8.0, 0.3, 2.2, lighter, 0, 4.45, 0));
    for (const z of [-1.37, 1.37]) {
      g.add(box(2.4, 2.4, 0.06, darker, 0, 2.75, z));
      for (let i = -3; i <= 3; i++) if (Math.abs(i) > 1) g.add(box(0.12, 2.6, 0.06, darker, i * 1.2, 2.8, z));
    }
  } else if (type === 'tank') {
    const t = cyl(1.35, 1.35, 8.0, 14, c);
    t.rotation.z = Math.PI / 2; t.position.set(0, 2.85, 0);
    g.add(t);
    for (const x of [-4.0, 4.0]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(1.35, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), c);
      cap.scale.set(1, 0.35, 1);
      cap.rotation.z = -Math.sign(x) * Math.PI / 2;
      cap.position.set(x, 2.85, 0);
      g.add(cap);
    }
    const dome = cyl(0.5, 0.6, 0.5, 10, lighter); dome.position.set(0, 4.35, 0); g.add(dome);
    g.add(box(8.6, 0.1, 0.7, mat('#555'), 0, 1.55, 1.2));
    g.add(box(8.6, 0.1, 0.7, mat('#555'), 0, 1.55, -1.2));
    for (const x of [-2.5, 2.5]) {
      const band = cyl(1.4, 1.4, 0.18, 14, darker); band.rotation.z = Math.PI / 2; band.position.set(x, 2.85, 0); g.add(band);
    }
  } else if (type === 'hopper') {
    g.add(box(8.4, 2.0, 2.7, c, 0, 3.1, 0));
    for (const x of [-2.4, 0, 2.4]) {
      const h = cyl(1.3, 0.45, 1.3, 4, darker);
      h.rotation.y = Math.PI / 4; h.scale.set(1.35, 1, 1.35);
      h.position.set(x, 1.75, 0);
      g.add(h);
    }
    for (let i = -3; i <= 3; i++) {
      g.add(box(0.14, 2.0, 0.08, darker, i * 1.25, 3.1, 1.37));
      g.add(box(0.14, 2.0, 0.08, darker, i * 1.25, 3.1, -1.37));
    }
    const coal = mat('#2a2a2c');
    for (let i = 0; i < 7; i++) {
      const lump = new THREE.Mesh(new THREE.DodecahedronGeometry(0.9 + (i % 3) * 0.15, 0), coal);
      lump.position.set(-3.4 + i * 1.13, 4.0, (i % 2) * 0.3 - 0.15);
      lump.scale.set(1, 0.45, 1.25);
      g.add(lump);
    }
  } else {
    g.add(box(8.8, 0.3, 2.7, mat('#4a4d52'), 0, 1.55, 0));
    g.add(box(8.2, 2.6, 2.5, c, 0, 3.0, 0));
    for (let i = -7; i <= 7; i++) {
      g.add(box(0.12, 2.4, 0.06, darker, i * 0.55, 3.0, 1.26));
      g.add(box(0.12, 2.4, 0.06, darker, i * 0.55, 3.0, -1.26));
    }
    g.add(box(0.06, 2.4, 2.3, darker, 4.11, 3.0, 0));
    g.add(box(0.06, 2.4, 2.3, darker, -4.11, 3.0, 0));
    g.add(box(8.3, 0.12, 2.55, lighter, 0, 4.33, 0));
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return { mesh: g, wheels, len };
}

// ---------- Kenney Train Kit (CC0) ----------
// Kit models face +z, are ~2.5 units long and sit on y = 0. We scale them up to
// the game's gauge, stretch the bodies a little along their length (the kit is
// toy-proportioned) and keep the bogies unstretched so the wheels stay round.
const KIT_S = 2.3;
const KIT_WAGON = {
  box: 'train-carriage-container-blue',
  tank: 'train-carriage-tank',
  hopper: 'train-carriage-coal',
  container: 'train-carriage-flatbed',
};
let kitMat = null;
const kitMaterial = () => (kitMat ||= new THREE.MeshLambertMaterial({ vertexColors: true }));
const kitCache = new Map();
const cached = (k, fn) => { if (!kitCache.has(k)) kitCache.set(k, fn()); return kitCache.get(k); };

function centeredZ(key, geo) {
  return cached('cz:' + key, () => {
    geo.computeBoundingBox();
    const cz = (geo.boundingBox.min.z + geo.boundingBox.max.z) / 2;
    const g = geo.clone(); g.translate(0, 0, -cz);
    return { geo: g, cz };
  });
}

// meshes: [{ geo, sx, sy, sz, y }] in kit units. Returns {mesh, wheels, len, bogie}.
function kitBuild(name, stretch, pieces) {
  const a = getAsset(name);
  const g = new THREE.Group();
  const inner = new THREE.Group();
  inner.rotation.y = Math.PI / 2; // kit +z -> game +x
  inner.scale.setScalar(KIT_S);
  g.add(inner);
  const m = kitMaterial();
  for (const p of pieces) {
    const mesh = new THREE.Mesh(p.geo, m);
    mesh.scale.set(p.sx ?? 1, p.sy ?? 1, (p.sz ?? 1) * stretch);
    mesh.position.y = p.y ?? 0;
    inner.add(mesh);
  }
  let bogie = 0;
  for (const [k, geo] of Object.entries(a.parts)) {
    if (!k.startsWith('wheel')) continue;
    const c = centeredZ(name + k, geo);
    const w = new THREE.Mesh(c.geo, m);
    w.position.z = c.cz * stretch;
    inner.add(w);
    bogie = Math.max(bogie, Math.abs(c.cz) * stretch * KIT_S);
  }
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  const len = (a.box.max.z - a.box.min.z) * stretch * KIT_S + 0.35;
  return { mesh: g, wheels: [], len, bogie };
}

const saturated = (h) => h.s > 0.4 && h.l > 0.1;

function kitLoco(hex) {
  const a = getAsset('train-diesel-a');
  const stretch = 1.45;
  const body = hex === PLAYER_COLORS[0] ? a.parts.body : cached('loco:' + hex, () => recolor(a.parts.body, saturated, hex));
  const v = kitBuild('train-diesel-a', stretch, [{ geo: body }, { geo: cached('locoDetail', locoDetail) }]);
  // exhaust stack sits on the long hood (front, +x)
  v.stackPos = new THREE.Vector3(0.35 * stretch * KIT_S, 1.75 * KIT_S, 0);
  return v;
}

function kitWagon(type, hex) {
  const name = KIT_WAGON[type];
  const a = getAsset(name);
  const stretch = 1.25;
  const pieces = [];
  if (type === 'box') {
    // flatbed base + the kit container made taller into a box car
    const box = cached('box:' + hex, () => recolor(a.parts.cargo, saturated, hex));
    pieces.push({ geo: a.parts.body }, { geo: box, sy: 1.22, y: -0.1 });
  } else if (type === 'tank') {
    pieces.push({ geo: cached('tank:' + hex, () => recolor(a.parts.body, saturated, hex)) });
  } else if (type === 'hopper') {
    // paint the hopper walls, keep the frame and the coal load
    const body = cached('hopper:' + hex, () => recolor(a.parts.body, (h, y) => y > 0.62 && h.l > 0.12, hex));
    pieces.push({ geo: body }, { geo: a.parts.cargo });
  } else {
    // flatbed carrying a shorter shipping container between the stakes
    const cont = getAsset('train-carriage-container-blue');
    const c = cached('cont:' + hex, () => recolor(cont.parts.cargo, saturated, hex));
    pieces.push({ geo: a.parts.body }, { geo: c, sx: 0.92, sy: 0.9, sz: 0.8, y: 0.15 });
  }
  pieces.push({ geo: cached('detail:' + type + hex, () => wagonDetail(type, hex)) });
  return kitBuild(name, stretch, pieces);
}


// ---------- blocky add-on details (kit units: x across, y up, z along, front = +z) ----------
// Small flat-shaded boxes (rails, ladders, lamps, hazard stripes...) baked into one
// vertex-coloured geometry per vehicle, matching the kit's untextured low-poly look.
const K = {
  dark: '#3a3e47', frame: '#6e7484', rail: '#d5d8e0', lamp: '#fff3c4', amber: '#ffb020',
  hazard: '#f2c230', black: '#26282d', glass: '#8fb4d9', wood: '#7a5a3c',
};
function detailGeo(boxes) {
  const parts = boxes.map(([w, h, d, x, y, z, hex]) => {
    const g = new THREE.BoxGeometry(w, h, d).toNonIndexed();
    g.deleteAttribute('uv');
    g.translate(x, y, z);
    const c = new THREE.Color(hex), n = g.attributes.position.count, col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  });
  return mergeGeometries(parts);
}
const shade = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
// end-on ladder (rungs run across x)
function endLadder(out, x, z, y0, y1, hex = K.rail, step = 0.12) {
  out.push([0.025, y1 - y0, 0.025, x - 0.07, (y0 + y1) / 2, z, hex], [0.025, y1 - y0, 0.025, x + 0.07, (y0 + y1) / 2, z, hex]);
  for (let y = y0 + step * 0.6; y < y1; y += step) out.push([0.16, 0.02, 0.025, x, y, z, hex]);
}
// brake wheel: a square ring with a cross, on an end face
function brakeWheel(out, x, y, z, hex = K.dark) {
  const r = 0.09, t = 0.02;
  out.push([r * 2, t, t, x, y + r, z, hex], [r * 2, t, t, x, y - r, z, hex], [t, r * 2, t, x + r, y, z, hex], [t, r * 2, t, x - r, y, z, hex]);
  out.push([r * 2, t * 0.8, t, x, y, z, hex], [t * 0.8, r * 2, t, x, y, z, hex], [0.03, 0.25, 0.03, x, y - 0.17, z - 0.02 * Math.sign(z), hex]);
}
// yellow/black chevrons across an end beam
function hazard(out, z, y, w = 0.84, h = 0.1) {
  const n = 7, sw = w / n;
  for (let i = 0; i < n; i++) out.push([sw * 0.98, h, 0.02, -w / 2 + sw * (i + 0.5), y, z, i % 2 ? K.black : K.hazard]);
}
// grab irons on the four frame corners
function cornerGrabs(out, len, hw, y) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    out.push([0.02, 0.18, 0.02, sx * (hw + 0.01), y, sz * (len - 0.05), K.rail]);
    out.push([0.02, 0.02, 0.1, sx * (hw + 0.01), y + 0.09, sz * (len - 0.1), K.rail]);
  }
}

function locoDetail() {
  const b = [];
  // roof: exhaust stack, twin horns, amber beacon, a radiator fan box
  b.push([0.16, 0.1, 0.16, 0, 1.6, 0.35, K.dark], [0.12, 0.05, 0.12, 0, 1.67, 0.35, K.black]);
  b.push([0.05, 0.05, 0.14, -0.1, 1.62, 0.25, K.dark], [0.05, 0.05, 0.14, 0.1, 1.62, 0.25, K.dark]);
  b.push([0.08, 0.07, 0.08, 0, 1.63, 0.05, K.amber]);
  b.push([0.34, 0.04, 0.3, 0, 1.6, -0.15, K.dark]);
  for (let i = -1; i <= 1; i++) b.push([0.3, 0.02, 0.03, 0, 1.63, -0.15 + i * 0.09, K.black]);
  // handrails along the top of the orange body, with stanchions
  for (const sx of [-1, 1]) {
    b.push([0.025, 0.025, 1.9, sx * 0.565, 1.22, 0, K.rail]);
    for (const z of [-0.9, -0.45, 0, 0.45, 0.9]) b.push([0.025, 0.17, 0.025, sx * 0.565, 1.13, z, K.rail]);
  }
  // end beams: hazard stripes, marker lamps, number board, cab-side mirrors
  for (const sz of [-1, 1]) {
    hazard(b, sz * 1.215, 0.36, 0.84, 0.09);
    for (const sx of [-1, 1]) b.push([0.07, 0.07, 0.03, sx * 0.42, 0.97, sz * 1.16, sz > 0 ? K.lamp : '#e0402e']);
    // steps under the four corners
    for (const sx of [-1, 1]) {
      b.push([0.2, 0.025, 0.12, sx * 0.47, 0.2, sz * 1.08, K.dark], [0.2, 0.025, 0.12, sx * 0.47, 0.32, sz * 1.08, K.dark]);
      b.push([0.02, 0.2, 0.02, sx * 0.575, 0.27, sz * 1.03, K.dark]);
    }
  }
  return detailGeo(b);
}

function wagonDetail(type, hex) {
  const b = [];
  const paint = shade(hex, 0.7);
  cornerGrabs(b, 1.35, 0.5, 0.5);
  brakeWheel(b, 0.3, 0.75, -1.36);
  // air hoses under the buffers
  for (const sz of [-1, 1]) b.push([0.04, 0.12, 0.04, 0.15, 0.24, sz * 1.33, K.black]);
  if (type === 'tank') {
    // manway with hatch, a walkway on top and a ladder up the side
    b.push([0.24, 0.1, 0.24, 0, 1.7, 0, K.frame], [0.28, 0.03, 0.28, 0, 1.76, 0, K.dark]);
    b.push([0.18, 0.025, 1.1, 0, 1.675, 0, K.wood]);
    for (const z of [-0.5, 0.5]) for (const sx of [-1, 1]) b.push([0.02, 0.2, 0.02, sx * 0.1, 1.78, z, K.rail]);
    for (const sx of [-1, 1]) b.push([0.02, 0.02, 1.02, sx * 0.1, 1.88, 0, K.rail]);
    for (const sx of [-1, 1]) {
      b.push([0.025, 1.1, 0.025, sx * 0.71, 1.02, 0.15 - 0.07, K.rail], [0.025, 1.1, 0.025, sx * 0.71, 1.02, 0.15 + 0.07, K.rail]);
      for (let y = 0.56; y < 1.55; y += 0.13) b.push([0.02, 0.02, 0.16, sx * 0.71, y, 0.15, K.rail]);
    }
    // drain valve under the tank and placard plates on the barrel
    b.push([0.12, 0.1, 0.12, 0, 0.42, 0, K.dark]);
    for (const sx of [-1, 1]) b.push([0.02, 0.16, 0.16, sx * 0.7, 1.06, -0.3, '#f4f4f0']);
  } else if (type === 'hopper') {
    // vertical ribs in a darker shade of the paint, end ladders
    for (const sx of [-1, 1]) for (const z of [-0.9, -0.45, 0, 0.45, 0.9]) b.push([0.05, 0.7, 0.05, sx * 0.625, 0.92, z, paint]);
    for (const sx of [-1, 1]) b.push([0.05, 0.05, 2.4, sx * 0.625, 1.28, 0, paint]);
    endLadder(b, -0.3, 1.37, 0.45, 1.28);
    // discharge chutes under the body
    for (const z of [-0.5, 0.5]) b.push([0.3, 0.1, 0.22, 0, 0.36, z, K.dark]);
  } else if (type === 'box') {
    // roof walkway, door rails and handle, end ladder
    const top = 1.359 * 1.22 - 0.1;
    b.push([0.18, 0.03, 2.5, 0, top + 0.015, 0, K.wood]);
    for (let z = -1.1; z <= 1.11; z += 0.44) b.push([1.04, 0.025, 0.04, 0, top + 0.005, z, paint]);
    for (const sx of [-1, 1]) {
      b.push([0.03, 0.03, 1.2, sx * 0.515, 0.58, 0, K.dark], [0.03, 0.03, 1.2, sx * 0.515, top - 0.06, 0, K.dark]);
      b.push([0.02, 0.4, 0.04, sx * 0.53, 1.05, 0.28, K.rail]);
      b.push([0.02, 0.06, 0.12, sx * 0.53, 0.85, -0.25, '#f4f4f0']);
    }
    endLadder(b, -0.3, 1.34, 0.5, top - 0.05);
  } else {
    // container: corner castings, locking bars on the doors, twist-lock posts on the deck
    const hx = 0.46, y0 = 0.459 * 0.9 + 0.15, y1 = 1.359 * 0.9 + 0.15, z0 = -1.25 * 0.8, z1 = 1.325 * 0.8;
    for (const x of [-hx, hx]) for (const y of [y0 + 0.03, y1 - 0.03]) for (const z of [z0 + 0.03, z1 - 0.03]) b.push([0.07, 0.07, 0.07, x, y, z, K.dark]);
    for (const x of [-0.3, -0.1, 0.1, 0.3]) b.push([0.025, y1 - y0 - 0.1, 0.025, x, (y0 + y1) / 2, z1 + 0.015, K.rail]);
    for (const x of [-0.3, -0.1, 0.1, 0.3]) b.push([0.05, 0.04, 0.03, x, (y0 + y1) / 2, z1 + 0.025, K.dark]);
    for (const sx of [-1, 1]) b.push([0.02, 0.1, 0.18, sx * 0.47, y1 - 0.2, 0.3, '#f4f4f0']);
  }
  return detailGeo(b);
}

// Length of one wagon on the track (all cargo types share it).
export function wagonLength() {
  const a = getAsset(KIT_WAGON.tank);
  return a ? (a.box.max.z - a.box.min.z) * 1.25 * KIT_S + 0.35 : 9.2;
}
