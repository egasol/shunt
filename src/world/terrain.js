import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../rng.js';
import { FLAG_BRIDGE, FLAG_TUNNEL } from '../track/network.js';

export const SEA_LEVEL = 0;
export const PORTAL_IN = 7; // portal sits this many metres inside the tunnel run
export const ROOF_LEAD = 6; // the hill is raised to full roof height this far in front of the portal
export const SLOT_LEN = 15; // length of the stone-lined cutting dug into the hill in front of a portal

function distToPolyline(x, z, pts) {
  let best = Infinity, bi = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const L2 = dx * dx + dz * dz || 1;
    let t = ((x - a.x) * dx + (z - a.z) * dz) / L2;
    t = clamp(t, 0, 1);
    const px = a.x + dx * t - x, pz = a.z + dz * t - z;
    const d = px * px + pz * pz;
    if (d < best) { best = d; bi = i + t; }
  }
  return { d: Math.sqrt(best), t: bi / (pts.length - 1) };
}

class SpatialHash {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  k(ix, iz) { return ix * 73856093 ^ iz * 19349663; }
  add(item) {
    const ix = Math.floor(item.x / this.cell), iz = Math.floor(item.z / this.cell);
    const k = this.k(ix, iz);
    let arr = this.map.get(k);
    if (!arr) this.map.set(k, (arr = []));
    arr.push(item);
  }
  nearest(x, z, maxR) {
    const r = Math.ceil(maxR / this.cell);
    const ix = Math.floor(x / this.cell), iz = Math.floor(z / this.cell);
    let best = null, bd = maxR * maxR;
    for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
      const arr = this.map.get(this.k(ix + i, iz + j));
      if (!arr) continue;
      for (const it of arr) {
        const dx = it.x - x, dz = it.z - z, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; best = it; }
      }
    }
    return best ? { item: best, d: Math.sqrt(bd) } : null;
  }
}

export class Terrain {
  constructor(rng, layout) {
    this.layout = layout;
    const { ax, az, cx, cz } = layout.ellipse;
    this.cx = cx; this.cz = cz;
    this.half = Math.max(ax, az) + 230;
    this.cell = 4;
    this.n = Math.ceil((this.half * 2) / this.cell);
    this.x0 = cx - this.half; this.z0 = cz - this.half;

    this.nHill = rng.noise2D();
    this.nRidge = rng.noise2D();
    this.nCoast = rng.noise2D();
    this.nDetail = rng.noise2D();
    this.nColor = rng.noise2D();
    this.yardH = rng.float(5, 9);

    this.rx = ax + 120; this.rz = az + 120;

    // A mountain somewhere on the far side of the loop, guaranteeing a tunnel.
    const loop = layout.loop;
    const pick = (f) => loop.pointAt(loop.length * f);
    const fA = rng.float(0.25, 0.4);
    const mA = pick(fA), tA = loop.tangentAt(loop.length * fA);
    const off = rng.float(35, 55) * (rng.chance(0.5) ? 1 : -1);
    this.mountains = [
      { x: mA.x - tA.z * off, z: mA.z + tA.x * off, h: rng.float(62, 82), r: rng.float(60, 80) },
    ];
    if (rng.chance(0.7)) {
      const mB = pick(rng.float(0.62, 0.78));
      this.mountains.push({ x: mB.x, z: mB.z, h: rng.float(45, 62), r: rng.float(50, 70) });
    }
    // Inland peaks away from the track for scenery.
    for (let i = 0; i < 3; i++) {
      this.mountains.push({ x: cx + rng.float(-0.45, 0.45) * ax, z: cz + rng.float(-0.4, 0.4) * az, h: rng.float(35, 65), r: rng.float(45, 80) });
    }

    // River: from a lake inside the loop to the sea, crossing the loop.
    this.river = this._makeRiver(rng, pick(rng.float(0.45, 0.55)));
    this.lake = { x: this.river[0].x, z: this.river[0].z, r: rng.float(28, 40) };

    this._buildTrackHeights();
    layout.afterHeights?.(this);
    this._buildHeightfield();
  }

  _makeRiver(rng, crossing) {
    // Start in the lake, aim at the loop crossing point and continue outwards to the sea.
    const pts = [];
    let x = this.cx + rng.float(-60, 60), z = this.cz + rng.float(-30, 30);
    const dirOut = new THREE.Vector2(crossing.x - x, crossing.z - z).normalize();
    let a = Math.atan2(dirOut.y, dirOut.x);
    const base = a;
    pts.push(new THREE.Vector3(x, 0, z));
    for (let i = 0; i < 160; i++) {
      a = base + Math.sin(i * 0.23 + rng.float(0, 0.1)) * 0.5 + rng.float(-0.15, 0.15);
      x += Math.cos(a) * 8; z += Math.sin(a) * 8;
      pts.push(new THREE.Vector3(x, 0, z));
      if (this._islandR(x, z) > 1.25) break;
    }
    return pts;
  }

