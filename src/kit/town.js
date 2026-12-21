// The game's own blocky village houses. Built in metres, centred on x/z, ground at y = 0
// (a stone plinth reaches below 0 so houses sit cleanly on gentle slopes).
import { Kit, shade } from './geo.js';

const WALLS = ['#f2e6cf', '#e8d2b0', '#dbe3e8', '#f5f0e6', '#efd9c6'];
const PLINTH = '#8d8f92';
const GLASS = '#2e4357';
const FRAME = '#fbf8f1';
const DOORS = ['#7a4e32', '#3f6e8c', '#5a7d4a', '#8c3b32'];

// Window on a wall face. face: 'x+', 'x-', 'z+', 'z-'; (u, v) = position along the face and height.
function win(k, face, half, u, v, w = 0.9, h = 1.1) {
  const [ax, s] = [face[0], face[1] === '+' ? 1 : -1];
  const at = (off) => (ax === 'x' ? { x: s * (half + off), y: v, z: u } : { x: u, y: v, z: s * (half + off) });
  const dims = (a, b, t) => (ax === 'x' ? [t, b, a] : [a, b, t]);
  k.box(FRAME, ...dims(w + 0.24, h + 0.24, 0.06), at(0.02));
  k.box(GLASS, ...dims(w, h, 0.08), at(0.03));
  k.box(FRAME, ...dims(0.08, h, 0.1), at(0.04)); // mullion
  k.box(FRAME, ...dims(w + 0.4, 0.12, 0.2), { ...at(0.08), y: v - h / 2 - 0.12 }); // sill
}
function door(k, face, half, u, col) {
  const [ax, s] = [face[0], face[1] === '+' ? 1 : -1];
  const at = (off, y) => (ax === 'x' ? { x: s * (half + off), y, z: u } : { x: u, y, z: s * (half + off) });
  const dims = (a, b, t) => (ax === 'x' ? [t, b, a] : [a, b, t]);
  k.box(FRAME, ...dims(1.3, 2.25, 0.06), at(0.02, 1.12));
  k.box(col, ...dims(1.0, 2.0, 0.1), at(0.04, 1.0));
  k.box('#d8b94a', ...dims(0.1, 0.1, 0.16), at(0.08, 1.0));
  k.box(PLINTH, ...dims(1.6, 0.2, 0.7), at(0.35, 0.1)); // step
}
const plinth = (k, w, d) => k.box(PLINTH, w + 0.3, 1.0, d + 0.3, { y: -0.3 });
const chimney = (k, x, y, z, h = 1.8) => {
  k.box('#9a5a44', 0.7, h, 0.7, { x, y: y + h / 2, z });
  k.box('#6e3f30', 0.85, 0.18, 0.85, { x, y: y + h, z });
};

// gable roof with eaves trim; ridge along x
function gable(k, roof, w, d, y, h, ry = 0, x = 0, z = 0) {
  k.prism(roof, w + 0.6, h, d + 0.9, { x, y, z, ry }, 'roof');
  k.prism(shade(roof, 0.75), w + 0.62, 0.22, d + 0.92, { x, y: y - 0.12, z, ry }, 'roof');
}

function cottage(roof, wall) {
  const k = new Kit(), w = 6, d = 5, h = 3;
  plinth(k, w, d);
  k.box(wall, w, h, d, { y: h / 2 });
  gable(k, roof, w, d, h, 2.3);
  chimney(k, 1.6, h + 0.6, 0.9);
  door(k, 'z+', d / 2, 0.4, DOORS[0]);
  win(k, 'z+', d / 2, -1.8, 1.7); win(k, 'z+', d / 2, 2.0, 1.7);
  win(k, 'z-', d / 2, -1.3, 1.7); win(k, 'z-', d / 2, 1.3, 1.7);
  win(k, 'x+', w / 2, 0, 1.7); win(k, 'x-', w / 2, 0, 1.7);
  return k;
}

