// First-person gun + my own character's arms, drawn in its own scene on top of the world (so it never clips into walls).
// When a wall or a player is right in front (near = 0..1) the gun is pulled back and raised, as the others see it too.
// guns.js moves the gun's parts, rig.js puts both hands on it; this file only moves the whole gun around the screen.
// ADS: the gun moves so that its sight point is exactly at the screen centre.
import * as THREE from 'three';
import { settings } from './settings.js';
import { Gun } from './guns.js';
import { Rig } from './rig.js';

// where the grip sits on the screen (metres from the eye) and how strongly the gun jumps when fired
const LOOK = {
  rifle: { hip: [0.16, -0.195, -0.3], kick: 0.45, max: 1.0 },
  smg: { hip: [0.16, -0.195, -0.3], kick: 0.22, max: 0.5 },
  shotgun: { hip: [0.16, -0.195, -0.3], kick: 1.5, max: 1.6 },
  sniper: { hip: [0.16, -0.2, -0.28], kick: 1.8, max: 1.9 },
  pistol: { hip: [0.12, -0.165, -0.38], kick: 0.9, max: 1.3 },
  ak: { hip: [0.16, -0.2, -0.3], kick: 0.6, max: 1.2 },
  burst: { hip: [0.16, -0.2, -0.26], kick: 0.4, max: 0.9 },
  heavy: { hip: [0.16, -0.2, -0.3], kick: 0.32, max: 0.7 },
  sawed: { hip: [0.15, -0.19, -0.32], kick: 1.7, max: 1.8 },
  dmr: { hip: [0.16, -0.2, -0.28], kick: 1.0, max: 1.4 },
  revolver: { hip: [0.12, -0.17, -0.38], kick: 1.6, max: 1.7 },
};
const LONG = { hip: [0.17, -0.27, -0.46], kick: 0, max: 0 }, SHORT = { hip: [0.17, -0.2, -0.42], kick: 0, max: 0 }; // melee weapons
const ease = x => x * x * (3 - 2 * x), clamp01 = x => Math.max(0, Math.min(1, x));

