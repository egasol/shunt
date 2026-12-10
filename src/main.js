import * as THREE from 'three';
import { Rng, clamp, store } from './rng.js';
import { generateLayout } from './track/layout.js';
import { Terrain } from './world/terrain.js';
import { buildTrackMeshes, buildStructures, buildSwitchMarkers } from './track/visuals.js';
import { buildVegetation, buildYardScenery, buildClouds, buildWater, buildSky } from './world/scenery.js';
import { TrainSystem } from './vehicles/train.js';
import { CARGO_TYPES, CARGO_COLORS, CARGO_NAMES, wagonLength } from './vehicles/models.js';
import { Audio } from './audio.js';
import { loadAssets } from './assets.js';
import { cargoIcon, locoIcon, ICONS, drawSwitchIcon } from './ui/icons.js';
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';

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

function buildGame(N, seed) {
  if (G) disposeWorld(G.world);
  const rng = new Rng(seed);
  const layout = generateLayout(rng);
  const terrain = new Terrain(rng, layout);
  const world = new THREE.Group();
  world.add(terrain.buildMesh());
  world.add(buildTrackMeshes(layout.net, terrain));
  world.add(buildStructures(layout, terrain));
  const markers = buildSwitchMarkers(layout.net);
  world.add(markers.group);
  world.add(buildVegetation(rng, terrain));
  world.add(buildYardScenery(rng, terrain));
  const clouds = buildClouds(rng, terrain);
  world.add(clouds);
  const water = buildWater(terrain);
  world.add(water);
  scene.add(world);

  const state = {
    seed, N, rng, layout, terrain, world, markers, clouds, water,
    target: [], startTime: performance.now(), elapsed: 0, won: false, hardHits: 0, couplings: 0,
  };
  const trains = new TrainSystem(layout.net, world, {
    onCouple: (vs, impact) => {
      state.couplings++;
      const hard = impact > 3.3;
      audio.clank(Math.min(1.6, 0.55 + impact / 4));
      haptic(hard ? 'heavy' : 'medium');
      if (hard) { state.hardHits++; shake(0.5); toast(`Ouch! Hard coupling at ${Math.round(impact * 3.6)} km/h`); }
      else if (vs.length === 1) toast(`Coupled ${vs[0].cargo.colorName.toLowerCase()} ${CARGO_NAMES[vs[0].cargo.type].toLowerCase()}`);
      else toast(`Coupled ${vs.length} wagons`);
      refreshGoal();
    },
    onUncouple: () => { audio.switchClick(); haptic('medium'); refreshGoal(); },
    onBuffer: (speed) => { audio.bump(); haptic('heavy'); shake(Math.min(0.6, speed * 0.12)); if (speed > 2) toast('Buffer stop!'); },
  });
  state.trains = trains;
  layout.net.onSwitchThrown = () => audio.switchClick();

  // Loco in the middle of the yard heading east
  const mid = layout.yard.mMid;
  trains.addLoco(mid.id, mid.length / 2 + rng.float(-25, 25), 1);

  // Cargo: N unique type/colour combos
  const combos = [];
  for (const type of CARGO_TYPES) for (const c of CARGO_COLORS) combos.push({ type, color: c.id, colorName: c.name, hex: c.hex });
  rng.shuffle(combos);
  const cargos = combos.slice(0, N).map((c, i) => ({ ...c, id: i }));
  state.target = rng.shuffle([...cargos]);
  // Make sure the initial placement isn't trivially the target
  const sidings = rng.shuffle(layout.sidings.map((seg) => {
    const deadEnd = layout.net.ends.has(seg.id * 2 + 1) ? 0 : 1;
    return { seg, deadEnd, cap: Math.floor((seg.length - 30) / (wagonLength() + 0.1)), list: [] };
  }).filter((s) => s.cap > 0));
  const used = Math.min(sidings.length - 1, Math.max(2, Math.ceil(N / 2.2)));
  const pool = rng.shuffle([...cargos]);
  let k = 0;
  while (pool.length) {
    const sd = sidings[k % used];
    if (sd.list.length < sd.cap - 1 || k > 200) sd.list.push(pool.pop());
    k++;
  }
  for (const sd of sidings) {
    if (!sd.list.length) continue;
    // maybe split into two cuts
    let s0 = 2.2;
    if (sd.list.length >= 3 && rng.chance(0.5)) {
      const cut = rng.int(1, sd.list.length - 1);
      trains.addCut(sd.seg.id, sd.deadEnd, s0, sd.list.slice(0, cut));
      s0 += cut * 9.2 + rng.float(4, 14);
      trains.addCut(sd.seg.id, sd.deadEnd, s0, sd.list.slice(cut));
    } else trains.addCut(sd.seg.id, sd.deadEnd, s0 + rng.float(0, 6), sd.list);
  }
  trains.syncMeshes();
  G = state;
  throttle = 0;
  setLever(0);
  cam.mode = 'follow';
  cam.dist = 34; cam.phi = 0.42;
  const fv = trains.forwardVector();
  cam.theta = Math.atan2(-fv.x, -fv.z) + 0.6;
  cam.target.copy(trains.loco.mesh.position);
  cam.pos.copy(cam.target).add(new THREE.Vector3(0, 40, 60));
  buildTargetStrip();
  refreshGoal();
}