function twoStorey(roof, wall) {
  const k = new Kit(), w = 6.2, d = 5.2, h = 5.4;
  plinth(k, w, d);
  k.box(wall, w, h, d, { y: h / 2 });
  k.box(shade(wall, 0.88), w + 0.1, 0.18, d + 0.1, { y: 2.75 });
  gable(k, roof, w, d, h, 2.5);
  chimney(k, -1.9, h + 0.5, -0.8, 2.0);
  door(k, 'z+', d / 2, -1.6, DOORS[1]);
  // porch roof on two posts
  k.prism(roof, 2.4, 0.6, 1.6, { x: -1.6, y: 2.55, z: d / 2 + 0.8 }, 'roof', -0.8);
  for (const x of [-2.6, -0.6]) k.box(FRAME, 0.16, 2.5, 0.16, { x, y: 1.25, z: d / 2 + 1.45 });
  for (const v of [1.6, 4.1]) {
    win(k, 'z+', d / 2, 1.6, v);
    win(k, 'z-', d / 2, -1.5, v); win(k, 'z-', d / 2, 1.5, v);
  }
  win(k, 'z+', d / 2, -1.6, 4.1);
  win(k, 'x+', w / 2, 0, 4.1); win(k, 'x-', w / 2, 0, 1.6);
  return k;
}

function lShape(roof, wall) {
  const k = new Kit(), h = 3.2;
  plinth(k, 7, 4.5);
  k.box(wall, 7, h, 4.5, { y: h / 2 });
  gable(k, roof, 7, 4.5, h, 2.1);
  k.box(PLINTH, 3.8, 1.0, 3.2, { x: 1.75, y: -0.3, z: 3.6 });
  k.box(wall, 3.5, h, 3.0, { x: 1.75, y: h / 2, z: 3.6 });
  gable(k, roof, 3.0, 3.5, h, 1.8, Math.PI / 2, 1.75, 3.2);
  chimney(k, -2.4, h + 0.4, -0.9);
  door(k, 'z+', 2.25, -1.2, DOORS[2]);
  win(k, 'z+', 2.25, -2.8, 1.7); win(k, 'z+', 5.1, 1.75, 1.7);
  win(k, 'z-', 2.25, -1.8, 1.7); win(k, 'z-', 2.25, 1.8, 1.7);
  win(k, 'x-', 3.5, 0, 1.7);
  return k;
}

function hipped(roof, wall) {
  const k = new Kit(), w = 6, d = 6, h = 3.4;
  plinth(k, w, d);
  k.box(wall, w, h, d, { y: h / 2 });
  k.box(shade(roof, 0.75), w + 0.9, 0.2, d + 0.9, { y: h + 0.05 }, 'roof');
  k.pyramid(roof, w + 0.9, 2.6, d + 0.9, { y: h + 0.15 }, 'roof');
  // dormer on the front slope
  k.box(wall, 1.6, 1.3, 1.4, { y: h + 1.0, z: 1.6 });
  k.prism(roof, 1.6, 0.7, 2.0, { y: h + 1.65, z: 1.55, ry: Math.PI / 2 }, 'roof');
  win(k, 'z+', 2.3, 0, h + 0.95, 0.7, 0.7);
  chimney(k, -1.5, h + 1.0, -1.2);
  door(k, 'z+', d / 2, 0, DOORS[3]);
  for (const f of ['z+', 'z-', 'x+', 'x-']) for (const u of [-1.8, 1.8]) win(k, f, 3, u, 1.8);
  return k;
}

