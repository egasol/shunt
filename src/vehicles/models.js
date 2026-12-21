// The game's own blocky, flat-shaded locomotive and wagons, built from boxes and
// low-segment cylinders (see src/kit/geo.js). Game axes: +x is the front, y is up,
// y = 0 is the rail top, the rails sit at z = ±GAUGE / 2.
import * as THREE from 'three';
import { Kit, prismGeo, shade, tint } from '../kit/geo.js';

export const CARGO_TYPES = ['box', 'tank', 'hopper', 'container'];
export const CARGO_NAMES = { box: 'Box car', tank: 'Tanker', hopper: 'Coal hopper', container: 'Container' };
export const CARGO_COLORS = [
  { id: 'red', hex: '#e2523b', name: 'Red' },
  { id: 'blue', hex: '#3a7ee0', name: 'Blue' },
  { id: 'yellow', hex: '#f4c32f', name: 'Yellow' },
  { id: 'green', hex: '#45b05a', name: 'Green' },
  { id: 'purple', hex: '#9259d9', name: 'Purple' },
];
// Player colours: loco bodies in multiplayer, and the dots on the map. P1 is orange.
export const PLAYER_COLORS = ['#f2a33a', '#2f6fd9', '#2c9e4b', '#8a45cf'];

const FRAME = '#33363b';
const IRON = '#26282b';
const STEEL = '#8a8e94';
const DECK = '#55595f';
const HAZARD = '#f5c518';
const GLASS = '#22323f';
const RAIL = '#d6d8da';

const WHEEL_R = 0.42;
const LOCO_HALF = 4.0;
const WAGON_HALF = 3.88;
const WAGON_LEN = WAGON_HALF * 2 + 0.35;

let material = null;
const mat = () => (material ||= new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
const cache = new Map();
const cached = (k, fn) => { if (!cache.has(k)) cache.set(k, fn()); return cache.get(k); };

// One wheel, centred on its axle so it can spin about z.
const wheelGeo = () => cached('wheel', () => {
  const k = new Kit();
  k.cyl(IRON, WHEEL_R, WHEEL_R, 0.2, 12, {}, 'body', 'z');
  k.cyl('#3d4045', WHEEL_R * 0.72, WHEEL_R * 0.72, 0.24, 12, {}, 'body', 'z');
  k.cyl(STEEL, 0.13, 0.13, 0.28, 8, {}, 'body', 'z');
  return k.build().all;
});

// Bogies, frame, buffer beams, buffers and couplers shared by every vehicle.
function underframe(k, half, bogieX, { frameY = 1.05, sills = false, beam = FRAME } = {}) {
  const len = half * 2;
  if (sills) for (const z of [-1.1, 1.1]) k.cbox(FRAME, len - 0.4, 0.32, 0.22, { y: frameY, z }, 'body', 0.05);
  else k.cbox(FRAME, len - 0.4, 0.38, 2.5, { y: frameY }, 'body', 0.08);
  for (const bx of [-bogieX, bogieX]) {
    k.cbox(IRON, 0.6, 0.26, 1.7, { x: bx, y: 0.84 }, 'body', 0.06);
    for (const z of [-0.9, 0.9]) {
      // side frame: a slim beam with a dropped middle and leaf-spring hump
      k.cbox('#3d4045', 2.0, 0.18, 0.12, { x: bx, y: 0.74, z }, 'body', 0.05);
      k.cbox('#3d4045', 0.7, 0.36, 0.12, { x: bx, y: 0.5, z }, 'body', 0.08);
      for (const ax of [-0.6, 0.6]) k.cyl(HAZARD, 0.11, 0.11, 0.12, 8, { x: bx + ax, y: WHEEL_R, z: z * 1.04 }, 'body', 'z');
    }
  }
  for (const s of [-1, 1]) {
    const ex = s * (half - 0.12);
    k.cbox(beam, 0.26, 0.55, 2.6, { x: ex, y: frameY }, 'body', 0.06);
    // hazard chevrons across the beam face
    for (let i = 0; i < 4; i++) {
      k.add(prismGeo(0.04, 0.3, 0.34), i % 2 ? IRON : HAZARD, { x: ex + s * 0.14, y: frameY - 0.15, z: -0.78 + i * 0.52, rx: 0 });
    }
    for (const z of [-0.85, 0.85]) {
      k.cyl(IRON, 0.11, 0.11, 0.34, 8, { x: ex + s * 0.3, y: frameY, z }, 'body', 'x');
      k.cyl(STEEL, 0.22, 0.22, 0.07, 10, { x: ex + s * 0.48, y: frameY, z }, 'body', 'x');
    }
    k.cbox('#4a4d52', 0.34, 0.2, 0.32, { x: ex + s * 0.3, y: frameY - 0.22 }, 'body', 0.05);
  }
}

function attachWheels(g, bogieX) {
  const wheels = [];
  for (const bx of [-bogieX, bogieX]) {
    for (const ax of [-0.6, 0.6]) {
      for (const z of [-0.72, 0.72]) {
        const w = new THREE.Mesh(wheelGeo(), mat());
        w.position.set(bx + ax, WHEEL_R, z);
        w.castShadow = true;
        g.add(w);
        wheels.push(w);
      }
    }
  }
  return wheels;
}

function vehicle(geo, bogieX, half) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(geo, mat());
  body.castShadow = true;
  g.add(body);
  const wheels = attachWheels(g, bogieX);
  return { mesh: g, wheels, len: half * 2 + 0.35, bogie: bogieX };
}

