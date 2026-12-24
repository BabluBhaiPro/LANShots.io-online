// The geometry behind the powers, shared by the server (rules), the bots and the client (pictures). No three.js imports. Numbers: config.js, CONFIG.powers.
import { CONFIG } from './config.js';
const GRAV = 14, DT = 1 / 40;

// Where a kunai is t seconds after it was thrown from o in direction d (unit)
export const kunaiAt = (o, d, t) => { const K = CONFIG.kunai, s = K.speed * t; return { x: o.x + d.x * s, y: o.y + d.y * s - K.drop * t * t / 2, z: o.z + d.z * s }; };

// Flight of something thrown from o in direction d (unit): bounces off the map. Returns points [x, y, z], one every 0.1 s; the last one is where it goes off.
export function throwPath(map, o, d, { speed, fuse }) {
  const p = { ...o }, v = { x: d.x * speed, y: d.y * speed + 2.5, z: d.z * speed }, out = [[o.x, o.y, o.z]], n = Math.round(fuse / DT);
  for (let i = 1; i <= n; i++) {
    v.y -= GRAV * DT; let left = DT;
    for (let k = 0; k < 3 && left > 1e-5; k++) {
      const s = Math.hypot(v.x, v.y, v.z); if (s < 0.05) break;
      const u = { x: v.x / s, y: v.y / s, z: v.z / s }, h = map.raycast(p, u, s * left + 0.1), q = h < s * left + 0.1 ? map.hitNormal(u) : null, go = Math.max(0, q ? h - 0.1 : s * left);
      p.x += u.x * go; p.y += u.y * go; p.z += u.z * go; left -= go / s;
      if (!q) break;
      const w = v.x * q.x + v.y * q.y + v.z * q.z; v.x = (v.x - 1.5 * w * q.x) * 0.72; v.y = (v.y - 1.5 * w * q.y) * 0.72; v.z = (v.z - 1.5 * w * q.z) * 0.72;
    }
    p.x = Math.max(map.min[0] + 0.2, Math.min(map.max[0] - 0.2, p.x)); p.z = Math.max(map.min[2] + 0.2, Math.min(map.max[2] - 0.2, p.z)); p.y = Math.max(map.min[1], p.y);
    if (i % 4 === 0 || i === n) out.push([p.x, p.y, p.z]);
  }
  return out;
}
// Distance along the ray to a shield (an upright rectangle: x, y, z = middle of its lower edge), or Infinity.
export function shieldHit(s, o, d) {
  const nx = Math.sin(s.yaw), nz = Math.cos(s.yaw), k = d.x * nx + d.z * nz; if (Math.abs(k) < 1e-6) return Infinity;
  const t = ((s.x - o.x) * nx + (s.z - o.z) * nz) / k; if (t < 0) return Infinity;
  const y = o.y + d.y * t - s.y, side = (o.x + d.x * t - s.x) * nz - (o.z + d.z * t - s.z) * nx;
  return y >= 0 && y <= s.h && Math.abs(side) <= s.w / 2 ? t : Infinity;
}
// Does the line from a to b go through a smoke cloud (x, y, z = its middle)?
export function smokeBlocks(s, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, l = dx * dx + dy * dy + dz * dz, t = l ? Math.max(0, Math.min(1, ((s.x - a.x) * dx + (s.y - a.y) * dy + (s.z - a.z) * dz) / l)) : 0;
  return Math.hypot(a.x + dx * t - s.x, a.y + dy * t - s.y, a.z + dz * t - s.z) < s.r * 0.9;
}
