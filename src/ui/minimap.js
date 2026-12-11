import { PLAYER_COLORS } from '../vehicles/models.js';

// Top-down map of the track, the train and the wagons.
export class Minimap {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layout = null;
  }

  setWorld(layout, places) {
    this.layout = layout;
    this.places = places;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const s of layout.net.segments) for (const p of s.points) {
      x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
    }
    this.bounds = { x0: x0 - 25, x1: x1 + 25, z0: z0 - 25, z1: z1 + 25 };
  }

  draw(trains, expanded) {
    const c = this.canvas, g = this.ctx;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = c.clientWidth, H = c.clientHeight;
    if (c.width !== Math.round(W * dpr) || c.height !== Math.round(H * dpr)) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (!this.layout) return;
    const b = this.bounds;
    const sc = Math.min((W - 12) / (b.x1 - b.x0), (H - 12) / (b.z1 - b.z0));
    const ox = (W - (b.x1 - b.x0) * sc) / 2, oz = (H - (b.z1 - b.z0) * sc) / 2;
    const X = (x) => ox + (x - b.x0) * sc, Z = (z) => oz + (z - b.z0) * sc;
    const net = this.layout.net;
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const pass of [0, 1]) {
      g.strokeStyle = pass ? 'rgba(240,234,222,0.95)' : 'rgba(0,0,0,0.35)';
      g.lineWidth = (expanded ? 3 : 2) + (pass ? 0 : 2);
      g.beginPath();
      for (const s of net.segments) {
        const P = s.points;
        g.moveTo(X(P[0].x), Z(P[0].z));
        for (let i = 3; i < P.length; i += 3) g.lineTo(X(P[i].x), Z(P[i].z));
        g.lineTo(X(P[P.length - 1].x), Z(P[P.length - 1].z));
      }
      g.stroke();
    }
    // switch routes
    if (expanded) {
      g.strokeStyle = '#ffd23f'; g.lineWidth = 3;
      for (const sw of net.switches) {
        const br = sw.branches[sw.state];
        const S = net.segments[br.seg];
        const p = S.pointAt(br.end === 0 ? Math.min(12, S.length) : Math.max(0, S.length - 12));
        g.beginPath(); g.moveTo(X(sw.pos.x), Z(sw.pos.z)); g.lineTo(X(p.x), Z(p.z)); g.stroke();
      }
    }
    // places
    g.font = `${expanded ? 13 : 9}px sans-serif`;
    g.textAlign = 'center';
    for (const pl of this.places || []) {
      g.fillStyle = pl.color;
      g.fillRect(X(pl.x) - 3, Z(pl.z) - 3, 6, 6);
      if (expanded) { g.fillStyle = '#fff'; g.fillText(pl.name, X(pl.x), Z(pl.z) - 8); }
    }
    // vehicles
    const r = expanded ? 4.5 : 3;
    for (const grp of trains.groups) for (const v of grp.vehicles) {
      const p = v.mesh.position;
      if (v.isLoco) continue;
      g.fillStyle = v.cargo.hex;
      g.strokeStyle = v.cargo.decoy ? '#222' : '#fff';
      g.lineWidth = 1.2;
      g.beginPath(); g.arc(X(p.x), Z(p.z), r, 0, 7); g.fill(); g.stroke();
    }
    // every loco in its player's colour; ours drawn last and biggest
    const locos = [...trains.locos.filter((l) => l !== trains.loco), trains.loco];
    for (const l of locos) {
      const lp = l.mesh.position;
      const own = l === trains.loco;
      g.fillStyle = own ? '#fff' : PLAYER_COLORS[l.player]; g.strokeStyle = own ? PLAYER_COLORS[l.player] : '#fff'; g.lineWidth = own ? 2.5 : 1.5;
      g.beginPath(); g.arc(X(lp.x), Z(lp.z), own ? r + 2.5 : r + 1.5, 0, 7); g.fill(); g.stroke();
    }
  }
}