function modern(roof, wall) {
  const k = new Kit(), w = 6.6, d = 5.6, h = 5.6;
  plinth(k, w, d);
  k.box(wall, w, h, d, { y: h / 2 });
  k.box(roof, w + 0.2, 0.25, d + 0.2, { y: h + 0.1 }, 'roof');
  for (const [x, z, sw, sd] of [[0, d / 2, w + 0.2, 0.2], [0, -d / 2, w + 0.2, 0.2], [w / 2, 0, 0.2, d], [-w / 2, 0, 0.2, d]]) {
    k.box(shade(wall, 0.9), sw, 0.5, sd, { x, y: h + 0.35, z });
  }
  // balcony with a rail
  k.box(shade(wall, 0.85), 3.0, 0.2, 1.3, { x: 1.2, y: 2.8, z: d / 2 + 0.65 });
  k.box(FRAME, 3.0, 0.08, 0.08, { x: 1.2, y: 3.75, z: d / 2 + 1.28 });
  for (let i = 0; i < 6; i++) k.box(FRAME, 0.07, 0.9, 0.07, { x: -0.25 + i * 0.58, y: 3.3, z: d / 2 + 1.28 });
  k.box(roof, 3.2, 0.15, 1.2, { x: -1.6, y: 2.6, z: d / 2 + 0.55 }, 'roof'); // awning
  door(k, 'z+', d / 2, -1.6, '#3b3f44');
  win(k, 'z+', d / 2, 1.2, 1.5, 2.2, 1.2);
  win(k, 'z+', d / 2, 1.2, 4.2, 2.2, 1.4); win(k, 'z+', d / 2, -1.8, 4.2);
  for (const v of [1.5, 4.2]) { win(k, 'z-', d / 2, 0, v, 2.6, 1.2); win(k, 'x+', w / 2, 0, v); win(k, 'x-', w / 2, 0, v); }
  return k;
}

function bungalow(roof, wall) {
  const k = new Kit(), w = 8, d = 5, h = 3;
  plinth(k, w + 3.6, d);
  k.box(wall, w, h, d, { x: -1.6, y: h / 2 });
  gable(k, roof, w, d, h, 2.0, 0, -1.6);
  // garage
  k.box(shade(wall, 0.92), 3.4, 2.7, 4.6, { x: 4.1, y: 1.35 });
  k.box(roof, 3.7, 0.22, 5.0, { x: 4.1, y: 2.8 }, 'roof');
  k.box('#c8ccd0', 2.6, 2.1, 0.08, { x: 4.1, y: 1.05, z: 2.32 });
  for (let i = 0; i < 4; i++) k.box('#a7acb2', 2.6, 0.06, 0.1, { x: 4.1, y: 0.35 + i * 0.5, z: 2.34 });
  chimney(k, -4.0, h + 0.4, -0.8);
  door(k, 'z+', d / 2, -1.2, DOORS[0]);
  for (const u of [-4.2, 0.9]) win(k, 'z+', d / 2, u, 1.7, 1.4);
  for (const u of [-3.8, 0.6]) win(k, 'z-', d / 2, u, 1.7, 1.4);
  win(k, 'x-', w / 2 + 1.6, 0, 1.7);
  return k;
}

function townhouse(roof, wall) {
  const k = new Kit(), w = 4.6, d = 6, h = 7.6;
  plinth(k, w, d);
  k.box(wall, w, h, d, { y: h / 2 });
  k.box(shade(wall, 0.85), w + 0.1, 0.9, d + 0.1, { y: 0.45 });
  for (const y of [2.7, 5.2]) k.box(shade(wall, 0.9), w + 0.1, 0.15, d + 0.1, { y });
  gable(k, roof, d, w, h, 2.6, Math.PI / 2);
  chimney(k, 1.2, h + 0.8, -2.0, 1.7);
  door(k, 'z+', d / 2, -0.9, DOORS[1]);
  win(k, 'z+', d / 2, 1.1, 1.7, 0.8);
  for (const v of [4.0, 6.4]) for (const u of [-1.1, 1.1]) { win(k, 'z+', d / 2, u, v, 0.8); win(k, 'z-', d / 2, u, v, 0.8); }
  for (const v of [1.7, 4.0, 6.4]) { win(k, 'x+', w / 2, 0, v, 0.8); win(k, 'x-', w / 2, 0, v, 0.8); }
  win(k, 'z+', d / 2, 0, h + 1.0, 0.7, 0.8); // attic
  return k;
}

const HOUSES = [cottage, twoStorey, lShape, hipped, modern, bungalow, townhouse];
export const HOUSE_COUNT = HOUSES.length;
// House variant i with the given roof colour. Walls are fixed per variant.
export function houseGeo(i, roofHex) {
  const fn = HOUSES[i % HOUSES.length];
  return fn(roofHex, WALLS[i % WALLS.length]).build().all;
}
