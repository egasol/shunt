import { store } from './rng.js';

// Campaign levels are generated from their number, so level 7 is always the same layout.
export function levelConfig(L) {
  return {
    mode: 'campaign',
    level: L,
    seed: 7919 * L + 1013,
    N: Math.min(9, 2 + Math.ceil(L * 0.6)),
    decoys: L < 3 ? 0 : Math.min(4, Math.floor((L - 1) / 2)),
    spurs: L < 2 ? 0 : L < 6 ? 1 : 2,
    passing: L >= 4 ? 1 : 0,
    remote: L < 2 ? 0 : L < 6 ? 1 : 2, // how many cuts start out on industry spurs
    fragile: L >= 3,
  };
}

export const QUICK = {
  4: { N: 4, decoys: 0, spurs: 1, passing: 0, remote: 1, fragile: false },
  6: { N: 6, decoys: 1, spurs: 1, passing: 1, remote: 1, fragile: true },
  8: { N: 8, decoys: 2, spurs: 2, passing: 1, remote: 2, fragile: true },
};
export function quickConfig(n, seed) { return { mode: 'quick', level: 0, seed, ...QUICK[n] }; }

// Rough par for the number of moves (direction changes) a decent player needs.
export function parMoves(cfg, remoteCuts) {
  return Math.ceil(2 + cfg.N * 1.8 + cfg.decoys * 1.2 + remoteCuts * 2);
}

export const progress = {
  load() {
    try { return JSON.parse(store.get('shunt.progress') || '{}'); } catch { return {}; }
  },
  stars(L) { return this.load()[L] || 0; },
  unlocked() {
    const p = this.load();
    let L = 1;
    while (p[L]) L++;
    return L; // first level without stars
  },
  save(L, stars) {
    const p = this.load();
    p[L] = Math.max(p[L] || 0, stars);
    store.set('shunt.progress', JSON.stringify(p));
  },
};

// Multiplayer. Co-op: one long shared order, more wagons out at the industries so it pays to
// split up. Race: everyone builds the same short order; the yard holds one copy per player.
export function mpConfig(mode, players, seed) {
  const base = { level: 0, seed, players, bypass: true, spurs: 2, passing: 2, fragile: true };
  if (mode === 'race') return { ...base, mode: 'race', N: players > 2 ? 4 : 5, decoys: 1, remote: 2 };
  return { ...base, mode: 'coop', N: Math.min(9, 6 + players), decoys: 2, remote: 2 };
}