  _islandR(x, z) {
    const ex = (x - this.cx) / this.rx, ez = (z - this.cz) / this.rz;
    return Math.sqrt(ex * ex + ez * ez);
  }

  fbm(noise, x, z, oct, freq) {
    let a = 1, f = freq, s = 0, n = 0;
    for (let i = 0; i < oct; i++) { s += noise(x * f, z * f) * a; n += a; a *= 0.5; f *= 2.03; }
    return s / n;
  }

  // Natural terrain before track earthworks.
  natural(x, z) {
    const r = this._islandR(x, z) + this.fbm(this.nCoast, x, z, 3, 1 / 260) * 0.16;
    let land = smoothstep(1.08, 0.86, r);
    for (const e of this.layout.extraLand || []) land = Math.max(land, smoothstep(e.r + 90, e.r + 10, Math.hypot(x - e.x, z - e.z)));
    let h = 6 + this.fbm(this.nHill, x, z, 4, 1 / 320) * 21;
    const ridge = 1 - Math.abs(this.fbm(this.nRidge, x, z, 3, 1 / 420));
    h += Math.pow(ridge, 3) * 24;
    for (const m of this.mountains) {
      const dx = x - m.x, dz = z - m.z;
      h += m.h * Math.exp(-(dx * dx + dz * dz) / (m.r * m.r));
    }
    h += this.nDetail(x / 40, z / 40) * 1.4;
    // Beaches: flatten near the coast.
    h = lerp(-16, h, land);
    if (land > 0 && land < 1) h = lerp(lerp(-3, 2, land), h, smoothstep(0.35, 1, land));
    // River valley + lake.
    const rd = distToPolyline(x, z, this.river);
    const w = 6 + rd.t * 10;
    const valley = smoothstep(w, w + 45, rd.d);
    h = lerp(-2.5, h, valley * valley * (1 - smoothstep(w * 0.6, w, rd.d) * 0) );
    if (rd.d < w) h = Math.min(h, -2.5);
    const ld = Math.hypot(x - this.lake.x, z - this.lake.z);
    if (ld < this.lake.r + 40) h = lerp(-3, h, smoothstep(this.lake.r, this.lake.r + 40, ld));
    // Yard plateau.
    const { YX } = this.layout.yard;
    const yd = Math.max(Math.abs(x) - (YX + 10), 0) + Math.max(Math.max(z - 32, -40 - z), 0);
    const yb = smoothstep(0, 60, yd);
    h = lerp(this.yardH - 0.4, h, yb);
    return h;
  }

  _buildTrackHeights() {
    const { net, loop } = this.layout;
    for (const seg of net.segments) {
      if (seg === loop) continue;
      for (const p of seg.points) p.y = this.yardH;
      seg.recompute();
    }
    const P = loop.points, N = P.length;
    let h = P.map((p) => Math.max(this.natural(p.x, p.z), 4));
    // smooth
    const box = (arr, R) => {
      const out = new Array(arr.length);
      for (let i = 0; i < arr.length; i++) {
        let s = 0, c = 0;
        for (let j = Math.max(0, i - R); j <= Math.min(arr.length - 1, i + R); j++) { s += arr[j]; c++; }
        out[i] = s / c;
      }
      return out;
    };
    h = box(box(box(h, 32), 32), 22);
    // blend to yard height at both ends
    for (let i = 0; i < N; i++) {
      const e = Math.min(i, N - 1 - i);
      h[i] = lerp(this.yardH, Math.max(h[i], 4.5), smoothstep(20, 140, e));
    }
    // Grade limit (per metre of horizontal distance). Pin both ends to the yard first so the
    // constraints are always solvable, then relax forwards/backwards until consistent.
    const g = 0.045;
    const dxz = [0];
    for (let i = 1; i < N; i++) dxz.push(dxz[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z));
    const total = dxz[N - 1];
    for (let i = 0; i < N; i++) {
      const e = Math.min(dxz[i], total - dxz[i]) * g * 0.95;
      h[i] = clamp(h[i], this.yardH - e, this.yardH + e);
    }
    h = box(h, 6); // gentle vertical curves
    for (let pass = 0; pass < 6; pass++) {
      for (let i = 1; i < N; i++) { const m = g * (dxz[i] - dxz[i - 1]); h[i] = clamp(h[i], h[i - 1] - m, h[i - 1] + m); }
      for (let i = N - 2; i >= 0; i--) { const m = g * (dxz[i + 1] - dxz[i]); h[i] = clamp(h[i], h[i + 1] - m, h[i + 1] + m); }
    }
    h[0] = this.yardH; h[N - 1] = this.yardH;
    P.forEach((p, i) => (p.y = h[i]));
    loop.recompute();

    // tunnels and bridges
    const nat = P.map((p) => this.natural(p.x, p.z));
    let tun = P.map((p, i) => nat[i] - p.y > 10);
    let bri = P.map((p, i) => p.y - nat[i] > 5 || nat[i] < 0.6);
    const runs = (arr) => {
      const r = []; let s = -1;
      arr.forEach((v, i) => { if (v && s < 0) s = i; if ((!v || i === arr.length - 1) && s >= 0) { r.push([s, v ? i : i - 1]); s = -1; } });
      return r;
    };
    const close = (arr, gap) => {
      const r = runs(arr);
      for (let k = 0; k < r.length - 1; k++) if (r[k + 1][0] - r[k][1] < gap) for (let i = r[k][1]; i <= r[k + 1][0]; i++) arr[i] = true;
      return arr;
    };
    const prune = (arr, min) => { for (const [a, b] of runs(arr)) if (b - a < min) for (let i = a; i <= b; i++) arr[i] = false; return arr; };
    tun = prune(close(tun, 30), 35);
    bri = prune(close(bri, 20), 12);
    // pad bridges, keep away from tunnels
    const briP = bri.slice();
    for (const [a, b] of runs(bri)) for (let i = Math.max(0, a - 6); i <= Math.min(N - 1, b + 6); i++) briP[i] = true;
    loop.flags = P.map((_, i) => (tun[i] ? FLAG_TUNNEL : briP[i] ? FLAG_BRIDGE : 0));
    this.tunnels = runs(tun);
    this.bridges = runs(briP.map((v, i) => v && !tun[i]));
  }

