// Tiny modelling kit for the game's own low-poly models. Every shape is baked into
// plain non-indexed geometry with flat normals and a per-vertex colour, so a whole
// model renders with one vertex-coloured material (and can be instanced).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../rng.js';

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _p = new THREE.Vector3(), _s = new THREE.Vector3();

// Place a geometry: o = { x, y, z, rx, ry, rz, sx, sy, sz } (rotation applied before translation).
export function place(geo, o = {}) {
  _e.set(o.rx || 0, o.ry || 0, o.rz || 0);
  _q.setFromEuler(_e);
  _p.set(o.x || 0, o.y || 0, o.z || 0);
  _s.set(o.sx ?? 1, o.sy ?? 1, o.sz ?? 1);
  return geo.applyMatrix4(_m.compose(_p, _q, _s));
}

function paint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g.computeVertexNormals(); // non-indexed -> one normal per face: hard, flat edges
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

// Shade helpers on hex colours.
export const shade = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
export const tint = (hex, toward, t) => '#' + new THREE.Color(hex).lerp(new THREE.Color(toward), t).getHexString();

// Triangular prism (gable roof): spans w along x, d along z, ridge h above y=0.
// `ridge` shifts the ridge along z (0 = centred), for lean-to roofs use ridge = ±d/2.
export function prismGeo(w, h, d, ridge = 0) {
  const s = new THREE.Shape();
  s.moveTo(-d / 2, 0); s.lineTo(d / 2, 0); s.lineTo(ridge, h); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

// Box with every edge chamfered (one flat bevel), the low-poly way to soften a hard block.
export function chamferBoxGeo(w, h, d, c = 0.12) {
  c = Math.min(c, w / 2.2, h / 2.2, d / 2.2);
  const iw = w / 2 - c, ih = h / 2 - c, k = Math.min(c, iw * 0.9, ih * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-iw + k, -ih); s.lineTo(iw - k, -ih); s.lineTo(iw, -ih + k); s.lineTo(iw, ih - k);
  s.lineTo(iw - k, ih); s.lineTo(-iw + k, ih); s.lineTo(-iw, ih - k); s.lineTo(-iw, -ih + k); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelSegments: 1, curveSegments: 1 });
  g.translate(0, 0, -(d - 2 * c) / 2);
  return g;
}

// Low-poly "pebble": an icosahedron with deterministic jitter.
export function lumpGeo(r, seed, jitter = 0.22, detail = 0) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const rnd = mulberry32(seed);
  const pos = g.attributes.position;
  const seen = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    if (!seen.has(k)) seen.set(k, 1 + (rnd() * 2 - 1) * jitter);
    const f = seen.get(k);
    pos.setXYZ(i, pos.getX(i) * f, pos.getY(i) * f, pos.getZ(i) * f);
  }
  return g;
}

export class Kit {
  constructor() { this.parts = {}; }

  add(geo, hex, o = {}, part = 'body') {
    (this.parts[part] ||= []).push(paint(place(geo, o), hex));
    return this;
  }
  box(hex, w, h, d, o = {}, part) { return this.add(new THREE.BoxGeometry(w, h, d), hex, o, part); }
  cbox(hex, w, h, d, o = {}, part, c) { return this.add(chamferBoxGeo(w, h, d, c), hex, o, part); }
  // Cylinder / frustum along y by default; axis 'x' or 'z' lays it down.
  cyl(hex, r1, r2, h, seg, o = {}, part, axis = 'y') {
    const g = new THREE.CylinderGeometry(r1, r2, h, seg);
    if (axis === 'x') g.rotateZ(-Math.PI / 2);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    return this.add(g, hex, o, part);
  }
  prism(hex, w, h, d, o = {}, part, ridge = 0) { return this.add(prismGeo(w, h, d, ridge), hex, o, part); }
  // Square pyramid (hip roof): base w x d, height h, sitting on y=0.
  pyramid(hex, w, h, d, o = {}, part) {
    const g = new THREE.CylinderGeometry(0, Math.SQRT1_2, 1, 4, 1);
    g.rotateY(Math.PI / 4); g.scale(w, h, d); g.translate(0, h / 2, 0);
    return this.add(g, hex, o, part);
  }
  lump(hex, r, seed, o = {}, part, jitter, detail) { return this.add(lumpGeo(r, seed, jitter, detail), hex, o, part); }

  // -> { parts: { name: geometry }, all, box }
  build() {
    const parts = {};
    for (const [k, list] of Object.entries(this.parts)) parts[k] = mergeGeometries(list);
    const all = mergeGeometries(Object.values(parts));
    all.computeBoundingBox();
    return { parts, all, box: all.boundingBox };
  }
}
