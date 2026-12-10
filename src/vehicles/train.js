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
    this.bogie = model.len / 2 - 2.0;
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
  constructor(net, scene, events = {}) {
    this.net = net;
    this.scene = scene;
    this.events = events;
    this.groups = [];
    this.loco = null;
    this.v = 0; // speed along loco group forward (m/s)
    this.maxSpeed = 15;
    this.lastDir = 1;
  }

  get locoGroup() { return this.groups.find((g) => g.has(this.loco)); }

  addLoco(seg, s, dir) {
    const v = new Vehicle(makeLoco(), { isLoco: true });
    v.ptr = { seg, s, dir };
    this.loco = v;
    this.scene.add(v.mesh);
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
      this.scene.add(v.mesh);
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

  // Move the loco's group by delta metres along its forward. Returns info about what happened.
  moveLocoGroup(delta) {
    const g = this.locoGroup;
    const res = { moved: 0, hit: null, buffer: false };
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
    this._shift(g, sign * limit);
    res.moved = sign * limit;
    if (hit) {
      res.hit = hit;
      this._merge(g, hit.group, sign, hit.front, [lead, hit.v]);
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

  _merge(g, other, sign, hitFront, pair) {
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
    const impact = Math.abs(this.v);
    this.v = this.v * mOld / (mOld + mNew);
    this.events.onCouple?.(other.vehicles, impact, pair);
  }

  // Uncouple loco-group between index i and i+1
  uncouple(i) {
    const g = this.locoGroup;
    if (i < 0 || i >= g.vehicles.length - 1) return;
    const A = g.vehicles.slice(0, i + 1), B = g.vehicles.slice(i + 1);
    this.groups = this.groups.filter((x) => x !== g);
    this.groups.push(new Group(A), new Group(B));
    this.events.onUncouple?.();
  }

  couplings() {
    const g = this.locoGroup;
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
  consist() {
    const g = this.locoGroup;
    const li = g.vehicles.indexOf(this.loco);
    const front = g.vehicles.slice(0, li).reverse();
    const back = g.vehicles.slice(li + 1);
    if (front.length && back.length) return { both: true, front, back };
    return { both: false, list: front.length ? front : back, side: front.length ? 1 : -1 };
  }

  // Is the loco at the front of its train in the direction of travel?
  locoLeading() {
    const g = this.locoGroup.vehicles;
    if (this.v > 0.2) return g[0] === this.loco;
    if (this.v < -0.2) return g[g.length - 1] === this.loco;
    return false;
  }

  allOn(kinds) {
    return this.locoGroup.vehicles.every((v) => kinds.includes(this.net.segments[v.ptr.seg].kind));
  }

  isLocked(sw) {
    for (const g of this.groups) for (const v of g.vehicles) {
      if (this.net.nearSwitch(sw, v.ptr, v.halfLen + 2.5)) return true;
    }
    return false;
  }

  locoInTunnel() {
    const p = this.loco.ptr;
    return this.net.segments[p.seg].flagAt(p.s) === FLAG_TUNNEL;
  }

  update(dt, throttle) {
    const g = this.locoGroup;
    const n = g.vehicles.length - 1;
    const target = throttle * this.maxSpeed;
    const acc = 2.6 / (1 + n * 0.12);
    const brake = 5.5;
    let dv = target - this.v;
    const braking = Math.sign(dv) !== Math.sign(this.v) && Math.abs(this.v) > 0.05;
    const rate = (braking || Math.abs(target) < Math.abs(this.v)) ? brake : acc;
    if (throttle === 0) dv = -this.v;
    this.v += Math.sign(dv) * Math.min(Math.abs(dv), rate * dt);
    if (Math.abs(this.v) < 0.02 && throttle === 0) this.v = 0;
    if (Math.abs(this.v) > 0.3) this.lastDir = Math.sign(this.v);
    else if (throttle !== 0) this.lastDir = Math.sign(throttle);
    const res = this.moveLocoGroup(this.v * dt);
    if (res.buffer && Math.abs(this.v) > 0.01) {
      this.events.onBuffer?.(Math.abs(this.v));
      this.v = 0;
    }
    this.syncMeshes();
    return res;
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

  forwardVector(out = new THREE.Vector3()) {
    // direction the loco group is moving in world space (based on lastDir)
    const v = this.loco;
    const a = this.net.advance({ seg: v.ptr.seg, s: v.ptr.s, dir: v.ptr.dir * this.lastDir }, 3);
    this.net.pos(a, out);
    return out.sub(this.net.pos(v.ptr, _a)).normalize();
  }

  // Pointer at the leading end of the loco group, in travel direction `dir` (+1 forward / -1 back)
  leadingPtr(dir) {
    const g = this.locoGroup;
    const lead = dir > 0 ? g.vehicles[0] : g.vehicles[g.vehicles.length - 1];
    return this.net.advance({ seg: lead.ptr.seg, s: lead.ptr.s, dir: lead.ptr.dir * dir }, lead.halfLen);
  }
}
