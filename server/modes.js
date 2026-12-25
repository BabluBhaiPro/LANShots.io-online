// The rules of the modes with something to do on the map: Domination (dom), Capture the flag (ctf), Bomb (bomb) and Kill confirmed (kc).
// Numbers: client/src/config.js, CONFIG.goals. The places are found by themselves on every map, with the walking map of the bots.
import { CONFIG } from '../client/src/config.js';

const G_ = CONFIG.goals, r2 = v => Math.round(v * 100) / 100, near = (p, o, r) => Math.hypot(p.x - o.x, p.z - o.z) <= r && Math.abs(p.y - o.y) < 2, rnd = (a, b) => a + Math.random() * (b - a);

export class Objectives {
  // game: { map(), nav(), mode(), players, respawn(p, start), point(team, n), broadcast(msg), running(), second = length of one second (ms, shorter in tests) }
  constructor(game) { this.G = game; this.places = new Map(); this.clear(); }
  clear() { this.zones = []; this.flags = []; this.tags = []; this.sites = []; this.bomb = null; this.round = 0; this.attack = 0; this.over = false; this.until = 0; this.nextPoint = 0; this.nextId = 1; }
  get mode() { return this.G.mode(); }
  living() { return [...this.G.players.values()].filter(p => p.alive); }
  note(k, team, p, z) { this.G.broadcast({ t: 'note', k, team, id: p ? p.id : 0, who: p ? p.name : '', z }); }

  place(fx, fz, fair) { // the most open spot players can reach near a part of the map (fx, fz = 0..1). fair: as far from one team as from the other
    const map = this.G.map(), key = fx + '/' + fz; let all = this.places.get(map); if (!all) this.places.set(map, all = {}); if (all[key]) return all[key];
    const nav = this.G.nav(), x = map.min[0] + (map.max[0] - map.min[0]) * fx, z = map.min[2] + (map.max[2] - map.min[2]) * fz, R = Math.max(7, (map.max[0] - map.min[0]) * 0.16), N = nav.nodes.map(i => nav.pos[i]);
    const low = Math.min(...N.map(p => p.y)); let best = null, bs = -1e9;
    for (const p of N) {
      const d = Math.hypot(p.x - x, p.z - z); if (d > R && best) continue; let open = 0; for (const q of N) if (Math.abs(q.x - p.x) < 3 && Math.abs(q.z - p.z) < 3 && Math.abs(q.y - p.y) < 0.6) open++;
      const s = open - d * (d > R ? 5 : 0.9) - (p.y - low) * 6 - (fair ? Math.abs(p.z - z) * 3 : 0); if (s > bs) { bs = s; best = p; }
    }
    return all[key] = best ? { x: r2(best.x), y: r2(best.y), z: r2(best.z) } : { x, y: 0, z };
  }
  start(now) { // team 1 starts at the low end of the Z axis, team 2 at the high end
    this.clear(); const m = this.mode;
    if (m === 'dom') { this.zones = [['A', 0.5, 0.17], ['B', 0.5, 0.5], ['C', 0.5, 0.83]].map(([id, x, z]) => ({ id, ...this.place(x, z, id === 'B'), own: 0, by: 0, p: 0, both: false })); this.nextPoint = now + G_.dom.every * this.G.second; }
    if (m === 'ctf') this.flags = [1, 2].map(team => { const home = this.place(0.5, team === 1 ? 0.09 : 0.91); return { team, home, ...home, s: 0, by: 0, back: 0 }; }); // s: 0 = at home, 1 = carried, 2 = on the floor
    if (m === 'bomb') { this.sites = [['A', 0.2], ['B', 0.8]].map(([id, x]) => ({ id, ...this.place(x, 0.5), p: 0 })); this.newRound(now, true); }
  }
  newRound(now, first = false) {
    this.round++; this.attack = this.round % 2 ? 1 : 2; this.bomb = null; this.over = false; this.until = now + G_.bomb.round * this.G.second; for (const s of this.sites) s.p = 0;
    if (!first) for (const p of [...this.G.players.values()]) if (p.inGame) this.G.respawn(p, true);
    this.note('round', this.attack);
  }
  endRound(team, k, now, p) { this.over = true; this.until = now + G_.bomb.pause * this.G.second; this.note(k, team, p); this.G.point(team, 1); }
  timeLeft(now) { return this.mode === 'bomb' && this.round ? Math.max(0, (this.until - now) * 1000 / this.G.second) : null; }
  canSpawn(p) { return this.mode !== 'bomb' || p.outRound !== this.round || !this.round; } // bomb: one life per round
  left(p) { p.outRound = this.round; }
  died(p, now) {
    p.outRound = this.round;
    if (this.mode === 'kc') { const down = this.G.map().raycast({ x: p.x, y: p.y + 0.5, z: p.z }, { x: 0, y: -1, z: 0 }, 60); this.tags.push({ id: this.nextId++, team: p.team, x: r2(p.x), y: r2(p.y + 0.5 - (down < 60 ? down : 0.5)), z: r2(p.z), until: now + G_.kc.life * this.G.second }); if (this.tags.length > 24) this.tags.shift(); }
  }

