// Computer players. A bot is a normal player inside the server without a browser: it uses the same guns, damage and rules as everybody else.
// Every tick: look for a visible enemy -> turn towards it (with aim errors) -> shoot in bursts; otherwise walk along a path.
// A few times per second: think. Hurt, out of bullets, or a grenade next to me: go to a place that the enemy cannot see (a "spot"). In a fight near a corner or
// a low wall: go behind it now and then (a "peek"). No enemy: walk with a friend, help a friend who is fighting, or go looking.
import { CONFIG, WEAPON_IDS, MELEE_IDS, POWER_IDS, weaponOf } from '../client/src/config.js';
import { Nav, flight, flyPoint } from './nav.js';

const P = CONFIG.player, RAD = Math.PI / 180, rnd = (a, b) => a + Math.random() * (b - a), wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
// distance (m) each gun likes, and how often it fires one after the other at that distance
const LIKES = { rifle: 14, smg: 8, shotgun: 4, sniper: 28, pistol: 10, ak: 14, burst: 17, heavy: 10, sawed: 3, dmr: 24, revolver: 11 };
const navs = new WeakMap(); // map -> walking map, shared by all rooms

export class Bots {
  // game: { map, players (Map), isEnemy(a, b), fire(p, msg, now), reload(p, now), respawn(p), skill(), goal(p) = where the game mode wants somebody, grenades() = thrown and not gone off yet }
  constructor(game) { this.G = game; }
  get nav() { const m = this.G.map(); let n = navs.get(m); if (!n) navs.set(m, n = new Nav(m)); return n; } // worked out once per map, the first time bots are used on it
  static brain() { return { path: null, step: 0, foe: null, sawAt: 0, nextLook: 0, err: { x: 0, y: 0 }, errAt: 0, burstEnd: 0, pauseEnd: 0, spawnWait: 0, side: 1, sideAt: 0, repath: 0, hunt: null, fly: null,
    think: 0, spot: null, peek: null, seen: null, low: rnd(35, 60), gaveUp: 0, social: Math.random(), gaze: 0, gazeAt: 0, bang: 0, bumps: 0, push: 0, stood: 0, alone: 0 }; } // spot = where I hide, peek = the corner I use in this fight, seen = where the enemy was, low = health at which I run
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
  hurt(p, by, now) {
    const b = p.brain; if (!b || !by.alive) return; const K = this.G.skill(); b.seen = { x: by.x, y: by.y, z: by.z, at: now };
    if (!b.foe && !b.spot) { b.hunt = b.seen; b.repath = 0; } // shot from somewhere: go and look
    if (p.hp < b.low && !b.gaveUp) { b.gaveUp = 1; if (Math.random() < K.cover && Math.hypot(by.x - p.x, by.z - p.z) > 4.5) this.hide(p, b, by, 'hurt', 22, now); } // too close: running away does not help any more
  }
  // ---- cover ----
  hidden(at, eye, w) { // can the eye not see somebody on this square, even after moving w metres to the side? -> 2 = hidden, 1 = only when crouching, 0 = no
    const dx = at.x - eye.x, dz = at.z - eye.z, l = Math.hypot(dx, dz) || 1, map = this.G.map(), free = (k, h) => { const x = eye.x - dz / l * k, z = eye.z + dx / l * k, a = at.x - x, b = at.y + h - eye.y, c = at.z - z, r = Math.hypot(a, b, c) || 1; return map.raycast({ x, y: eye.y, z }, { x: a / r, y: b / r, z: c / r }, r) >= r - 0.05; };
    if (free(0, 0.95) || free(w, 0.95) || free(-w, 0.95)) return 0; return free(0, 1.5) || free(w, 1.5) || free(-w, 1.5) ? 1 : 2;
  }
  hiding(p, from, max, away = false, safe = 1e9) { // the nearest good hiding place, max metres to walk. from = the danger, away = better further away than near, safe = this far away from it is fine too
    const N = this.nav, a = N.nearest(p.x, p.z, p.y); if (a < 0) return null; const eye = { x: from.x, y: from.y + P.eye, z: from.z }, d0 = Math.hypot(p.x - from.x, p.z - from.z); let best = null, bs = 1e9, tries = 0;
    for (const [i, m] of N.around(a, max)) {
      if (m * (away ? 0.6 : 1) - (away ? 6 : 3) > bs || tries > 200) break; if (m > 5 && i % 2) continue; const q = N.pos[i], d = Math.hypot(q.x - from.x, q.z - from.z); if (d < Math.min(d0 - 1.5, 6)) continue; // never towards the enemy
      tries++; const h = d > safe ? 2 : this.hidden(q, eye, away ? 3 : 1); if (!h) continue; let s = away ? m * 0.6 + (h === 1 ? 3 : 0) - Math.min(6, (d - d0) * 0.6) : m + (h === 1 ? 0.7 : 0) - Math.min(3, (d - d0) * 0.3);
      for (const o of this.G.players.values()) if (o !== p && o.alive && Math.hypot(o.x - q.x, o.z - q.z) < 1.2) s += 6; // taken
      if (s < bs) { bs = s; best = { x: q.x, y: q.y, z: q.z, i, low: h === 1, walk: m }; }
    }
    return best;
  }
  hide(p, b, from, why, max, now, safe) {
    if (b.fly || (this.G.goal(p) || {}).busy) return false; const c = this.hiding(p, from, max, why === 'hurt', safe) || (why === 'hurt' && this.hiding(p, from, 9)); if (!c) return false;
    b.spot = { ...c, why, there: false, hp: rnd(55, 75), until: now + c.walk * 220 + (why === 'hurt' ? rnd(5000, 9000) : why === 'reload' ? 3500 : 1800) }; b.path = null; b.wait = 0; return true;
  }
  think(p, b, foe, K, W, now) {
    b.think = now + rnd(120, 220); if (p.hp > 70) b.gaveUp = 0; if (foe) b.seen = { x: foe.x, y: foe.y, z: foe.z, at: now };
    const s = b.spot, d = foe ? Math.hypot(foe.x - p.x, foe.z - p.z) : 99;
    for (const g of this.G.grenades()) if (g.at !== b.bang && this.G.isEnemy(g.by, p) && Math.hypot(g.end.x - p.x, g.end.z - p.z) < CONFIG.powers.list.boom.radius) { b.bang = g.at; if (Math.random() < K.cover && this.hide(p, b, { x: g.end.x, y: g.end.y - P.eye + 0.3, z: g.end.z }, 'bang', 7, now, CONFIG.powers.list.boom.radius + 0.5)) return; } // seen once: run or not
    if (s) { // time to come out again?
      if (foe && s.there && s.why === 'hurt' && d > 6 && p.hp < 60 && b.gaveUp < 3) { b.gaveUp++; b.foe = null; if (this.hide(p, b, foe, 'hurt', 22, now)) return; } // found: run once more
      const ready = s.why === 'hurt' ? p.hp >= s.hp : s.why === 'reload' ? p.st !== 'reloading' && p.mag > 0 : false;
      if (now > s.until || ready || (s.why === 'out' && s.there) || (foe && d < 5) || (foe && s.there && s.why === 'hurt' && p.st !== 'reloading')) {
        b.spot = null; b.path = null; if (s.why === 'peek' && b.peek && b.peek.left-- > 0) { b.spot = { ...b.peek.out, why: 'out', there: false, until: now + 1500 }; b.peek.next = now + rnd(1600, 3000); } // step out and shoot
        else if (!foe && s.why !== 'out' && b.seen && now - b.seen.at < 20000 && Math.random() < 0.7) { b.hunt = b.seen; b.repath = 0; }
      }
      return;
    }
    if (W.melee) return;
    if (p.st === 'reloading' && now - (b.seen ? b.seen.at : 0) < 2500 && b.noCover !== p.until) { b.noCover = p.until; if (d > 3.5 && Math.random() < K.cover && this.hide(p, b, foe || b.seen, 'reload', 9, now)) return; } // asked once per reload
    if (foe && d > 6 && p.st !== 'reloading') { // a corner or a low wall next to me?
      if (!b.peek || b.peek.foe !== foe.id) { const a = Math.random() < K.cover ? this.hiding(p, foe, 4.5) : null, o = this.nav.nearest(p.x, p.z, p.y); b.peek = { foe: foe.id, spot: a, out: o >= 0 ? { ...this.nav.point(o), i: o } : null, left: 2, next: now + rnd(1000, 2400) }; }
      else if (b.peek.spot && b.peek.out && b.peek.left > 0 && now > b.peek.next) { b.spot = { ...b.peek.spot, why: 'peek', there: false, until: now + b.peek.spot.walk * 220 + rnd(300, 900) }; b.path = null; }
    }
    if (!foe && !b.hunt && b.social < K.team && Math.random() < 0.15) for (const q of this.G.players.values()) if (q !== p && q.alive && q.brain && q.brain.foe && !this.G.isEnemy(p, q) && Math.hypot(q.x - p.x, q.z - p.z) < 18) { const e = q.brain.foe; b.hunt = { x: e.x, y: e.y, z: e.z }; b.repath = 0; break; } // a friend is fighting: help
  }
  friend(p) { // who do I walk with? Two bots with every person, the others in pairs (the first of a pair goes its own way)
    const team = [...this.G.players.values()].filter(q => q.name && q.team === p.team && (q.bot || q.inGame)), people = team.filter(q => !q.bot && q.alive), i = team.filter(q => q.bot).indexOf(p);
    const f = i < people.length * 2 ? people[i >> 1] : (i - people.length * 2) % 2 ? team.filter(q => q.bot)[i - 1] : null; return f && f.alive && !this.G.isEnemy(p, f) ? f : null;
  }
  lane(p, b, now) { // nothing to do: look where the view is long, a new direction every now and then
    if (now > b.gazeAt) { b.gazeAt = now + rnd(1000, 2600); let far = -1; for (let k = 0; k < 6; k++) { const y = Math.random() * Math.PI * 2, l = this.G.map().raycast({ x: p.x, y: p.y + P.eye, z: p.z }, { x: -Math.sin(y), y: 0, z: -Math.cos(y) }, 50); if (l > far) { far = l; b.gaze = y; } } }
    return b.gaze;
  }

