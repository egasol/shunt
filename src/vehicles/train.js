import * as THREE from 'three';
import { TrackNetwork, FLAG_TUNNEL } from '../track/network.js';
import { RAIL_TOP } from '../track/visuals.js';
import { makeLoco, makeWagon } from './models.js';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4();

let vid = 0;
export class Vehicle {
  constructor(model, opts) {
    this.id = vid++;
    this.mesh = model.mesh;
    this.wheels = model.wheels;
    this.len = model.len;
    this.halfLen = model.len / 2;
    this.bogie = model.bogie ?? model.len / 2 - 2.0;
    this.isLoco = !!opts.isLoco;
    this.cargo = opts.cargo || null; // {type, color}
    this.ptr = { seg: 0, s: 0, dir: 1 }; // dir: group-forward along +s?
    this.flip = false; // model's +x points against group-forward
    this.wheelAngle = 0;
    this.model = model;
  }
}

export class Group {
  constructor(vehicles) { this.vehicles = vehicles; }
  has(v) { return this.vehicles.includes(v); }
}

export class TrainSystem {
  // One or more locos share the network. `loco` is the one this device drives; in single player
  // it is the only one. Each loco carries its own speed (v), last direction and throttle.
  constructor(net, scene, events = {}) {
    this.net = net;
    this.scene = scene;
    this.events = events;
    this.groups = [];
    this.vehicles = []; // creation order: the same on every device for the same layout
    this.locos = [];
    this.loco = null;
    this.maxSpeed = 15;
  }

  get v() { return this.loco.v; }
  set v(x) { this.loco.v = x; }
  get lastDir() { return this.loco.lastDir; }

  groupOf(v) { return this.groups.find((g) => g.has(v)); }
  get locoGroup() { return this.groupOf(this.loco); }

  _register(v) {
    v.idx = this.vehicles.length;
    this.vehicles.push(v);
    this.scene.add(v.mesh);
  }

  addLoco(seg, s, dir, color) {
    const v = new Vehicle(makeLoco(color), { isLoco: true });
    v.ptr = { seg, s, dir };
    v.v = 0; v.lastDir = 1; v.throttle = 0;
    v.player = this.locos.length;
    this._register(v);
    this.locos.push(v);
    if (!this.loco) this.loco = v;
    this.groups.push(new Group([v]));
    return v;
  }

  // Place a cut of wagons on a segment starting `s0` from the end `fromEnd` (0/1) going inward.
  addCut(seg, fromEnd, s0, cargos) {
    const S = this.net.segments[seg];
    const vehicles = [];
    let s = s0;
    for (const c of cargos) {
      const model = makeWagon(c.type, c.hex);
      const v = new Vehicle(model, { cargo: c });
      const center = s + v.halfLen;
      v.ptr = { seg, s: fromEnd === 0 ? center : S.length - center, dir: 1 };
      s += v.len;
      this._register(v);
      vehicles.push(v);
    }
    // order vehicles along +s (group forward = +s)
    vehicles.sort((a, b) => a.ptr.s - b.ptr.s);
    vehicles.reverse(); // index 0 = frontmost along forward (+s)
    this.groups.push(new Group(vehicles));
  }

  couplerPtr(v, front) {
    const dir = front ? v.ptr.dir : -v.ptr.dir;
    return this.net.advance({ seg: v.ptr.seg, s: v.ptr.s, dir }, v.halfLen);
  }

  totalMass(g) { return g.vehicles.reduce((m, v) => m + (v.isLoco ? 3 : 1), 0); }

  // Move a loco's group by delta metres along its forward. Returns info about what happened.
  moveLocoGroup(delta, loco = this.loco) {
    const g = this.groupOf(loco);
    const res = { moved: 0, hit: null, buffer: false, blocked: null };
    if (Math.abs(delta) < 1e-7) return res;
    const sign = Math.sign(delta);
    const dist = Math.abs(delta);
    const lead = sign > 0 ? g.vehicles[0] : g.vehicles[g.vehicles.length - 1];
    const travelDir = lead.ptr.dir * sign;
    const pr = this.net.probe({ seg: lead.ptr.seg, s: lead.ptr.s, dir: travelDir }, lead.halfLen + dist + 2.2);
    let limit = dist;
    const room = pr.deadEnd - lead.halfLen - 1.75;
    if (room < limit) { limit = Math.max(0, room); res.buffer = true; }
    let hit = null;
    for (const h of this.groups) {
      if (h === g) continue;
      const ends = [
        { v: h.vehicles[0], front: true },
        { v: h.vehicles[h.vehicles.length - 1], front: false },
      ];
      for (const e of ends) {
        const cp = this.couplerPtr(e.v, e.front);
        const d = TrackNetwork.distanceOnPath(pr, cp) - lead.halfLen;
        if (d <= limit + 1e-6 && d > -lead.halfLen) {
          const dd = Math.max(0, d);
          if (!hit || dd < hit.d) hit = { group: h, front: e.front, d: dd, v: e.v };
        }
      }
    }
    if (hit) { limit = hit.d; res.buffer = false; }
    // Never couple onto another player's train: stop short, buffer to buffer.
    if (hit && hit.group.vehicles.some((v) => v.isLoco)) {
      limit = Math.max(0, hit.d - 0.6);
      res.blocked = hit.group.vehicles.find((v) => v.isLoco);
      hit = null;
    }
    this._shift(g, sign * limit);
    res.moved = sign * limit;
    if (hit) {
      res.hit = hit;
      this._merge(g, hit.group, sign, hit.front, [lead, hit.v], loco);
    }
    return res;
  }

