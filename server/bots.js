// Computer players. A bot is a normal player inside the server without a browser: it uses the same guns, damage and rules as everybody else.
// Every tick: look for a visible enemy -> turn towards it (with aim errors) -> shoot in bursts; otherwise walk along a path.
import { CONFIG, WEAPON_IDS, MELEE_IDS, POWER_IDS, weaponOf } from '../client/src/config.js';
import { Nav, flight, flyPoint } from './nav.js';

const P = CONFIG.player, RAD = Math.PI / 180, rnd = (a, b) => a + Math.random() * (b - a), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
// distance (m) each gun likes, and how often it fires one after the other at that distance
const LIKES = { rifle: 14, smg: 8, shotgun: 4, sniper: 28, pistol: 10, ak: 14, burst: 17, heavy: 10, sawed: 3, dmr: 24, revolver: 11 };

export class Bots {
  // game: { map, players (Map), isEnemy(a, b), fire(p, msg, now), reload(p, now), respawn(p), skill(), goal(p) = where the game mode wants somebody }
  constructor(game) { this.G = game; this.navs = new Map(); }
  get nav() { const m = this.G.map(); let n = this.navs.get(m); if (!n) this.navs.set(m, n = new Nav(m)); return n; } // worked out once per map, the first time bots are used on it
  static brain() { return { path: null, step: 0, foe: null, sawAt: 0, nextLook: 0, err: { x: 0, y: 0 }, errAt: 0, burstEnd: 0, pauseEnd: 0, spawnWait: 0, side: 1, sideAt: 0, repath: 0, hunt: null, fly: null }; }
  spawned(p) { // a fresh life
    p.brain = Bots.brain(); const i = this.nav.nearest(p.x, p.z, p.y); if (i >= 0) Object.assign(p, this.nav.point(i));
    p.yaw = Math.atan2(p.x, p.z); p.pitch = 0;
  }
  nextMelee() { return MELEE_IDS[Math.floor(Math.random() * MELEE_IDS.length)]; }
  nextGun() { return WEAPON_IDS[Math.floor(Math.random() * WEAPON_IDS.length)]; }
  nextPowers() { return POWER_IDS.filter(k => k !== 'dash').sort(() => Math.random() - 0.5).slice(0, CONFIG.powers.pick); } // bots walk on their own paths, so no dash
  power(p, b, foe, now) { // is this a good moment for one of my powers?
    if (now < (b.powAt || 0)) return; b.powAt = now + rnd(500, 1100);
    const near = foe ? Math.hypot(foe.x - p.x, foe.z - p.z) : 0, dir = up => { const y = p.yaw, c = Math.cos(up); return { x: -Math.sin(y) * c, y: Math.sin(up), z: -Math.cos(y) * c }; };
    p.pow.forEach((k, i) => {
      if (now < (p.pcd[k] || 0)) return; let up = null;
      if (k === 'heal') { if (p.hp < 50) up = 0; }
      else if (k === 'scan') { if (!foe && Math.random() < 0.12) up = 0; }
      else if (k === 'shield') { if (foe && near > 7 && p.hp < 65) up = 0; }
      else if (k === 'smoke') { if (foe && near > 10 && p.hp < 45) up = -0.1; }
      else if (foe && near > 7 && near < 20 && now - b.sawAt > 600 && Math.random() < 0.3 * this.G.skill().smart) up = Math.atan2(foe.y - p.y, near) + (near - 7) * 0.02; // flash, grenade
      if (up !== null && this.G.power(p, i, dir(up), now) && k === 'scan' && p.scanned && p.scanned.length) { const q = this.G.players.get(p.scanned[0]); if (q) { b.hunt = { x: q.x, y: q.y, z: q.z }; b.repath = 0; } }
    });
  }
  hurt(p, by) { if (p.brain && !p.brain.foe && by.alive) { p.brain.hunt = { x: by.x, y: by.y, z: by.z }; p.brain.repath = 0; } } // shot from somewhere: go and look

