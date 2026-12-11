import * as THREE from 'three';

// A track segment: a dense polyline (≈1 m spacing) with cumulative lengths.
export class Segment {
  constructor(id, points, kind = 'main') {
    this.id = id;
    this.kind = kind; // 'main' | 'yard' | 'siding' | 'lead'
    this.points = points; // THREE.Vector3[]
    this.flags = null; // per-point flags, e.g. tunnel / bridge
    this.recompute();
  }

  recompute() {
    const points = this.points;
    this.cum = [0];
    for (let i = 1; i < points.length; i++) {
      this.cum.push(this.cum[i - 1] + points[i].distanceTo(points[i - 1]));
    }
    this.length = this.cum[this.cum.length - 1];
  }

  _index(s) {
    const c = this.cum;
    if (s <= 0) return 0;
    if (s >= this.length) return c.length - 2;
    let lo = 0, hi = c.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (c[mid] <= s) lo = mid; else hi = mid;
    }
    return lo;
  }

  pointAt(s, out = new THREE.Vector3()) {
    const i = this._index(s);
    const a = this.points[i], b = this.points[i + 1];
    const span = this.cum[i + 1] - this.cum[i] || 1;
    const t = Math.min(1, Math.max(0, (s - this.cum[i]) / span));
    return out.lerpVectors(a, b, t);
  }

  tangentAt(s, out = new THREE.Vector3()) {
    const i = this._index(s);
    return out.subVectors(this.points[i + 1], this.points[i]).normalize();
  }

  flagAt(s) {
    if (!this.flags) return 0;
    const i = Math.round((s / this.length) * (this.flags.length - 1));
    return this.flags[Math.max(0, Math.min(this.flags.length - 1, i))];
  }

  endPoint(end) { return end === 0 ? this.points[0] : this.points[this.points.length - 1]; }
}

export const FLAG_TUNNEL = 1;
export const FLAG_BRIDGE = 2;

const key = (seg, end) => seg * 2 + end;

export class TrackNetwork {
  constructor() {
    this.segments = [];
    this.ends = new Map(); // key -> {type, ...}
    this.switches = [];
    this.onSwitchThrown = null;
  }

  addSegment(points, kind) {
    const seg = new Segment(this.segments.length, points, kind);
    this.segments.push(seg);
    return seg;
  }

  // Split `seg` at point indices (ascending, exclusive of ends). The original segment object
  // becomes the first piece (keeping its start link); its end link moves to the last piece.
  // Pieces share the boundary point objects. Returns the pieces in order; their joins are left
  // unlinked so the caller can put a switch or a plain link there.
  splitAt(seg, indices) {
    const pts = seg.points, flags = seg.flags;
    const cuts = [0, ...indices, pts.length - 1];
    const endKey = key(seg.id, 1);
    const endLink = this.ends.get(endKey);
    this.ends.delete(endKey);
    const pieces = [];
    for (let c = 0; c < cuts.length - 1; c++) {
      const a = cuts[c], b = cuts[c + 1];
      const p = pts.slice(a, b + 1);
      const piece = c === 0 ? seg : this.addSegment(p, seg.kind);
      if (c === 0) { seg.points = p; seg.recompute(); }
      piece.flags = flags ? flags.slice(a, b + 1) : null;
      piece.loopOffset = a;
      pieces.push(piece);
    }
    if (endLink) {
      const last = pieces[pieces.length - 1];
      if (endLink.type === 'link') this.link(last, 1, this.segments[endLink.seg], endLink.end);
    }
    return pieces;
  }

  link(a, aEnd, b, bEnd) {
    this.ends.set(key(a.id, aEnd), { type: 'link', seg: b.id, end: bEnd });
    this.ends.set(key(b.id, bEnd), { type: 'link', seg: a.id, end: aEnd });
  }

  // trunk / branch: [segment, end]
  addSwitch(trunk, b0, b1) {
    const sw = {
      id: this.switches.length,
      trunk: { seg: trunk[0].id, end: trunk[1] },
      branches: [{ seg: b0[0].id, end: b0[1] }, { seg: b1[0].id, end: b1[1] }],
      state: 0,
      pos: trunk[0].endPoint(trunk[1]).clone(),
    };
    this.switches.push(sw);
    this.ends.set(key(sw.trunk.seg, sw.trunk.end), { type: 'facing', sw });
    sw.branches.forEach((b, i) => this.ends.set(key(b.seg, b.end), { type: 'trailing', sw, branch: i }));
    return sw;
  }

