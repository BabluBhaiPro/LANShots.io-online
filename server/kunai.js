// Throwing knives (kunai) on the server: everybody gets CONFIG.kunai.count per life. The flight is worked out here, so the server decides who is hit.
import { CONFIG } from '../client/src/config.js';
import { kunaiAt } from '../client/src/powers.js';
import { rayPlayer } from '../client/src/combat.js';

const C = CONFIG.kunai, r2 = v => Math.round(v * 100) / 100, r4 = v => Math.round(v * 1e4) / 1e4;

export class Kunais {
  // game: { map(), players, isEnemy(a, b), origin(p, msg), seenAt(q, time, now), powers, damage(...), send(p, msg), broadcast(msg), running() }
  constructor(game) { this.G = game; this.clear(); this.nextId = 1; }
  clear() { this.flying = []; }
  tell(p) { this.G.send(p, { t: 'kunais', n: p.kunai }); }
  give(p, n) { p.kunai = n; p.kunaiAt = 0; this.tell(p); }

  throw(p, m, now) { // returns true if it worked
    if (!p.alive || !(p.kunai > 0) || now < p.kunaiAt) return false;
    const l = Math.hypot(m.dx, m.dy, m.dz); if (!(l > 0) || !Number.isFinite(l)) return false;
    const o = this.G.origin(p, m), d = { x: r4(m.dx / l), y: r4(m.dy / l), z: r4(m.dz / l) }, late = Number.isFinite(m.rt) ? Math.max(0, Math.min(CONFIG.lag.maxRewind * 1000, now - m.rt)) : 0; // late = how far in the past the thrower sees the others
    p.kunai--; p.kunaiAt = now + C.wait * 1000; if (CONFIG.player.endProtectOnFire) p.protectUntil = 0;
    const k = { id: this.nextId++, by: p, o: { x: r2(o.x), y: r2(o.y), z: r2(o.z) }, d, at: now, t: 0, late }; this.flying.push(k);
    this.G.broadcast({ t: 'kunai', id: p.id, n: k.id, o: [k.o.x, k.o.y, k.o.z], d: [d.x, d.y, d.z] }); this.tell(p); return true;
  }
  tick(now) {
    for (const k of [...this.flying]) if (this.fly(k, now)) { this.flying = this.flying.filter(q => q !== k); if (!this.G.running()) return; }
  }
  fly(k, now) { // moves it on to "now". Returns true when the flight is over
    const G = this.G, a = kunaiAt(k.o, k.d, k.t), t = Math.min(C.life, (now - k.at) / 1000), b = kunaiAt(k.o, k.d, t); k.t = t;
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = Math.hypot(dx, dy, dz); if (l < 1e-6) return t >= C.life; const d = { x: dx / l, y: dy / l, z: dz / l };
    let best = G.map().raycast(a, d, l), wall = best < l, victim = null; const s = G.powers.shieldOnRay(a, d, best); if (s) { best = s.t; wall = true; }
    if (G.players.has(k.by.id)) for (const q of G.players.values()) if (q.alive && G.isEnemy(k.by, q)) { const h = rayPlayer(a, d, k.late ? G.seenAt(q, now - k.late, now) : q); if (h && h.t < best) { best = h.t; victim = q; } }
    if (victim) {
      G.broadcast({ t: 'kunaiHit', n: k.id, x: r2(a.x + d.x * best), y: r2(a.y + d.y * best), z: r2(a.z + d.z * best) });
      if (now >= victim.protectUntil) G.damage(victim, k.by, C.dmg, false, 'kunai', now); return true;
    }
    if (s) { G.powers.hurtShield(s.zone, C.dmg); G.broadcast({ t: 'kunaiHit', n: k.id, x: r2(a.x + d.x * best), y: r2(a.y + d.y * best), z: r2(a.z + d.z * best) }); }
    return wall || t >= C.life;
  }
}
