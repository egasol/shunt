import * as THREE from 'three';
import { FLAG_BRIDGE, FLAG_TUNNEL } from './network.js';
import { PORTAL_IN, SLOT_LEN } from '../world/terrain.js';

export const RAIL_TOP = 0.49;
export const GAUGE = 1.435;

const _t = new THREE.Vector3();

function frames(points) {
  const out = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    _t.subVectors(b, a);
    const t = new THREE.Vector3(_t.x, 0, _t.z).normalize();
    out.push({ p: points[i], right: new THREE.Vector3(-t.z, 0, t.x) });
  }
  return out;
}

// Extrude a 2D profile [[u, v], ...] along a polyline. Profile goes left → over the top → right for outward faces.
export function extrudeProfile(points, profile, closed = false) {
  const fr = frames(points);
  const np = profile.length;
  const pos = new Float32Array(fr.length * np * 3);
  let o = 0;
  for (const f of fr) {
    for (const [u, v] of profile) {
      pos[o++] = f.p.x + f.right.x * u;
      pos[o++] = f.p.y + v;
      pos[o++] = f.p.z + f.right.z * u;
    }
  }
  const idx = [];
  const segs = closed ? np : np - 1;
  for (let i = 0; i < fr.length - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const j2 = (j + 1) % np;
      const a = i * np + j, b = i * np + j2, c = (i + 1) * np + j2, d = (i + 1) * np + j;
      idx.push(a, b, c, a, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

function mergeGeos(geos) {
  // simple merge for non-indexed / indexed position-only geometries
  let total = 0, totalIdx = 0;
  for (const g of geos) { total += g.attributes.position.count; totalIdx += g.index ? g.index.count : g.attributes.position.count; }
  const pos = new Float32Array(total * 3);
  const idx = new Uint32Array(totalIdx);
  let po = 0, io = 0;
  for (const g of geos) {
    pos.set(g.attributes.position.array, po * 3);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + po;
    else for (let i = 0; i < g.attributes.position.count; i++) idx[io++] = i + po;
    po += g.attributes.position.count;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  return geo;
}

const BALLAST = [[-2.7, -0.7], [-1.75, 0.26], [1.75, 0.26], [2.7, -0.7]];
const railProfile = (u) => [[u - 0.07, 0.33], [u - 0.07, RAIL_TOP], [u + 0.07, RAIL_TOP], [u + 0.07, 0.33]];

export function buildTrackMeshes(net, terrain) {
  const group = new THREE.Group();
  group.name = 'tracks';
  const ballastMat = new THREE.MeshLambertMaterial({ color: '#8d8478', flatShading: true });
  const railMat = new THREE.MeshStandardMaterial({ color: '#c9ccd1', metalness: 0.7, roughness: 0.35 });
  const sleeperMat = new THREE.MeshLambertMaterial({ color: '#6b4a32' });

  const ballast = [], rails = [];
  let sleeperCount = 0;
  for (const seg of net.segments) {
    ballast.push(extrudeProfile(seg.points, BALLAST));
    rails.push(extrudeProfile(seg.points, railProfile(-GAUGE / 2)), extrudeProfile(seg.points, railProfile(GAUGE / 2)));
    sleeperCount += Math.floor(seg.length / 0.75);
  }
  const bm = new THREE.Mesh(mergeGeos(ballast), ballastMat);
  bm.receiveShadow = true;
  const rm = new THREE.Mesh(mergeGeos(rails), railMat);
  group.add(bm, rm);

  const sleeperGeo = new THREE.BoxGeometry(0.32, 0.14, 2.5);
  const sleepers = new THREE.InstancedMesh(sleeperGeo, sleeperMat, sleeperCount);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), t = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  let k = 0;
  for (const seg of net.segments) {
    const n = Math.floor(seg.length / 0.75);
    for (let i = 0; i < n; i++) {
      const s = 0.375 + i * 0.75;
      seg.pointAt(s, p); seg.tangentAt(s, t);
      q.setFromAxisAngle(up, Math.atan2(-t.z, t.x));
      p.y += 0.33;
      m.compose(p, q, one);
      sleepers.setMatrixAt(k++, m);
    }
  }
  sleepers.receiveShadow = true;
  group.add(sleepers);

  // buffer stops at dead ends
  for (const seg of net.segments) {
    for (const end of [0, 1]) {
      if (net.ends.has(seg.id * 2 + end)) continue;
      const s = end === 0 ? 1.2 : seg.length - 1.2;
      const b = makeBufferStop();
      seg.pointAt(s, b.position);
      seg.tangentAt(s, t);
      if (end === 0) t.negate();
      b.rotation.y = Math.atan2(-t.z, t.x);
      group.add(b);
    }
  }
  return group;
}

function makeBufferStop() {
  const g = new THREE.Group();
  const red = new THREE.MeshLambertMaterial({ color: '#d0402e', flatShading: true });
  const white = new THREE.MeshLambertMaterial({ color: '#f1efe8' });
  const dark = new THREE.MeshLambertMaterial({ color: '#3b3b3b' });
  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 2.8), red);
  beam.position.set(0, 1.35, 0);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.2, 1.2), white);
  strip.position.set(0, 1.35, 0);
  const l1 = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.25, 0.25), dark);
  l1.position.set(-0.9, 0.9, 0.7); l1.rotation.z = -0.45;
  const l2 = l1.clone(); l2.position.z = -0.7;
  const pad1 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.25, 10), dark);
  pad1.rotation.z = Math.PI / 2; pad1.position.set(-0.35, 1.35, 0.85);
  const pad2 = pad1.clone(); pad2.position.z = -0.85;
  g.add(beam, strip, l1, l2, pad1, pad2);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ---------- tunnels & bridges ----------