// ---------- locomotive: a hood-unit shunter, cab at the rear ----------
const LOCO_BOGIE = 2.35;
function locoGeo(hex) {
  const k = new Kit();
  underframe(k, LOCO_HALF, LOCO_BOGIE, { beam: shade(hex, 0.7) });
  k.cbox(DECK, 7.7, 0.12, 2.7, { y: 1.3 }, 'body', 0.05);
  k.cyl('#44484e', 0.55, 0.55, 2.0, 8, { y: 0.7, rx: Math.PI / 8 }, 'body', 'x'); // fuel tank
  for (const x of [-3.45, -1.15]) for (const z of [-1.37, 1.37]) k.cbox(IRON, 0.5, 0.08, 0.32, { x, y: 0.78, z }, 'body', 0.03);

  // long hood (front): chamfered body with a sloped nose and a raised top
  const dark = shade(hex, 0.72);
  k.cbox(hex, 4.5, 1.4, 1.9, { x: 1.35, y: 2.05 }, 'body', 0.22);
  k.cbox(shade(hex, 0.9), 4.1, 0.22, 1.5, { x: 1.25, y: 2.82 }, 'body', 0.1);
  for (const x of [0.2, 1.35, 2.5]) for (const z of [-0.95, 0.95]) {
    k.cbox(dark, 0.9, 0.8, 0.06, { x, y: 2.05, z }, 'body', 0.025);
    for (let i = 0; i < 4; i++) k.box(shade(hex, 0.55), 0.7, 0.05, 0.07, { x, y: 1.8 + i * 0.17, z: z * 1.01 });
  }
  k.cbox(IRON, 0.08, 0.7, 1.2, { x: 3.6, y: 1.9 }, 'body', 0.03);
  for (const z of [-0.55, 0.55]) {
    k.cyl(shade(hex, 0.6), 0.17, 0.17, 0.08, 8, { x: 3.62, y: 2.5, z }, 'body', 'x');
    k.cyl('#fff1c2', 0.12, 0.12, 0.1, 8, { x: 3.65, y: 2.5, z }, 'body', 'x');
  }
  k.cyl(IRON, 0.17, 0.2, 0.5, 8, { x: 2.6, y: 3.15 });
  k.cyl('#55585d', 0.22, 0.22, 0.06, 8, { x: 2.6, y: 3.4 });

  // cab
  const cream = '#f1e6c8';
  k.cbox(hex, 2.85, 2.0, 2.4, { x: -2.325, y: 2.35 }, 'body', 0.18);
  k.cbox(cream, 2.88, 0.22, 2.43, { x: -2.325, y: 2.05 }, 'body', 0.08);
  for (const x of [-2.95, -1.7]) {
    for (const z of [-1.21, 1.21]) {
      k.cbox(cream, 0.98, 0.78, 0.04, { x, y: 2.85, z }, 'body', 0.06);
      k.cbox(GLASS, 0.84, 0.64, 0.05, { x, y: 2.85, z: z * 1.008 }, 'body', 0.05);
    }
  }
  for (const z of [-0.5, 0.5]) {
    k.cbox(GLASS, 0.05, 0.5, 0.8, { x: -0.9, y: 3.06, z }, 'body', 0.05);
    k.cbox(GLASS, 0.05, 0.6, 0.8, { x: -3.75, y: 2.85, z }, 'body', 0.05);
  }
  k.cyl('#fff1c2', 0.12, 0.12, 0.08, 8, { x: -3.78, y: 2.2 }, 'body', 'x');
  // roof: wide chamfered slab with a low, sloped top
  k.cbox('#6c7079', 3.15, 0.24, 2.7, { x: -2.325, y: 3.45 }, 'body', 0.1);
  k.cbox('#5b5f66', 1.5, 0.28, 1.5, { x: -2.6, y: 3.68 }, 'body', 0.12);
  k.cyl(STEEL, 0.06, 0.1, 0.4, 6, { x: -1.4, y: 3.65, z: 0.6 }, 'body', 'x'); // horn

  // hand rails along the hood and across the nose
  for (const z of [-1.22, 1.22]) {
    k.cyl(RAIL, 0.035, 0.035, 4.5, 5, { x: 1.35, y: 2.0, z }, 'body', 'x');
    for (const x of [-0.6, 0.8, 2.2, 3.6]) k.cyl(RAIL, 0.035, 0.035, 0.65, 5, { x, y: 1.68, z });
  }
  k.cyl(RAIL, 0.035, 0.035, 2.44, 5, { x: 3.6, y: 2.0 }, 'body', 'z');
  return k.build().all;
}

