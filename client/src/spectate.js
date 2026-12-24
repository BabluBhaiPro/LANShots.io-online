// Watching somebody while I am dead. Whom: the enemy who killed me; in Bomb (one life per round) a living teammate.
// If that is not possible: a living teammate, then the killer, then nobody (the camera stays where I fell).
import { CONFIG } from './config.js';
const C = CONFIG.spectate, soft = (speed, dt) => 1 - Math.exp(-speed * dt);

export class Spectator {
  constructor() { this.stop(); }
  stop() { this.id = 0; this.wait = C.after; this.gone = 0; this.friends = []; this.fresh = true; }
  died(killer) { this.stop(); this.killer = killer; if (!killer) this.wait = 0; } // killer = player id, 0 = nobody
  // Every frame while I am dead. me = my line of the snapshot, team 0 = solo mode. Returns the id of the player to watch, 0 = nobody
  choose(dt, players, me, team, oneLife) {
    const living = id => players.some(p => p.id === id && p.alive);
    this.friends = team ? players.filter(p => p.alive && p.team === team && p.id !== me.id).map(p => p.id).sort((a, b) => a - b) : [];
    if (this.wait > 0) { this.wait -= dt; return 0; } // first I see myself fall
    if (this.id && living(this.id)) this.gone = 0;
    else if (this.id && (this.gone += dt) < C.stay && players.some(p => p.id === this.id && p.ig)) return this.id; // see how they fall, then go on
    else { const killer = living(this.killer) ? [this.killer] : []; this.watch((oneLife ? [...this.friends, ...killer] : [...killer, ...this.friends])[0] || 0); }
    return this.id;
  }
  watch(id) { this.id = id; this.gone = 0; this.fresh = true; }
  get canSwitch() { return this.friends.some(id => id !== this.id) && (this.friends.includes(this.id) || this.gone > 0); } // only between teammates
  next(step) { if (!this.canSwitch) return false; const L = this.friends, i = L.indexOf(this.id); this.watch(L[i < 0 ? 0 : (i + step + L.length) % L.length]); return true; }

  // Puts the camera behind the right shoulder of r (a player of remote.js), closer if a wall is in the way. Returns false if there is no room: then the body should be hidden
  view(r, cam, map, dt) {
    const p = r.root.position, y = p.y + C.up - 0.5 * r.crouch - 0.65 * r.slide, want = Math.max(-0.9, Math.min(0.6, r.pitch * 0.6 - 0.27));
    if (this.fresh || Math.abs(y - this.y) > 2) { this.yaw = r.yaw; this.pitch = want; this.y = y; this.d = C.back; this.fresh = false; }
    if (r.alive) { this.yaw += Math.atan2(Math.sin(r.yaw - this.yaw), Math.cos(r.yaw - this.yaw)) * soft(12, dt); this.pitch += (want - this.pitch) * soft(8, dt); }
    this.y += (y - this.y) * soft(16, dt);
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), cp = Math.cos(this.pitch), o = { x: p.x, y: this.y, z: p.z }, right = { x: c, y: 0, z: -s }, back = { x: s * cp, y: -Math.sin(this.pitch), z: c * cp };
    const side = Math.max(0, Math.min(C.side, map.raycast(o, right, C.side + 0.25) - 0.25)); o.x += right.x * side; o.z += right.z * side;
    const free = Math.max(0, Math.min(C.back, map.raycast(o, back, C.back + 0.3) - 0.3)); this.d = free < this.d ? free : this.d + (free - this.d) * soft(5, dt);
    cam.position.set(o.x + back.x * this.d, o.y + back.y * this.d, o.z + back.z * this.d); cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    return this.d > 0.8;
  }
}
