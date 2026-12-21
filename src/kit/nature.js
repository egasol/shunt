// The game's own blocky trees, bushes, rocks and ground clutter. Each builder returns one
// vertex-coloured geometry sitting on y = 0; scenery.js normalises and instances them.
import * as THREE from 'three';
import { Kit, lumpGeo, shade } from './geo.js';
import { mulberry32 } from '../rng.js';

const BARK = '#6e4b30';
const BARK_DARK = '#5a3c27';
const NEEDLE = ['#1d7438', '#23843f', '#2a9447', '#33a24f'];
const LEAF = ['#3a9f37', '#46b23f', '#55c349'];
const STONE = '#8f8a82';

// ---- conifers: stacked low-poly cones with drooping tips ----
function conifer({ tiers, r0, r1, tierH, overlap, trunkH, seg = 7, seed = 1 }) {
  const k = new Kit();
  const rnd = mulberry32(seed);
  k.cyl(BARK, 0.18, 0.3, trunkH + 0.6, 5, { y: (trunkH + 0.6) / 2 });
  let y = trunkH;
  for (let i = 0; i < tiers; i++) {
    const t = tiers > 1 ? i / (tiers - 1) : 0;
    const r = r0 + (r1 - r0) * t;
    const col = NEEDLE[Math.min(NEEDLE.length - 1, Math.floor(t * NEEDLE.length))];
    k.add(lumpCone(r, tierH, seg, seed * 13 + i), col, { y, ry: rnd() * 6 });
    y += tierH * (1 - overlap);
  }
  return k.build().all;
}

// A cone whose rim is jittered up and down a little, so tiers look hand-made, not lathed.
function lumpCone(r, h, seg, seed) {
  const rnd = mulberry32(seed);
  const g = new THREE.ConeGeometry(r, h, seg, 1, false);
  g.translate(0, h / 2, 0);
  const pos = g.attributes.position;
  const jit = new Map();
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > 0.01) continue;
    const key = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    if (!jit.has(key)) jit.set(key, [(rnd() - 0.5) * h * 0.18, 1 + (rnd() - 0.5) * 0.16]);
    const [dy, f] = jit.get(key);
    pos.setXYZ(i, pos.getX(i) * f, dy, pos.getZ(i) * f);
  }
  return g;
}

// ---- broadleaf trees: faceted canopy blobs on tapered trunks ----
const blob = (k, r, seed, x, y, z, col, sy = 0.85, detail = 0) =>
  k.add(lumpGeo(r, seed, 0.16, detail), col, { x, y, z, sy, ry: seed });
const trunk = (k, r0, r1, h, o = {}) => k.cyl(BARK, r1, r0, h, 6, { y: h / 2, ...o });

function roundTree() {
  const k = new Kit();
  trunk(k, 0.32, 0.2, 2.8);
  blob(k, 1.9, 21, 0, 3.6, 0, LEAF[1], 0.9, 1);
  return k.build().all;
}

function oakTree() {
  const k = new Kit();
  trunk(k, 0.4, 0.26, 2.4);
  k.cyl(BARK_DARK, 0.1, 0.18, 1.5, 5, { x: 0.5, y: 2.5, rz: -0.7 });
  k.cyl(BARK_DARK, 0.1, 0.18, 1.4, 5, { x: -0.45, y: 2.55, z: 0.2, rz: 0.65 });
  blob(k, 1.5, 31, 0, 3.9, 0, LEAF[1]);
  blob(k, 1.2, 32, 1.3, 3.4, 0.3, LEAF[0]);
  blob(k, 1.15, 33, -1.2, 3.5, -0.3, LEAF[0]);
  blob(k, 1.0, 34, 0.2, 4.8, 0.5, LEAF[2]);
  blob(k, 0.95, 35, -0.3, 3.4, 1.1, LEAF[1]);
  return k.build().all;
}

function poplar() {
  const k = new Kit();
  trunk(k, 0.26, 0.16, 2.0);
  k.add(lumpGeo(1.0, 41, 0.12, 1), LEAF[0], { y: 4.0, sy: 2.6, sx: 0.95 });
  return k.build().all;
}

