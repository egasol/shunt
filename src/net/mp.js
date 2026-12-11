// Peer-to-peer multiplayer over WebRTC data channels (PeerJS).
// The host's phone runs the simulation; guests send their lever and taps and draw what the host sends.
// Signalling uses the free public PeerJS server, so nobody needs an account or a server of their own.
// For local testing, point everyone at your own PeerServer: ?peerhost=localhost&peerport=9000
import { Peer } from 'peerjs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I
const PREFIX = 'shunt-v1-';
export const MAX_PLAYERS = 4;

export function newCode() {
  let c = '';
  for (let i = 0; i < 5; i++) c += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return c;
}

// Accepts a bare code, shunt://join/CODE or any link ending in ?join=CODE
export function parseCode(text) {
  if (!text) return null;
  const t = String(text).trim().toUpperCase();
  const m = t.match(/(?:JOIN[/=])([A-Z2-9]{5})\b/) || t.match(/^([A-Z2-9]{5})$/);
  if (!m) return null;
  return [...m[1]].every((ch) => ALPHABET.includes(ch)) ? m[1] : null;
}
export const joinLink = (code) => `shunt://join/${code}`;

function peerOptions() {
  const q = new URLSearchParams(location.search);
  const o = { debug: 1 };
  if (q.get('peerhost')) {
    o.host = q.get('peerhost');
    o.port = Number(q.get('peerport') || 9000);
    o.path = q.get('peerpath') || '/';
    o.secure = q.get('peersecure') === '1';
  }
  return o;
}

const errorText = (e) => ({
  'peer-unavailable': 'No game found with that code. Check the code, and that the host is still on the lobby screen.',
  network: 'Could not reach the matchmaking server. Check the internet connection.',
  'server-error': 'The matchmaking server had a problem. Try again in a moment.',
  'socket-error': 'Lost the connection to the matchmaking server.',
  'browser-incompatible': 'This device does not support peer-to-peer connections.',
}[e?.type] || `Connection problem${e?.type ? ` (${e.type})` : ''}.`);

class Emitter {
  constructor() { this.h = {}; }
  on(k, f) { (this.h[k] ||= []).push(f); return this; }
  emit(k, ...a) { (this.h[k] || []).forEach((f) => f(...a)); }
}

// ---------------------------------------------------------------- host
export class Host extends Emitter {
  constructor() {
    super();
    this.slots = [{ slot: 0, conn: null, name: 'You' }];
    this.locked = false;
    this.tries = 0;
  }

  open() {
    this.code = newCode();
    this.peer = new Peer(PREFIX + this.code, peerOptions());
    this.peer.on('open', () => this.emit('ready', this.code));
    this.peer.on('connection', (conn) => this._accept(conn));
    this.peer.on('disconnected', () => { if (!this.closed) this.peer.reconnect(); });
    this.peer.on('error', (e) => {
      if (e.type === 'unavailable-id' && this.tries++ < 5) { this.peer.destroy(); this.open(); return; }
      if (e.type === 'peer-unavailable') return;
      this.emit('error', errorText(e));
    });
  }

  _accept(conn) {
    conn.on('open', () => {
      const free = [1, 2, 3].find((s) => !this.slots[s]);
      if (this.locked || free === undefined) {
        conn.send({ t: 'full', why: this.locked ? 'That game has already started.' : 'That game is full.' });
        setTimeout(() => conn.close(), 500);
        return;
      }
      const p = { slot: free, conn, name: `Player ${free + 1}` };
      this.slots[free] = p;
      conn.on('data', (m) => this.emit('message', p, m));
      conn.on('close', () => this._drop(p));
      conn.on('error', () => this._drop(p));
      conn.send({ t: 'hello', slot: free });
      this.emit('join', p);
      this.broadcastLobby();
    });
  }

  _drop(p) {
    if (this.slots[p.slot] !== p) return;
    this.slots[p.slot] = undefined;
    this.emit('leave', p);
    this.broadcastLobby();
  }

  get players() { return this.slots.filter(Boolean); }
  broadcastLobby() { this.broadcast({ t: 'lobby', slots: this.players.map((p) => p.slot) }); this.emit('lobby'); }

  send(slot, m) { const p = this.slots[slot]; if (p?.conn?.open) p.conn.send(m); }
  broadcast(m) { for (const p of this.players) if (p.conn?.open) p.conn.send(m); }

  close() {
    this.closed = true;
    try { this.broadcast({ t: 'bye' }); } catch { /* ignore */ }
    setTimeout(() => this.peer?.destroy(), 200);
  }
}

// ---------------------------------------------------------------- guest
export class Guest extends Emitter {
  join(code) {
    this.code = code;
    this.peer = new Peer(peerOptions());
    this.peer.on('open', () => {
      const conn = this.peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
      this.conn = conn;
      const timer = setTimeout(() => { if (!conn.open) this.emit('error', 'The host did not answer. Make sure both phones are online and try again.'); }, 15000);
      conn.on('open', () => { clearTimeout(timer); this.emit('open'); });
      conn.on('data', (m) => this.emit('message', m));
      conn.on('close', () => { if (!this.closed) this.emit('lost'); });
    });
    this.peer.on('error', (e) => this.emit('error', errorText(e)));
  }
  send(m) { if (this.conn?.open) this.conn.send(m); }
  close() { this.closed = true; this.peer?.destroy(); }
}