export function buildStructures(layout, terrain) {
  const group = new THREE.Group();
  const loop = layout.loop;
  const P = loop.points;
  const stone = new THREE.MeshLambertMaterial({ color: '#a59d8f', flatShading: true });
  const stoneDark = new THREE.MeshLambertMaterial({ color: '#5d574f', emissive: '#1c1a17', side: THREE.DoubleSide, flatShading: true });
  const steel = new THREE.MeshLambertMaterial({ color: '#b5462f', flatShading: true });
  const pierMat = new THREE.MeshLambertMaterial({ color: '#b7ad9d', flatShading: true });

  const archProfile = [];
  const W = 3.9, WH = 3.4;
  archProfile.push([W, -0.8], [W, WH]);
  for (let i = 1; i < 10; i++) {
    const a = (i / 10) * Math.PI;
    archProfile.push([Math.cos(a) * W, WH + Math.sin(a) * W * 0.95]);
  }
  archProfile.push([-W, WH], [-W, -0.8]);

  const boxes = [];
  group.userData.portalBoxes = boxes;
  group.userData.portalHalfW = W - 0.05;
  const wallMat = new THREE.MeshLambertMaterial({ color: '#a59d8f', side: THREE.DoubleSide, flatShading: true });
  const floorMat = new THREE.MeshLambertMaterial({ color: '#7d7465', flatShading: true });
  const at = (i) => P[Math.max(0, Math.min(P.length - 1, i))];
  for (const [a, b] of terrain.tunnels) {
    const pts = P.slice(a + PORTAL_IN - 1, b - PORTAL_IN + 2);
    const tube = new THREE.Mesh(extrudeProfile(pts, archProfile, true), stoneDark);
    group.add(tube);
    for (const [F, dir] of [[a + PORTAL_IN, -1], [b - PORTAL_IN, 1]]) {
      const portal = makePortal(stone, W, WH);
      const s = loop.cum[F];
      loop.pointAt(s, portal.position);
      const tan = loop.tangentAt(s).multiplyScalar(dir);
      portal.rotation.y = Math.atan2(tan.x, tan.z);
      group.add(portal);
      // the cutting in front of the portal: points from the outer end up to the facade
      const slot = [];
      for (let k = SLOT_LEN; k >= 0; k--) slot.push(at(F + dir * k));
      group.add(buildCutting(slot, W, terrain, wallMat, floorMat));
      // terrain cut-out boxes along the cutting (two short boxes follow curves closely)
      for (const [k0, k1] of [[16, 7], [8, -2]]) {
        const p0 = at(F + dir * k0), p1 = at(F + dir * k1);
        const into = p1.clone().sub(p0);
        const len = into.length();
        into.normalize();
        const right = new THREE.Vector3(-into.z, 0, into.x).normalize();
        const up = new THREE.Vector3().crossVectors(into, right);
        if (up.y < 0) { up.negate(); right.negate(); }
        const m = new THREE.Matrix4().makeBasis(right, up, into).setPosition(p0).invert();
        const e = m.elements;
        // stop inside the facade: behind it the hill must stay, or you would see through it
        const zMax = k1 < 0 ? at(F).clone().sub(p0).dot(into) + 0.4 : len;
        e[3] = 0.12; e[7] = 200; e[11] = -0.5; e[15] = zMax;
        boxes.push(m);
      }
    }
    // tunnel lights
    const lampMat = new THREE.MeshBasicMaterial({ color: '#ffd98a' });
    for (let i = a + 10; i < b - 5; i += 22) {
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.6), lampMat);
      const s = loop.cum[i];
      loop.pointAt(s, lamp.position);
      const tan = loop.tangentAt(s);
      lamp.position.x += -tan.z * (W - 0.2); lamp.position.z += tan.x * (W - 0.2);
      lamp.position.y += WH + 0.4;
      group.add(lamp);
    }
  }

  const deckProfile = [[-3.3, -0.75], [-3.3, -0.5], [3.3, -0.5], [3.3, -0.75], [3.3, -1.7], [-3.3, -1.7]];
  const girderL = [[-3.5, -1.8], [-3.5, 1.2], [-3.1, 1.2], [-3.1, -1.8]];
  const girderR = [[3.1, -1.8], [3.1, 1.2], [3.5, 1.2], [3.5, -1.8]];
  for (const [a, b] of terrain.bridges) {
    const pts = P.slice(Math.max(0, a), Math.min(P.length, b + 1));
    if (pts.length < 3) continue;
    group.add(new THREE.Mesh(extrudeProfile(pts, deckProfile, true), stone));
    const gl = new THREE.Mesh(extrudeProfile(pts, girderL, true), steel);
    const gr = new THREE.Mesh(extrudeProfile(pts, girderR, true), steel);
    gl.castShadow = gr.castShadow = true;
    group.add(gl, gr);
    // truss diagonals
    const span = b - a;
    for (let i = a + 4; i < b - 2; i += 4) {
      const s = loop.cum[i];
      const p = loop.pointAt(s), tan = loop.tangentAt(s);
      for (const side of [-3.3, 3.3]) {
        const d = new THREE.Mesh(new THREE.BoxGeometry(0.18, 3.4, 0.18), steel);
        d.position.set(p.x - tan.z * side, p.y - 0.3, p.z + tan.x * side);
        d.rotation.y = Math.atan2(tan.x, tan.z);
        d.rotateX(((i / 4) % 2 ? 1 : -1) * 0.75);
        group.add(d);
      }
    }
    // piers
    const pierStep = 18;
    const nP = Math.max(1, Math.floor(span / pierStep));
    for (let k = 1; k <= nP; k++) {
      const i = a + Math.round((k * span) / (nP + 1));
      const s = loop.cum[i];
      const p = loop.pointAt(s), tan = loop.tangentAt(s);
      const ground = Math.min(terrain.height(p.x, p.z), terrain.height(p.x - tan.z * 3, p.z + tan.x * 3), terrain.height(p.x + tan.z * 3, p.z - tan.x * 3));
      const top = p.y - 1.7, bottom = Math.min(ground, -1) - 2;
      const h = top - bottom;
      if (h < 1.5) continue;
      const geo = new THREE.CylinderGeometry(2.1, 2.7, h, 4, 1);
      geo.rotateY(Math.PI / 4);
      geo.scale(1, 1, 2.0);
      const pier = new THREE.Mesh(geo, pierMat);
      pier.position.set(p.x, bottom + h / 2, p.z);
      pier.rotation.y = Math.atan2(tan.x, tan.z);
      pier.castShadow = true;
      group.add(pier);
    }
  }
  return group;
}

