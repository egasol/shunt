import * as THREE from 'three';
import { Rng, clamp, store } from './rng.js';
import { generateLayout } from './track/layout.js';
import { Terrain } from './world/terrain.js';
import { buildTrackMeshes, buildStructures, buildSwitchMarkers } from './track/visuals.js';
import { buildVegetation, buildYardScenery, buildClouds, buildWater, buildSky } from './world/scenery.js';
import { TrainSystem } from './vehicles/train.js';
import { CARGO_TYPES, CARGO_COLORS, CARGO_NAMES, PLAYER_COLORS, wagonLength } from './vehicles/models.js';
import { Audio } from './audio.js';
import { cargoIcon, locoIcon, ICONS, drawSwitchIcon } from './ui/icons.js';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { addLineFeatures } from './track/layout.js';
import { buildLineFeatures, buildSignals } from './world/industry.js';
import { levelConfig, quickConfig, mpConfig, parMoves, progress } from './levels.js';
import { Minimap } from './ui/minimap.js';
import { Host, Guest, parseCode, joinLink, MAX_PLAYERS } from './net/mp.js';
import { drawQR, Scanner } from './ui/lobby.js';
import { App } from '@capacitor/app';

const $ = (id) => document.getElementById(id);

// ---------------- renderer ----------------
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#cfe6ef', 320, 1400);
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 5000);
scene.add(buildSky());

const hemi = new THREE.HemisphereLight('#d6ecff', '#6b8a45', 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff0d4', 2.4);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
const SH = 55;
Object.assign(sun.shadow.camera, { left: -SH, right: SH, top: SH, bottom: -SH, near: 1, far: 400 });
sun.shadow.bias = -0.0006;
sun.shadow.normalBias = 0.4;
scene.add(sun, sun.target);
const SUN_DIR = new THREE.Vector3(-0.55, 0.75, 0.38).normalize();

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.fov = w < h ? 70 : 55;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const audio = new Audio();
const haptic = (kind = 'light') => {
  try {
    const p = kind === 'error'
      ? Haptics.notification({ type: NotificationType.Warning })
      : Haptics.impact({ style: kind === 'heavy' ? ImpactStyle.Heavy : kind === 'medium' ? ImpactStyle.Medium : ImpactStyle.Light });
    p?.catch?.(() => {});
  } catch { /* no haptics */ }
};

// ---------------- game state ----------------
let G = null;
let difficulty = Number(store.get('shunt.n') || 6);
const minimap = new Minimap($('minimap'));
let mapBig = false;
let throttle = 0;
let paused = true;
let started = false;

function disposeWorld(obj) {
  obj.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); });
  });
  scene.remove(obj);
}

function genWorld(cfg) {
  // Some seeds can't fit the requested line-side features; step to the next seed until one does.
  // Multiplayer cares most about the passing loops, so it keeps looking longer for them.
  const multi = (cfg.players || 1) > 1;
  for (let attempt = 0; attempt < (multi ? 40 : 12); attempt++) {
    const rng = new Rng(cfg.seed + attempt * 101);
    const layout = generateLayout(rng, { bypass: cfg.bypass });
    layout.afterHeights = (t) => {
      addLineFeatures(layout, rng, cfg, t);
      const spurs = layout.features.filter((f) => f.kind === 'spur').length;
      const pass = layout.features.length - spurs;
      const bad = multi
        ? spurs < 1 || pass < (attempt < 30 ? cfg.passing : 1) || (cfg.spurs >= 2 && spurs < 2 && attempt < 12)
        : spurs < Math.min(cfg.spurs, 1) || pass < cfg.passing || (cfg.spurs >= 2 && spurs < 2 && attempt < 8);
      if (bad) throw new Error('retry');
    };
    try {
      const terrain = new Terrain(rng, layout);
      return { rng, layout, terrain };
    } catch (e) {
      if (e.message !== 'retry') throw e;
    }
  }
  const rng = new Rng(cfg.seed);
  const layout = generateLayout(rng, { bypass: cfg.bypass });
  layout.afterHeights = (t) => addLineFeatures(layout, rng, cfg, t);
  return { rng, layout, terrain: new Terrain(rng, layout) };
}

