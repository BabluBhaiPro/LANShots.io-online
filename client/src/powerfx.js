// What the powers look like: things that fly, smoke clouds, shields, explosions and scan waves. What they DO is decided by the server (server/powers.js).
import * as THREE from 'three';
import { CONFIG } from './config.js';
import { kunaiAt } from './powers.js';
import { Gun, lieFlat } from './guns.js';

const BALL = { smoke: 0xb8c0d0, flash: 0xffffff, boom: 0x2b3a2b }, up = new THREE.Vector3(0, 1, 0), V = new THREE.Vector3();
const puff = new THREE.IcosahedronGeometry(1, 1), ball = new THREE.IcosahedronGeometry(0.11, 1), ring = new THREE.RingGeometry(0.94, 1, 48);

export class PowerFx {
  constructor(scene, fx) { this.scene = scene; this.fx = fx; this.zones = new Map(); this.flying = []; this.waves = []; this.kunais = []; this.onStick = () => {}; }
  clear() { for (const k of this.kunais) this.scene.remove(k.o); this.kunais = []; for (const z of this.zones.values()) this.drop(z.o); for (const f of this.flying) this.drop(f.o); for (const w of this.waves) this.drop(w.o); this.zones.clear(); this.flying = []; this.waves = []; }
  drop(o) { this.scene.remove(o); o.traverse(q => { if (q.isMesh || q.isLineSegments) { if (q.userData.own) q.geometry.dispose(); q.material.dispose(); if (q.isInstancedMesh) q.dispose(); } }); }