export class ViewModel {
  constructor(aspect) {
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.01, 10); // fixed FOV: the gun does not zoom with the world camera
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7f66, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 1.8); dl.position.set(-1, 2, 1.5); this.scene.add(dl);
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.body = new THREE.Group(); this.root.add(this.body); // carries the arms; the shoulders stay behind the camera
    this.gun = null; this.rig = null; this.key = '';
    this.dot = new THREE.Mesh(new THREE.SphereGeometry(0.0016, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2a2a, depthTest: false, transparent: true })); // red aiming dot
    this.dot.position.z = -0.4; this.dot.renderOrder = 10; this.scene.add(this.dot);
    this.lagX = 0; this.lagY = 0; this.dip = 0; this.dipV = 0; this.wasG = true; this.fallV = 0; // gun trails behind quick turns, dips on landing
    this.visible = false; this.scoped = false; this.kick = 0; this.draw_ = null; this.bob = 0; this.time = 0; this.slideCur = 0; this.ads = 0; this.near = 0;
  }
  setWeapon(id) { if (this.gun) this.root.remove(this.gun.group); this.gun = new Gun(id); this.look = LOOK[id] || (this.gun.def.melee ? (this.gun.def.short ? SHORT : LONG) : LOOK.rifle); this.root.add(this.gun.group); this.kick = 0; }
  async setSkin(skin, team) { // my own sleeves
    const key = skin + team; if (key === this.key) return; this.key = key;
    const rig = await Rig.create(skin, team, true); if (this.key !== key) return;
    if (this.rig) this.body.remove(this.rig.model);
    this.rig = rig; rig.model.rotation.y = Math.PI; this.body.add(rig.model);
  }
  resize(aspect) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }
  // --- events from the network layer ---
  draw(dur = 0.45) { this.gun.stopReload(); this.draw_ = { t: 0, dur }; } // raise after spawning or changing gun
  throwKunai() { this.gun.throwKunai(); }
  toss() { this.tossT = 0; } // the gun dips for a moment while the hand uses a power
  startReload(dur) { this.draw_ = null; this.gun.startReload(dur); }
  stopReload() { this.gun.stopReload(); }
  fire() { this.kick = Math.min(this.look.max, this.kick + this.look.kick); this.gun.fire(1 - 0.65 * this.ads); } // small flash when aimed so it does not hide the target
  muzzleWorld(mainCamera, out) { // where tracers should start (world space)
    this.scene.updateMatrixWorld(true);
    if (this.scoped) out.set(0, -0.06, -0.5); else this.gun.group.localToWorld(out.copy(this.gun.muzzle));
    return out.applyMatrix4(mainCamera.matrixWorld);
  }
  // --- per-frame animation ---
  update(dt, st) { // st: { moving, speed, grounded, sliding, crouching, ads (0..1), scope }
    if (!this.gun) return;
    this.time += dt; this.gun.update(dt);
    const r = this.gun.group, hip = this.look.hip, s = this.gun.sight;
    this.ads = ease(clamp01(st.ads)); this.scoped = !!st.scope && this.ads > 0.8; // through the scope the gun itself is hidden (see #scope in index.html)
    const a = this.ads, h = 1 - a; // h = how much "hip" is left (bob and sway fade out while aiming)
    let px = hip[0] * h - s.x * a, py = hip[1] * h - s.y * a, pz = hip[2] * h + (-s.z - this.gun.def.eyeDist) * a, rx = 0.03 * h, ry = 0.05 * h, rz = 0; // from the hip the barrel is turned a little towards the crosshair

    // idle breathing + walking bob
    px += Math.sin(this.time * 1.6) * 0.0015 * h; py += Math.sin(this.time * 1.3) * 0.0022 * h;
    if (settings.bob && st.moving && st.grounded && !st.sliding) {
      this.bob += dt * st.speed * 1.5;
      px += Math.cos(this.bob) * 0.006 * h; py += Math.abs(Math.sin(this.bob)) * 0.008 * h; rz += Math.cos(this.bob) * 0.01 * h;
    }
    if (!st.grounded) { py += 0.012 * h; rx += 0.03 * h; }
    if (st.yaw !== undefined) {
      const wrap = v => Math.atan2(Math.sin(v), Math.cos(v)), max = 0.05, ease = 1 - Math.exp(-11 * dt);
      if (this.py !== undefined) { this.lagX = Math.max(-max, Math.min(max, this.lagX + wrap(st.yaw - this.py) * 0.35)); this.lagY = Math.max(-max, Math.min(max, this.lagY + (st.pitch - this.pp) * 0.35)); }
      this.py = st.yaw; this.pp = st.pitch; this.lagX -= this.lagX * ease; this.lagY -= this.lagY * ease;
      if (settings.bob) { ry -= this.lagX * 0.9 * h; px += this.lagX * 0.35 * h; rx -= this.lagY * 0.9 * h; py -= this.lagY * 0.3 * h; rz -= this.lagX * 0.6 * h; }
      if (st.grounded && !this.wasG) this.dipV -= Math.min(1, -this.fallV * 0.09); this.wasG = st.grounded; this.fallV = st.vy;
      this.dipV += (-170 * this.dip - 20 * this.dipV) * dt; this.dip += this.dipV * dt; py += this.dip * h; rx += this.dip * 1.2 * h; // soft spring
    }

    // sliding: gun drops and cants sideways
    this.slideCur += ((st.sliding ? 1 : 0) - this.slideCur) * Math.min(1, dt * 12);
    const sc = this.slideCur; py += -0.02 * sc * h; rz += 0.22 * sc * h; rx += 0.06 * sc * h;

    this.near += ((st.near || 0) - this.near) * (1 - Math.exp(-14 * dt)); const nr = this.near * h; pz += 0.1 * nr; py -= 0.05 * nr; rx += 0.6 * nr;
    if (this.gun.swing_) { const M = this.gun.swing_; ry += M.turn * 0.12; rx -= M.dip * 0.25; } // the whole view of the arms goes along a little
    if (this.gun.throwing) { const q = this.gun.throwing; px += 0.03 * q; py -= 0.05 * q * h; rz -= 0.12 * q * h; } // the gun makes room for the throwing hand

    // recoil: gun jumps back and rotates up, then eases home (smaller while aimed)
    this.kick *= Math.exp(-(this.look.kick > 1 ? 7 : 14) * dt);
    const km = 1 - 0.6 * a; pz += this.kick * 0.04 * km; py += this.kick * 0.004 * h; rx += this.kick * 0.08 * km;

    // reload / pump / bolt: the gun leans so that you see the hands work
    const t = this.gun.tilt; rz += -0.45 * t; rx += 0.22 * t; ry += 0.12 * t; py += 0.02 * t * h; px += -0.03 * t * h;

    if (this.tossT < 0.4) { this.tossT += dt; const q = Math.sin(Math.min(1, this.tossT / 0.4) * Math.PI); py -= 0.07 * q; rx -= 0.18 * q; rz += 0.2 * q; }
    if (this.draw_) { // the gun rises from below after spawning
      const D = this.draw_; D.t += dt; const p = clamp01(D.t / D.dur), dip = 1 - ease(p);
      py += -0.3 * dip; rx += -0.7 * dip; rz += 0.25 * dip; if (p >= 1) this.draw_ = null;
    }
    r.position.set(px, py, pz); r.rotation.set(rx, ry, rz);
    this.root.visible = !this.scoped; this.dot.visible = !st.scope && a > 0.85; this.dot.material.opacity = clamp01((a - 0.85) / 0.1);
    if (this.rig && this.root.visible) {
      // the shoulders follow the gun a little: left shoulder forward, so the left hand reaches the barrel
      this.body.position.set(px * 0.75 - 0.02, -1.62 + (py + 0.17) * 0.5 - 0.07 * a, 0.02 + (pz + 0.27) * 0.6); this.body.rotation.y = -0.55; if (this.gun.swing_) { const M = this.gun.swing_; this.body.position.x += M.at.x * 0.5; this.body.position.z += Math.max(-0.07, M.at.z * 0.4); this.body.rotation.y += M.turn * 0.15; } // the shoulders go along with a hit
      this.root.updateMatrixWorld(true); this.rig.holdGun(this.gun);
    }
  }
}
