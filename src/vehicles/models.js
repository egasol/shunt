// The game's own blocky, flat-shaded locomotive and wagons, built from boxes and
// low-segment cylinders (see src/kit/geo.js). Game axes: +x is the front, y is up,
// y = 0 is the rail top, the rails sit at z = ±GAUGE / 2.
import * as THREE from 'three';
import { Kit, shade, tint } from '../kit/geo.js';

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

// One octagonal wheel, centred on its axle so it can spin about z.
const wheelGeo = () => cached('wheel', () => {
  const k = new Kit();
  k.cyl(IRON, WHEEL_R, WHEEL_R, 0.2, 8, { rz: 0 }, 'body', 'z');
  k.cyl(STEEL, 0.16, 0.16, 0.24, 6, {}, 'body', 'z');
  k.box('#4a4d52', 0.62, 0.1, 0.22);
  return k.build().all;
});

// Bogies, frame, buffer beams, buffers and couplers shared by every vehicle.
function underframe(k, half, bogieX, { frameY = 1.05, sills = false, beam = FRAME } = {}) {
  const len = half * 2;
  if (sills) for (const z of [-1.1, 1.1]) k.box(FRAME, len - 0.4, 0.32, 0.22, { y: frameY, z });
  else k.box(FRAME, len - 0.4, 0.38, 2.5, { y: frameY });
  for (const bx of [-bogieX, bogieX]) {
    k.box(IRON, 0.5, 0.26, 1.7, { x: bx, y: 0.82 });
    for (const z of [-0.9, 0.9]) {
      k.box('#3d4045', 2.0, 0.2, 0.12, { x: bx, y: 0.78, z });
      k.box('#3d4045', 0.36, 0.42, 0.12, { x: bx, y: 0.5, z });
      for (const ax of [-0.6, 0.6]) {
        k.box('#3d4045', 0.12, 0.3, 0.12, { x: bx + ax, y: 0.6, z });
        k.box(HAZARD, 0.2, 0.2, 0.1, { x: bx + ax, y: WHEEL_R, z: z * 1.03 });
      }
    }
  }
  for (const s of [-1, 1]) {
    const ex = s * (half - 0.12);
    k.box(beam, 0.26, 0.55, 2.6, { x: ex, y: frameY });
    // hazard blocks across the beam face
    for (let i = 0; i < 5; i++) {
      k.box(i % 2 ? IRON : HAZARD, 0.04, 0.4, 0.5, { x: ex + s * 0.14, y: frameY, z: -1.04 + i * 0.52 });
    }
    for (const z of [-0.85, 0.85]) {
      k.box(IRON, 0.3, 0.26, 0.26, { x: ex + s * 0.28, y: frameY, z });
      k.box(STEEL, 0.08, 0.42, 0.42, { x: ex + s * 0.46, y: frameY, z });
    }
    k.box('#4a4d52', 0.34, 0.2, 0.32, { x: ex + s * 0.3, y: frameY - 0.22 });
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
  k.box(DECK, 7.7, 0.1, 2.7, { y: 1.3 });
  k.box('#44484e', 2.0, 0.5, 1.6, { y: 0.66 }); // fuel tank
  for (const x of [-3.45, -1.15]) for (const z of [-1.37, 1.37]) k.box(IRON, 0.5, 0.08, 0.32, { x, y: 0.78, z });

  // long hood (front), with a stepped top and grille panels
  const dark = shade(hex, 0.72);
  k.box(hex, 4.5, 1.4, 1.9, { x: 1.35, y: 2.05 });
  k.box(shade(hex, 0.88), 4.3, 0.18, 1.6, { x: 1.35, y: 2.84 });
  for (const x of [0.2, 1.35, 2.5]) for (const z of [-0.97, 0.97]) k.box(dark, 0.9, 0.85, 0.04, { x, y: 2.05, z });
  k.box(IRON, 0.06, 0.6, 1.1, { x: 3.62, y: 1.85 });
  for (let i = 0; i < 4; i++) k.box(shade(hex, 0.6), 0.08, 0.06, 1.1, { x: 3.64, y: 1.62 + i * 0.15 });
  for (const z of [-0.55, 0.55]) k.box('#fff1c2', 0.1, 0.22, 0.3, { x: 3.66, y: 2.55, z });
  k.box(IRON, 0.36, 0.45, 0.36, { x: 2.6, y: 3.15 }); // exhaust

  // cab
  const cream = '#f1e6c8';
  k.box(hex, 2.85, 2.0, 2.4, { x: -2.325, y: 2.35 });
  k.box(cream, 2.9, 0.22, 2.44, { x: -2.325, y: 2.05 });
  for (const x of [-2.95, -1.7]) {
    for (const z of [-1.215, 1.215]) {
      k.box(cream, 0.98, 0.78, 0.02, { x, y: 2.85, z: z * 1.005 });
      k.box(GLASS, 0.84, 0.64, 0.04, { x, y: 2.85, z: z * 1.012 });
    }
  }
  for (const z of [-0.5, 0.5]) {
    k.box(GLASS, 0.04, 0.5, 0.8, { x: -0.885, y: 3.06, z });
    k.box(GLASS, 0.04, 0.6, 0.8, { x: -3.765, y: 2.85, z });
  }
  k.box('#fff1c2', 0.08, 0.2, 0.3, { x: -3.78, y: 2.2, z: 0 });
  k.box('#6c7079', 3.15, 0.2, 2.7, { x: -2.325, y: 3.45 });
  k.box('#5b5f66', 1.4, 0.25, 1.4, { x: -2.6, y: 3.67 });
  k.box(STEEL, 0.4, 0.12, 0.12, { x: -1.4, y: 3.62, z: 0.6 }); // horn

  // hand rails along the hood and across the nose
  for (const z of [-1.22, 1.22]) {
    k.box(RAIL, 4.5, 0.06, 0.06, { x: 1.35, y: 2.0, z });
    for (const x of [-0.6, 0.8, 2.2, 3.6]) k.box(RAIL, 0.06, 0.65, 0.06, { x, y: 1.68, z });
  }
  k.box(RAIL, 0.06, 0.06, 2.44, { x: 3.6, y: 2.0 });
  return k.build().all;
}

export function makeLoco(bodyHex = PLAYER_COLORS[0]) {
  const v = vehicle(cached('loco:' + bodyHex, () => locoGeo(bodyHex)), LOCO_BOGIE, LOCO_HALF);
  const beacon = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.26, 0.3), new THREE.MeshBasicMaterial({ color: '#ffae00' }));
  beacon.position.set(-2.6, 3.93, 0);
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
  k.box(hex, 7.3, 2.35, 2.5, { y: 2.4 });
  for (const z of [-1.27, 1.27]) {
    for (let x = -3.3; x <= 3.31; x += 0.6) if (Math.abs(x) > 1) k.box(rib, 0.1, 2.25, 0.06, { x, y: 2.4, z });
    k.box(shade(hex, 0.88), 1.7, 2.1, 0.06, { y: 2.33, z: z * 1.01 });
    k.box(IRON, 3.8, 0.1, 0.08, { y: 3.47, z: z * 1.03 });
    k.box(STEEL, 0.1, 0.4, 0.08, { x: 0.65, y: 2.3, z: z * 1.03 });
  }
  for (const x of [-3.67, 3.67]) for (const y of [1.75, 2.4, 3.05]) k.box(rib, 0.06, 0.1, 2.4, { x, y });
  k.box('#c9cdd2', 7.5, 0.15, 2.7, { y: 3.65 });
  k.box('#b4b8be', 7.2, 0.18, 1.7, { y: 3.81 });
}