// A stone-lined cutting leading up to a portal: a gravel floor and two retaining walls whose top
// follows the hillside beside them, so the terrain cut out by the shader never shows its edge.
function buildCutting(points, W, terrain, wallMat, floorMat) {
  const fr = frames(points);
  const T = 0.9; // wall thickness
  const tops = [];
  let run = 1.2;
  for (const f of fr) {
    let h = 1.2;
    for (const side of [-1, 1]) for (const off of [W + T, W + 2.5]) {
      h = Math.max(h, terrain.height(f.p.x + f.right.x * off * side, f.p.z + f.right.z * off * side) - f.p.y + 0.35);
    }
    run = Math.max(run, Math.min(h, 13));
    tops.push(run);
  }
  const wall = [], floor = [];
  const quad = (arr, a, b, c, d) => arr.push(...a, ...b, ...c, ...a, ...c, ...d);
  const v = (f, u, y) => [f.p.x + f.right.x * u, f.p.y + y, f.p.z + f.right.z * u];
  for (let i = 0; i < fr.length - 1; i++) {
    const f0 = fr[i], f1 = fr[i + 1], t0 = tops[i], t1 = tops[i + 1];
    for (const side of [-1, 1]) {
      const ui = W * side, uo = (W + T) * side;
      quad(wall, v(f0, ui, -0.6), v(f1, ui, -0.6), v(f1, ui, t1), v(f0, ui, t0)); // inner face
      quad(wall, v(f0, ui, t0), v(f1, ui, t1), v(f1, uo, t1 + 0.15), v(f0, uo, t0 + 0.15)); // coping
      quad(wall, v(f0, uo, t0 + 0.15), v(f1, uo, t1 + 0.15), v(f1, uo, -2), v(f0, uo, -2)); // outer face
    }
    quad(floor, v(f0, -W, -0.42), v(f0, W, -0.42), v(f1, W, -0.42), v(f1, -W, -0.42));
  }
  // end caps at the outer end of each wall
  const f0 = fr[0];
  for (const side of [-1, 1]) quad(wall, v(f0, W * side, -0.6), v(f0, W * side, tops[0]), v(f0, (W + T) * side, tops[0] + 0.15), v(f0, (W + T) * side, -2));
  const mk = (arr, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    return m;
  };
  const g = new THREE.Group();
  const w = mk(wall, wallMat);
  w.castShadow = true;
  g.add(w, mk(floor, floorMat));
  return g;
}