  _buildHeightfield() {
    const { net } = this.layout;
    const hash = new SpatialHash(16);
    const segs = [this.layout.loop, ...net.segments.filter((s) => s.kind !== 'main')];
    for (const seg of segs) {
      const isLoop = seg === this.layout.loop;
      for (let i = 0; i < seg.points.length; i++) {
        const p = seg.points[i];
        let flag = seg.flags ? seg.flags[i] : 0;
        // The hill reaches full roof height ROOF_LEAD m in front of each portal, so the 4 m grid's
        // sloped triangles never sit over the tube. The cutting in front is carved out in the shader.
        const lead = PORTAL_IN - ROOF_LEAD;
        if (isLoop && flag === FLAG_TUNNEL && this.tunnels.some(([a, b]) => i >= a && i <= b && (i - a < lead || b - i < lead))) flag = 0;
        // samples around a portal (the cutting in front, a few metres behind the facade) cap the hill
        // so it never rises above the facade and walls, which would leave the cutting's edge open
        const portal = isLoop && this.tunnels.some(([a, b]) =>
          (i >= a + PORTAL_IN - SLOT_LEN - 3 && i <= a + PORTAL_IN + 6) || (i >= b - PORTAL_IN - 6 && i <= b - PORTAL_IN + SLOT_LEN + 3));
        hash.add({ x: p.x, z: p.z, h: p.y, flag, portal });
      }
    }
    this.trackHash = hash;
    const n = this.n, H = new Float32Array((n + 1) * (n + 1));
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const x = this.x0 + i * this.cell, z = this.z0 + j * this.cell;
        let h = this.natural(x, z);
        const near = hash.nearest(x, z, 45);
        if (near) {
          const { item, d } = near;
          if (item.flag === FLAG_TUNNEL) {
            const roof = item.h + 10.5;
            h = Math.max(h, lerp(roof, h, smoothstep(7, 24, d)));
          } else if (item.flag === FLAG_BRIDGE) {
            if (d < 6) h = Math.min(h, item.h - 3);
          } else {
            const target = item.h - 0.45;
            const trans = 3 + Math.abs(h - target) * 1.4;
            const w = 1 - smoothstep(4.6, 4.6 + trans, d);
            h = lerp(h, target, w);
          }
        }
        if (near && near.item.portal) h = Math.min(h, lerp(near.item.h + 11.5, h, smoothstep(10, 22, near.d)));
        H[j * (n + 1) + i] = h;
      }
    }
    this.H = H;
  }

  height(x, z) {
    const n = this.n;
    const fx = clamp((x - this.x0) / this.cell, 0, n - 1e-4), fz = clamp((z - this.z0) / this.cell, 0, n - 1e-4);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    const H = this.H, w = n + 1;
    const a = H[j * w + i], b = H[j * w + i + 1], c = H[(j + 1) * w + i], d = H[(j + 1) * w + i + 1];
    // match the triangulation used by the mesh
    if (u + v <= 1) return a + (b - a) * u + (c - a) * v;
    return d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  setPortals(boxes, halfW) {
    const u = this.portalUniforms;
    boxes.slice(0, u.uBoxes.value.length).forEach((m, i) => u.uBoxes.value[i].copy(m));
    u.uBoxCount.value = Math.min(boxes.length, u.uBoxes.value.length);
    if (halfW) u.uBoxHalfW.value = halfW;
  }

  slope(x, z) {
    const e = 2;
    const dx = this.height(x + e, z) - this.height(x - e, z);
    const dz = this.height(x, z + e) - this.height(x, z - e);
    return Math.hypot(dx, dz) / (2 * e);
  }

  nearTrack(x, z, r) { return this.trackHash.nearest(x, z, r); }

  buildMesh() {
    const n = this.n, w = n + 1, H = this.H;
    const tris = n * n * 2;
    const pos = new Float32Array(tris * 9);
    const col = new Float32Array(tris * 9);
    const c = new THREE.Color();
    const cols = {
      sandW: new THREE.Color('#c8b37c'), sand: new THREE.Color('#e8d7a0'),
      grassA: new THREE.Color('#86bd4c'), grassB: new THREE.Color('#5f9c3a'), grassC: new THREE.Color('#a3c95a'),
      rock: new THREE.Color('#8f8a7e'), rockD: new THREE.Color('#77736a'), snow: new THREE.Color('#f4f6f7'),
      dirt: new THREE.Color('#a39070'),
    };
    let o = 0;
    const va = new THREE.Vector3(), vb = new THREE.Vector3(), vc = new THREE.Vector3(), nrm = new THREE.Vector3();
    const tri = (i0, j0, i1, j1, i2, j2) => {
      va.set(this.x0 + i0 * this.cell, H[j0 * w + i0], this.z0 + j0 * this.cell);
      vb.set(this.x0 + i1 * this.cell, H[j1 * w + i1], this.z0 + j1 * this.cell);
      vc.set(this.x0 + i2 * this.cell, H[j2 * w + i2], this.z0 + j2 * this.cell);
      nrm.subVectors(vc, va).cross(vb.clone().sub(va)).normalize();
      if (nrm.y < 0) nrm.negate();
      const hy = (va.y + vb.y + vc.y) / 3;
      const cx = (va.x + vb.x + vc.x) / 3, cz = (va.z + vb.z + vc.z) / 3;
      const k = this.nColor(cx / 90, cz / 90) * 0.5 + 0.5;
      if (hy < -0.3) c.copy(cols.sandW);
      else if (hy < 1.6) c.copy(cols.sand);
      else if (nrm.y < 0.72) c.copy(cols.rock).lerp(cols.rockD, k);
      else if (hy > 44 + k * 8) c.copy(cols.snow);
      else if (nrm.y < 0.86) c.copy(cols.dirt).lerp(cols.grassB, 0.45);
      else { c.copy(cols.grassA).lerp(cols.grassB, k); c.lerp(cols.grassC, smoothstep(0.65, 1, this.nColor(cx / 25, cz / 25) * 0.5 + 0.5) * 0.6); }
      const jit = 0.94 + Math.random() * 0.08;
      c.multiplyScalar(jit);
      for (const v of [va, vc, vb]) {
        pos[o] = v.x; pos[o + 1] = v.y; pos[o + 2] = v.z;
        col[o] = c.r; col[o + 1] = c.g; col[o + 2] = c.b;
        o += 3;
      }
    };
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      tri(i, j, i + 1, j, i, j + 1);
      tri(i + 1, j + 1, i, j + 1, i + 1, j);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    // Tunnel mouths: a heightfield can't have holes, so the fragment shader discards the terrain
    // inside oriented boxes laid along the cutting in front of each portal. Each box is a world→box
    // matrix; its unused bottom row carries the box bounds (yMin, yMax, zMin, zMax).
    const MAXB = 24;
    this.portalUniforms = {
      uBoxes: { value: Array.from({ length: MAXB }, () => new THREE.Matrix4()) },
      uBoxCount: { value: 0 },
      uBoxHalfW: { value: 3.85 },
    };
    const inject = (sh) => {
      Object.assign(sh.uniforms, this.portalUniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWorldP;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWorldP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWorldP;
          uniform mat4 uBoxes[${MAXB}];
          uniform int uBoxCount;
          uniform float uBoxHalfW;`)
        .replace('void main() {', `void main() {
          for (int i = 0; i < ${MAXB}; i++) {
            if (i >= uBoxCount) break;
            mat4 m = uBoxes[i];
            vec3 l = (m * vec4(vWorldP, 1.0)).xyz;
            vec4 b = vec4(m[0][3], m[1][3], m[2][3], m[3][3]);
            if (abs(l.x) < uBoxHalfW && l.y > b.x && l.y < b.y && l.z > b.z && l.z < b.w) discard;
          }`);
    };
    mat.onBeforeCompile = inject;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    return mesh;
  }
}