  tick(now, dt) {
    const m = this.mode, s = dt * 1000 / this.G.second; // s = game seconds since the last tick
    if (m === 'dom') this.tickDom(now, s); else if (m === 'ctf') this.tickCtf(now); else if (m === 'kc') this.tickTags(now); else if (m === 'bomb') this.tickBomb(now, s);
  }
  tickDom(now, s) {
    const C = G_.dom, live = this.living();
    for (const z of this.zones) {
      const n = [0, 0], inside = live.filter(p => near(p, z, C.radius)); for (const p of inside) n[p.team - 1]++;
      z.both = n[0] > 0 && n[1] > 0; if (z.both) continue;
      const t = n[0] ? 1 : n[1] ? 2 : 0, k = s / C.time * (1 + 0.5 * (Math.max(...n) - 1)); // more people are faster
      if (!t || t === z.own) z.p = Math.max(0, z.p - k * (t ? 2 : 0.5));
      else if (z.by !== t) { z.p -= k * 2; if (z.p <= 0) { z.p = 0; z.by = t; } }
      else if ((z.p += k) >= 1) { z.own = t; z.p = 0; this.note('zone', t, inside[0], z.id); }
    }
    if (now >= this.nextPoint) { this.nextPoint += C.every * this.G.second; const add = [1, 2].map(t => this.zones.filter(z => z.own === t).length); if (add[0]) this.G.point(1, add[0], true); if (add[1]) this.G.point(2, add[1], true); this.G.check(); }
  }
  tickCtf(now) {
    const C = G_.ctf, live = this.living(), goHome = f => { Object.assign(f, f.home); f.s = 0; f.by = 0; };
    for (const f of this.flags) {
      if (f.s === 1) {
        const p = this.G.players.get(f.by);
        if (!p || !p.alive) { const down = this.G.map().raycast({ x: f.x, y: f.y + 0.5, z: f.z }, { x: 0, y: -1, z: 0 }, 60); f.y = r2(f.y + 0.5 - (down < 60 ? down : 0.5)); f.s = 2; f.by = 0; f.back = now + C.back * this.G.second; this.note('drop', f.team); continue; }
        f.x = r2(p.x); f.y = r2(p.y); f.z = r2(p.z); const mine = this.flags[p.team - 1];
        if (mine.s === 0 && near(p, mine.home, C.radius)) { goHome(f); this.note('cap', p.team, p); this.G.point(p.team, 1); if (!this.G.running()) return; }
        continue;
      }
      if (f.s === 2 && now >= f.back) { goHome(f); this.note('back', f.team); continue; }
      for (const p of live) if (near(p, f, C.radius)) {
        if (p.team !== f.team) { f.s = 1; f.by = p.id; p.protectUntil = 0; this.note('take', p.team, p); break; }
        if (f.s === 2) { goHome(f); this.note('back', f.team, p); break; }
      }
    }
  }
  tickTags(now) {
    const live = this.living(); this.tags = this.tags.filter(t => now < t.until);
    for (const t of [...this.tags]) { const p = live.find(q => near(q, t, G_.kc.radius)); if (!p) continue; this.tags = this.tags.filter(q => q !== t); this.note(p.team === t.team ? 'deny' : 'tag', p.team, p); if (p.team !== t.team) this.G.point(p.team, 1); if (!this.G.running()) return; }
  }
  tickBomb(now, s) {
    const C = G_.bomb, live = this.living(), defend = 3 - this.attack, alive = t => live.some(p => p.team === t);
    if (this.over) { if (now >= this.until) this.newRound(now); return; }
    if (!this.bomb) {
      if (!alive(this.attack)) return this.endRound(defend, 'wiped', now);
      if (!alive(defend)) return this.endRound(this.attack, 'wiped', now);
      if (now >= this.until) return this.endRound(defend, 'time', now);
      for (const z of this.sites) {
        const p = live.find(q => q.team === this.attack && near(q, z, C.radius)); z.p = p ? z.p + s / C.plant : Math.max(0, z.p - s);
        if (z.p >= 1) { this.bomb = { x: r2(p.x), y: r2(p.y), z: r2(p.z), p: 0, id: z.id }; for (const q of this.sites) q.p = 0; this.until = now + C.fuse * this.G.second; this.note('plant', this.attack, p, z.id); return; }
      }
    } else {
      const b = this.bomb, p = live.find(q => q.team === defend && near(q, b, C.reach)); b.p = p ? b.p + s / C.defuse : 0;
      if (b.p >= 1) return this.endRound(defend, 'defuse', now, p);
      if (now >= this.until) { this.G.broadcast({ t: 'burst', k: 'boom', x: b.x, y: b.y + 0.5, z: b.z }); return this.endRound(this.attack, 'boom', now); }
      if (!alive(defend)) return this.endRound(this.attack, 'wiped', now);
    }
  }