function buildGame(cfg, mySlot = 0) {
  if (G) disposeWorld(G.world);
  const { rng, layout, terrain } = genWorld(cfg);
  const N = cfg.N;
  const world = new THREE.Group();
  world.add(terrain.buildMesh());
  world.add(buildTrackMeshes(layout.net, terrain));
  const structures = buildStructures(layout, terrain);
  world.add(structures);
  terrain.setPortals(structures.userData.portalBoxes, structures.userData.portalHalfW);
  const markers = buildSwitchMarkers(layout.net);
  world.add(markers.group);
  world.add(buildVegetation(rng, terrain));
  world.add(buildYardScenery(rng, terrain));
  const line = buildLineFeatures(rng, layout, terrain);
  world.add(line.group);
  const signals = buildSignals(layout);
  world.add(signals.group);
  const clouds = buildClouds(rng, terrain);
  world.add(clouds);
  const water = buildWater(terrain);
  world.add(water);
  scene.add(world);

  const state = {
    cfg, seed: cfg.seed, N, rng, layout, terrain, world, markers, clouds, water, signals,
    target: [], startTime: performance.now(), elapsed: 0, won: false, hardHits: 0, couplings: 0,
    moves: 0, lastMove: 0, spills: 0, stage: 'build', par: 0, mySlot, winner: -1,
  };
  const trains = new TrainSystem(layout.net, world, {
    onCouple: (vs, impact, pair, loco) => {
      const fragile = cfg.fragile && pair?.some((v) => v.cargo?.type === 'tank');
      const spill = fragile && impact > 2.25;
      const hard = !spill && impact > 3.3;
      const st = (loco.stats ||= { spills: 0, hardHits: 0 });
      if (spill) st.spills++; else if (hard) st.hardHits++;
      let msg;
      if (spill) msg = 'Spill! Tankers need a gentle touch, under 8 km/h';
      else if (hard) msg = `Ouch! Hard coupling at ${Math.round(impact * 3.6)} km/h`;
      else if (vs.length === 1) msg = `Coupled ${vs[0].cargo.colorName.toLowerCase()} ${CARGO_NAMES[vs[0].cargo.type].toLowerCase()}`;
      else msg = `Coupled ${vs.length} wagons`;
      const tank = spill ? pair.find((v) => v.cargo?.type === 'tank') : null;
      playerFx(loco, { k: 'couple', impact, spill, hard, msg, tank: tank?.idx ?? -1 });
    },
    onUncouple: (loco) => playerFx(loco, { k: 'uncouple' }),
    onBuffer: (speed, loco) => playerFx(loco, { k: 'buffer', speed }),
    onBlocked: (speed, loco, other) => {
      playerFx(loco, { k: 'blocked', speed, other: other.player });
      if (speed > 1) playerFx(other, { k: 'blocked', speed, other: loco.player, hitBy: true });
    },
  });
  state.trains = trains;
  layout.net.onSwitchThrown = () => audio.switchClick();

  // Loco in the middle of the yard heading east. In multiplayer the others start on the yard
  // bypass and out on the passing loops.
  const players = cfg.players || 1;
  const y = layout.yard;
  const mid = y.mMidE || y.mMid;
  trains.addLoco(mid.id, mid.length / 2 + rng.float(-25, 25), 1, PLAYER_COLORS[0]);
  const spots = [];
  if (y.bypass) spots.push([y.bypass, y.bypass.length * 0.45, -1]);
  for (const f of layout.features) if (f.kind === 'passing') spots.push([f.seg, f.seg.length / 2, 1]);
  spots.push([y.mW, y.mW.length / 2, 1]);
  for (const seg of [...(layout.loopSegs || [])].sort((a, b) => b.length - a.length)) spots.push([seg, seg.length / 2, 1]);
  for (let p = 1; p < players; p++) {
    const [seg, s, dir] = spots[p - 1];
    trains.addLoco(seg.id, s, dir, PLAYER_COLORS[p]);
  }
  trains.loco = trains.locos[mySlot] || trains.locos[0];
  if (players > 1) for (const l of trains.locos) if (l !== trains.loco) l.mesh.add(nameTag(l.player));

  // Cargo: N wagons for the order, plus decoys that must be left behind
  const combos = [];
  for (const type of CARGO_TYPES) for (const c of CARGO_COLORS) combos.push({ type, color: c.id, colorName: c.name, hex: c.hex });
  rng.shuffle(combos);
  const cargos = combos.slice(0, N).map((c, i) => ({ ...c, id: i }));
  const decoys = combos.slice(N, N + cfg.decoys).map((c, i) => ({ ...c, id: N + i, decoy: true }));
  state.target = rng.shuffle([...cargos]);
  // Race: one copy of the order for each player, mixed in together. Any copy will do.
  const copies = cfg.mode === 'race' ? players : 1;
  const all = [...cargos];
  for (let k = 1; k < copies; k++) all.push(...cargos.map((c) => ({ ...c, id: c.id + 100 * k })));
  const pool = rng.shuffle([...all, ...decoys]);

  // Some cuts start out at the industries along the line
  const spurs = rng.shuffle([...(layout.spurs || [])]);
  let remoteCuts = 0;
  for (let i = 0; i < Math.min(cfg.remote, spurs.length) && pool.length > 2; i++) {
    const n = Math.min(pool.length - 2, rng.int(1, N >= 6 ? 3 : 2));
    const list = [];
    // make sure each remote cut holds at least one wagon you need
    const ti = pool.findIndex((c) => !c.decoy);
    list.push(pool.splice(ti, 1)[0]);
    while (list.length < n) list.push(pool.pop());
    trains.addCut(spurs[i].id, 1, 2.2 + rng.float(0, 8), rng.shuffle(list));
    remoteCuts++;
  }

  const sidings = rng.shuffle(layout.sidings.map((seg) => {
    const deadEnd = layout.net.ends.has(seg.id * 2 + 1) ? 0 : 1;
    return { seg, deadEnd, cap: Math.floor((seg.length - 30) / (wagonLength() + 0.1)), list: [] };
  }).filter((s) => s.cap > 0));
  const used = Math.min(sidings.length - 1, Math.max(2, Math.ceil(pool.length / 2.4)));
  let k = 0;
  while (pool.length) {
    const sd = sidings[k % used];
    if (sd.list.length < sd.cap - 1 || k > 200) sd.list.push(pool.pop());
    k++;
  }
  for (const sd of sidings) {
    if (!sd.list.length) continue;
    let s0 = 2.2;
    if (sd.list.length >= 3 && rng.chance(0.5)) {
      const cut = rng.int(1, sd.list.length - 1);
      trains.addCut(sd.seg.id, sd.deadEnd, s0, sd.list.slice(0, cut));
      s0 += cut * wagonLength() + rng.float(4, 14);
      trains.addCut(sd.seg.id, sd.deadEnd, s0, sd.list.slice(cut));
    } else trains.addCut(sd.seg.id, sd.deadEnd, s0 + rng.float(0, 6), sd.list);
  }
  trains.syncMeshes();
  state.par = parMoves(cfg, remoteCuts);
  state.places = line.places;
  minimap.setWorld(layout, line.places);
  G = state;
  throttle = 0;
  setLever(0);
  signals.setGreen(false);
  cam.mode = 'follow';
  cam.transition = 1.5;
  setViewIcon();
  cam.dist = 34; cam.phi = 0.42;
  const fv = trains.forwardVector();
  cam.theta = Math.atan2(-fv.x, -fv.z) + 0.6;
  cam.target.copy(trains.loco.mesh.position);
  cam.pos.copy(cam.target).add(new THREE.Vector3(0, 40, 60));
  buildTargetStrip();
  refreshGoal();
}

// A floating "P2" tag over the other players' locos.
function nameTag(player) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = PLAYER_COLORS[player];
  g.beginPath(); g.roundRect(8, 6, 112, 52, 26); g.fill();
  g.lineWidth = 5; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 34px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(`P${player + 1}`, 64, 33);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(5, 2.5, 1); sp.position.set(0, 8, 0); sp.renderOrder = 10;
  return sp;
}

// Feedback for something that happened to a loco: shown here if it is ours, sent on if it is a guest's.
function playerFx(loco, fx) {
  if (loco === G.trains.loco) applyFx(fx);
  else if (mp?.role === 'host') mp.sendToPlayer(loco.player, { t: 'fx', fx });
}
function applyFx(fx) {
  if (fx.k === 'couple') {
    G.couplings++;
    audio.clank(Math.min(1.6, 0.55 + fx.impact / 4));
    haptic(fx.hard || fx.spill ? 'heavy' : 'medium');
    if (fx.spill) { G.spills++; shake(0.6); spillBurst(G.trains.vehicles[fx.tank]); }
    else if (fx.hard) { G.hardHits++; shake(0.5); }
    toast(fx.msg);
    refreshGoal();
  } else if (fx.k === 'uncouple') {
    audio.switchClick(); haptic('medium'); refreshGoal();
  } else if (fx.k === 'buffer') {
    audio.bump(); haptic('heavy'); shake(Math.min(0.6, fx.speed * 0.12)); if (fx.speed > 2) toast('Buffer stop!');
  } else if (fx.k === 'blocked') {
    audio.bump(); haptic('heavy'); shake(Math.min(0.6, fx.speed * 0.12));
    toast(fx.hitBy ? `P${fx.other + 1} bumped into you` : `Blocked by P${fx.other + 1}'s train`);
  }
}

