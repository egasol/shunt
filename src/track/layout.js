import * as THREE from 'three';
import { TrackNetwork, Segment } from './network.js';

const V = (x, z) => new THREE.Vector3(x, 0, z);

class Turtle {
  constructor(x, z, heading) {
    this.x = x; this.z = z; this.a = heading;
    this.pts = [V(x, z)];
  }
  fork() { return new Turtle(this.x, this.z, this.a); }
  dir() { return { x: Math.cos(this.a), z: Math.sin(this.a) }; }
  straight(L) {
    if (L <= 0.01) return this;
    const n = Math.max(1, Math.ceil(L));
    const st = L / n, c = Math.cos(this.a), s = Math.sin(this.a);
    for (let i = 0; i < n; i++) {
      this.x += c * st; this.z += s * st;
      this.pts.push(V(this.x, this.z));
    }
    return this;
  }
  arc(R, ang) {
    const L = Math.abs(ang) * R;
    const n = Math.max(2, Math.ceil(L));
    const st = L / n, dA = ang / n;
    for (let i = 0; i < n; i++) {
      const am = this.a + dA / 2;
      this.x += Math.cos(am) * st; this.z += Math.sin(am) * st;
      this.a += dA;
      this.pts.push(V(this.x, this.z));
    }
    return this;
  }
  // straight until the projection on the heading reaches `coord` along `axis`
  straightToX(xEnd) {
    const c = Math.cos(this.a);
    return this.straight((xEnd - this.x) / c);
  }
}

export const TRACK_SPACING = 6;
const TURNOUT_R = 45;
const TURNOUT_A = 0.32;

// Build a switch ladder starting on the main line at (x, 0) heading `heading`.
// Sidings end at x = endXs[k]. Returns the first lead segment, created switches and siding segments.
function buildLadder(net, x, heading, endXs) {
  const n = endXs.length;
  const g = TURNOUT_R * (1 - Math.cos(TURNOUT_A));
  const sinA = Math.sin(TURNOUT_A);
  const t = new Turtle(x, 0, heading);
  t.arc(TURNOUT_R, TURNOUT_A).straight((TRACK_SPACING - 2 * g) / sinA);
  let lead = net.addSegment(t.pts, 'lead');
  const firstLead = lead;
  const sidings = [];
  const switches = [];
  let cur = t;
  for (let k = 0; k < n; k++) {
    if (k < n - 1) {
      const b = cur.fork();
      b.arc(TURNOUT_R, -TURNOUT_A).straightToX(endXs[k]);
      const siding = net.addSegment(b.pts, 'siding');
      const c2 = cur.fork();
      c2.straight(TRACK_SPACING / sinA);
      const nextLead = net.addSegment(c2.pts, 'lead');
      switches.push(net.addSwitch([lead, 1], [nextLead, 0], [siding, 0]));
      sidings.push(siding);
      lead = nextLead;
      cur = c2;
    } else {
      // last lead segment continues into the final siding
      const b = cur;
      b.arc(TURNOUT_R, -TURNOUT_A).straightToX(endXs[k]);
      // replace the lead segment's points with the extended ones
      lead.points = b.pts;
      lead.kind = 'siding';
      lead.recompute();
      sidings.push(lead);
    }
  }
  return { firstLead, sidings, switches };
}

function minRadius(pts) {
  let minR = Infinity;
  for (let i = 3; i < pts.length - 3; i += 2) {
    const a = pts[i - 3], b = pts[i], c = pts[i + 3];
    const ab = b.distanceTo(a), bc = c.distanceTo(b), ca = a.distanceTo(c);
    const cross = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x));
    if (cross < 1e-6) continue;
    minR = Math.min(minR, (ab * bc * ca) / (2 * cross));
  }
  return minR;
}

function resample(curve, t0, t1, step = 1) {
  const raw = [];
  const N = 4000;
  for (let i = 0; i <= N; i++) raw.push(curve.getPoint(t0 + ((t1 - t0) * i) / N));
  const out = [raw[0].clone()];
  let acc = 0;
  for (let i = 1; i < raw.length; i++) {
    acc += raw[i].distanceTo(raw[i - 1]);
    if (acc >= step) { out.push(raw[i].clone()); acc = 0; }
  }
  if (acc > 0.3) out.push(raw[raw.length - 1].clone());
  else out[out.length - 1] = raw[raw.length - 1].clone();
  return out;
}