// ---------------- camera ----------------
const cam = {
  mode: 'follow', theta: 0, phi: 0.45, dist: 34, target: new THREE.Vector3(), pos: new THREE.Vector3(), look: new THREE.Vector3(),
  lastTouch: 0, tunnel: 0, shake: 0,
  yard: { theta: 0.3, phi: 0.95, dist: 210 },
};
function shake(a) { cam.shake = Math.max(cam.shake, a); }
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

function angleDiff(a, b) { let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }

function updateCamera(dt, now) {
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
    cam.target.lerp(_v.set(lp.x, lp.y + 1.5, lp.z), 1 - Math.exp(-dt * 8));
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
  const follow = cam.tunnel > 0.01 ? 1 - Math.exp(-dt * 14) : 1 - Math.exp(-dt * (now - cam.lastTouch < 200 ? 18 : 7));
  cam.pos.lerp(desired, follow);
  cam.look.lerp(look, follow);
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
const setSoundIcon = () => ($('btnSound').style.backgroundImage = audio.enabled ? ICONS.soundOn : ICONS.soundOff);
setSoundIcon();
const setViewIcon = () => ($('btnView').style.backgroundImage = cam.mode === 'yard' ? ICONS.eye : ICONS.map);
setViewIcon();
$('btnHorn').addEventListener('pointerdown', () => { audio.unlock(); audio.horn(); haptic('light'); });
$('btnSound').addEventListener('click', () => { audio.unlock(); audio.setEnabled(!audio.enabled); setSoundIcon(); });
$('btnView').addEventListener('click', () => { cam.mode = cam.mode === 'yard' ? 'follow' : 'yard'; setViewIcon(); haptic('light'); });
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

function openMenu() {
  paused = true;
  $('btnResume').classList.toggle('hidden', !started || G?.won);
  $('btnPlay').textContent = started ? 'New layout' : 'Play';
  $('menu').classList.remove('hidden');
}
function closeOverlays() { $('menu').classList.add('hidden'); $('win').classList.add('hidden'); }

function newGame() {
  audio.unlock();
  closeOverlays();
  if (!started && G && G.N === difficulty) {
    started = true; paused = false;
    G.startTime = performance.now();
    $('hud').classList.remove('hidden');
    hint();
    return;
  }
  $('loading').classList.remove('hidden');
  assetsReady.then(() => setTimeout(() => {
    buildGame(difficulty, (Math.random() * 1e9) | 0);
    $('loading').classList.add('hidden');
    $('hud').classList.remove('hidden');
    started = true; paused = false;
    hint();
  }, 40));
}
$('btnPlay').addEventListener('click', newGame);
$('btnAgain').addEventListener('click', newGame);
$('btnResume').addEventListener('click', () => { closeOverlays(); paused = false; G.startTime = performance.now() - G.elapsed * 1000; });
$('btnLook').addEventListener('click', () => { closeOverlays(); paused = false; });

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
      const good = ok && G.target[i] === v.cargo;
      if (!good) ok = false;
      add(v, good ? 'ok' : 'bad');
    });
    for (let i = list.length; i < G.N; i++) { const s = document.createElement('div'); s.className = 'slot'; cur.appendChild(s); }
    $('goalnote').textContent = '';
  }
  // mark target progress
  const timgs = $('target').querySelectorAll('img:not(.loco)');
  timgs.forEach((img, i) => {
    const good = !con.both && list[i] && list.slice(0, i + 1).every((v, j) => v.cargo === G.target[j]);
    img.classList.toggle('ok', !!good);
  });
  if (!con.both && list.length === G.N && list.every((v, i) => v.cargo === G.target[i]) && !G.won) win();
}

function win() {
  G.won = true;
  G.elapsed = (performance.now() - G.startTime) / 1000;
  audio.jingle();
  haptic('heavy');
  audio.horn(1.2);
  const par = G.N * 50;
  let stars = G.elapsed < par ? 3 : G.elapsed < par * 1.8 ? 2 : 1;
  if (G.hardHits >= 2) stars = Math.max(1, stars - 1);
  setTimeout(() => {
    $('stars').innerHTML = [1, 2, 3].map((i) => `<span class="${i <= stars ? '' : 'off'}">★</span>`).join('');
    $('winStats').textContent = `${fmtTime(G.elapsed)} · ${G.couplings} couplings · ${G.hardHits} hard bumps`;
    $('win').classList.remove('hidden');
    paused = true;
  }, 1600);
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
  $('timer').textContent = fmtTime(el);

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
  const show = Math.abs(trains.v) < 0.8 && !paused;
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
        G.trains.uncouple(Number(chip.dataset.index));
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
});
window.addEventListener('keyup', (e) => keys.delete(e.key));

// ---------------- main loop ----------------
let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (G) {
    if (keys.has('ArrowUp') || keys.has('w')) setLever(clamp(throttle + dt * 0.8, -1, 1));
    if (keys.has('ArrowDown') || keys.has('s')) setLever(clamp(throttle - dt * 0.8, -1, 1));
    const t = now / 1000;
    if (!paused) {
      G.trains.update(dt, throttle);
      updateHud(now);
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

// boot: build a world behind the menu
const params = new URLSearchParams(location.search);
const assetsReady = loadAssets().catch((e) => console.warn('[assets]', e));
assetsReady.then(() => {
  buildGame(difficulty, Number(params.get('seed')) || ((Math.random() * 1e9) | 0));
  if (params.has('play')) newGame();
});
requestAnimationFrame(frame);
window.__shunt = { get G() { return G; }, setLever, toggleSwitch, cam };