  _shift(g, delta) {
    if (delta === 0) return;
    const sign = Math.sign(delta), dist = Math.abs(delta);
    const order = sign > 0 ? g.vehicles : [...g.vehicles].reverse();
    for (const v of order) {
      const r = this.net.advance({ seg: v.ptr.seg, s: v.ptr.s, dir: v.ptr.dir * sign }, dist, true);
      v.ptr = { seg: r.seg, s: r.s, dir: r.dir * sign };
      v.wheelAngle += delta / 0.42 * (v.flip ? -1 : 1);
    }
  }

  _merge(g, other, sign, hitFront, pair, loco) {
    const flipAll = (arr) => arr.map((v) => { v.ptr.dir = -v.ptr.dir; v.flip = !v.flip; return v; });
    let joined;
    if (sign > 0) {
      // other is ahead of our front
      joined = hitFront ? [...flipAll([...other.vehicles].reverse()), ...g.vehicles] : [...other.vehicles, ...g.vehicles];
    } else {
      joined = hitFront ? [...g.vehicles, ...other.vehicles] : [...g.vehicles, ...flipAll([...other.vehicles].reverse())];
    }
    const mOld = this.totalMass(g);
    const mNew = this.totalMass(other);
    this.groups = this.groups.filter((x) => x !== other && x !== g);
    this.groups.push(new Group(joined));
    const impact = Math.abs(loco.v);
    loco.v = loco.v * mOld / (mOld + mNew);
    this.events.onCouple?.(other.vehicles, impact, pair, loco);
  }

  // Uncouple a loco's group between index i and i+1
  uncouple(i, loco = this.loco) {
    const g = this.groupOf(loco);
    if (i < 0 || i >= g.vehicles.length - 1) return false;
    const A = g.vehicles.slice(0, i + 1), B = g.vehicles.slice(i + 1);
    this.groups = this.groups.filter((x) => x !== g);
    this.groups.push(new Group(A), new Group(B));
    this.events.onUncouple?.(loco);
    return true;
  }

  couplings(loco = this.loco) {
    const g = this.groupOf(loco);
    const out = [];
    for (let i = 0; i < g.vehicles.length - 1; i++) {
      const a = g.vehicles[i];
      const cp = this.couplerPtr(a, false);
      const p = this.net.pos(cp, new THREE.Vector3());
      p.y += RAIL_TOP + 1.25;
      out.push({ index: i, pos: p });
    }
    return out;
  }

  // Wagons from loco outward; null if wagons on both sides
  consist(loco = this.loco) {
    const g = this.groupOf(loco);
    const li = g.vehicles.indexOf(loco);
    const front = g.vehicles.slice(0, li).reverse();
    const back = g.vehicles.slice(li + 1);
    if (front.length && back.length) return { both: true, front, back };
    return { both: false, list: front.length ? front : back, side: front.length ? 1 : -1 };
  }

  // Is the loco at the front of its train in the direction of travel?
  locoLeading(loco = this.loco) {
    const g = this.groupOf(loco).vehicles;
    if (loco.v > 0.2) return g[0] === loco;
    if (loco.v < -0.2) return g[g.length - 1] === loco;
    return false;
  }

  allOn(kinds, loco = this.loco) {
    return this.groupOf(loco).vehicles.every((v) => kinds.includes(this.net.segments[v.ptr.seg].kind));
  }

  isLocked(sw) {
    for (const g of this.groups) for (const v of g.vehicles) {
      if (this.net.nearSwitch(sw, v.ptr, v.halfLen + 2.5)) return true;
    }
    return false;
  }

  locoInTunnel(loco = this.loco) {
    const p = loco.ptr;
    return this.net.segments[p.seg].flagAt(p.s) === FLAG_TUNNEL;
  }

  // Step every loco. `throttle` (if given) is this device's lever and drives `this.loco`;
  // other locos use the throttle last set on them (remote players).
  update(dt, throttle) {
    if (throttle !== undefined) this.loco.throttle = throttle;
    let res = null;
    for (const loco of this.locos) {
      const r = this._step(loco, dt);
      if (loco === this.loco) res = r;
    }
    this.syncMeshes();
    return res;
  }