  // Where does a train leaving segment `seg` through `end` go next?
  next(seg, end, mutate) {
    const e = this.ends.get(key(seg, end));
    if (!e) return null;
    if (e.type === 'link') return e;
    if (e.type === 'facing') return e.sw.branches[e.sw.state];
    // trailing: always go to trunk, spring the switch if we're the one moving
    if (mutate && e.sw.state !== e.branch) {
      e.sw.state = e.branch;
      this.onSwitchThrown?.(e.sw, true);
    }
    return e.sw.trunk;
  }

  // Move a pointer {seg, s, dir} along the track by dist (>= 0) in its travel dir.
  advance(p, dist, mutate = false) {
    let seg = p.seg, s = p.s, dir = p.dir;
    for (let guard = 0; guard < 64; guard++) {
      const S = this.segments[seg];
      const room = dir > 0 ? S.length - s : s;
      if (dist <= room) return { seg, s: s + dir * dist, dir, blocked: false, remaining: 0 };
      dist -= room;
      const end = dir > 0 ? 1 : 0;
      const n = this.next(seg, end, mutate);
      if (!n) return { seg, s: end ? S.length : 0, dir, blocked: true, remaining: dist };
      seg = n.seg;
      dir = n.end === 0 ? 1 : -1;
      s = n.end === 0 ? 0 : this.segments[seg].length;
    }
    return { seg, s, dir, blocked: true, remaining: dist };
  }

  // Walk ahead without changing anything and record the path.
  probe(p, maxDist) {
    const pieces = [];
    let seg = p.seg, s = p.s, dir = p.dir, walked = 0;
    for (let guard = 0; guard < 64 && walked < maxDist; guard++) {
      const S = this.segments[seg];
      const room = dir > 0 ? S.length - s : s;
      const take = Math.min(room, maxDist - walked);
      pieces.push({ seg, s0: s, s1: s + dir * take, d0: walked, dir });
      walked += take;
      if (walked >= maxDist) break;
      const end = dir > 0 ? 1 : 0;
      const n = this.next(seg, end, false);
      if (!n) return { pieces, deadEnd: walked };
      seg = n.seg;
      dir = n.end === 0 ? 1 : -1;
      s = n.end === 0 ? 0 : this.segments[seg].length;
    }
    return { pieces, deadEnd: Infinity };
  }

  // First facing switch ahead of pointer (within maxDist).
  nextFacingSwitch(p, maxDist) {
    let seg = p.seg, s = p.s, dir = p.dir, walked = 0;
    for (let guard = 0; guard < 64 && walked < maxDist; guard++) {
      const S = this.segments[seg];
      walked += dir > 0 ? S.length - s : s;
      const end = dir > 0 ? 1 : 0;
      const e = this.ends.get(key(seg, end));
      if (!e) return null;
      if (e.type === 'facing') return walked <= maxDist ? { sw: e.sw, dist: walked } : null;
      const n = e.type === 'link' ? e : e.sw.trunk;
      seg = n.seg;
      dir = n.end === 0 ? 1 : -1;
      s = n.end === 0 ? 0 : this.segments[seg].length;
    }
    return null;
  }

  static distanceOnPath(probeResult, q) {
    for (const pc of probeResult.pieces) {
      if (pc.seg !== q.seg) continue;
      const lo = Math.min(pc.s0, pc.s1), hi = Math.max(pc.s0, pc.s1);
      if (q.s >= lo - 1e-6 && q.s <= hi + 1e-6) return pc.d0 + Math.abs(q.s - pc.s0);
    }
    return Infinity;
  }

  pos(p, out) { return this.segments[p.seg].pointAt(p.s, out); }

  // Distance of a pointer from switch node along its segment (if on one of the switch's segments).
  nearSwitch(sw, p, radius) {
    const refs = [sw.trunk, ...sw.branches];
    for (const r of refs) {
      if (r.seg !== p.seg) continue;
      const S = this.segments[r.seg];
      const d = r.end === 0 ? p.s : S.length - p.s;
      if (d < radius) return true;
    }
    return false;
  }

  // Which side does each branch go, seen from the trunk travelling into the switch?
  computeSwitchSides() {
    for (const sw of this.switches) {
      const t = this.segments[sw.trunk.seg];
      const into = sw.trunk.end === 1
        ? t.tangentAt(t.length - 0.5)
        : t.tangentAt(0.5).multiplyScalar(-1);
      const side = sw.branches.map((b) => {
        const S = this.segments[b.seg];
        const far = S.pointAt(b.end === 0 ? Math.min(14, S.length) : Math.max(0, S.length - 14));
        const rel = far.sub(sw.pos);
        return into.x * rel.z - into.z * rel.x; // >0: right (in +y-up, x/z plane)
      });
      sw.rightBranch = side[0] > side[1] ? 0 : 1;
      sw.into = into;
    }
  }
}
