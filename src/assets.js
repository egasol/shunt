// Kenney (CC0) model loader. Every model is baked into plain vertex-coloured
// geometry so that scenery can be instanced with one material and wagons can be
// recoloured per cargo colour.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { roundGeometry } from './round.js';
import { SURF } from './textures.js';

export const TRAIN_MODELS = [
  'train-diesel-a', 'train-carriage-box', 'train-carriage-tank', 'train-carriage-coal',
  'train-carriage-container-blue', 'train-carriage-flatbed',
];
export const NATURE_MODELS = [
  'tree_pineTallA', 'tree_pineTallB', 'tree_pineDefaultA', 'tree_pineRoundC', 'tree_default', 'tree_oak',
  'tree_detailed', 'tree_fat', 'tree_palmTall', 'plant_bushLarge', 'plant_bush', 'plant_bushDetailed',
  'rock_largeA', 'rock_largeC', 'rock_largeE', 'rock_tallA', 'rock_smallA', 'stump_round', 'log',
  'flower_yellowA', 'flower_redA', 'grass_large',
];
export const TOWN_MODELS = [
  'building-type-a', 'building-type-b', 'building-type-c', 'building-type-d', 'building-type-e',
  'building-type-f', 'building-type-g', 'building-type-h', 'building-type-k', 'fence', 'planter',
];

const assets = new Map(); // name -> { parts: {body, wheels, cargo, ...}, all, box }
export const hasAsset = (name) => assets.has(name);
export const getAsset = (name) => assets.get(name) || null;

const samplers = new Map();
function texSampler(tex) {
  const img = tex.image;
  if (samplers.has(img)) return samplers.get(img);
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height).data;
  const fn = (u, v, out) => {
    u -= Math.floor(u); v -= Math.floor(v);
    const x = Math.min(c.width - 1, Math.floor(u * c.width));
    const y = Math.min(c.height - 1, Math.floor((tex.flipY ? 1 - v : v) * c.height));
    const i = (y * c.width + x) * 4;
    return out.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace);
  };
  samplers.set(img, fn);
  return fn;
}

// Which detail pattern (see textures.js) a vertex of a given colour gets, per kit.
const _hs = {};
function classify(c, kit, part) {
  c.getHSL(_hs, THREE.SRGBColorSpace);
  const { h, s, l } = _hs;
  const green = s > 0.2 && h > 0.15 && h < 0.6;
  const brown = h < 0.14 && s > 0.15 && l < 0.6;
  if (kit === 'nature') {
    if (s > 0.6 && l > 0.42 && !green) return SURF.grain; // petals
    if (green) return SURF.leaf;
    if (brown) return SURF.wood;
    return SURF.stone;
  }
  if (kit === 'train') {
    if (part === 'cargo' && s < 0.2 && l < 0.3) return SURF.stone; // coal load
    if (brown && s < 0.7) return SURF.wood;
    return SURF.grain;
  }
  // town
  if (green && h < 0.3) return SURF.leaf;
  if (h > 0.3 && h < 0.5 && s > 0.3) return SURF.stone; // roof tiles
  if (brown) return SURF.wood;
  return SURF.grain;
}

// Mesh -> non-indexed geometry with position, normal, color, surf, in `root` space.
function bakeMesh(mesh, rootInv, kit, part) {
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  let g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
  const m = new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld);
  g.applyMatrix4(m);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  const surf = new Float32Array(n * 4);
  const uv = g.attributes.uv;
  const tmp = new THREE.Color();
  const groups = g.groups.length ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
  for (const gr of groups) {
    const mat = mats[gr.materialIndex || 0] || mats[0];
    const sample = mat.map && uv ? texSampler(mat.map) : null;
    for (let i = gr.start; i < gr.start + gr.count; i++) {
      if (sample) sample(uv.getX(i), uv.getY(i), tmp).multiply(mat.color);
      else tmp.copy(mat.color);
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
      surf.set(classify(tmp, kit, part), i * 4);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.attributes.position);
  out.setAttribute('normal', g.attributes.normal);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('surf', new THREE.BufferAttribute(surf, 4));
  return out;
}