  sees(p, q) {
    const ex = p.x, ey = p.y + P.eye, ez = p.z, S = q.sl === 1 ? P.slide : q.sl === 2 ? P.crouch : P;
    for (const h of [S.bodyY1, S.headY]) { const dx = q.x - ex, dy = q.y + h - ey, dz = q.z - ez, l = Math.hypot(dx, dy, dz); if (this.G.smoked({ x: ex, y: ey, z: ez }, { x: q.x, y: q.y + h, z: q.z })) continue; if (l < 0.01 || this.G.map().raycast({ x: ex, y: ey, z: ez }, { x: dx / l, y: dy / l, z: dz / l }, l) >= l) return true; }
    return false;
  }
  look(p, b, now) { // pick the best visible enemy (checked a few times per second)
    b.nextLook = now + rnd(90, 150); let best = null, bs = 1e9;
    for (const q of this.G.players.values()) {
      if (!q.alive || !this.G.isEnemy(p, q) || now < q.protectUntil) continue;
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz); if (d > this.G.skill().view) continue;
      const off = Math.abs(wrap(Math.atan2(-dx, -dz) - p.yaw)); if (off > 65 * RAD && d > 5 && q !== b.foe) continue; // not behind the back, unless very near
      const s = d + off * 6 - (q === b.foe ? 6 : 0); if (s < bs && this.sees(p, q)) { bs = s; best = q; }
    }
    if (best !== b.foe) { if (best) { b.sawAt = now; b.errAt = 0; } else if (b.foe) { b.hunt = { x: b.foe.x, y: b.foe.y, z: b.foe.z }; b.repath = 0; } b.foe = best; }
  }
  tick(p, now, dt) {
    const b = p.brain || (p.brain = Bots.brain());
    if (!p.alive) { if (!b.spawnWait) b.spawnWait = p.spawnAt + rnd(200, 1500); else if (now >= b.spawnWait) this.G.respawn(p); return; }
    const K = this.G.skill(), W = weaponOf(p.wid);
    if (now < p.blindUntil) b.foe = null; // flashed: sees nothing
    else if (now >= b.nextLook) this.look(p, b, now);
    const foe = b.foe; if (p.pow.length) this.power(p, b, foe, now); let wantYaw = null, wantPitch = 0;
    if (foe) {
      const S = foe.sl === 1 ? P.slide : foe.sl === 2 ? P.crouch : P, dx = foe.x - p.x, dz = foe.z - p.z, d = Math.hypot(dx, dz), dy = foe.y + S.bodyY1 - 0.15 - (p.y + P.eye);
      if (now > b.errAt) { b.errAt = now + rnd(250, 600); const e = K.error * RAD * (now - b.sawAt < 1500 ? 1.3 : 0.8); b.err = { x: rnd(-e, e), y: rnd(-e, e) * 0.6 }; }
      wantYaw = Math.atan2(-dx, -dz) + b.err.x; wantPitch = Math.atan2(dy, d) + b.err.y;
      const off = Math.hypot(wrap(wantYaw - p.yaw), wantPitch - p.pitch), size = Math.atan2(0.45, d);
      p.ads = d > 9 && !W.melee && p.st !== 'reloading' ? 1 : 0;
      if (now - b.sawAt > K.react * 1000 && off < size * 1.5 && p.st !== 'reloading' && now >= b.pauseEnd && (!W.melee || d < W.reach - 0.2)) {
        if (b.burstEnd < now) b.burstEnd = now + rnd(0.7, 1.3) * K.burst * 1000;
        const cp = Math.cos(p.pitch); this.G.fire(p, { ads: p.ads, dx: -Math.sin(p.yaw) * cp, dy: Math.sin(p.pitch), dz: -Math.cos(p.yaw) * cp }, now);
        if (W.semi || W.melee) b.pauseEnd = now + rnd(180, 380) * K.rest; else if (now + 25 >= b.burstEnd) b.pauseEnd = now + rnd(180, 450) * K.rest;
      }
      if (p.kunai > 0 && d > 4 && d < 16 && now - b.sawAt > K.react * 1000 && off < size * 1.5 && now > (b.kunaiAt || 0)) { // now and then a kunai, aimed a little higher because it drops
        b.kunaiAt = now + rnd(1000, 3000); if (Math.random() < 0.6 * K.smart) { const C = CONFIG.kunai, up = p.pitch + C.drop * d / (2 * C.speed * C.speed), c = Math.cos(up); this.G.kunai(p, { x: -Math.sin(p.yaw) * c, y: Math.sin(up), z: -Math.cos(p.yaw) * c }, now); }
      }
      if (now > b.sideAt) { b.sideAt = now + rnd(500, 1300); b.side = Math.random() < 0.5 ? -1 : 1; }
    } else {
      p.ads = 0; if (p.mag < W.mag * 0.5 && p.st === 'idle') this.G.reload(p, now);
    }
    this.move(p, b, foe, W, dt, now); if (!b.fly) this.apart(p, this.G.map());
    if (wantYaw === null && b.dir) wantYaw = Math.atan2(-b.dir.x, -b.dir.z);
    if (wantYaw !== null) { const m = K.turn * RAD * dt, y = wrap(wantYaw - p.yaw), q = wantPitch - p.pitch, k = Math.min(1, 9 * dt); p.yaw += Math.max(-m, Math.min(m, y * (foe ? 1 : k))); p.pitch += Math.max(-m, Math.min(m, q * (foe ? 1 : k))); }
  }
  move(p, b, foe, W, dt, now) {
    b.dir = null; p.sl = 0;
    if (b.fly) { // in the air after a drop or a jump pad
      b.fly.t += dt; const f = b.fly, q = flyPoint(f, f.t); Object.assign(p, q); p.lastMove = now; p.air = true;
      const l = Math.hypot(f.b.x - f.a.x, f.b.z - f.a.z); if (l > 0.1) b.dir = { x: (f.b.x - f.a.x) / l, z: (f.b.z - f.a.z) / l };
      if (f.t >= f.T) { Object.assign(p, f.b); p.air = false; b.fly = null; } return;
    }
    let dx = 0, dz = 0, speed = P.walkSpeed * 0.88; const map = this.G.map();
    const fd = foe ? Math.hypot(foe.x - p.x, foe.z - p.z) : 0, busy = foe && (this.G.goal(p) || {}).busy, chase = foe && W.melee && (fd > 3 || Math.abs(foe.y - p.y) > 1); // chase: with the bat, run to the enemy on the real paths
    if (busy !== b.busy) { b.busy = busy; b.path = null; }
    if (foe && !busy && !chase) { // fight: step left and right, come closer or back off to the distance the gun likes
      const fx = foe.x - p.x, fz = foe.z - p.z, d = Math.hypot(fx, fz) || 1, like = W.melee ? W.reach * 0.5 : LIKES[p.wid] || 12, go = d > like * 1.4 ? 0.9 : d < like * 0.45 ? -0.7 : 0;
      const s = b.side * (W.melee ? 0.25 : 1); dx = -fz / d * s + fx / d * go; dz = fx / d * s + fz / d * go; speed *= p.ads ? W.ads.speedMult : 0.85; b.path = null;
    } else {
      if (now < b.wait && !foe) return;
      if (!b.path || b.step >= b.path.length || now > b.repath) { // choose where to go: the place an enemy was last seen, or towards the nearest enemy, or anywhere
        let goal = -1; const g = this.G.goal(p), aim = g && (g.busy || Math.random() < 0.85);
        if (chase) goal = this.nav.nearest(foe.x, foe.z, foe.y);
        else if (aim) goal = this.nav.nearest(g.x + rnd(-g.r, g.r), g.z + rnd(-g.r, g.r), g.y);
        else if (b.hunt) { goal = this.nav.nearest(b.hunt.x, b.hunt.z, b.hunt.y); b.hunt = null; }
        else if (Math.random() < 0.6 * this.G.skill().smart) { let bd = 1e9; for (const q of this.G.players.values()) if (q.alive && this.G.isEnemy(p, q)) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; goal = this.nav.nearest(q.x + rnd(-6, 6), q.z + rnd(-6, 6), q.y); } } }
        b.path = this.nav.path(this.nav.nearest(p.x, p.z, p.y), goal >= 0 ? goal : Math.random() < 0.4 && this.nav.high.length ? this.nav.high[Math.floor(Math.random() * this.nav.high.length)] : this.nav.random()); b.step = 1; // no target: often a place with a view
        if (!b.path) return; if (aim && !chase && b.path.length < 2) b.wait = now + rnd(300, 900); // already there
        b.repath = now + (chase ? 700 : aim ? rnd(2500, 4000) : goal >= 0 ? rnd(5000, 9000) : Math.min(20000, b.path.length * 260)); // enough time to get there
      }
      const t = b.path[Math.min(b.step, b.path.length - 1)];
      if (t.vy !== undefined) { // over the edge, or up with the jump pad
        const f = flight({ x: p.x, y: p.y, z: p.z }, { x: t.x, y: t.y, z: t.z }, t.vy); b.step++; if (f) { f.t = 0; b.fly = f; } else b.path = null; return this.keep(p, b, now);
      }
      dx = t.x - p.x; dz = t.z - p.z;
      if (Math.hypot(dx, dz) < 0.45) { b.step++; return this.keep(p, b, now); }
    }
    const l = Math.hypot(dx, dz); if (l < 0.01) return; dx /= l; dz /= l;
    const q = { x: p.x + dx * speed * dt, y: p.y, z: p.z + dz * speed * dt }, y = this.nav.floor(q.x, q.z, p.y + 1);
    if (y === null || Math.abs(y - p.y) > P.stepUp || q.x < map.min[0] + 0.5 || q.x > map.max[0] - 0.5 || q.z < map.min[2] + 0.5 || q.z > map.max[2] - 0.5) { // blocked
      if (foe) { b.side = -b.side; b.sideAt = now + 600; }
      else if ((b.stuck = (b.stuck || 0) + 1) > 5) { b.stuck = 0; b.path = null; const i = this.nav.nearest(p.x, p.z, p.y); if (i >= 0) { const c = this.nav.point(i), f = flight({ x: p.x, y: p.y, z: p.z }, { x: c.x, y: Math.min(c.y, p.y), z: c.z }, 0); if (f) { f.t = 0; b.fly = f; } else Object.assign(p, c); } } // step back to the middle of the square
      return;
    }
    b.stuck = 0; p.x = q.x; p.y = y; p.z = q.z; this.keep(p, b, now); b.dir = { x: dx, z: dz };
  }
  keep(p, b, now) { p.lastMove = now; p.air = false; }
  apart(p, map) { // nobody stands inside somebody else (people push themselves away, see player.js)
    for (const q of this.G.players.values()) {
      if (q === p || !q.alive || Math.abs(q.y - p.y) > 1.5) continue; const dx = p.x - q.x, dz = p.z - q.z, l = Math.hypot(dx, dz), deep = P.personal - l; if (deep <= 0) continue;
      const k = Math.min(deep, 0.06), a = l > 0.01 ? [dx / l, dz / l] : [Math.cos(p.id), Math.sin(p.id)], x = p.x + a[0] * k, z = p.z + a[1] * k, y = this.nav.floor(x, z, p.y + 1);
      if (y !== null && Math.abs(y - p.y) <= P.stepUp && x > map.min[0] + 0.5 && x < map.max[0] - 0.5 && z > map.min[2] + 0.5 && z < map.max[2] - 0.5) { p.x = x; p.y = y; p.z = z; }
    }
  }
}