// ---------------- camera ----------------
const cam = {
  mode: 'follow', theta: 0, phi: 0.45, dist: 34, target: new THREE.Vector3(), pos: new THREE.Vector3(), look: new THREE.Vector3(),
  lastTouch: 0, tunnel: 0, shake: 0, transition: 1.2,
  yard: { theta: 0.3, phi: 0.95, dist: 210 },
};
function shake(a) { cam.shake = Math.max(cam.shake, a); }
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

function angleDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

function updateCamera(dt, now) {
  if (cam.mode === 'debug') { camera.position.copy(cam.dpos); camera.lookAt(cam.dlook); return; }
  const { trains, terrain } = G;
  const lp = trains.loco.mesh.position;
  const k = 1 - Math.exp(-dt * 5);
  let desired, look;
  if (cam.mode === 'yard') {
    cam.target.lerp(_v.set(0, terrain.yardH, 4), k);
    const y = cam.yard;
    desired = _w.set(Math.cos(y.phi) * Math.sin(y.theta), Math.sin(y.phi), Math.cos(y.phi) * Math.cos(y.theta)).multiplyScalar(y.dist).add(cam.target);
    look = cam.target;
  } else {
    _v.set(lp.x, lp.y + 1.5, lp.z);
    if (cam.transition > 0) cam.target.lerp(_v, 1 - Math.exp(-dt * 8)); else cam.target.copy(_v);
    if (now - cam.lastTouch > 2500 && Math.abs(trains.v) > 1.5) {
      const fv = trains.forwardVector();
      const want = Math.atan2(-fv.x, -fv.z);
      cam.theta += angleDiff(cam.theta, want) * (1 - Math.exp(-dt * 0.9));
    }
    desired = _w.set(Math.cos(cam.phi) * Math.sin(cam.theta), Math.sin(cam.phi), Math.cos(cam.phi) * Math.cos(cam.theta)).multiplyScalar(cam.dist).add(cam.target);
    const ground = terrain.height(desired.x, desired.z) + 2.5;
    if (desired.y < ground) desired.y = ground;
    look = cam.target;
  }
  // tunnel: ride along behind the loco
  const inTunnel = cam.mode === 'follow' && trains.locoInTunnel();
  cam.tunnel = clamp(cam.tunnel + (inTunnel ? dt : -dt) * 2.2, 0, 1);
  if (cam.tunnel > 0) {
    const v = trains.loco;
    const dir = trains.lastDir;
    const net = trains.net;
    const back = net.advance({ seg: v.ptr.seg, s: v.ptr.s, dir: -v.ptr.dir * dir }, 13);
    const ahead = net.advance({ seg: v.ptr.seg, s: v.ptr.s, dir: v.ptr.dir * dir }, 14);
    const tp = net.pos(back, new THREE.Vector3()); tp.y += 4.6;
    const tl = net.pos(ahead, new THREE.Vector3()); tl.y += 1.8;
    const t = cam.tunnel * cam.tunnel * (3 - 2 * cam.tunnel);
    desired = desired.clone().lerp(tp, t);
    look = look.clone().lerp(tl, t);
  }
  // Rigid follow while driving (smoothing a moving target makes the train judder on screen);
  // ease only during a change of view.
  if (cam.transition > 0) {
    cam.transition -= dt;
    const follow = 1 - Math.exp(-dt * 6);
    cam.pos.lerp(desired, follow);
    cam.look.lerp(look, follow);
  } else {
    cam.pos.copy(desired);
    cam.look.copy(look);
  }
  camera.position.copy(cam.pos);
  if (cam.shake > 0.001) {
    camera.position.x += (Math.random() - 0.5) * cam.shake;
    camera.position.y += (Math.random() - 0.5) * cam.shake;
    cam.shake *= Math.exp(-dt * 6);
  }
  camera.lookAt(cam.look);
  // shadows follow the action
  const c = cam.mode === 'yard' ? cam.target : lp;
  sun.target.position.copy(c);
  sun.position.copy(c).addScaledVector(SUN_DIR, 200);
  const sc = cam.mode === 'yard' ? 190 : Math.min(140, 40 + cam.dist * 0.9);
  if (sun.shadow.camera.right !== sc) {
    Object.assign(sun.shadow.camera, { left: -sc, right: sc, top: sc, bottom: -sc });
    sun.shadow.camera.updateProjectionMatrix();
  }
}

// ---------------- input: camera gestures + taps ----------------
const pointers = new Map();
let tapStart = null;
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) tapStart = { x: e.clientX, y: e.clientY, t: performance.now() };
  else tapStart = null;
  cam.lastTouch = performance.now();
});
canvas.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId);
  if (!p) return;
  cam.lastTouch = performance.now();
  const target = cam.mode === 'yard' ? cam.yard : cam;
  if (pointers.size === 1) {
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    target.theta -= dx * 0.0065;
    target.phi = clamp(target.phi + dy * 0.0045, 0.1, 1.45);
  } else if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const before = Math.hypot(a.x - b.x, a.y - b.y);
    p.x = e.clientX; p.y = e.clientY;
    const [a2, b2] = [...pointers.values()];
    const after = Math.hypot(a2.x - b2.x, a2.y - b2.y);
    if (after > 10) target.dist = clamp(target.dist * (before / after), 12, cam.mode === 'yard' ? 520 : 260);
  }
  p.x = e.clientX; p.y = e.clientY;
});
const endPointer = (e) => {
  pointers.delete(e.pointerId);
  if (tapStart && performance.now() - tapStart.t < 350 && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) < 12) handleTap(e.clientX, e.clientY);
  tapStart = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); tapStart = null; });
canvas.addEventListener('wheel', (e) => {
  const target = cam.mode === 'yard' ? cam.yard : cam;
  target.dist = clamp(target.dist * Math.exp(e.deltaY * 0.001), 12, cam.mode === 'yard' ? 520 : 260);
  cam.lastTouch = performance.now();
}, { passive: true });

function project(p) {
  _v.copy(p).project(camera);
  if (_v.z > 1) return null;
  return { x: (_v.x * 0.5 + 0.5) * window.innerWidth, y: (-_v.y * 0.5 + 0.5) * window.innerHeight };
}

function handleTap(x, y) {
  if (!G || paused) return;
  let best = null, bd = 56;
  for (const m of G.markers.markers) {
    const s = project(m.sprite.position);
    if (!s) continue;
    const d = Math.hypot(s.x - x, s.y - y);
    if (d < bd) { bd = d; best = m; }
  }
  if (best) toggleSwitch(best.sw);
}

function toggleSwitch(sw) {
  if (G.trains.isLocked(sw)) { toast('Switch is occupied'); haptic('error'); return; }
  sw.state ^= 1;
  audio.switchClick();
  haptic('light');
  if (mp?.role === 'guest') {
    mp.guest.send({ t: 'sw', id: sw.id, st: sw.state });
    mp.pendingSw.set(sw.id, performance.now() + 900);
  }
}
function doUncouple(i) {
  if (mp?.role === 'guest') mp.guest.send({ t: 'unc', i });
  else G.trains.uncouple(i);
}