function tankCar(k, hex) {
  underframe(k, WAGON_HALF, WAGON_BOGIE);
  for (const x of [-2.2, 2.2]) k.box(IRON, 0.5, 0.45, 2.0, { x, y: 1.42 });
  const R = 1.2, cy = 2.6;
  k.cyl(hex, R, R, 6.4, 8, { y: cy, rx: Math.PI / 8 }, 'body', 'x');
  k.cyl(hex, 0.72, R, 0.45, 8, { x: 3.42, y: cy, rx: Math.PI / 8 }, 'body', 'x');
  k.cyl(hex, R, 0.72, 0.45, 8, { x: -3.42, y: cy, rx: Math.PI / 8 }, 'body', 'x');
  for (const x of [-1.6, 1.6]) k.cyl(shade(hex, 0.72), R * 1.04, R * 1.04, 0.2, 8, { x, y: cy, rx: Math.PI / 8 }, 'body', 'x');
  k.box(shade(hex, 0.85), 1.0, 0.4, 1.0, { y: cy + R + 0.1 });
  k.box('#9a9ea4', 0.6, 0.12, 0.6, { y: cy + R + 0.36 });
  k.box(DECK, 1.6, 0.08, 0.7, { x: 1.4, y: cy + R + 0.02 });
  // ladder up the side
  for (const x of [-0.22, 0.22]) k.box(RAIL, 0.06, 2.3, 0.06, { x, y: 2.45, z: 1.28 });
  for (let i = 0; i < 5; i++) k.box(RAIL, 0.44, 0.05, 0.05, { y: 1.55 + i * 0.45, z: 1.28 });
}