  sees(p, q) {
    const ex = p.x, ey = p.y + (p.sl === 2 ? P.crouch.eye : P.eye), ez = p.z, S = q.sl === 1 ? P.slide : q.sl === 2 ? P.crouch : P;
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
    if (now >= b.think && !b.fly) this.think(p, b, b.foe, K, W, now);
    const foe = b.foe, runs = b.spot && !b.spot.there && (b.spot.why === 'hurt' || b.spot.why === 'bang'); if (p.pow.length) this.power(p, b, foe, now); let wantYaw = null, wantPitch = 0; // runs: do not look back, do not shoot
    if (foe && !runs) {
      const S = foe.sl === 1 ? P.slide : foe.sl === 2 ? P.crouch : P, dx = foe.x - p.x, dz = foe.z - p.z, d = Math.hypot(dx, dz), dy = foe.y + S.bodyY1 - 0.15 - (p.y + (p.sl === 2 ? P.crouch.eye : P.eye));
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
      p.ads = 0; if (p.mag < W.mag * (b.spot ? 0.7 : 0.5) && p.st === 'idle') this.G.reload(p, now);
    }
    this.move(p, b, foe, W, dt, now); if (!b.fly) this.apart(p, this.G.map());
    if (wantYaw === null) { // no enemy to look at: the way I go, or the place where the enemy must come from
      const s = b.seen, t = b.path && b.path[Math.min(b.step + 2, b.path.length - 1)], near = s && now - s.at < 12000;
      if (b.dir && t && !b.fly && Math.hypot(t.x - p.x, t.z - p.z) > 1) wantYaw = Math.atan2(p.x - t.x, p.z - t.z); else if (b.dir) wantYaw = Math.atan2(-b.dir.x, -b.dir.z);
      else if (near && b.spot) wantYaw = Math.atan2(p.x - s.x, p.z - s.z); else if (now < b.wait) wantYaw = this.lane(p, b, now);
    }
    if (wantYaw !== null) { const m = K.turn * RAD * dt, y = wrap(wantYaw - p.yaw), q = wantPitch - p.pitch, k = Math.min(1, 9 * dt); p.yaw += Math.max(-m, Math.min(m, y * (foe ? 1 : k))); p.pitch += Math.max(-m, Math.min(m, q * (foe ? 1 : k))); }
  }
  move(p, b, foe, W, dt, now) {
    b.dir = null; p.sl = 0;
    if (b.fly) { // in the air after a drop or a jump pad
      b.fly.t += dt; const f = b.fly, q = flyPoint(f, f.t); Object.assign(p, q); p.lastMove = now; p.air = true;
      const l = Math.hypot(f.b.x - f.a.x, f.b.z - f.a.z); if (l > 0.1) b.dir = { x: (f.b.x - f.a.x) / l, z: (f.b.z - f.a.z) / l };
      if (f.t >= f.T) { Object.assign(p, f.b); p.air = false; b.fly = null; } return;
    }
    let dx = 0, dz = 0, speed = P.walkSpeed * (b.spot && b.spot.why === 'hurt' ? 1 : 0.88); const map = this.G.map();
    const fd = foe ? Math.hypot(foe.x - p.x, foe.z - p.z) : 0, busy = foe && (this.G.goal(p) || {}).busy, chase = foe && (W.melee ? fd > 3 || Math.abs(foe.y - p.y) > 1 : now < b.push); // chase: with the bat, or when something is in the way, run to the enemy on the real paths
    if (busy !== b.busy) { b.busy = busy; b.path = null; }
    if (b.spot && !busy) { // on the way to a hiding place, or there
      const s = b.spot; if (s.there) { if (s.low || s.why === 'hurt' || s.why === 'reload') p.sl = 2; return this.keep(p, b, now); } // keep: counts as moving, so a bot in its hiding place does not shoot better than one that runs
      if (!b.path) { b.path = this.nav.path(this.nav.nearest(p.x, p.z, p.y), s.i); b.step = 1; if (!b.path) { b.spot = null; return; } }
      if (b.step >= b.path.length) { s.there = true; return; } const t = b.path[b.step]; if (t.vy !== undefined) { b.spot = b.path = null; return; }
      dx = t.x - p.x; dz = t.z - p.z; if (Math.hypot(dx, dz) < 0.35) { b.step++; return this.keep(p, b, now); }
    } else if (foe && !busy && !chase) { // fight: step left and right, come closer or back off to the distance the gun likes
      const fx = foe.x - p.x, fz = foe.z - p.z, d = Math.hypot(fx, fz) || 1, like = W.melee ? W.reach * 0.5 : LIKES[p.wid] || 12, go = d > like * 1.4 ? 0.9 : d < like * 0.45 ? -0.7 : 0;
      const s = b.side * (W.melee ? 0.25 : 1); dx = -fz / d * s + fx / d * go; dz = fx / d * s + fz / d * go; speed *= p.ads ? W.ads.speedMult : 0.85; b.path = null;
    } else {
      if (now < b.wait && !foe) return;
      if (!b.path || b.step >= b.path.length || now > b.repath) { // choose where to go: the place an enemy was last seen, or towards the nearest enemy, or anywhere
        let goal = -1, hold = 0; const g = this.G.goal(p), aim = g && (g.busy || Math.random() < 0.85), mate = !aim && !b.hunt && b.social < this.G.skill().team && now > b.alone ? this.friend(p) : null, long = LIKES[p.wid] > 20;
        if (chase) goal = this.nav.nearest(foe.x, foe.z, foe.y);
        else if (aim) goal = this.nav.nearest(g.x + rnd(-g.r, g.r), g.z + rnd(-g.r, g.r), g.y);
        else if (b.hunt) { goal = this.nav.nearest(b.hunt.x, b.hunt.z, b.hunt.y); b.hunt = null; }
        else if (mate) { // next to my friend, not on top of him. He stands: I stand too and look around
          const a = Math.random() * Math.PI * 2, r = rnd(2.5, 4.5), close = Math.hypot(mate.x - p.x, mate.z - p.z) < 6; if (close && now - mate.lastMove > 500) { const w = rnd(500, 1300); b.wait = now + w; b.path = null; if ((b.stood += w) > 4000) { b.stood = 0; b.alone = now + rnd(8000, 14000); } return; } // not for ever: after 4 s I go my own way for a while
          goal = this.nav.nearest(mate.x + Math.cos(a) * r, mate.z + Math.sin(a) * r, mate.y); hold = rnd(900, 1800);
        }
        else if (Math.random() < 0.6 * this.G.skill().smart) { let bd = 1e9; for (const q of this.G.players.values()) if (q.alive && this.G.isEnemy(p, q)) { const d = Math.hypot(q.x - p.x, q.z - p.z); if (d < bd) { bd = d; goal = this.nav.nearest(q.x + rnd(-6, 6), q.z + rnd(-6, 6), q.y); } } }
        b.path = this.nav.path(this.nav.nearest(p.x, p.z, p.y), goal >= 0 ? goal : Math.random() < (long ? 0.8 : 0.3) && this.nav.high.length ? this.nav.high[Math.floor(Math.random() * this.nav.high.length)] : this.nav.random()); b.step = 1; // no target: often a place with a view
        if (!b.path) return; if (aim && !chase && b.path.length < 2) b.wait = now + rnd(300, 900); // already there
        b.rest = long && goal < 0; b.repath = now + (hold ? hold : chase ? 700 : aim ? rnd(2500, 4000) : goal >= 0 ? rnd(5000, 9000) : Math.min(20000, b.path.length * 260)); // enough time to get there
      }
      const t = b.path[Math.min(b.step, b.path.length - 1)];
      if (t.vy !== undefined) { // over the edge, or up with the jump pad
        const f = flight({ x: p.x, y: p.y, z: p.z }, { x: t.x, y: t.y, z: t.z }, t.vy); b.step++; if (f) { f.t = 0; b.fly = f; } else b.path = null; return this.keep(p, b, now);
      }
      dx = t.x - p.x; dz = t.z - p.z;
      if (Math.hypot(dx, dz) < 0.45) { b.step++; if (b.rest && b.step >= b.path.length) { b.rest = false; b.wait = now + rnd(2500, 6000); } return this.keep(p, b, now); } // rest: a sniper stays for a while where the view is good
    }
    const l = Math.hypot(dx, dz); if (l < 0.01) return; dx /= l; dz /= l;
    const q = { x: p.x + dx * speed * dt, y: p.y, z: p.z + dz * speed * dt }, y = this.nav.tread(q.x, q.z, p.y + 1);
    if (y === null || Math.abs(y - p.y) > P.stepUp || q.x < map.min[0] + 0.5 || q.x > map.max[0] - 0.5 || q.z < map.min[2] + 0.5 || q.z > map.max[2] - 0.5) { // blocked
      if (foe && !b.path) { b.side = -b.side; b.sideAt = now + 600; if (++b.bumps > 2) { b.bumps = 0; b.push = now + rnd(900, 1800); } } // something on both sides: take a real way towards the enemy for a moment
      else if ((b.stuck = (b.stuck || 0) + 1) > 5) { b.stuck = 0; b.path = null; const i = this.nav.nearest(p.x, p.z, p.y); if (i >= 0) { const c = this.nav.point(i), f = flight({ x: p.x, y: p.y, z: p.z }, { x: c.x, y: Math.min(c.y, p.y), z: c.z }, 0); if (f) { f.t = 0; b.fly = f; } else Object.assign(p, c); } } // step back to the middle of the square
      return;
    }
    b.stuck = 0; if (b.bumps && Math.random() < dt) b.bumps--; p.x = q.x; p.y = y; p.z = q.z; this.keep(p, b, now); b.dir = { x: dx, z: dz };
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