// ---------------- throttle lever ----------------
const lever = $('lever'), handle = $('handle'), fill = $('leverFill');
function setLever(t) {
  throttle = t;
  const pct = 50 - t * 38;
  handle.style.top = pct + '%';
  const top = Math.min(pct, 50), bottom = Math.max(pct, 50);
  fill.style.top = top + '%';
  fill.style.height = (bottom - top) + '%';
  fill.classList.toggle('rev', t < 0);
}
let leverDrag = false;
function leverFromY(y) {
  const r = lever.getBoundingClientRect();
  let t = ((r.top + r.height / 2) - y) / (r.height * 0.38);
  t = clamp(t, -1, 1);
  if (Math.abs(t) < 0.12) t = 0;
  if (Math.sign(t) !== Math.sign(throttle) && (t === 0 || throttle === 0)) haptic('light');
  setLever(t);
}
lever.addEventListener('pointerdown', (e) => { audio.unlock(); leverDrag = true; lever.setPointerCapture(e.pointerId); leverFromY(e.clientY); });
lever.addEventListener('pointermove', (e) => { if (leverDrag) leverFromY(e.clientY); });
lever.addEventListener('pointerup', () => (leverDrag = false));
lever.addEventListener('pointercancel', () => (leverDrag = false));

// ---------------- buttons ----------------
$('btnHorn').style.backgroundImage = ICONS.horn;
$('btnMenu').style.backgroundImage = ICONS.menu;
const setSoundIcon = () => ($('btnSound').textContent = audio.enabled ? 'Sound: on' : 'Sound: off');
setSoundIcon();
const setViewIcon = () => ($('btnView').style.backgroundImage = cam.mode === 'yard' ? ICONS.train : ICONS.eye);
setViewIcon();
$('btnMap').style.backgroundImage = ICONS.map;
$('btnHorn').addEventListener('pointerdown', () => {
  audio.unlock(); audio.horn(); haptic('light');
  if (mp?.role === 'guest') mp.guest.send({ t: 'horn' });
  else if (mp?.role === 'host' && started) mp.host.broadcast({ t: 'horn', p: 0 });
});
$('btnSound').addEventListener('click', () => { audio.unlock(); audio.setEnabled(!audio.enabled); setSoundIcon(); });
$('btnView').addEventListener('click', () => { cam.mode = cam.mode === 'yard' ? 'follow' : 'yard'; cam.transition = 1.2; setViewIcon(); haptic('light'); });
let mapShown = false;
const setMap = (show) => {
  mapShown = show;
  if (!show) { mapBig = false; $('minimap').classList.remove('big'); }
  $('minimap').classList.toggle('hidden', !show);
  $('btnMap').classList.toggle('on', show);
};
setMap(false);
$('btnMap').addEventListener('click', () => { setMap(!mapShown); haptic('light'); });
$('btnMenu').addEventListener('click', () => openMenu());

let nextSwitch = null;
$('btnSwitch').addEventListener('pointerdown', () => {
  audio.unlock();
  if (nextSwitch) toggleSwitch(nextSwitch.sw);
  else { toast('No switch ahead'); haptic('error'); }
});

document.querySelectorAll('.diff button').forEach((b) => {
  if (Number(b.dataset.n) === difficulty) document.querySelectorAll('.diff button').forEach((x) => x.classList.toggle('sel', x === b));
  b.addEventListener('click', () => {
    difficulty = Number(b.dataset.n);
    store.set('shunt.n', difficulty);
    document.querySelectorAll('.diff button').forEach((x) => x.classList.toggle('sel', x === b));
  });
});

function renderLevels() {
  const el = $('levels');
  const top = progress.unlocked();
  const n = Math.max(12, Math.ceil((top + 1) / 6) * 6);
  el.innerHTML = '';
  for (let L = 1; L <= n; L++) {
    const b = document.createElement('button');
    const st = progress.stars(L);
    b.className = 'lvl' + (L > top ? ' locked' : '') + (L === top ? ' next' : '');
    b.innerHTML = `<b>${L}</b><small>${L > top ? '🔒' : '★'.repeat(st) + '☆'.repeat(3 - st)}</small>`;
    b.disabled = L > top;
    b.addEventListener('click', () => startConfig(levelConfig(L)));
    el.appendChild(b);
  }
  $('btnCampaign').textContent = top === 1 && !progress.stars(1) ? 'Start level 1' : `Play level ${top}`;
}

function openMenu() {
  paused = true;
  if (mp) setLever(0);
  renderLevels();
  $('btnResume').classList.toggle('hidden', !started || (G?.won && !mp));
  $('btnLeave').classList.toggle('hidden', !mp);
  $('btnTogether').classList.toggle('hidden', !!mp);
  $('menu').classList.remove('hidden');
}
function closeOverlays() { $('menu').classList.add('hidden'); $('win').classList.add('hidden'); }

const sameCfg = (a, b) => a && b && a.mode === b.mode && a.level === b.level && (a.mode === 'campaign' || a.N === b.N);
function startConfig(cfg) {
  audio.unlock();
  if (mp) { leaveMp(); started = false; }
  closeOverlays();
  if (!started && G && sameCfg(G.cfg, cfg)) {
    begin();
    return;
  }
  $('loading').classList.remove('hidden');
  assetsReady.then(() => setTimeout(() => {
    buildGame(cfg);
    $('loading').classList.add('hidden');
    begin();
  }, 40));
}
let introTimers = [];
function begin() {
  started = true; paused = false;
  G.startTime = performance.now();
  $('hud').classList.remove('hidden');
  hint();
  const c = G.cfg;
  const intro = [];
  if (c.mode === 'campaign') intro.push(`Level ${c.level}`);
  if (c.mode === 'coop') intro.push(`Co-op: you are P${G.mySlot + 1}. Build one train together; any loco can deliver it`);
  if (c.mode === 'race') intro.push(`Race: you are P${G.mySlot + 1}. First to deliver the order wins`);
  if (mp) intro.push('Use the yard bypass and passing loops to get round each other');
  if (c.remote) intro.push('Some wagons wait out at the industries: check the map');
  if (c.decoys) intro.push(`Leave the ${c.decoys} extra wagon${c.decoys > 1 ? 's' : ''} behind`);
  if (c.fragile) intro.push('Tankers are fragile: couple them below 8 km/h');
  introTimers.forEach(clearTimeout);
  introTimers = intro.map((m, i) => setTimeout(() => toast(m), 900 + i * 2600 + (store.get('shunt.hinted2') ? 0 : 7000)));
  store.set('shunt.hinted2', '1');
}
$('btnCampaign').addEventListener('click', () => startConfig(levelConfig(progress.unlocked())));
$('btnPlay').addEventListener('click', () => startConfig(quickConfig(difficulty, (Math.random() * 1e9) | 0)));
$('btnAgain').addEventListener('click', () => {
  const c = G.cfg;
  if (mp) { if (mp.role === 'host') hostStartRound(); return; }
  startConfig(c.mode === 'campaign' ? levelConfig(c.level + 1) : quickConfig(difficulty, (Math.random() * 1e9) | 0));
});
$('btnRetry').addEventListener('click', () => {
  const c = G.cfg;
  started = false; G.cfg = null; // force a rebuild of the same layout
  startConfig(c);
});
$('btnResume').addEventListener('click', () => { closeOverlays(); paused = false; G.startTime = performance.now() - G.elapsed * 1000; });
$('btnLook').addEventListener('click', () => { closeOverlays(); paused = false; });
$('minimap').addEventListener('pointerdown', (e) => { e.stopPropagation(); mapBig = !mapBig; $('minimap').classList.toggle('big', mapBig); haptic('light'); });