  _step(loco, dt) {
    const g = this.groupOf(loco);
    const throttle = loco.throttle;
    const n = g.vehicles.length - 1;
    const target = throttle * this.maxSpeed;
    const acc = 2.6 / (1 + n * 0.12);
    const brake = 5.5;
    let dv = target - loco.v;
    const braking = Math.sign(dv) !== Math.sign(loco.v) && Math.abs(loco.v) > 0.05;
    const rate = (braking || Math.abs(target) < Math.abs(loco.v)) ? brake : acc;
    if (throttle === 0) dv = -loco.v;
    loco.v += Math.sign(dv) * Math.min(Math.abs(dv), rate * dt);
    if (Math.abs(loco.v) < 0.02 && throttle === 0) loco.v = 0;
    if (Math.abs(loco.v) > 0.3) loco.lastDir = Math.sign(loco.v);
    else if (throttle !== 0) loco.lastDir = Math.sign(throttle);
    const res = this.moveLocoGroup(loco.v * dt, loco);
    if (res.buffer && Math.abs(loco.v) > 0.01) {
      this.events.onBuffer?.(Math.abs(loco.v), loco);
      loco.v = 0;
    } else if (res.blocked && Math.abs(loco.v) > 0.01) {
      this.events.onBlocked?.(Math.abs(loco.v), loco, res.blocked);
      loco.v = 0;
    }
    return res;
  }

  // ---- multiplayer state: the host sends snapshots, guests apply them and dead-reckon between ----
  snapshot() {
    const r = (x) => Math.round(x * 1000) / 1000;
    return {
      g: this.groups.map((g) => g.vehicles.map((v) => v.idx)),
      p: this.vehicles.flatMap((v) => [v.ptr.seg, r(v.ptr.s), v.ptr.dir, v.flip ? 1 : 0]),
      l: this.locos.map((l) => [r(l.v), l.lastDir, r(l.throttle)]),
    };
  }

  applySnapshot(S) {
    let changed = S.g.length !== this.groups.length;
    const groups = S.g.map((ids, gi) => {
      const old = this.groups[gi];
      if (!old || old.vehicles.length !== ids.length || old.vehicles.some((v, i) => v.idx !== ids[i])) changed = true;
      return new Group(ids.map((i) => this.vehicles[i]));
    });
    this.groups = groups;
    this.vehicles.forEach((v, i) => {
      const k = i * 4;
      v.ptr = { seg: S.p[k], s: S.p[k + 1], dir: S.p[k + 2] };
      v.flip = S.p[k + 3] === 1;
    });
    this.locos.forEach((l, i) => { [l.v, l.lastDir] = S.l[i]; if (l !== this.loco) l.throttle = S.l[i][2]; });
    return changed;
  }

  // Guests: roll every loco's train along at its last known speed until the next snapshot.
  extrapolate(dt) {
    for (const loco of this.locos) {
      if (Math.abs(loco.v) < 1e-4) continue;
      this._shift(this.groupOf(loco), loco.v * dt);
    }
    this.syncMeshes();
  }

  syncMeshes() {
    for (const g of this.groups) for (const v of g.vehicles) this.placeVehicle(v);
  }

  placeVehicle(v) {
    const net = this.net;
    const f = net.advance({ seg: v.ptr.seg, s: v.ptr.s, dir: v.ptr.dir }, v.bogie);
    const r = net.advance({ seg: v.ptr.seg, s: v.ptr.s, dir: -v.ptr.dir }, v.bogie);
    net.pos(f, _a); net.pos(r, _b);
    v.mesh.position.addVectors(_a, _b).multiplyScalar(0.5);
    v.mesh.position.y += RAIL_TOP;
    _x.subVectors(_a, _b).normalize();
    if (v.flip) _x.negate();
    _z.crossVectors(_x, UP).normalize();
    _y.crossVectors(_z, _x);
    _m.makeBasis(_x, _y, _z);
    v.mesh.quaternion.setFromRotationMatrix(_m);
    for (const w of v.wheels) w.rotation.z = -v.wheelAngle;
  }

  forwardVector(out = new THREE.Vector3(), loco = this.loco) {
    // direction the loco group is moving in world space (based on lastDir)
    const v = loco;
    const a = this.net.advance({ seg: v.ptr.seg, s: v.ptr.s, dir: v.ptr.dir * loco.lastDir }, 3);
    this.net.pos(a, out);
    return out.sub(this.net.pos(v.ptr, _a)).normalize();
  }

  // Pointer at the leading end of a loco's group, in travel direction `dir` (+1 forward / -1 back)
  leadingPtr(dir, loco = this.loco) {
    const g = this.groupOf(loco);
    const lead = dir > 0 ? g.vehicles[0] : g.vehicles[g.vehicles.length - 1];
    return this.net.advance({ seg: lead.ptr.seg, s: lead.ptr.s, dir: lead.ptr.dir * dir }, lead.halfLen);
  }
}
