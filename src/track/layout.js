import * as THREE from 'three';
import { TrackNetwork } from './network.js';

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

export function generateLayout(rng) {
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
    const eEnds = [rng.float(-60, -35), rng.float(-45, -20)];
    const east = buildLadder(net, SWX, Math.PI, eEnds);
    const swE = net.addSwitch([mE, 0], [mMid, 1], [east.firstLead, 0]);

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
      yard: { mW, mMid, mE, mE2, YX, SWX },
      extraLand: [balloonCenter],
      sidings: [...west.sidings, ...east.sidings],
      ellipse: { ax, az, cx: 0, cz: -az + 20 },
    };
  }
  throw new Error('layout generation failed');
}