// opts.bypass (multiplayer): a second running line through the yard, so two locos can pass.
// It is the first east siding carried on past its old buffer and back onto the yard main.
export function generateLayout(rng, opts = {}) {
  const YX = 175; // yard main straight half length
  const SWX = 125; // ladder switch positions
  for (let attempt = 0; attempt < 40; attempt++) {
    const net = new TrackNetwork();
    const mW = net.addSegment(new Turtle(-YX, 0, 0).straight(YX - SWX).pts, 'yard');
    const mMid = net.addSegment(new Turtle(-SWX, 0, 0).straight(2 * SWX).pts, 'yard');
    const BX = (SWX + YX) / 2;
    const mE = net.addSegment(new Turtle(SWX, 0, 0).straight(BX - SWX).pts, 'yard');
    const mE2 = net.addSegment(new Turtle(BX, 0, 0).straight(YX - BX).pts, 'yard');

    // West ladder: 3 sidings on +z, dead-ending towards the east.
    const wEnds = [rng.float(35, 60), rng.float(20, 45), rng.float(5, 30)];
    const west = buildLadder(net, -SWX, 0, wEnds);
    const swW = net.addSwitch([mW, 1], [mMid, 0], [west.firstLead, 0]);

    // East ladder: 2 sidings on -z, dead-ending towards the west.
    const eEnds = opts.bypass ? [-60, rng.float(-45, -25), rng.float(-25, -5)] : [rng.float(-60, -35), rng.float(-45, -20)];
    const east = buildLadder(net, SWX, Math.PI, eEnds);
    let mMidE = mMid, bypass = null;
    if (opts.bypass) {
      // Carry the first east siding on west and curve it back up onto the yard main.
      bypass = east.sidings.shift();
      const end = bypass.points[bypass.points.length - 1];
      const g = TURNOUT_R * (1 - Math.cos(TURNOUT_A));
      const t = new Turtle(end.x, end.z, Math.PI);
      t.arc(TURNOUT_R, -TURNOUT_A).straight((TRACK_SPACING - 2 * g) / Math.sin(TURNOUT_A)).arc(TURNOUT_R, TURNOUT_A);
      const xj = Math.round(t.x);
      const idx = xj + SWX; // mMid points are 1 m apart from x = -SWX
      t.pts[t.pts.length - 1] = mMid.points[idx].clone();
      bypass.points = [...bypass.points, ...t.pts.slice(1)];
      bypass.kind = 'yard';
      bypass.recompute();
      mMidE = net.splitAt(mMid, [idx])[1];
    }
    const swE = net.addSwitch([mE, 0], [mMidE, 1], [east.firstLead, 0]);
    if (bypass) net.addSwitch([mMid, 1], [mMidE, 0], [bypass, 1]);

    // Main loop: around the south, with wide corners.
    const R1 = rng.float(85, 120), R2 = rng.float(85, 120), D = rng.float(400, 500);
    const j = (a) => rng.float(-a, a);
    const deg = Math.PI / 180;
    const ctrl = [
      V(YX - 30, 0), V(YX, 0),
      V(YX + R1 * Math.sin(40 * deg), -R1 * (1 - Math.cos(40 * deg))),
      V(YX + R1 * Math.sin(80 * deg), -R1 * (1 - Math.cos(80 * deg))),
      V(YX + R1 + j(25), -R1 - 0.35 * (D - R1)),
      V(YX + R1 * 0.75 + j(20), -D * 0.82 + j(20)),
      V(YX * 0.45 + j(40), -D + j(25)),
      V(-YX * 0.35 + j(40), -D + j(35)),
      V(-YX - R2 * 0.75 + j(20), -D * 0.8 + j(20)),
      V(-YX - R2 + j(25), -R2 - 0.35 * (D - R2)),
      V(-YX - R2 * Math.sin(80 * deg), -R2 * (1 - Math.cos(80 * deg))),
      V(-YX - R2 * Math.sin(40 * deg), -R2 * (1 - Math.cos(40 * deg))),
      V(-YX, 0), V(-YX + 30, 0),
    ];
    const ax = YX + Math.max(R1, R2) + 20, az = D / 2;
    const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
    const n = ctrl.length - 1;
    const loopPts = resample(curve, 1 / n, (n - 1) / n, 1);
    loopPts[0].set(YX, 0, 0);
    loopPts[loopPts.length - 1].set(-YX, 0, 0);
    const r = minRadius(loopPts);
    if (r < 55) continue;
    // keep the loop away from the yard
    let clash = false;
    for (let i = 70; i < loopPts.length - 70; i += 4) {
      const p = loopPts[i];
      if (p.z > -60 && Math.abs(p.x) < YX + 30) { clash = true; break; }
    }
    if (clash) continue;

    const loop = net.addSegment(loopPts, 'main');
    net.link(mE2, 1, loop, 0);

    // Reversing (balloon) loop north of the east end: drive in, come back facing the other way.
    const spurT = new Turtle(BX, 0, 0).arc(50, Math.PI / 2).straight(18);
    const spur = net.addSegment(spurT.pts, 'lead');
    const R = 38, beta = Math.PI / 3;
    const bT = new Turtle(spurT.x, spurT.z, spurT.a).arc(R, -beta).arc(R, Math.PI + 2 * beta).arc(R, -beta);
    bT.pts[bT.pts.length - 1].set(spurT.x, 0, spurT.z);
    const balloon = net.addSegment(bT.pts, 'balloon');
    net.addSwitch([mE, 1], [mE2, 0], [spur, 0]);
    net.addSwitch([spur, 1], [balloon, 0], [balloon, 1]);
    const balloonCenter = { x: spurT.x, z: spurT.z + R * 1.6, r: R + 30 };
    net.link(loop, 1, mW, 0);

    net.computeSwitchSides();
    return {
      net,
      loop,
      yard: { mW, mMid, mMidE, mE, mE2, bypass, YX, SWX },
      extraLand: [balloonCenter],
      sidings: [...west.sidings, ...east.sidings],
      ellipse: { ax, az, cx: 0, cz: -az + 20 },
    };
  }
  throw new Error('layout generation failed');
}