function partName(obj, root) {
  for (let o = obj; o && o !== root; o = o.parent) {
    const nm = (o.name || '').toLowerCase();
    if (nm.includes('wheel')) return nm;
    if (nm.includes('cargo')) return 'cargo';
  }
  return 'body';
}

// Rounding per kit: crease angle in degrees (smaller keeps more hard edges).
const ROUND = { nature: { crease: 58 }, train: { crease: 42 }, town: { crease: 40 } };

function bake(scene, kit) {
  scene.updateMatrixWorld(true);
  const rootInv = new THREE.Matrix4().copy(scene.matrixWorld).invert();
  const buckets = {};
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const p = partName(o, scene);
    (buckets[p] ||= []).push(bakeMesh(o, rootInv, kit, p));
  });
  const parts = {};
  for (const [k, list] of Object.entries(buckets)) parts[k] = roundGeometry(mergeGeometries(list), { budget: 2, ...ROUND[kit] });
  const all = mergeGeometries(Object.values(parts));
  all.computeBoundingBox();
  return { parts, all, box: all.boundingBox };
}

export async function loadAssets(onProgress) {
  const loader = new GLTFLoader();
  const list = [
    ...TRAIN_MODELS.map((n) => ['train', n]),
    ...NATURE_MODELS.map((n) => ['nature', n]),
    ...TOWN_MODELS.map((n) => ['town', n]),
  ];
  let done = 0;
  await Promise.all(list.map(async ([dir, name]) => {
    try {
      const gltf = await loader.loadAsync(`./models/${dir}/${name}.glb`);
      assets.set(name, bake(gltf.scene, dir));
    } catch (e) {
      console.warn('[assets] failed to load', name, e);
    }
    onProgress?.(++done / list.length);
  }));
  return assets;
}

// ---------- colour helpers ----------
const _c = new THREE.Color(), _hsl = {};
const SRGB = THREE.SRGBColorSpace;
// Copy a geometry and repaint every vertex for which `test(hsl, y)` (sRGB HSL) is true with
// `hex`. Shading is kept: each vertex's lightness is scaled relative to the
// median lightness of the repainted vertices.
export function recolor(geo, test, hex) {
  const g = geo.clone();
  const col = g.attributes.color.clone();
  g.setAttribute('color', col);
  const pos = g.attributes.position;
  const target = new THREE.Color(hex), tHsl = {};
  target.getHSL(tHsl, SRGB);
  const arr = col.array;
  const hit = [], ls = [];
  for (let i = 0; i < arr.length; i += 3) {
    _c.setRGB(arr[i], arr[i + 1], arr[i + 2]);
    _c.getHSL(_hsl, SRGB);
    if (!test(_hsl, pos.getY(i / 3))) continue;
    hit.push(i); ls.push(_hsl.l);
  }
  const sorted = [...ls].sort((a, b) => a - b);
  const ref = sorted[Math.floor(sorted.length * 0.7)] || 0.5;
  hit.forEach((i, k) => {
    const l = THREE.MathUtils.clamp(tHsl.l * Math.pow(ls[k] / ref, 0.8), 0.03, 0.92);
    _c.setHSL(tHsl.h, tHsl.s, l, SRGB);
    arr[i] = _c.r; arr[i + 1] = _c.g; arr[i + 2] = _c.b;
  });
  return g;
}

// Multiply all vertex colours (used to grade the Kenney palette towards the game's look).
export function grade(geo, fn) {
  const g = geo.clone();
  const col = g.attributes.color.clone();
  g.setAttribute('color', col);
  const arr = col.array;
  for (let i = 0; i < arr.length; i += 3) {
    _c.setRGB(arr[i], arr[i + 1], arr[i + 2]);
    fn(_c);
    arr[i] = _c.r; arr[i + 1] = _c.g; arr[i + 2] = _c.b;
  }
  return g;
}
