// Procedural, tileable textures generated at startup (no image files to ship), and the
// material that gives the vertex-coloured Kenney models a little surface detail.
import * as THREE from 'three';
import { mulberry32 } from './rng.js';

const N = 256; // texture size; every pattern tiles on this period

// ---------- tileable noise ----------
const fade = (t) => t * t * (3 - 2 * t);
// Value noise on a lattice of px × py cells that wraps at the texture edge.
function valueNoise(seed, px, py = px) {
  const r = mulberry32(seed);
  const lat = new Float32Array(px * py).map(() => r());
  const out = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    const fy = (y / N) * py, iy = Math.floor(fy), ty = fade(fy - iy);
    const y0 = iy % py, y1 = (iy + 1) % py;
    for (let x = 0; x < N; x++) {
      const fx = (x / N) * px, ix = Math.floor(fx), tx = fade(fx - ix);
      const x0 = ix % px, x1 = (ix + 1) % px;
      const a = lat[y0 * px + x0], b = lat[y0 * px + x1], c = lat[y1 * px + x0], d = lat[y1 * px + x1];
      out[y * N + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}
// Fractal sum of value noise, normalised to 0..1.
function fbm(seed, base, oct = 4, aniso = 1) {
  const out = new Float32Array(N * N);
  let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const p = base << o;
    const n = valueNoise(seed + o * 101, Math.min(N, p), Math.max(1, Math.min(N, Math.round(p / aniso))));
    for (let i = 0; i < out.length; i++) out[i] += n[i] * amp;
    tot += amp; amp *= 0.5;
  }
  return normalise(out.map((v) => v / tot));
}
// Worley cells on a wrapping g × g grid: returns { f1, f2 } distance fields (in cell units).
function worley(seed, g) {
  const r = mulberry32(seed);
  const pts = Array.from({ length: g * g }, () => [r(), r()]);
  const f1 = new Float32Array(N * N), f2 = new Float32Array(N * N), id = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = (x / N) * g, fy = (y / N) * g, cx = Math.floor(fx), cy = Math.floor(fy);
    let d1 = 9, d2 = 9, best = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = cx + i, gy = cy + j;
      const k = ((gy + g) % g) * g + ((gx + g) % g);
      const p = pts[k];
      const dx = gx + p[0] - fx, dy = gy + p[1] - fy, d = Math.sqrt(dx * dx + dy * dy);
      if (d < d1) { d2 = d1; d1 = d; best = k; } else if (d < d2) d2 = d;
    }
    f1[y * N + x] = d1; f2[y * N + x] = d2; id[y * N + x] = (best * 0.6180339) % 1;
  }
  return { f1, f2, id };
}
function normalise(a) {
  let lo = Infinity, hi = -Infinity;
  for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const k = 1 / (hi - lo || 1);
  for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) * k;
  return a;
}
const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };

function dataTexture(data, srgb) {
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

// ---------- model detail texture ----------
// One greyscale pattern per channel, all centred on 0.5:
//   R  fine grain   (paint, metal, plaster)
//   G  wood grain   (streaks along v, for bark and planks)
//   B  foliage      (leaf clumps)
//   A  stone        (mottling with cracks)
let detailTex = null;
export function getDetailTexture() {
  if (detailTex) return detailTex;
  const grain = fbm(11, 32, 3);
  const wood = fbm(12, 16, 4, 8); // stretched 8:1 -> streaks
  const woodFine = fbm(13, 64, 2, 6);
  const leaf = worley(14, 12), leafN = fbm(15, 16, 3);
  const st = worley(16, 6), stN = fbm(17, 8, 5);
  const d = new Uint8Array(N * N * 4);
  for (let i = 0; i < N * N; i++) {
    const g = 0.5 + (grain[i] - 0.5) * 0.9;
    const w = 0.5 + (wood[i] - 0.5) * 0.75 + (woodFine[i] - 0.5) * 0.35;
    // clumps: bright centres, dark gaps between leaves, plus per-clump brightness
    const f = 1 - smooth(0.15, 0.75, leaf.f1[i]);
    const gap = smooth(0.0, 0.18, leaf.f2[i] - leaf.f1[i]);
    const b = sat(0.18 + f * 0.45 * gap + leaf.id[i] * 0.22 + (leafN[i] - 0.5) * 0.35 + (1 - gap) * 0.05);
    const crack = smooth(0.0, 0.07, st.f2[i] - st.f1[i]);
    const a = sat(0.25 + stN[i] * 0.45 + st.id[i] * 0.12) * (0.55 + 0.45 * crack);
    d[i * 4] = g * 255; d[i * 4 + 1] = sat(w) * 255; d[i * 4 + 2] = b * 255; d[i * 4 + 3] = a * 255 + 0.5;
  }
  // re-centre each channel on 0.5 so the pattern doesn't change the model's overall colour
  for (let c = 0; c < 4; c++) {
    let s = 0;
    for (let i = 0; i < N * N; i++) s += d[i * 4 + c];
    const off = 127.5 - s / (N * N);
    for (let i = 0; i < N * N; i++) d[i * 4 + c] = Math.max(0, Math.min(255, d[i * 4 + c] + off));
  }
  detailTex = dataTexture(d, false);
  return detailTex;
}

// Lambert + vertex colours, with a triplanar detail pattern in object space. Geometry needs a
// vec4 `surf` attribute (channel weights, see above). `scale` is pattern repeats per model unit.
export function detailMaterial({ scale = 4, strength = 1, ...opts } = {}) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, ...opts });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tDetail = { value: getDetailTexture() };
    sh.uniforms.uDetailScale = { value: scale };
    sh.uniforms.uDetailStrength = { value: strength };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec4 surf;
        varying vec4 vSurf;
        varying vec3 vObjP;
        varying vec3 vObjN;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vSurf = surf; vObjP = position; vObjN = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D tDetail;
        uniform float uDetailScale;
        uniform float uDetailStrength;
        varying vec4 vSurf;
        varying vec3 vObjP;
        varying vec3 vObjN;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 bw = pow(abs(normalize(vObjN)), vec3(4.0));
          bw /= (bw.x + bw.y + bw.z + 1e-4);
          vec3 p = vObjP * uDetailScale;
          vec4 t = texture2D(tDetail, p.zy) * bw.x + texture2D(tDetail, p.xz) * bw.y + texture2D(tDetail, p.xy) * bw.z;
          float k = dot((t - 0.5) * vec4(0.32, 0.75, 0.9, 0.85), vSurf);
          diffuseColor.rgb *= 1.0 + k * uDetailStrength;
        }`);
  };
  mat.customProgramCacheKey = () => 'detail-v1';
  return mat;
}

// Surface classes for the `surf` attribute.
export const SURF = {
  grain: [1, 0, 0, 0], wood: [0, 1, 0, 0], leaf: [0, 0, 1, 0], stone: [0, 0, 0, 1], none: [0, 0, 0, 0],
};
export function setSurf(geo, w = SURF.grain) {
  const n = geo.attributes.position.count;
  const a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set(w, i * 4);
  geo.setAttribute('surf', new THREE.BufferAttribute(a, 4));
  return geo;
}

// ---------- terrain textures ----------
// Colour (sRGB) in rgb, a "height" in alpha used for height-based blending between layers.
let terrainTex = null;
export function getTerrainTextures() {
  if (terrainTex) return terrainTex;
  const mk = (fn) => {
    const d = new Uint8Array(N * N * 4);
    const c = [0, 0, 0, 0];
    for (let i = 0; i < N * N; i++) {
      fn(i, c);
      d[i * 4] = sat(c[0]) * 255; d[i * 4 + 1] = sat(c[1]) * 255; d[i * 4 + 2] = sat(c[2]) * 255; d[i * 4 + 3] = sat(c[3]) * 255;
    }
    return dataTexture(d, true);
  };
  const mix3 = (a, b, t, out) => { out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t; };
  const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

  // grass: two greens in clumps, with fine blade streaks
  const gA = hex('#8cc251'), gB = hex('#5f9c3a'), gDry = hex('#a9b85c');
  const gClump = fbm(21, 8, 4), gBlade = fbm(22, 64, 2, 0.25), gDryN = fbm(23, 4, 3), gW = worley(24, 24);
  const grass = mk((i, c) => {
    mix3(gA, gB, smooth(0.3, 0.75, gClump[i]), c);
    mix3(c, gDry, smooth(0.55, 0.85, gDryN[i]) * 0.5, c);
    const s = 0.86 + gBlade[i] * 0.22 + (1 - smooth(0, 0.35, gW.f1[i])) * 0.08;
    c[0] *= s; c[1] *= s; c[2] *= s;
    c[3] = 0.35 + gClump[i] * 0.3 + gBlade[i] * 0.15;
  });
  // sand: warm beige, fine grain and soft ripples
  const sA = hex('#e8d7a0'), sB = hex('#d2bd84');
  const sGrain = fbm(31, 64, 2), sRip = fbm(32, 4, 3, 0.2), sPat = fbm(33, 8, 3);
  const sand = mk((i, c) => {
    mix3(sA, sB, smooth(0.35, 0.8, sPat[i]) * 0.8, c);
    const s = 0.92 + sGrain[i] * 0.12 + (sRip[i] - 0.5) * 0.08;
    c[0] *= s; c[1] *= s; c[2] *= s;
    c[3] = 0.15 + sPat[i] * 0.25;
  });
  // dirt: brown earth with pebbles
  const dA = hex('#a08a68'), dB = hex('#8a7456'), dP = hex('#b3a58d');
  const dN = fbm(41, 8, 5), dW = worley(42, 20);
  const dirt = mk((i, c) => {
    mix3(dA, dB, dN[i], c);
    const peb = 1 - smooth(0.2, 0.32, dW.f1[i]);
    mix3(c, dP, peb * (dW.id[i] > 0.45 ? 0.8 : 0), c);
    c[3] = 0.3 + dN[i] * 0.3 + peb * 0.25;
  });
  // rock: grey stone with strata, meandering cracks and a little lichen
  const rA = hex('#9a958a'), rB = hex('#6c685f'), rL = hex('#7f8a5c');
  const rN = fbm(51, 4, 6), rStr = fbm(52, 2, 4, 0.1), rC1 = fbm(53, 4, 4), rC2 = fbm(55, 8, 3), rLi = fbm(54, 16, 3), rG = fbm(56, 64, 2);
  const rock = mk((i, c) => {
    mix3(rA, rB, sat(rN[i] * 0.65 + rStr[i] * 0.55 - 0.12), c);
    mix3(c, rL, smooth(0.7, 0.9, rLi[i]) * 0.3, c);
    // cracks: thin lines where a noise field crosses its middle
    const crack = Math.min(smooth(0.0, 0.035, Math.abs(rC1[i] - 0.5)), 0.5 + 0.5 * smooth(0.0, 0.05, Math.abs(rC2[i] - 0.5)));
    const s = (0.68 + 0.32 * crack) * (0.93 + rG[i] * 0.12);
    c[0] *= s; c[1] *= s; c[2] *= s;
    c[3] = (0.4 + rN[i] * 0.5) * (0.5 + 0.5 * crack);
  });
  // snow: white with soft blue hollows and sparkle-free grain
  const wA = hex('#f6f8fa'), wB = hex('#d5e0ea');
  const wN = fbm(61, 4, 5), wG = fbm(62, 64, 2);
  const snow = mk((i, c) => {
    mix3(wA, wB, smooth(0.45, 0.95, wN[i]) * 0.7, c);
    const s = 0.97 + wG[i] * 0.05;
    c[0] *= s; c[1] *= s; c[2] *= s;
    c[3] = 0.35 + (1 - wN[i]) * 0.45;
  });
  terrainTex = { grass, sand, dirt, rock, snow };
  return terrainTex;
}