export function makeLoco(bodyHex = PLAYER_COLORS[0]) {
  const v = vehicle(cached('loco:' + bodyHex, () => locoGeo(bodyHex)), LOCO_BOGIE, LOCO_HALF);
  const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.26, 8), new THREE.MeshBasicMaterial({ color: '#ffae00' }));
  beacon.position.set(-2.6, 3.95, 0);
  v.mesh.add(beacon);
  v.beacon = beacon;
  v.stackPos = new THREE.Vector3(2.6, 3.45, 0);
  return v;
}

// ---------- wagons ----------
const WAGON_BOGIE = 2.55;

function boxCar(k, hex) {
  underframe(k, WAGON_HALF, WAGON_BOGIE);
  const rib = shade(hex, 0.78);
  k.cbox(hex, 7.3, 2.35, 2.5, { y: 2.4 }, 'body', 0.14);
  for (const z of [-1.25, 1.25]) {
    for (let x = -3.3; x <= 3.31; x += 0.6) if (Math.abs(x) > 1) k.cbox(rib, 0.12, 2.1, 0.08, { x, y: 2.4, z }, 'body', 0.03);
    k.cbox(shade(hex, 0.88), 1.7, 2.05, 0.08, { y: 2.33, z: z * 1.012 }, 'body', 0.04);
    k.cbox(IRON, 3.8, 0.1, 0.08, { y: 3.42, z: z * 1.035 }, 'body', 0.03);
    k.cbox(STEEL, 0.1, 0.4, 0.08, { x: 0.65, y: 2.3, z: z * 1.035 }, 'body', 0.03);
  }
  // curved roof as three facets
  const roof = '#c9cdd2';
  k.cbox(roof, 7.5, 0.14, 2.7, { y: 3.62 }, 'body', 0.05);
  k.cyl(roof, 1.45, 1.45, 7.4, 10, { y: 3.55, sy: 0.3, sz: 0.93 }, 'body', 'x');
}

