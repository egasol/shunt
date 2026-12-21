// The game's own blocky trees, bushes, rocks and ground clutter. Each builder returns one
// vertex-coloured geometry sitting on y = 0; scenery.js normalises and instances them.
import { Kit, lumpGeo, shade } from './geo.js';
import { mulberry32 } from '../rng.js';

const BARK = '#6e4b30';
const BARK_DARK = '#5a3c27';
const NEEDLE = ['#1d7438', '#23843f', '#2a9447', '#33a24f'];
const LEAF = ['#3a9f37', '#46b23f', '#55c349'];
const STONE = '#8f8a82';

// ---- conifers: stacked square tiers, each turned 45° from the one below ----
function conifer({ tiers, r0, r1, tierH, overlap, trunkH, seg = 4, seed = 1 }) {
  const k = new Kit();
  const rnd = mulberry32(seed);
  k.box(BARK, 0.36, trunkH + 0.4, 0.36, { y: (trunkH + 0.4) / 2 });
  let y = trunkH;
  for (let i = 0; i < tiers; i++) {
    const t = tiers > 1 ? i / (tiers - 1) : 0;
    const r = r0 + (r1 - r0) * t;
    const col = NEEDLE[Math.min(NEEDLE.length - 1, Math.floor(t * NEEDLE.length))];
    k.cyl(col, r * 0.42, r, tierH, seg, { y: y + tierH / 2, ry: (i % 2 ? Math.PI / seg : 0) + rnd() * 0.15 });
    // a thin darker skirt under each tier for a crisp, layered silhouette
    k.cyl(shade(col, 0.8), r * 0.98, r * 0.98, 0.12, seg, { y: y + 0.06, ry: i % 2 ? Math.PI / seg : 0 });
    y += tierH * (1 - overlap);
  }
  k.cyl(NEEDLE[3], 0, r1 * 0.55, tierH * 0.8, seg, { y: y + tierH * 0.4 + tierH * overlap * 0.5 });
  return k.build().all;
}

// ---- broadleaf trees: chunky box canopies ----
function canopy(k, s, x, y, z, ry, col) {
  k.box(col, s, s * 0.86, s, { x, y, z, ry });
  k.box(shade(col, 1.12), s * 0.7, s * 0.2, s * 0.7, { x, y: y + s * 0.5, z, ry }); // lit top step
}

function cubeTree() {
  const k = new Kit();
  k.box(BARK, 0.42, 2.4, 0.42, { y: 1.2 });
  canopy(k, 2.4, 0, 3.2, 0, 0.3, LEAF[1]);
  canopy(k, 1.3, 0.5, 4.55, -0.3, 0.9, LEAF[2]);
  return k.build().all;
}

function oakTree() {
  const k = new Kit();
  k.box(BARK, 0.55, 2.2, 0.55, { y: 1.1 });
  k.box(BARK_DARK, 0.3, 1.4, 0.3, { x: 0.45, y: 2.4, rz: -0.6 });
  k.box(BARK_DARK, 0.3, 1.3, 0.3, { x: -0.4, y: 2.5, z: 0.2, rz: 0.55 });
  canopy(k, 2.1, 0, 3.6, 0, 0.2, LEAF[1]);
  canopy(k, 1.6, 1.3, 3.1, 0.4, 0.8, LEAF[0]);
  canopy(k, 1.5, -1.2, 3.2, -0.3, 0.5, LEAF[0]);
  canopy(k, 1.3, 0.2, 4.6, 0.6, 1.1, LEAF[2]);
  canopy(k, 1.2, -0.3, 3.3, 1.2, 0.1, LEAF[1]);
  return k.build().all;
}

function poplar() {
  const k = new Kit();
  k.box(BARK, 0.34, 1.8, 0.34, { y: 0.9 });
  k.box(LEAF[0], 1.5, 3.2, 1.5, { y: 3.2, ry: 0.4 });
  k.box(LEAF[1], 1.1, 1.4, 1.1, { y: 5.3, ry: 1.2 });
  k.box(LEAF[2], 0.6, 0.6, 0.6, { y: 6.2, ry: 0.4 });
  return k.build().all;
}

function roundTop() {
  const k = new Kit();
  k.box(BARK, 0.5, 2.0, 0.5, { y: 1.0 });
  k.cyl(LEAF[1], 1.5, 1.8, 1.6, 8, { y: 2.7, ry: 0.2 });
  k.cyl(LEAF[2], 0.9, 1.5, 0.8, 8, { y: 3.9, ry: 0.2 });
  k.cyl(shade(LEAF[1], 0.8), 1.8, 1.2, 0.5, 8, { y: 1.65, ry: 0.2 });
  return k.build().all;
}

function palm() {
  const k = new Kit();
  let x = 0, y = 0;
  for (let i = 0; i < 6; i++) {
    const s = 0.5 - i * 0.04;
    k.box(i % 2 ? BARK : '#8a6440', s, 0.95, s, { x, y: y + 0.47, rz: -0.06 * i });
    x += 0.1 + i * 0.03; y += 0.9;
  }
  const top = y + 0.15;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    k.box(LEAF[i % 2 ? 1 : 2], 1.6, 0.1, 0.55, { x: x + c * 0.8, y: top + 0.2, z: -s * 0.8, ry: a, rz: 0.25 });
    k.box(LEAF[i % 2 ? 0 : 1], 1.4, 0.1, 0.45, { x: x + c * 2.15, y: top - 0.2, z: -s * 2.15, ry: a, rz: -0.45 });
  }
  for (let i = 0; i < 3; i++) k.box('#7b5a2c', 0.3, 0.3, 0.3, { x: x + Math.cos(i * 2.1) * 0.3, y: top - 0.25, z: Math.sin(i * 2.1) * 0.3 });
  return k.build().all;
}