function makePortal(mat, W, WH) {
  const shape = new THREE.Shape();
  const PW = 8.5, PH = 12.5;
  shape.moveTo(-PW, -1.5); shape.lineTo(PW, -1.5); shape.lineTo(PW, PH); shape.lineTo(-PW, PH); shape.lineTo(-PW, -1.5);
  const hole = new THREE.Path();
  hole.moveTo(-W + 0.1, -1.5);
  hole.lineTo(-W + 0.1, WH);
  hole.absarc(0, WH, W - 0.1, Math.PI, 0, true);
  hole.lineTo(W - 0.1, -1.5);
  hole.lineTo(-W + 0.1, -1.5);
  shape.holes.push(hole);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 1.6, bevelEnabled: false, curveSegments: 10 });
  geo.translate(0, 0, -0.8);
  const g = new THREE.Group();
  const facade = new THREE.Mesh(geo, mat);
  facade.castShadow = true;
  const cornice = new THREE.Mesh(new THREE.BoxGeometry(PW * 2 + 1, 0.8, 2.4), new THREE.MeshLambertMaterial({ color: '#8f877a', flatShading: true }));
  cornice.position.y = PH;
  const key = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.3, 1.9), new THREE.MeshLambertMaterial({ color: '#867d70' }));
  key.position.y = WH + W - 0.2;
  g.add(facade, cornice, key);
  return g;
}

