const cache = new Map();

export function cargoIcon(type, hex) {
  const k = type + hex;
  if (cache.has(k)) return cache.get(k);
  const c = document.createElement('canvas');
  c.width = 104; c.height = 52;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.14)';
  round(g, 0, 0, 104, 52, 10); g.fill();
  // chassis + wheels
  g.fillStyle = '#2f3134'; g.fillRect(8, 36, 88, 5);
  g.fillStyle = '#1b1b1b';
  for (const x of [20, 32, 72, 84]) { g.beginPath(); g.arc(x, 43, 5, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = hex;
  g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 2;
  if (type === 'box') { round(g, 12, 8, 80, 27, 3); g.fill(); g.stroke(); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(44, 11, 16, 22); }
  else if (type === 'tank') { round(g, 10, 12, 84, 23, 11); g.fill(); g.stroke(); g.fillRect(46, 7, 12, 6); }
  else if (type === 'hopper') {
    g.beginPath(); g.moveTo(10, 10); g.lineTo(94, 10); g.lineTo(86, 36); g.lineTo(18, 36); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#2a2a2c'; g.beginPath(); g.moveTo(12, 10); g.quadraticCurveTo(52, -4, 92, 10); g.fill();
  } else { round(g, 10, 10, 84, 25, 2); g.fill(); g.stroke(); g.fillStyle = 'rgba(0,0,0,0.18)'; for (let x = 16; x < 92; x += 8) g.fillRect(x, 12, 3, 21); }
  const url = c.toDataURL();
  cache.set(k, url);
  return url;
}

export function locoIcon() {
  if (cache.has('loco')) return cache.get('loco');
  const c = document.createElement('canvas');
  c.width = 88; c.height = 52;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.14)'; round(g, 0, 0, 88, 52, 10); g.fill();
  g.fillStyle = '#2f3134'; g.fillRect(6, 36, 76, 5);
  g.fillStyle = '#1b1b1b';
  for (const x of [16, 28, 60, 72]) { g.beginPath(); g.arc(x, 43, 5, 0, Math.PI * 2); g.fill(); }
  // matches the Kenney diesel: orange body, grey cab roof
  g.fillStyle = '#f2a33a';
  round(g, 8, 18, 72, 18, 3); g.fill();
  g.fillStyle = '#6c7079';
  round(g, 22, 6, 44, 14, 4); g.fill();
  g.fillStyle = '#9fc3d8'; g.fillRect(52, 9, 10, 8);
  const url = c.toDataURL();
  cache.set('loco', url);
  return url;
}

function round(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}

const svg = (body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='white' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>${body}</svg>`)}")`;
export const ICONS = {
  eye: svg("<path d='M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'/><circle cx='12' cy='12' r='3'/>"),
  map: svg("<path d='M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z'/><path d='M9 4v14M15 6v14'/>"),
  soundOn: svg("<path d='M4 9v6h4l5 4V5L8 9H4z'/><path d='M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12'/>"),
  soundOff: svg("<path d='M4 9v6h4l5 4V5L8 9H4z'/><path d='M17 9l5 6M22 9l-5 6'/>"),
  train: svg("<rect x='5' y='3' width='14' height='14' rx='3'/><path d='M5 11h14M9 21l-2-4M15 21l2-4'/><circle cx='9' cy='14' r='.5'/><circle cx='15' cy='14' r='.5'/>"),
  menu: svg("<path d='M4 7h16M4 12h16M4 17h16'/>"),
  horn: svg("<path d='M2 10.5v3h3l12 6v-15l-12 6H2z'/><path d='M17 9.5h3a2.5 2.5 0 0 1 0 5h-3'/><path d='M7 13.5l1.5 5h2.5l-1-4'/>"),
};

// draw switch fork icon: highlight 'left' | 'right' | null
export function drawSwitchIcon(canvas, side, state) {
  const g = canvas.getContext('2d');
  const W = canvas.width;
  g.clearRect(0, 0, W, W);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const base = [W / 2, W * 0.9], mid = [W / 2, W * 0.55], L = [W * 0.2, W * 0.12], R = [W * 0.8, W * 0.12];
  const dim = 'rgba(255,255,255,0.25)';
  g.lineWidth = W * 0.1;
  g.strokeStyle = dim;
  g.beginPath(); g.moveTo(...mid); g.lineTo(...(side === 'left' ? R : L)); g.stroke();
  if (!side) { g.beginPath(); g.moveTo(...mid); g.lineTo(...R); g.stroke(); }
  g.strokeStyle = state === 'locked' ? '#ff8a5b' : side ? '#ffd23f' : dim;
  g.beginPath(); g.moveTo(...base); g.lineTo(...mid);
  if (side) g.lineTo(...(side === 'left' ? L : R));
  g.stroke();
  if (side) {
    // arrow head
    const tip = side === 'left' ? L : R;
    const ang = Math.atan2(tip[1] - mid[1], tip[0] - mid[0]);
    g.fillStyle = g.strokeStyle;
    g.beginPath();
    g.moveTo(tip[0] + Math.cos(ang) * W * 0.06, tip[1] + Math.sin(ang) * W * 0.06);
    g.lineTo(tip[0] + Math.cos(ang + 2.4) * W * 0.16, tip[1] + Math.sin(ang + 2.4) * W * 0.16);
    g.lineTo(tip[0] + Math.cos(ang - 2.4) * W * 0.16, tip[1] + Math.sin(ang - 2.4) * W * 0.16);
    g.fill();
  }
}