function twinTree() {
  const k = new Kit();
  trunk(k, 0.34, 0.22, 2.2);
  k.cyl(BARK_DARK, 0.12, 0.2, 1.6, 5, { x: 0.45, y: 2.6, rz: -0.45 });
  blob(k, 1.55, 51, -0.3, 3.7, 0, LEAF[1], 0.85, 1);
  blob(k, 1.15, 52, 1.1, 4.4, 0.2, LEAF[2], 0.85, 1);
  return k.build().all;
}

function palm() {
  const k = new Kit();
  let x = 0, y = 0;
  for (let i = 0; i < 6; i++) {
    const r = 0.26 - i * 0.025;
    k.cyl(i % 2 ? BARK : '#8a6440', r * 0.85, r, 0.95, 6, { x, y: y + 0.47, rz: -0.08 - 0.03 * i });
    x += 0.1 + i * 0.035; y += 0.9;
  }
  const top = y + 0.1;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.3;
    // each frond: a flattened 4-sided spindle that arcs out and droops
    for (const [d, dy, tilt, len] of [[0.9, 0.25, 0.3, 1.8], [2.3, -0.25, -0.5, 1.7]]) {
      const g = new THREE.ConeGeometry(0.3, len, 4);
      g.rotateZ(-Math.PI / 2); g.scale(1, 0.25, 1);
      k.add(g, LEAF[i % 2 ? 1 : 2], { x: x + Math.cos(a) * d, y: top + dy, z: -Math.sin(a) * d, ry: a, rz: tilt });
    }
  }
  for (let i = 0; i < 3; i++) blob(k, 0.18, 60 + i, x + Math.cos(i * 2.1) * 0.25, top - 0.2, Math.sin(i * 2.1) * 0.25, '#7b5a2c', 1);
  return k.build().all;
}

// ---- bushes ----
function bushCluster() {
  const k = new Kit();
  blob(k, 0.9, 71, 0, 0.6, 0, LEAF[1]);
  blob(k, 0.7, 72, 0.8, 0.45, 0.3, LEAF[0]);
  blob(k, 0.6, 73, -0.7, 0.4, -0.2, LEAF[2]);
  return k.build().all;
}
function bushRound() {
  const k = new Kit();
  blob(k, 1.0, 81, 0, 0.6, 0, LEAF[1], 0.75, 1);
  return k.build().all;
}
function bushBerry() {
  const k = new Kit();
  blob(k, 0.95, 91, 0, 0.6, 0, LEAF[0]);
  blob(k, 0.65, 92, -0.5, 0.95, 0.3, LEAF[1]);
  for (const [x, y, z] of [[0.8, 0.75, 0.2], [-0.3, 0.6, 0.85], [0.3, 1.2, -0.6], [-0.9, 0.5, -0.3], [0.1, 1.45, 0.4]]) {
    blob(k, 0.12, 93 + x * 10, x, y, z, '#d9342b', 1);
  }
  return k.build().all;
}

// ---- ground clutter ----
function flowers(petal, centre) {
  const k = new Kit();
  const spots = [[0, 0, 1.0], [0.35, 0.25, 0.8], [-0.3, 0.2, 0.7], [0.1, -0.35, 0.9]];
  spots.forEach(([x, z, h], i) => {
    k.cyl('#3f8f35', 0.03, 0.04, h, 4, { x, y: h / 2, z });
    k.cyl(petal, 0.2, 0.06, 0.12, 5, { x, y: h, z, ry: i });
    blob(k, 0.07, 100 + i, x, h + 0.07, z, centre, 1);
  });
  for (const [rz, ry] of [[1.1, 0], [-1.1, 1.2]]) {
    const g = new THREE.ConeGeometry(0.1, 0.5, 4); g.scale(1, 1, 0.3);
    k.add(g, LEAF[0], { y: 0.2, rz, ry });
  }
  return k.build().all;
}
function grassTuft() {
  const k = new Kit();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const h = 0.6 + (i % 3) * 0.2;
    const g = new THREE.ConeGeometry(0.07, h, 3); g.translate(0, h / 2, 0);
    k.add(g, i % 2 ? '#4fae3f' : '#62c24d', { x: Math.cos(a) * 0.12, z: Math.sin(a) * 0.12, ry: -a, rz: 0.3 * Math.cos(a), rx: 0.3 * Math.sin(a) });
  }
  return k.build().all;
}

