// Softens low-poly models without blowing the triangle budget.
//
// 1. Smooth normals with a crease angle, so curved parts (cones, blobs, tanks, wheels) shade
//    round while hard edges (box corners, roof ridges) stay crisp.
// 2. Adaptive Phong tessellation: the edges that bulge the most on the curved surface those
//    normals describe are split, and the new vertex is pushed out onto that surface. Edges on
//    flat faces are never split, so the budget goes where it rounds the silhouette.
//    Splitting stops at `budget` × the original triangle count.
import * as THREE from 'three';

const ATTRS = ['color', 'surf'];

export function roundGeometry(src, { budget = 2, crease = 48, alpha = 0.75 } = {}) {
  const geo = src.index ? src.toNonIndexed() : src;
  const pa = geo.attributes.position;
  const nTri0 = pa.count / 3;
  const attrs = ATTRS.filter((a) => geo.attributes[a]).map((a) => [a, geo.attributes[a].itemSize]);

  // weld positions
  const P = []; // [x,y,z]
  const keyMap = new Map();
  const q = (v) => Math.round(v * 1e4);
  const vid = (i) => {
    const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
    const k = q(x) + ',' + q(y) + ',' + q(z);
    let id = keyMap.get(k);
    if (id === undefined) { id = P.length; P.push([x, y, z]); keyMap.set(k, id); }
    return id;
  };
  // triangles: v[3] vertex ids, a: per corner attribute arrays, n: per corner normals
  let tris = [];
  for (let t = 0; t < nTri0; t++) {
    const v = [vid(t * 3), vid(t * 3 + 1), vid(t * 3 + 2)];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue; // degenerate
    const a = attrs.map(([name, size]) => [0, 1, 2].map((c) => {
      const at = geo.attributes[name], i = t * 3 + c;
      return size === 3 ? [at.getX(i), at.getY(i), at.getZ(i)] : [at.getX(i), at.getY(i), at.getZ(i), at.getW(i)];
    }));
    tris.push({ v, a, n: null });
  }
  if (!tris.length) return geo;

  // face normals + crease-aware corner normals
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const cosC = Math.cos((crease * Math.PI) / 180);
  const inc = new Map(); // vid -> [tri]
  for (const t of tris) {
    const [A, B, C] = t.v.map((i) => P[i]);
    t.fn = norm(cross(sub(B, A), sub(C, A)));
    // corner angles for angle-weighted normals
    t.ang = [0, 1, 2].map((c) => {
      const p = P[t.v[c]], e1 = norm(sub(P[t.v[(c + 1) % 3]], p)), e2 = norm(sub(P[t.v[(c + 2) % 3]], p));
      return Math.acos(Math.max(-1, Math.min(1, dot(e1, e2))));
    });
    t.v.forEach((i, c) => { let l = inc.get(i); if (!l) inc.set(i, (l = [])); l.push([t, c]); });
  }
  for (const t of tris) {
    t.n = t.v.map((i) => {
      const s = [0, 0, 0];
      for (const [u, c] of inc.get(i)) {
        if (dot(u.fn, t.fn) < cosC) continue;
        s[0] += u.fn[0] * u.ang[c]; s[1] += u.fn[1] * u.ang[c]; s[2] += u.fn[2] * u.ang[c];
      }
      return norm(s[0] || s[1] || s[2] ? s : t.fn);
    });
  }

  // bounding size, for the "is this worth splitting" threshold
  const box = new THREE.Box3().setFromBufferAttribute(pa);
  const eps = box.getSize(new THREE.Vector3()).length() * 0.0025;
  const maxTris = Math.floor(nTri0 * budget);

  const phong = (p0, p1, n0, n1) => {
    const m = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, (p0[2] + p1[2]) / 2];
    const d0 = dot(sub(m, p0), n0), d1 = dot(sub(m, p1), n1);
    // offset from the flat midpoint to the projected (curved) one
    return [-(d0 * n0[0] + d1 * n1[0]) / 2 * alpha, -(d0 * n0[1] + d1 * n1[1]) / 2 * alpha, -(d0 * n0[2] + d1 * n1[2]) / 2 * alpha];
  };
  const lerpA = (a, b) => a.map((x, k) => (x + b[k]) / 2);

  for (let pass = 0; pass < 12 && tris.length < maxTris; pass++) {
    // gather edges
    const edges = new Map();
    for (const t of tris) for (let c = 0; c < 3; c++) {
      const a = t.v[c], b = t.v[(c + 1) % 3];
      const k = a < b ? a * 1e7 + b : b * 1e7 + a;
      let e = edges.get(k);
      if (!e) edges.set(k, (e = { a: Math.min(a, b), b: Math.max(a, b), sides: [] }));
      e.sides.push([t, c]);
    }
    const cand = [];
    for (const e of edges.values()) {
      const off = [0, 0, 0];
      for (const [t, c] of e.sides) {
        const d = phong(P[t.v[c]], P[t.v[(c + 1) % 3]], t.n[c], t.n[(c + 1) % 3]);
        off[0] += d[0]; off[1] += d[1]; off[2] += d[2];
      }
      off[0] /= e.sides.length; off[1] /= e.sides.length; off[2] /= e.sides.length;
      const mag = Math.hypot(off[0], off[1], off[2]);
      if (mag > eps) cand.push({ e, off, mag });
    }
    if (!cand.length) break;
    cand.sort((x, y) => y.mag - x.mag);
    const used = new Set();
    let count = tris.length, did = 0;
    const replace = new Map(); // tri -> [tri, tri]
    for (const { e, off } of cand) {
      if (count + e.sides.length > maxTris) continue;
      if (e.sides.some(([t]) => used.has(t))) continue;
      const pA = P[e.a], pB = P[e.b];
      const mid = P.length;
      P.push([(pA[0] + pB[0]) / 2 + off[0], (pA[1] + pB[1]) / 2 + off[1], (pA[2] + pB[2]) / 2 + off[2]]);
      for (const [t, c] of e.sides) {
        used.add(t);
        const c1 = (c + 1) % 3, c2 = (c + 2) % 3;
        const ma = t.a.map((arr) => lerpA(arr[c], arr[c1]));
        const mn = norm(lerpA(t.n[c], t.n[c1]));
        const t1 = { v: [t.v[c], mid, t.v[c2]], a: t.a.map((arr, k) => [arr[c], ma[k], arr[c2]]), n: [t.n[c], mn, t.n[c2]] };
        const t2 = { v: [mid, t.v[c1], t.v[c2]], a: t.a.map((arr, k) => [ma[k], arr[c1], arr[c2]]), n: [mn, t.n[c1], t.n[c2]] };
        replace.set(t, [t1, t2]);
      }
      count += e.sides.length;
      did++;
    }
    if (!did) break;
    tris = tris.flatMap((t) => replace.get(t) || [t]);
  }

  // write out
  const out = new THREE.BufferGeometry();
  const n = tris.length * 3;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  const bufs = attrs.map(([, size]) => new Float32Array(n * size));
  tris.forEach((t, ti) => {
    for (let c = 0; c < 3; c++) {
      const i = ti * 3 + c;
      pos.set(P[t.v[c]], i * 3);
      nor.set(t.n[c], i * 3);
      attrs.forEach(([, size], k) => bufs[k].set(t.a[k][c], i * size));
    }
  });
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  attrs.forEach(([name, size], k) => out.setAttribute(name, new THREE.BufferAttribute(bufs[k], size)));
  return out;
}