function tankCar(k, hex) {
  underframe(k, WAGON_HALF, WAGON_BOGIE);
  for (const x of [-2.2, 2.2]) k.cbox(IRON, 0.5, 0.45, 2.0, { x, y: 1.42 }, 'body', 0.08);
  const R = 1.2, cy = 2.6, seg = 10;
  k.cyl(hex, R, R, 6.2, seg, { y: cy }, 'body', 'x');
  // dished ends in two facets
  for (const s of [-1, 1]) {
    k.cyl(hex, s > 0 ? 1.0 : R, s > 0 ? R : 1.0, 0.3, seg, { x: s * 3.25, y: cy }, 'body', 'x');
    k.cyl(hex, s > 0 ? 0.55 : 1.0, s > 0 ? 1.0 : 0.55, 0.22, seg, { x: s * 3.51, y: cy }, 'body', 'x');
  }
  for (const x of [-1.6, 1.6]) k.cyl(shade(hex, 0.72), R * 1.04, R * 1.04, 0.2, seg, { x, y: cy }, 'body', 'x');
  k.cyl(shade(hex, 0.85), 0.5, 0.58, 0.45, 8, { y: cy + R + 0.12 });
  k.cyl('#9a9ea4', 0.36, 0.36, 0.1, 8, { y: cy + R + 0.38 });
  k.cbox(DECK, 1.6, 0.08, 0.7, { x: 1.4, y: cy + R + 0.02 }, 'body', 0.03);
  // ladder up the side
  for (const x of [-0.22, 0.22]) k.cyl(RAIL, 0.035, 0.035, 2.3, 5, { x, y: 2.45, z: 1.3 });
  for (let i = 0; i < 5; i++) k.cyl(RAIL, 0.03, 0.03, 0.44, 5, { y: 1.55 + i * 0.45, z: 1.3 }, 'body', 'x');
}

function hopperCar(k, hex) {
  underframe(k, WAGON_HALF, WAGON_BOGIE, { sills: true });
  const rib = shade(hex, 0.78);
  k.cbox(hex, 7.3, 1.7, 2.5, { y: 3.0 }, 'body', 0.14);
  k.cbox(tint(hex, '#ffffff', 0.2), 7.45, 0.14, 2.62, { y: 3.88 }, 'body', 0.05);
  for (const z of [-1.25, 1.25]) for (let x = -3.15; x <= 3.16; x += 1.05) k.cbox(rib, 0.16, 1.6, 0.08, { x, y: 3.0, z }, 'body', 0.04);
  for (const x of [-2.3, 0, 2.3]) k.pyramid(rib, 2.0, 1.0, 2.3, { x, y: 2.15, rx: Math.PI });
  // the coal load: a heaped bed of faceted lumps
  k.cbox('#2a2b2e', 7.0, 0.2, 2.2, { y: 3.82 }, 'body', 0.05);
  for (let i = 0; i < 9; i++) {
    const x = -3.0 + i * 0.75, z = (i % 2 ? 0.35 : -0.3);
    k.lump(i % 3 ? '#323336' : '#3e3f43', 0.55 + (i % 3) * 0.08, 200 + i, { x, y: 3.9, z, sy: 0.55 }, 'body', 0.2);
  }
}

function containerCar(k, hex) {
  underframe(k, WAGON_HALF, WAGON_BOGIE);
  k.cbox('#7a5b3e', 7.6, 0.15, 2.5, { y: 1.31 }, 'body', 0.05);
  for (let x = -3.5; x <= 3.51; x += 1.4) for (const z of [-1.2, 1.2]) k.cbox(IRON, 0.12, 0.55, 0.12, { x, y: 1.6, z }, 'body', 0.03);
  const rib = shade(hex, 0.8);
  k.cbox(hex, 6.0, 2.0, 2.3, { y: 2.39 }, 'body', 0.08);
  for (const z of [-1.16, 1.16]) for (let x = -2.8; x <= 2.81; x += 0.4) k.cbox(rib, 0.1, 1.8, 0.05, { x, y: 2.39, z }, 'body', 0.02);
  k.cbox(rib, 0.05, 1.85, 2.15, { x: 3.0, y: 2.39 }, 'body', 0.02);
  for (const z of [-0.8, -0.4, 0.4, 0.8]) k.cyl(STEEL, 0.035, 0.035, 1.8, 5, { x: 3.06, y: 2.39, z });
  for (const x of [-2.92, 2.92]) for (const y of [1.48, 3.3]) for (const z of [-1.07, 1.07]) k.cbox('#b9bcc0', 0.22, 0.22, 0.22, { x, y, z }, 'body', 0.04);
}

const WAGONS = { box: boxCar, tank: tankCar, hopper: hopperCar, container: containerCar };

export function makeWagon(type, colorHex) {
  const geo = cached(`${type}:${colorHex}`, () => {
    const k = new Kit();
    (WAGONS[type] || boxCar)(k, colorHex);
    return k.build().all;
  });
  return vehicle(geo, WAGON_BOGIE, WAGON_HALF);
}

// Length of one wagon on the track (all cargo types share it).
export const wagonLength = () => WAGON_LEN;