// ---- rocks, stumps, logs ----
function boulder(seed, pieces) {
  const k = new Kit();
  const rnd = mulberry32(seed);
  pieces.forEach(([r, x, z, sy], i) => {
    const g = lumpGeo(r, seed * 7 + i, 0.25);
    k.add(g, shade(STONE, 0.9 + rnd() * 0.2), { x, y: r * sy * 0.55, z, sy, ry: rnd() * 6 });
  });
  return k.build().all;
}
function rockTall() {
  const k = new Kit();
  k.add(lumpGeo(0.9, 41, 0.2), STONE, { y: 0.9, sy: 1.1 });
  k.add(lumpGeo(0.7, 42, 0.2), shade(STONE, 1.08), { x: 0.1, y: 2.1, sy: 1.3, ry: 0.7 });
  k.add(lumpGeo(0.45, 43, 0.2), shade(STONE, 0.95), { x: -0.1, y: 3.0, sy: 1.2 });
  return k.build().all;
}
function stump() {
  const k = new Kit();
  k.cyl(BARK, 0.55, 0.65, 0.8, 7, { y: 0.4 });
  k.cyl('#c9a46b', 0.5, 0.5, 0.04, 7, { y: 0.81 });
  for (let i = 0; i < 4; i++) {
    const a = i * 1.6 + 0.3;
    k.cyl(BARK_DARK, 0.06, 0.16, 0.7, 5, { x: Math.cos(a) * 0.55, y: 0.1, z: -Math.sin(a) * 0.55, ry: a, rz: Math.PI / 2 - 0.25 });
  }
  return k.build().all;
}
function log() {
  const k = new Kit();
  k.cyl(BARK, 0.42, 0.42, 3.0, 7, { y: 0.4 }, 'body', 'x');
  for (const x of [-1.51, 1.51]) k.cyl('#c9a46b', 0.36, 0.36, 0.04, 7, { x, y: 0.4 }, 'body', 'x');
  k.cyl(BARK_DARK, 0.06, 0.1, 0.5, 5, { x: 0.4, y: 0.85, rx: 0.5 });
  k.add(lumpGeo(0.3, 111, 0.2), LEAF[0], { x: -0.6, y: 0.82, sy: 0.4 });
  return k.build().all;
}

// Model sets used by scenery.js (each set is placed with the same rules).
export const NATURE = {
  conifers: () => [
    conifer({ tiers: 4, r0: 2.3, r1: 1.0, tierH: 2.6, overlap: 0.45, trunkH: 1.2, seed: 3 }),
    conifer({ tiers: 3, r0: 2.5, r1: 1.3, tierH: 2.9, overlap: 0.42, trunkH: 1.0, seed: 4 }),
    conifer({ tiers: 5, r0: 1.9, r1: 0.8, tierH: 2.3, overlap: 0.48, trunkH: 1.4, seg: 6, seed: 5 }),
    conifer({ tiers: 2, r0: 2.2, r1: 1.5, tierH: 3.6, overlap: 0.4, trunkH: 1.1, seg: 8, seed: 6 }),
  ],
  broadleaf: () => [roundTree(), oakTree(), poplar(), twinTree()],
  palms: () => [palm()],
  bushes: () => [bushCluster(), bushRound(), bushBerry()],
  clutter: () => [flowers('#f4cf2e', '#e0782a'), flowers('#e2463b', '#f4cf2e'), grassTuft()],
  boulders: () => [
    boulder(11, [[1.0, 0, 0, 0.7], [0.6, 0.9, 0.3, 0.8]]),
    boulder(12, [[1.1, 0, 0, 0.6]]),
    boulder(13, [[0.8, -0.4, 0, 0.8], [0.7, 0.5, -0.3, 0.6], [0.45, 0.1, 0.7, 0.9]]),
  ],
  crags: () => [rockTall()],
  wood: () => [stump(), log()],
};