// ---------------------------------------------------------------------------
// Line-side features, added once the main loop has heights and tunnel/bridge flags:
// industry spurs (dead-end sidings beside the main line) and passing loops.
// They run parallel to the main line, so they inherit its gentle grades.
const FEATURE_OFFSET = 6;
const RAMP = 40;

function offsetTrack(P, from, to, side, rampIn, rampOut) {
  const step = from <= to ? 1 : -1;
  const out = [];
  const n = Math.abs(to - from);
  for (let j = 0; j <= n; j++) {
    const i = from + j * step;
    const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
    let tx = b.x - a.x, tz = b.z - a.z;
    const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
    let r = 1;
    if (rampIn) r = Math.min(r, smooth(j / RAMP));
    if (rampOut) r = Math.min(r, smooth((n - j) / RAMP));
    const o = FEATURE_OFFSET * side * r;
    out.push(new THREE.Vector3(P[i].x - tz * o, P[i].y, P[i].z + tx * o));
  }
  return out;
}
const smooth = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

export function addLineFeatures(layout, rng, { spurs = 0, passing = 0, players = 1 }, terrain) {
  // Multiplayer wants more, shorter loops (a loco and a few wagons) so they fit between tunnels.
  const multi = players > 1;
  const [pMin, pMax, pMargin, gap] = multi ? [110, 140, 12, 45] : [120, 160, 25, 70];
  const net = layout.net;
  const loopSeg = layout.loop;
  const P = loopSeg.points, F = loopSeg.flags || [], N = P.length;
  // keep an unsplit copy of the main loop for terrain & structures
  const path = new Segment(-1, P.slice(), 'main');
  path.flags = F.slice();
  layout.loop = path;
  layout.loopSegs = [loopSeg];
  layout.spurs = [];
  layout.features = [];
  if (!spurs && !passing) return;

  const others = [];
  for (const s of net.segments) if (s !== loopSeg) for (const p of s.points) others.push(p);
  const taken = [];
  const clearOf = (pts, lo, hi) => {
    for (const q of pts) {
      for (const o of others) if ((o.x - q.x) ** 2 + (o.z - q.z) ** 2 < 144) return false;
      for (let i = 0; i < N; i += 2) {
        if (i >= lo && i <= hi) continue;
        if ((P[i].x - q.x) ** 2 + (P[i].z - q.z) ** 2 < 144) return false;
      }
    }
    return true;
  };
  const near = (A, B) => A.some((q) => B.some((p) => (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < 196));
  const freeRange = (a, b, m) => {
    if (a < 110 || b > N - 110) return false;
    for (let i = a - m; i <= b + m; i++) if (F[i]) return false;
    return !taken.some(([x, y]) => a < y + gap && b > x - gap);
  };

  const feats = [];
  const want = [...Array(passing).fill('passing'), ...Array(spurs).fill('spur')];
  for (const kind of want) {
    for (let tries = 0; tries < 400; tries++) {
      const side = rng.chance(0.5) ? 1 : -1;
      if (kind === 'passing') {
        const len = rng.int(pMin, pMax);
        const lo = rng.int(110, N - 110 - len), hi = lo + len;
        if (!freeRange(lo, hi, pMargin)) continue;
        const pts = offsetTrack(P, lo, hi, side, true, true);
        if (!clearOf(pts, lo - 15, hi + 15)) continue;
        if (feats.some((f) => near(f.pts, pts))) continue;
        taken.push([lo, hi]);
        feats.push({ kind, lo, hi, side, pts });
        others.push(...pts);
      } else {
        // a spur that branches off and curves away from the main line
        const k = rng.int(150, N - 150);
        const dir = rng.chance(0.5) ? -1 : 1;
        if (!freeRange(k - 30, k + 30, 0)) continue;
        const a = P[Math.max(0, k - 1)], b = P[Math.min(N - 1, k + 1)];
        let head = Math.atan2(b.z - a.z, b.x - a.x);
        if (dir < 0) head += Math.PI;
        const t = new Turtle(P[k].x, P[k].z, head);
        t.arc(45, side * 0.34).straight(rng.float(14, 24)).arc(60, -side * 0.18).straight(rng.float(45, 70));
        const h = P[k].y;
        const pts = t.pts.map((p) => new THREE.Vector3(p.x, h, p.z));
        pts[0] = P[k].clone();
        if (!clearOf(pts, k - 45, k + 45)) continue;
        if (feats.some((f) => near(f.pts, pts))) continue;
        if (terrain && pts.some((p) => { const n = terrain.natural(p.x, p.z); return n < 0.8 || Math.abs(n - h) > 14; })) continue;
        taken.push([k - 30, k + 30]);
        feats.push({ kind, k, dir, side, pts });
        others.push(...pts);
      }
      break;
    }
  }
  if (!feats.length) return;

  const cuts = [...new Set(feats.flatMap((f) => (f.kind === 'passing' ? [f.lo, f.hi] : [f.k])))].sort((a, b) => a - b);
  const pieces = net.splitAt(loopSeg, cuts);
  layout.loopSegs = pieces;
  const starting = (i) => pieces.find((p) => p.loopOffset === i);
  const ending = (i) => pieces[pieces.indexOf(starting(i)) - 1];
  for (const f of feats) {
    if (f.kind === 'passing') {
      const seg = net.addSegment(f.pts, 'passing');
      net.addSwitch([ending(f.lo), 1], [starting(f.lo), 0], [seg, 0]);
      net.addSwitch([starting(f.hi), 0], [ending(f.hi), 1], [seg, 1]);
      layout.features.push({ kind: 'passing', seg, side: f.side });
    } else {
      const seg = net.addSegment(f.pts, 'spur');
      if (f.dir > 0) net.addSwitch([ending(f.k), 1], [starting(f.k), 0], [seg, 0]);
      else net.addSwitch([starting(f.k), 0], [ending(f.k), 1], [seg, 0]);
      layout.spurs.push(seg);
      layout.features.push({ kind: 'spur', seg, side: f.side });
    }
  }
  net.computeSwitchSides();
}