  apply(list) { // smoke and shields from the snapshot
    const seen = new Set();
    for (const z of list || []) { seen.add(z.id); let e = this.zones.get(z.id); if (!e) { e = { ...z, t: 0, o: z.k === 'smoke' ? this.cloud(z) : this.wall(z) }; this.zones.set(z.id, e); this.scene.add(e.o); } if (e.hp !== z.hp) e.hit = 1; e.hp = z.hp; }
    for (const [id, e] of this.zones) if (!seen.has(id) && !e.end) { e.end = 0.001; if (e.k === 'shield') this.fx.burst(V.set(e.x, e.y + 1, e.z).clone(), up, 24, 0x7fd4ff, 3, 0.06, 0.6); }
  }
  cloud(z) { // many round pieces around a big one: nothing shows through
    const n = 30, m = new THREE.InstancedMesh(puff, new THREE.MeshLambertMaterial({ color: 0xc3cad8, flatShading: true, side: THREE.DoubleSide }), n), M = new THREE.Matrix4(), q = new THREE.Quaternion(), g = new THREE.Group();
    for (let i = 0; i < n; i++) {
      const y = 1 - 2 * (i + 0.5) / n, a = i * 2.39996, s = Math.sqrt(1 - y * y), big = i === 0, r = big ? z.r * 0.8 : z.r * (0.3 + Math.random() * 0.12);
      m.setMatrixAt(i, M.compose(big ? V.set(0, 0, 0) : V.set(Math.cos(a) * s, y, Math.sin(a) * s).multiplyScalar(z.r * 0.66), q.setFromEuler(new THREE.Euler(i, i * 2, 0)), new THREE.Vector3(r, r, r)));
    }
    m.frustumCulled = false; g.add(m); g.position.set(z.x, z.y, z.z); return g;
  }
  wall(z) {
    const g = new THREE.Group(), geo = new THREE.PlaneGeometry(z.w, z.h, 6, 3).translate(0, z.h / 2, 0), p = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x55b8ff, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false }));
    const w = new THREE.LineSegments(new THREE.WireframeGeometry(geo), new THREE.LineBasicMaterial({ color: 0xbfe8ff, transparent: true, opacity: 0.55 })); p.userData.own = w.userData.own = true; g.add(p, w); g.position.set(z.x, z.y, z.z); g.rotation.y = z.yaw; return g;
  }
  throw(k, path) { const o = new THREE.Mesh(ball, new THREE.MeshLambertMaterial({ color: BALL[k] || 0xffffff, emissive: k === 'flash' ? 0x888866 : 0 })); o.castShadow = true; this.scene.add(o); this.flying.push({ o, path, t: 0 }); }
  // A kunai flies the same way as on the server. from = the hand it leaves (it looks as if it starts there), map = what it can stick in
  kunai(m, from, map) {
    const o = new THREE.Group(), g = (this.kunaiModel ||= new Gun('kunai').group).clone(); g.rotation.x = lieFlat('kunai'); g.scale.setScalar(1.3); o.add(g); o.visible = false; this.scene.add(o); // a bit bigger than in the hand: easier to see
    const s = { x: m.o[0], y: m.o[1], z: m.o[2] }; this.kunais.push({ n: m.n, o, s, d: { x: m.d[0], y: m.d[1], z: m.d[2] }, off: new THREE.Vector3(from.x - s.x, from.y - s.y, from.z - s.z), map, t: 0, stuck: 0 });
  }
  kunaiHit(m) { const k = this.kunais.find(q => q.n === m.n); if (k) { this.scene.remove(k.o); this.kunais = this.kunais.filter(q => q !== k); } this.fx.burst(new THREE.Vector3(m.x, m.y, m.z), up, 8, 0xffd21f, 2.6, 0.035, 0.35); }
  flyKunai(k, dt) { // returns false when it is gone
    if (k.stuck) { k.stuck -= dt; if (k.stuck < 0.3) k.o.scale.setScalar(Math.max(0.01, k.stuck / 0.3)); if (k.stuck > 0) return true; this.scene.remove(k.o); return false; }
    const a = kunaiAt(k.s, k.d, k.t); k.t += dt; const b = kunaiAt(k.s, k.d, k.t), l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) || 1e-6, d = { x: (b.x - a.x) / l, y: (b.y - a.y) / l, z: (b.z - a.z) / l }, h = k.map.raycast(a, d, l), left = Math.max(0, 1 - k.t / 0.22) ** 2;
    k.o.visible = k.t > 0.045; const go = Math.min(h, l); k.o.position.set(a.x + d.x * go, a.y + d.y * go, a.z + d.z * go);
    if (h < l) { k.o.position.addScaledVector(V.set(d.x, d.y, d.z), -0.12); k.stuck = CONFIG.kunai.stay; k.o.lookAt(V.copy(k.o.position).sub(up.clone().set(d.x, d.y, d.z))); this.onStick(k.o.position); return true; }
    k.o.lookAt(V.copy(k.o.position).sub(new THREE.Vector3(d.x, d.y, d.z))); k.o.rotateZ(k.t * 16); k.o.position.addScaledVector(k.off, left); // it turns around its own axis
    if (k.t < CONFIG.kunai.life) return true; this.scene.remove(k.o); return false;
  }
  wave(p, r, color, life = 0.8, flat = true) { // a ring that grows over the floor, or a ball of light
    const o = new THREE.Mesh(flat ? ring : puff, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })); if (flat) o.rotation.x = -Math.PI / 2; o.position.set(p.x, p.y + (flat ? 0.15 : 0), p.z); o.scale.setScalar(0.01); this.scene.add(o); this.waves.push({ o, r, life, t: 0 });
  }
  burst(k, p) { // a flash or a grenade goes off
    const at = new THREE.Vector3(p.x, p.y, p.z);
    if (k === 'flash') { this.wave(at, 1.6, 0xffffff, 0.25, false); this.fx.burst(at, up, 14, 0xffffff, 5, 0.04, 0.35); }
    else { this.wave(at, 3.2, 0xffb040, 0.28, false); this.wave(at, 5.5, 0xffd9a0, 0.45); this.fx.burst(at, up, 26, 0xff8a20, 8, 0.12, 0.6); this.fx.burst(at, up, 22, 0x4a4a4a, 5, 0.16, 1); }
  }
  inside(c) { let k = 0; for (const z of this.zones.values()) if (z.k === 'smoke' && !z.end) k = Math.max(k, Math.min(1, z.t * 4) * Math.max(0, Math.min(1, (z.r * 0.95 - Math.hypot(c.x - z.x, c.y - z.y, c.z - z.z)) / 0.5))); return k; } // 0..1 how deep a point is in smoke
  update(dt) {
    if (this.kunais.length) this.kunais = this.kunais.filter(k => this.flyKunai(k, dt));
    for (const [id, z] of this.zones) {
      z.t += dt; if (z.end) { z.end += dt; if (z.end > 0.6 || z.k === 'shield') { this.drop(z.o); this.zones.delete(id); continue; } }
      const s = Math.min(1, z.t / 0.35), k = (1 - (1 - s) ** 3) * (z.end ? 1 - z.end / 0.6 : 1);
      if (z.k === 'smoke') { z.o.scale.setScalar(Math.max(0.01, k)); z.o.rotation.y += dt * 0.12; }
      else { z.o.scale.set(1, Math.max(0.01, k), 1); z.hit = Math.max(0, (z.hit || 0) - dt * 5); z.o.children[0].material.opacity = 0.14 + 0.2 * z.hp + 0.3 * z.hit; }
    }
    this.flying = this.flying.filter(f => { f.t += dt * 10; const i = Math.floor(f.t), a = f.path[i], b = f.path[i + 1]; if (!b) { this.drop(f.o); return false; } const k = f.t - i; f.o.position.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k); f.o.rotation.x += dt * 9; return true; });
    this.waves = this.waves.filter(w => { w.t += dt; const k = w.t / w.life; if (k >= 1) { this.drop(w.o); return false; } w.o.scale.setScalar(w.r * (1 - (1 - k) ** 2)); w.o.material.opacity = 0.8 * (1 - k); return true; });
  }
}