function hint() {
  if (store.get('shunt.hinted')) return;
  store.set('shunt.hinted', '1');
  setTimeout(() => toast('Push the lever up to drive'), 600);
  setTimeout(() => toast('Tap the switch button to pick a route'), 4200);
}

// ---------------- toasts ----------------
let toastTimer = 0;
function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1800);
}

// ---------------- goal ----------------
function buildTargetStrip() {
  const el = $('target');
  el.innerHTML = '';
  const loco = document.createElement('img'); loco.src = locoIcon(); loco.className = 'loco'; el.appendChild(loco);
  for (const c of G.target) {
    const img = document.createElement('img');
    img.src = cargoIcon(c.type, c.hex);
    img.title = `${c.colorName} ${CARGO_NAMES[c.type]}`;
    el.appendChild(img);
  }
}

const sameCargo = (a, b) => a.type === b.type && a.color === b.color;
function progressOf(loco) {
  const con = G.trains.consist(loco);
  if (con.both) return { n: 0, complete: false };
  let n = 0;
  while (n < con.list.length && n < G.N && sameCargo(con.list[n].cargo, G.target[n])) n++;
  return { n, complete: n === G.N && con.list.length === G.N };
}

function refreshGoal() {
  if (!G) return;
  const con = G.trains.consist();
  const cur = $('current');
  cur.innerHTML = '';
  const add = (v, cls) => {
    const img = document.createElement('img');
    img.src = v ? cargoIcon(v.cargo.type, v.cargo.hex) : locoIcon();
    if (!v) img.classList.add('loco');
    if (cls) img.classList.add(cls);
    cur.appendChild(img);
  };
  let list = [];
  if (con.both) {
    [...con.front].reverse().forEach((v) => add(v, 'bad'));
    add(null);
    con.back.forEach((v) => add(v, 'bad'));
    $('goalnote').textContent = 'Wagons on both ends: put them all on one side of the loco.';
  } else {
    list = con.list;
    add(null);
    let ok = true;
    list.forEach((v, i) => {
      const good = ok && sameCargo(G.target[i], v.cargo);
      if (!good) ok = false;
      add(v, good ? 'ok' : 'bad');
    });
    for (let i = list.length; i < G.N; i++) { const s = document.createElement('div'); s.className = 'slot'; cur.appendChild(s); }
    $('goalnote').textContent = list.some((v) => v.cargo.decoy) ? 'That wagon is not on the order: leave it behind.' : '';
  }
  // mark target progress
  const timgs = $('target').querySelectorAll('img:not(.loco)');
  timgs.forEach((img, i) => {
    const good = !con.both && list[i] && list.slice(0, i + 1).every((v, j) => sameCargo(v.cargo, G.target[j]));
    img.classList.toggle('ok', !!good);
  });
  const complete = !con.both && list.length === G.N && list.every((v, i) => sameCargo(v.cargo, G.target[i]));
  if (G.won) return;
  if (mp) {
    // the host decides when the signals go green and who has won; here we only coach
    if (complete) $('goalnote').textContent = 'Train complete! Pull it out onto the main line, loco in front.';
    return;
  }
  if (complete && G.stage !== 'depart') {
    G.stage = 'depart';
    G.signals.setGreen(true);
    audio.jingle();
    haptic('medium');
    toast('Train complete! Signals are green');
  } else if (!complete && G.stage === 'depart') {
    G.stage = 'build';
    G.signals.setGreen(false);
  }
  if (G.stage === 'depart') $('goalnote').textContent = 'Pull the train out of the yard onto the main line, loco in front.';
}

function checkDeparture() {
  if (G.won || G.stage !== 'depart') return;
  if (G.trains.allOn(['main']) && G.trains.locoLeading()) win();
}

function win() {
  G.won = true;
  G.elapsed = (performance.now() - G.startTime) / 1000;
  audio.horn(1.2);
  haptic('heavy');
  let stars = G.moves <= G.par ? 3 : G.moves <= G.par * 1.5 ? 2 : 1;
  stars = Math.max(1, stars - G.spills - (G.hardHits >= 2 ? 1 : 0));
  const c = G.cfg;
  if (c.mode === 'campaign') progress.save(c.level, stars);
  setTimeout(() => {
    audio.jingle();
    $('winTitle').textContent = c.mode === 'campaign' ? `Level ${c.level} complete!` : 'Train delivered!';
    $('stars').innerHTML = [1, 2, 3].map((i) => `<span class="${i <= stars ? '' : 'off'}">★</span>`).join('');
    const bits = [`${G.moves} moves (par ${G.par})`, fmtTime(G.elapsed)];
    if (G.spills) bits.push(`${G.spills} spill${G.spills > 1 ? 's' : ''}`);
    if (G.hardHits) bits.push(`${G.hardHits} hard bump${G.hardHits > 1 ? 's' : ''}`);
    $('winStats').textContent = bits.join(' · ');
    $('winTip').textContent = stars < 3 ? (G.spills ? 'Tip: creep into tankers slowly.' : `Tip: finish within ${G.par} moves for 3 stars. A move is each change of direction.`) : '';
    $('btnAgain').textContent = c.mode === 'campaign' ? 'Next level' : 'New layout';
    $('btnAgain').classList.remove('hidden');
    $('btnRetry').classList.remove('hidden');
    $('win').classList.remove('hidden');
    paused = true;
  }, 2200);
}

// Multiplayer finish: the host announces it, everyone shows it.
function mpWin(winner, elapsed) {
  if (G.won) return;
  G.won = true;
  G.winner = winner;
  G.elapsed = elapsed;
  const me = winner === G.mySlot;
  const race = G.cfg.mode === 'race';
  audio.horn(1.2);
  haptic('heavy');
  setTimeout(() => {
    if (!race || me) audio.jingle();
    $('winTitle').textContent = race ? (me ? 'You win!' : `P${winner + 1} wins!`) : 'Train delivered!';
    $('stars').innerHTML = race ? `<span style="color:${PLAYER_COLORS[winner]}">●</span>` : '★★★';
    $('winStats').textContent = race ? `${fmtTime(elapsed)} · delivered by P${winner + 1}` : `Team time ${fmtTime(elapsed)} · delivered by P${winner + 1}`;
    $('winTip').textContent = mp?.role === 'host' ? '' : 'Waiting for the host to start the next round.';
    $('btnAgain').textContent = 'Next round';
    $('btnAgain').classList.toggle('hidden', mp?.role !== 'host');
    $('btnRetry').classList.add('hidden');
    $('win').classList.remove('hidden');
    paused = true;
  }, 1800);
}