// ---------- switch markers ----------
export function buildSwitchMarkers(net) {
  const group = new THREE.Group();
  const chevGeo = new THREE.BufferGeometry();
  // flat chevron pointing +x
  const cv = new Float32Array([
    0.55, 0, 0, -0.35, 0, 0.75, -0.05, 0, 0,
    0.55, 0, 0, -0.05, 0, 0, -0.35, 0, -0.75,
  ]);
  chevGeo.setAttribute('position', new THREE.BufferAttribute(cv, 3));
  chevGeo.computeVertexNormals();
  const chevMat = new THREE.MeshBasicMaterial({ color: '#ffd23f', side: THREE.DoubleSide, transparent: true, opacity: 0.95, depthWrite: false });
  const markers = [];
  const tex = makeSwitchIcon();
  for (const sw of net.switches) {
    const routes = sw.branches.map((b) => {
      const g = new THREE.Group();
      const S = net.segments[b.seg];
      for (let i = 0; i < 4; i++) {
        const d = 3 + i * 2.2;
        const s = b.end === 0 ? d : S.length - d;
        const c = new THREE.Mesh(chevGeo, chevMat);
        S.pointAt(s, c.position);
        c.position.y += RAIL_TOP + 0.06;
        const t = S.tangentAt(s);
        if (b.end === 1) t.negate();
        c.rotation.y = Math.atan2(-t.z, t.x);
        c.renderOrder = 2;
        g.add(c);
      }
      group.add(g);
      return g;
    });
    // Lever stand beside the trunk
    const stand = new THREE.Group();
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.4, 6), new THREE.MeshLambertMaterial({ color: '#333' }));
    post.position.y = 0.7;
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), new THREE.MeshLambertMaterial({ color: '#fff', emissive: '#ffd23f', emissiveIntensity: 0.6 }));
    lamp.position.y = 1.5;
    stand.add(post, lamp);
    const T = net.segments[sw.trunk.seg];
    const ts = sw.trunk.end === 1 ? T.length - 4 : 4;
    T.pointAt(ts, stand.position);
    const tt = T.tangentAt(ts);
    const side = sw.rightBranch === 0 ? -1 : 1; // put stand on the side opposite to divergence-ish
    stand.position.x += -tt.z * 3.2 * side; stand.position.z += tt.x * 3.2 * side;
    group.add(stand);

    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sprite.scale.set(3.2, 3.2, 1);
    sprite.position.copy(sw.pos);
    sprite.position.y += 6.5;
    sprite.renderOrder = 10;
    sprite.userData.switchId = sw.id;
    group.add(sprite);
    markers.push({ sw, routes, sprite, lamp });
  }
  const update = (time) => {
    for (const m of markers) {
      m.routes.forEach((r, i) => (r.visible = m.sw.state === i));
      const pulse = 0.75 + 0.25 * Math.sin(time * 4 + m.sw.id);
      m.routes[m.sw.state].children.forEach((c, i) => {
        c.scale.setScalar(0.85 + 0.25 * Math.max(0, Math.sin(time * 5 - i * 0.9)));
      });
      m.sprite.material.opacity = m.locked ? 0.35 : 0.95;
      m.lamp.material.emissiveIntensity = pulse;
    }
  };
  return { group, markers, update };
}

function makeSwitchIcon() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(20,28,40,0.78)';
  g.beginPath(); g.arc(64, 64, 58, 0, Math.PI * 2); g.fill();
  g.lineWidth = 7; g.strokeStyle = '#ffd23f'; g.stroke();
  g.lineCap = 'round'; g.lineWidth = 11; g.strokeStyle = '#fff';
  g.beginPath(); g.moveTo(64, 102); g.lineTo(64, 66); g.lineTo(40, 30); g.moveTo(64, 66); g.lineTo(88, 30); g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