function hopperCar(k, hex) {
  underframe(k, WAGON_HALF, WAGON_BOGIE, { sills: true });
  const rib = shade(hex, 0.78);
  k.box(hex, 7.3, 1.7, 2.5, { y: 3.0 });
  k.box(tint(hex, '#ffffff', 0.2), 7.45, 0.14, 2.62, { y: 3.88 });
  for (const z of [-1.27, 1.27]) for (let x = -3.15; x <= 3.16; x += 1.05) k.box(rib, 0.14, 1.7, 0.06, { x, y: 3.0, z });
  for (const x of [-2.3, 0, 2.3]) k.pyramid(rib, 2.0, 1.0, 2.3, { x, y: 2.15, rx: Math.PI });
  // the coal load: a dark bed with chunky lumps
  k.box('#2a2b2e', 7.0, 0.2, 2.2, { y: 3.82 });
  const lumps = [[-3.0, 0.4], [-2.2, -0.5], [-1.4, 0.3], [-0.6, -0.4], [0.2, 0.45], [1.0, -0.3], [1.8, 0.35], [2.6, -0.45], [3.05, 0.4], [-2.6, 0.1], [0.6, 0.05], [2.2, 0.0]];
  lumps.forEach(([x, z], i) => {
    const s = 0.5 + ((i * 37) % 10) / 30;
    k.box(i % 3 ? '#323336' : '#3e3f43', s, s * 0.7, s, { x, y: 3.95, z, ry: i * 0.7, rx: (i % 2) * 0.3 });
  });
}

function containerCar(k, hex) {
  underframe(k, WAGON_HALF, WAGON_BOGIE);
  k.box('#7a5b3e', 7.6, 0.15, 2.5, { y: 1.31 });
  for (let x = -3.5; x <= 3.51; x += 1.4) for (const z of [-1.2, 1.2]) k.box(IRON, 0.12, 0.55, 0.12, { x, y: 1.6, z });
  const rib = shade(hex, 0.8);
  k.box(hex, 6.0, 2.0, 2.3, { y: 2.39 });
  for (const z of [-1.17, 1.17]) for (let x = -2.8; x <= 2.81; x += 0.4) k.box(rib, 0.08, 1.84, 0.04, { x, y: 2.39, z });
  k.box(rib, 0.04, 1.9, 2.2, { x: 3.01, y: 2.39 });
  for (const z of [-0.8, -0.4, 0.4, 0.8]) k.box(STEEL, 0.06, 1.8, 0.06, { x: 3.05, y: 2.39, z });
  for (const x of [-2.92, 2.92]) for (const y of [1.48, 3.3]) for (const z of [-1.07, 1.07]) k.box('#b9bcc0', 0.22, 0.22, 0.22, { x, y, z });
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