function spillBurst(v) {
  if (!v) return;
  for (let i = 0; i < 14; i++) {
    const p = puffs.find((x) => !x.visible);
    if (!p) break;
    p.visible = true;
    p.position.copy(v.mesh.position); p.position.y += 2.5;
    p.material.color.set('#2b2420');
    p.userData.life = 0; p.userData.max = 1.4 + Math.random();
    p.userData.vel.set((Math.random() - 0.5) * 6, 1 + Math.random() * 3, (Math.random() - 0.5) * 6);
  }
}

const fmtTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ---------------- smoke ----------------
const smokeTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
})();
const puffs = [];
for (let i = 0; i < 50; i++) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex, color: '#6f6f6f', transparent: true, depthWrite: false, opacity: 0 }));
  s.visible = false; s.userData = { life: 0, vel: new THREE.Vector3() };
  scene.add(s); puffs.push(s);
}
let puffAcc = 0;
function updateSmoke(dt) {
  const L = G.trains.loco;
  puffAcc += dt * (2 + Math.abs(throttle) * 14 + Math.abs(G.trains.v) * 0.4);
  while (puffAcc > 1) {
    puffAcc -= 1;
    const p = puffs.find((x) => !x.visible);
    if (!p) break;
    p.visible = true;
    p.position.copy(L.model.stackPos).applyMatrix4(L.mesh.matrixWorld);
    p.material.color.set('#6f6f6f');
    p.userData.life = 0;
    p.userData.max = 2.2 + Math.random();
    p.userData.vel.set((Math.random() - 0.5) * 0.8, 2.2 + Math.abs(throttle) * 2, (Math.random() - 0.5) * 0.8);
  }
  for (const p of puffs) {
    if (!p.visible) continue;
    const u = p.userData;
    u.life += dt;
    const t = u.life / u.max;
    if (t >= 1) { p.visible = false; continue; }
    p.position.addScaledVector(u.vel, dt);
    u.vel.x += 0.6 * dt;
    const s = 0.8 + t * 4.5;
    p.scale.set(s, s, s);
    p.material.opacity = (1 - t) * 0.45 * Math.min(1, t * 8);
  }
}

// ---------------- HUD per frame ----------------
const chipsEl = $('chips');
const chipPool = [];
let lastSwKey = '';
function updateHud(now) {
  const { trains, layout } = G;
  $('speed').querySelector('b').textContent = Math.round(Math.abs(trains.v) * 3.6);
  const el = G.won ? G.elapsed : (now - G.startTime) / 1000;
  if (!G.won) G.elapsed = el;
  const label = { campaign: `L${G.cfg.level} · `, coop: 'Co-op · ', race: 'Race · ' }[G.cfg.mode] || '';
  $('timer').textContent = label + fmtTime(el);
  $('moves').textContent = mp ? `${G.moves} moves` : `${G.moves}/${G.par} moves`;
  $('moves').classList.toggle('over', !mp && G.moves > G.par);

  // next switch ahead
  const dir = throttle !== 0 ? Math.sign(throttle) : trains.lastDir;
  nextSwitch = layout.net.nextFacingSwitch(trains.leadingPtr(dir), 450);
  const btn = $('btnSwitch');
  let key = 'none';
  if (nextSwitch) {
    const sw = nextSwitch.sw;
    const side = sw.state === sw.rightBranch ? 'right' : 'left';
    const locked = trains.isLocked(sw);
    key = side + locked;
    $('swDist').textContent = `${Math.round(nextSwitch.dist)} m`;
    btn.classList.toggle('locked', locked);
    btn.classList.remove('off');
    if (key !== lastSwKey) drawSwitchIcon($('swIcon'), side, locked ? 'locked' : '');
  } else {
    $('swDist').textContent = '';
    btn.classList.add('off');
    if (key !== lastSwKey) drawSwitchIcon($('swIcon'), null, '');
  }
  lastSwKey = key;

  // uncouple chips
  const show = Math.abs(trains.v) < 0.8 && !paused && !G.won;
  const cs = show ? trains.couplings() : [];
  let used = 0;
  for (const c of cs) {
    const s = project(c.pos);
    if (!s || s.x < 0 || s.y < 0 || s.x > window.innerWidth || s.y > window.innerHeight) continue;
    let chip = chipPool[used];
    if (!chip) {
      chip = document.createElement('button');
      chip.className = 'chip';
      chip.textContent = '✂';
      chip.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        doUncouple(Number(chip.dataset.index));
      });
      chipsEl.appendChild(chip);
      chipPool.push(chip);
    }
    chip.style.display = '';
    chip.dataset.index = c.index;
    chip.style.left = s.x + 'px';
    chip.style.top = s.y + 'px';
    used++;
  }
  for (let i = used; i < chipPool.length; i++) chipPool[i].style.display = 'none';
}

// ---------------- keyboard (desktop testing) ----------------
const keys = new Set();
window.addEventListener('keydown', (e) => {
  keys.add(e.key);
  if (e.key === ' ') setLever(0);
  if (e.key === 'x' && nextSwitch) toggleSwitch(nextSwitch.sw);
  if (e.key === 'h') audio.horn();
  if (e.key === 'v') $('btnView').click();
  if (e.key === 'm') $('btnMap').click();
});
window.addEventListener('keyup', (e) => keys.delete(e.key));

// ---------------- main loop ----------------
let last = performance.now();
let dtS = 1 / 60;
function frame(now) {
  requestAnimationFrame(frame);
  const rawDt = Math.min(0.05, (now - last) / 1000);
  // even out uneven frame pacing on phones so motion stays smooth
  dtS += (rawDt - dtS) * 0.3;
  const dt = dtS;
  last = now;
  if (G) {
    if (keys.has('ArrowUp') || keys.has('w')) setLever(clamp(throttle + dt * 0.8, -1, 1));
    if (keys.has('ArrowDown') || keys.has('s')) setLever(clamp(throttle - dt * 0.8, -1, 1));
    const t = now / 1000;
    const live = !paused || (mp && started && G.cfg.round);
    if (live) {
      // A multiplayer world never pauses: the host keeps simulating for everyone.
      const th = paused ? 0 : throttle;
      if (mp?.role === 'guest') { G.trains.loco.throttle = th; G.trains.extrapolate(dt); guestTick(now, th); }
      else { G.trains.update(dt, th); if (mp) hostTick(now); }
      if (Math.abs(G.trains.v) > 0.4) {
        const d = Math.sign(G.trains.v);
        if (d !== G.lastMove) { G.lastMove = d; if (!G.won) G.moves++; }
      }
      if (!mp) checkDeparture();
      updateHud(now);
      if (mapShown) minimap.draw(G.trains, mapBig);
      audio.update(dt, G.trains.v, throttle, G.trains.locoInTunnel());
    } else if (!started) {
      cam.theta += dt * 0.05; // gentle menu orbit
    }
    for (const m of G.markers.markers) m.locked = G.trains.isLocked(m.sw);
    G.markers.update(t);
    G.clouds.userData.update(dt);
    G.water.userData.update(t);
    if (G.trains.loco.model.beacon) G.trains.loco.model.beacon.material.color.setHSL(0.09, 1, 0.45 + 0.25 * Math.max(0, Math.sin(t * 9)));
    updateSmoke(dt);
    updateCamera(dt, started ? now : 0);
  }
  renderer.render(scene, camera);
}