// ---- bushes ----
function bushBlocks() {
  const k = new Kit();
  k.box(LEAF[0], 1.6, 1.1, 1.4, { y: 0.55, ry: 0.3 });
  k.box(LEAF[1], 1.1, 0.9, 1.1, { x: 0.8, y: 0.45, z: 0.3, ry: 0.9 });
  k.box(LEAF[2], 0.9, 0.7, 0.9, { x: -0.2, y: 1.2, z: -0.1, ry: 0.1 });
  return k.build().all;
}
function bushRound() {
  const k = new Kit();
  k.cyl(LEAF[1], 1.0, 1.2, 0.9, 6, { y: 0.45 });
  k.cyl(LEAF[2], 0.5, 1.0, 0.5, 6, { y: 1.15 });
  return k.build().all;
}
function bushBerry() {
  const k = new Kit();
  k.box(LEAF[0], 1.7, 1.0, 1.5, { y: 0.5, ry: 0.6 });
  k.box(LEAF[1], 1.0, 0.7, 1.0, { x: -0.4, y: 1.1, z: 0.2, ry: 0.2 });
  for (const [x, y, z] of [[0.86, 0.7, 0.1], [-0.3, 0.6, 0.8], [0.3, 1.05, -0.6], [-0.95, 0.4, -0.3], [0.1, 1.5, 0.3]]) {
    k.box('#d9342b', 0.18, 0.18, 0.18, { x, y, z });
  }
  return k.build().all;
}

// ---- ground clutter ----
function flowers(petal, centre) {
  const k = new Kit();
  const spots = [[0, 0, 1.0], [0.35, 0.25, 0.8], [-0.3, 0.2, 0.7], [0.1, -0.35, 0.9]];
  for (const [x, z, h] of spots) {
    k.box('#3f8f35', 0.06, h, 0.06, { x, y: h / 2, z });
    k.box(petal, 0.28, 0.1, 0.28, { x, y: h, z, ry: 0.785 });
    k.box(centre, 0.12, 0.14, 0.12, { x, y: h + 0.03, z });
  }
  k.box(LEAF[0], 0.4, 0.1, 0.15, { x: 0.15, y: 0.15, z: 0.1, rz: 0.4 });
  k.box(LEAF[0], 0.4, 0.1, 0.15, { x: -0.15, y: 0.15, z: -0.1, rz: -0.4, ry: 1.2 });
  return k.build().all;
}
function grassTuft() {
  const k = new Kit();
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const h = 0.6 + (i % 3) * 0.2;
    k.box(i % 2 ? '#4fae3f' : '#62c24d', 0.12, h, 0.06, { x: Math.cos(a) * 0.15, y: h / 2, z: Math.sin(a) * 0.15, ry: -a, rz: 0.3 * Math.cos(a), rx: 0.3 * Math.sin(a) });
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
    k.box(BARK_DARK, 0.6, 0.2, 0.22, { x: Math.cos(a) * 0.6, y: 0.08, z: -Math.sin(a) * 0.6, ry: a });
  }
  return k.build().all;
}
function log() {
  const k = new Kit();
  k.cyl(BARK, 0.42, 0.42, 3.0, 7, { y: 0.4 }, 'body', 'x');
  for (const x of [-1.51, 1.51]) k.cyl('#c9a46b', 0.36, 0.36, 0.04, 7, { x, y: 0.4 }, 'body', 'x');
  k.box(BARK_DARK, 0.5, 0.18, 0.18, { x: 0.4, y: 0.82, ry: 0.6 });
  k.box(LEAF[0], 0.6, 0.12, 0.5, { x: -0.6, y: 0.84 });
  return k.build().all;
}

// Model sets used by scenery.js (each set is placed with the same rules).
export const NATURE = {
  conifers: () => [
    conifer({ tiers: 5, r0: 2.2, r1: 0.8, tierH: 1.7, overlap: 0.35, trunkH: 1.4, seed: 3 }),
    conifer({ tiers: 4, r0: 2.4, r1: 1.0, tierH: 1.9, overlap: 0.3, trunkH: 1.2, seed: 4 }),
    conifer({ tiers: 3, r0: 2.6, r1: 1.4, tierH: 2.0, overlap: 0.25, trunkH: 1.0, seed: 5 }),
    conifer({ tiers: 6, r0: 1.7, r1: 0.6, tierH: 1.5, overlap: 0.35, trunkH: 1.6, seg: 6, seed: 6 }),
  ],
  broadleaf: () => [cubeTree(), oakTree(), poplar(), roundTop()],
  palms: () => [palm()],
  bushes: () => [bushBlocks(), bushRound(), bushBerry()],
  clutter: () => [flowers('#f4cf2e', '#e0782a'), flowers('#e2463b', '#f4cf2e'), grassTuft()],
  boulders: () => [
    boulder(11, [[1.0, 0, 0, 0.7], [0.6, 0.9, 0.3, 0.8]]),
    boulder(12, [[1.1, 0, 0, 0.6]]),
    boulder(13, [[0.8, -0.4, 0, 0.8], [0.7, 0.5, -0.3, 0.6], [0.45, 0.1, 0.7, 0.9]]),
  ],
  crags: () => [rockTall()],
  wood: () => [stump(), log()],
};