  // ---- for the bots: where to go now, or null (then they simply look for enemies). busy = keep going there even when an enemy is in sight ----
  goal(p) {
    const at = (o, r = 0, busy = false) => ({ x: o.x, y: o.y, z: o.z, r, busy }), m = this.mode, far = o => Math.hypot(o.x - p.x, o.z - p.z);
    if (m === 'dom') { const open = this.zones.filter(z => z.own !== p.team || z.both), list = open.length ? open : this.zones; return at([...list].sort((a, b) => far(a) * (1 + (a.id.charCodeAt(0) + p.id) % 3 * 0.35) - far(b) * (1 + (b.id.charCodeAt(0) + p.id) % 3 * 0.35))[0], G_.dom.radius * 0.6); }
    if (m === 'ctf') {
      const own = this.flags[p.team - 1], other = this.flags[2 - p.team]; if (!own) return null;
      if (other.by === p.id) return own.s === 0 ? at(own.home, 0, true) : at(own.home, 5);
      if (own.s === 2 && (p.id % 3 === 0 || far(own) < 25)) return at(own); if (own.s === 1 && p.id % 3 !== 1) return at(own, 2);
      return other.s === 1 ? at(other, 5) : p.id % 3 === 0 && p.id % 2 ? at(own.home, 8) : at(other);
    }
    if (m === 'kc') { const t = this.tags.filter(q => far(q) < 30).sort((a, b) => far(a) - far(b))[0]; return t ? at(t) : null; }
    if (m === 'bomb' && !this.over) {
      if (this.bomb) return p.team === this.attack ? at(this.bomb, 7) : at(this.bomb, 0.5, far(this.bomb) < G_.bomb.reach);
      const z = this.sites[p.team === this.attack ? (this.round >> 1) % 2 ^ (p.id % 4 === 0) : p.id % 2]; return at(z, G_.bomb.radius * (p.team === this.attack ? 0.4 : 1.6), p.team === this.attack && near(p, z, G_.bomb.radius) && !this.living().some(q => q !== p && q.team === p.team && near(q, z, G_.bomb.radius) && q.id < p.id));
    }
    return null;
  }
  view(now) { // everything the players need to see, part of every snapshot
    const m = this.mode;
    if (m === 'dom') return this.zones.map(z => ({ k: 'zone', id: z.id, x: z.x, y: z.y, z: z.z, r: G_.dom.radius, own: z.own, by: z.by, p: r2(z.p), both: z.both ? 1 : 0 }));
    if (m === 'ctf') return this.flags.map(f => ({ k: 'flag', id: f.team, team: f.team, x: f.x, y: f.y, z: f.z, s: f.s, by: f.by, h: [f.home.x, f.home.y, f.home.z] }));
    if (m === 'kc') return this.tags.map(t => ({ k: 'tag', id: t.id, team: t.team, x: t.x, y: t.y, z: t.z }));
    if (m === 'bomb' && this.round) return [...this.sites.map(z => ({ k: 'site', id: z.id, x: z.x, y: z.y, z: z.z, r: G_.bomb.radius, own: this.attack, p: r2(z.p), off: this.bomb || this.over ? 1 : 0 })),
      ...(this.bomb ? [{ k: 'bomb', id: 'X', x: this.bomb.x, y: this.bomb.y, z: this.bomb.z, r: G_.bomb.reach, own: this.attack, p: r2(this.bomb.p), left: Math.round(this.timeLeft(now)), off: this.over ? 1 : 0 }] : [])];
    return undefined;
  }
}