// ---------------- multiplayer ----------------
// mp: null in single player, else { role: 'host' | 'guest', ... }. The host's phone runs the one
// true simulation; guests send their lever, switch taps and uncouples, and draw the host's snapshots.
let mp = null;
let mpMode = store.get('shunt.mpmode') || 'coop';
let scanner = null;
const SNAP_MS = 66;

function showMp(view) {
  for (const v of ['mpHome', 'mpHostView', 'mpJoinView']) $(v).classList.toggle('hidden', v !== view);
  $('menu').classList.add('hidden');
  $('win').classList.add('hidden');
  $('mp').classList.remove('hidden');
}
function mpStatus(id, msg, err = false) { const el = $(id); el.textContent = msg; el.classList.toggle('err', err); }
function playerChips(el, slots, mine) {
  el.innerHTML = slots.map((slot, i) => `<span><i style="background:${PLAYER_COLORS[i]}"></i>P${i + 1}${slot === mine ? ' (you)' : ''}</span>`).join('');
}

function leaveMp() {
  scanner?.stop(); scanner = null;
  if (!mp) return;
  const m = mp;
  mp = null;
  if (m.role === 'host') m.host.close(); else m.guest.close();
  $('scoreboard').classList.add('hidden');
  if (G?.cfg?.round) { started = false; G.won = true; }
}

$('btnTogether').addEventListener('click', () => { audio.unlock(); showMp('mpHome'); });
document.querySelectorAll('.mpBack').forEach((b) => b.addEventListener('click', () => {
  leaveMp();
  $('mp').classList.add('hidden');
  openMenu();
}));
$('btnLeave').addEventListener('click', () => { leaveMp(); openMenu(); });
document.querySelectorAll('.modes button').forEach((b) => {
  b.classList.toggle('sel', b.dataset.mode === mpMode);
  b.addEventListener('click', () => {
    mpMode = b.dataset.mode;
    store.set('shunt.mpmode', mpMode);
    document.querySelectorAll('.modes button').forEach((x) => x.classList.toggle('sel', x === b));
    if (mp?.role === 'host') mp.mode = mpMode;
  });
});

// ---- host ----
$('btnHost').addEventListener('click', hostLobby);
function hostLobby() {
  leaveMp();
  showMp('mpHostView');
  const host = new Host();
  mp = { role: 'host', host, mode: mpMode, round: 0, order: [0], sendToPlayer(p, m) { const slot = this.order[p]; if (slot) host.send(slot, m); } };
  const c = $('qr'); c.getContext('2d').clearRect(0, 0, c.width, c.height);
  $('roomCode').textContent = '·····';
  mpStatus('mpHostStatus', 'Opening a room…');
  const render = () => {
    const slots = host.players.map((p) => p.slot).sort();
    playerChips($('mpPlayers'), slots, 0);
    $('btnMpStart').disabled = slots.length < 2;
    $('btnMpStart').textContent = slots.length < 2 ? 'Waiting for players…' : `Start with ${slots.length} players`;
  };
  render();
  host.on('ready', (code) => {
    drawQR($('qr'), joinLink(code));
    $('roomCode').textContent = code;
    mpStatus('mpHostStatus', `On the other phones: Play together, then Join, and scan this code. Up to ${MAX_PLAYERS} players.`);
  });
  host.on('lobby', render);
  host.on('error', (msg) => mpStatus('mpHostStatus', msg, true));
  host.on('join', () => { audio.switchClick(); haptic('medium'); });
  host.on('leave', (p) => {
    const i = mp?.order.indexOf(p.slot);
    if (started && G?.cfg?.round && i > 0) { G.trains.locos[i].throttle = 0; toast(`P${i + 1} left the game`); }
  });
  host.on('message', onHostMessage);
  host.open();
}
$('btnMpStart').addEventListener('click', () => { audio.unlock(); hostStartRound(); });

function hostStartRound() {
  const host = mp.host;
  const slots = host.players.map((p) => p.slot).sort();
  if (slots.length < 2) { toast('Everyone else has left'); return; }
  host.locked = true;
  mp.order = slots;
  mp.round++;
  const cfg = { ...mpConfig(mp.mode, slots.length, (Math.random() * 1e9) | 0), round: mp.round };
  slots.forEach((slot, i) => { if (slot) host.send(slot, { t: 'start', cfg, you: i }); });
  startMp(cfg, 0);
}

function onHostMessage(p, m) {
  if (mp?.role !== 'host') return;
  const i = mp.order.indexOf(p.slot);
  if (!G?.cfg?.round || i < 1) return;
  const loco = G.trains.locos[i];
  if (!loco) return;
  if (m.t === 'in') loco.throttle = clamp(Number(m.th) || 0, -1, 1);
  else if (m.t === 'sw') {
    const sw = G.layout.net.switches[m.id];
    if (sw && !G.trains.isLocked(sw)) { if (sw.state !== m.st) { sw.state = m.st ? 1 : 0; audio.switchClick(); } }
  } else if (m.t === 'unc') {
    if (Math.abs(loco.v) < 0.8) G.trains.uncouple(Number(m.i), loco);
  } else if (m.t === 'horn') {
    audio.horn();
    mp.host.broadcast({ t: 'horn', p: i });
  }
}

function hostTick(now) {
  const tr = G.trains;
  const prog = tr.locos.map((l) => progressOf(l));
  const green = prog.some((p) => p.complete);
  if (green !== !!G.sigGreen) {
    G.sigGreen = green; G.signals.setGreen(green);
    if (green) { audio.jingle(); toast(G.cfg.mode === 'race' ? 'Someone has a complete train!' : 'Train complete! Signals are green'); }
  }
  if (!G.won) {
    tr.locos.forEach((l, i) => {
      if (G.won || !prog[i].complete || !tr.allOn(['main'], l) || !tr.locoLeading(l)) return;
      const el = (performance.now() - G.startTime) / 1000;
      mp.host.broadcast({ t: 'win', w: i, el, r: G.cfg.round });
      mpWin(i, el);
    });
  }
  updateScoreboard(prog.map((p) => p.n));
  if (now - (mp.lastSnap || 0) >= SNAP_MS) {
    mp.lastSnap = now;
    mp.host.broadcast({
      t: 's', r: G.cfg.round, ...tr.snapshot(),
      sw: G.layout.net.switches.map((s) => s.state), sig: green ? 1 : 0, pr: prog.map((p) => p.n),
    });
  }
}

function updateScoreboard(pr) {
  const el = $('scoreboard');
  const show = G.cfg.mode === 'race';
  el.classList.toggle('hidden', !show);
  if (!show) return;
  const key = pr.join(',');
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.innerHTML = pr.map((n, i) => `<span><i style="background:${PLAYER_COLORS[i]}"></i>${i === G.mySlot ? 'You' : `P${i + 1}`} ${n}/${G.N}</span>`).join('');
}

// ---- guest ----
$('btnJoin').addEventListener('click', () => joinLobby());
$('btnCodeGo').addEventListener('click', () => {
  const code = parseCode($('codeInput').value);
  if (!code) { mpStatus('mpJoinStatus', 'Codes are 5 letters and digits.', true); return; }
  connectTo(code);
});
$('codeInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btnCodeGo').click(); });

function joinLobby(code) {
  leaveMp();
  showMp('mpJoinView');
  $('mpGuestPlayers').innerHTML = '';
  mpStatus('mpJoinStatus', '');
  if (code) { $('codeInput').value = code; connectTo(code); return; }
  $('scanNote').textContent = 'Starting camera…';
  scanner = new Scanner($('scanVideo'), (text) => {
    const c = parseCode(text);
    if (!c) return false;
    haptic('medium');
    $('codeInput').value = c;
    connectTo(c);
    return true;
  });
  scanner.start()
    .then(() => { if (scanner?.running) $('scanNote').textContent = 'Looking for a code…'; })
    .catch((e) => { $('scanNote').textContent = e?.name === 'NotAllowedError' ? 'Camera blocked: type the code instead' : 'No camera: type the code instead'; });
}

function connectTo(code) {
  scanner?.stop(); scanner = null;
  $('scanNote').textContent = `Code ${code}`;
  if (mp) { const m = mp; mp = null; m.role === 'host' ? m.host.close() : m.guest.close(); }
  const guest = new Guest();
  mp = { role: 'guest', guest, code, pendingSw: new Map(), lastIn: 0, lastTh: 0, me: -1 };
  mpStatus('mpJoinStatus', `Joining ${code}…`);
  guest.on('open', () => mpStatus('mpJoinStatus', 'Connected! Waiting for the host to start…'));
  guest.on('message', onGuestMessage);
  guest.on('error', (msg) => { if (mp?.guest === guest) mpStatus('mpJoinStatus', msg, true); });
  guest.on('lost', () => { if (mp?.guest === guest) hostGone(); });
  guest.join(code);
}

function hostGone() {
  const inGame = started && G?.cfg?.round;
  leaveMp();
  introTimers.forEach(clearTimeout);
  if (inGame) { toast('The host has left the game'); setTimeout(openMenu, 1800); }
  else mpStatus('mpJoinStatus', 'The host closed the game.', true);
}

function onGuestMessage(m) {
  if (!mp || mp.role !== 'guest') return;
  if (m.t === 'hello') mp.slot = m.slot;
  else if (m.t === 'lobby') playerChips($('mpGuestPlayers'), [...m.slots].sort(), mp.slot);
  else if (m.t === 'full') { mpStatus('mpJoinStatus', m.why, true); }
  else if (m.t === 'start') { mp.me = m.you; startMp(m.cfg, m.you); }
  else if (m.t === 'bye') hostGone();
  else if (!G?.cfg?.round) return;
  else if (m.t === 's' && m.r === G.cfg.round && G.built) applySnap(m);
  else if (m.t === 'fx' && G.built) applyFx(m.fx);
  else if (m.t === 'win' && m.r === G.cfg.round) mpWin(m.w, m.el);
  else if (m.t === 'horn' && m.p !== G.mySlot) audio.horn();
}

function applySnap(m) {
  const tr = G.trains;
  const changed = tr.applySnapshot(m);
  tr.syncMeshes();
  const now = performance.now();
  G.layout.net.switches.forEach((sw, i) => {
    if ((mp.pendingSw.get(i) || 0) > now) return;
    if (sw.state !== m.sw[i]) { sw.state = m.sw[i]; audio.switchClick(); }
  });
  if (!!m.sig !== !!G.sigGreen) { G.sigGreen = !!m.sig; G.signals.setGreen(G.sigGreen); if (G.sigGreen) audio.jingle(); }
  updateScoreboard(m.pr);
  if (changed) refreshGoal();
}

function guestTick(now, th) {
  if (th !== mp.lastTh || now - mp.lastIn > 250) {
    mp.lastTh = th; mp.lastIn = now;
    mp.guest.send({ t: 'in', th: Math.round(th * 100) / 100 });
  }
}

function startMp(cfg, me) {
  audio.unlock();
  scanner?.stop(); scanner = null;
  $('mp').classList.add('hidden');
  closeOverlays();
  $('loading').classList.remove('hidden');
  started = false;
  if (G) G.built = false;
  assetsReady.then(() => setTimeout(() => {
    buildGame(cfg, me);
    G.built = true;
    $('loading').classList.add('hidden');
    $('btnRetry').classList.remove('hidden');
    $('btnAgain').classList.remove('hidden');
    begin();
  }, 40));
}

// Opened from a scanned shunt://join/CODE link (Android camera app) or a ?join=CODE web link.
const joinFromUrl = (url) => { const c = parseCode(url); if (c && mp?.code !== c) joinLobby(c); return !!c; };
try {
  App.addListener('appUrlOpen', (e) => joinFromUrl(e.url))?.catch?.(() => {});
  App.getLaunchUrl?.()?.then((r) => r?.url && joinFromUrl(r.url))?.catch?.(() => {});
} catch { /* not running in the app */ }

// boot: build a world behind the menu
const params = new URLSearchParams(location.search);
// Models are built in code (src/kit), so nothing needs loading before the first world.
const assetsReady = Promise.resolve();
assetsReady.then(() => {
  if (params.get('seed')) buildGame(quickConfig(difficulty, Number(params.get('seed'))));
  else buildGame(params.get('level') ? levelConfig(Number(params.get('level'))) : levelConfig(progress.unlocked()));
  renderLevels();
  if (params.has('play')) startConfig(G.cfg);
  if (params.get('join')) joinFromUrl(`join/${params.get('join')}`);
});
requestAnimationFrame(frame);
window.__shunt = { get G() { return G; }, get mp() { return mp; }, genWorld, buildGame, mpConfig, setLever, toggleSwitch, cam, hostLobby, connectTo, get assetsReady() { return assetsReady; } };
