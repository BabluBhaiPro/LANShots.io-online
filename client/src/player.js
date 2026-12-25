// My own player: mouse look, recoil, walking, jumping, sliding, crouching, jump pads and the camera.
import * as THREE from 'three';
import { settings } from './settings.js';
import { CONFIG, weaponOf } from './config.js';

const PL = CONFIG.player, SL = PL.slide, CR = PL.crouch, RAD = Math.PI / 180;
const ease = x => x * x * (3 - 2 * x);

export class Player {
  constructor(camera, map) {
    this.cam = camera; this.map = map;
    this.pos = new THREE.Vector3(); this.vy = 0; this.yaw = 0; this.pitch = 0;
    this.onGround = false; this.keys = {}; this.h = PL.height; this.eye = PL.eye;
    this.moving = false; this.speed = 0; this.padded = false; this.slope = 1; // 1 = flat ground, smaller = steeper
    this.weapon = weaponOf(CONFIG.defaultWeapon); this.ad = this.weapon.ads;
    // recoil: recWant = where the kicks have pushed the aim, rec = the smoothed value that is really added to the aim (radians)
    this.recWant = { p: 0, y: 0 }; this.rec = { p: 0, y: 0 }; this.sinceShot = 9;
    this.dead = false; this.deadT = 0;    // death camera
    this.sliding = false; this.slideT = 0; this.slideDir = { x: 0, z: 0 }; this.slideCd = 0; this.shiftPrev = false;
    this.crouching = false;
    this.adsWant = false; this.adsAmt = 0; // adsWant is set by main.js (mouse), adsAmt animates 0 -> 1
    this.assistSlow = 1; this.mouseT = 9;  // aim assist: slows the mouse on a target / seconds since the mouse last moved
    this.others = [];                      // feet of the other living players (main.js): nobody can stand inside somebody else
    this.dashT = 0; this.dashDir = { x: 0, z: 0 }; // power "Dash"
    addEventListener('blur', () => { this.keys = {}; }); // keys = { forward, back, left, right, jump, slide }, set by main.js (keyboard) and touch.js
    addEventListener('mousemove', e => { if (document.pointerLockElement) this.look(e.movementX, e.movementY, settings.sens, settings.adsSens); });
    this.stick = null; // touch joystick (touch.js): { x, y = direction, n = 0..1 how far }
  }
  look(mx, my, sens, adsSens) { // mouse or finger moved by mx, my pixels
    if (this.dead) return;
    const ads = adsSens * (this.weapon.scope ? 0.45 : 1); // slower through the scope
    const s = 0.002 * (sens + (ads - sens) * ease(this.adsAmt)) * this.assistSlow;
    this.mouseT = 0; this.yaw -= mx * s;
    let dy = -my * s * (settings.invertY ? -1 : 1);
    if (dy < 0 && this.recWant.p > 0) { // pulling down first cancels the recoil, so the aim does not sink below the target afterwards
      const used = Math.min(-dy, this.recWant.p); this.recWant.p -= used; this.rec.p = Math.max(0, this.rec.p - used); dy += used;
    }
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + dy));
  }
  setWeapon(w) { this.weapon = w; this.ad = w.ads; }
  spawn(p) {
    this.pos.set(p.x, p.y || 0, p.z); this.vy = 0; this.yaw = Math.atan2(p.x, p.z); this.pitch = 0; this.dead = false; this.deadT = 0; // face the map centre
    this.recWant = { p: 0, y: 0 }; this.rec = { p: 0, y: 0 };
    this.sliding = this.crouching = false; this.slideCd = this.dashT = 0; this.adsAmt = 0; this.eye = PL.eye; this.h = PL.height;
  }
  kick() { // one shot: the aim really moves. The closer to the limit (recoil.max), the smaller each further kick.
    const R = this.weapon.recoil, m = 1 + (this.ad.recoilMult - 1) * ease(this.adsAmt), max = R.max * RAD, w = this.recWant;
    const room = Math.max(0, 1 - w.p / max);
    w.p = Math.min(max, w.p + R.up * RAD * m * Math.min(1, 0.25 + room));
    w.y = Math.max(-max / 3, Math.min(max / 3, w.y + R.side * RAD * m * (Math.random() * 2 - 1)));
    this.sinceShot = 0;
  }
  updateRecoil(dt) {
    const R = this.weapon.recoil, w = this.recWant; this.sinceShot += dt;
    if (this.sinceShot > Math.min(0.12, 70 / this.weapon.rpm)) { const k = Math.exp(-R.recover * dt); w.p *= k; w.y *= k; } // back down once you stop shooting
    const f = 1 - Math.exp(-28 * dt); this.rec.p += (w.p - this.rec.p) * f; this.rec.y += (w.y - this.rec.y) * f;
  }
  get aimPitch() { return Math.max(-1.55, Math.min(1.55, this.pitch + this.rec.p)); }
  get aimYaw() { return this.yaw + this.rec.y; }
  die() { this.dead = true; this.deadT = 0; this.sliding = this.crouching = false; this.adsWant = false; }
  aim(out) { // exact aim direction including recoil = the middle of the screen; this is what the server gets
    const p = this.aimPitch, y = this.aimYaw, cp = Math.cos(p);
    return out.set(-Math.sin(y) * cp, Math.sin(p), -Math.cos(y) * cp);
  }
  dash(speed, time) { // burst in the direction you walk (or look, if you stand still)
    const w = this.wish(); this.dashDir = w.wants ? { x: w.x, z: w.z } : { x: -Math.sin(this.yaw), z: -Math.cos(this.yaw) };
    this.dashT = time; this.dashSpeed = speed; this.vy = Math.max(0, this.vy); this.endSlide(); this.crouching = false;
  }
  wish() { // the direction the keys or the joystick ask for (unit vector on the floor)
    const k = this.keys, st = this.stick, f = st ? -st.y : (k.forward ? 1 : 0) - (k.back ? 1 : 0), s = st ? st.x : (k.right ? 1 : 0) - (k.left ? 1 : 0);
    if (!f && !s) return { x: 0, z: 0, wants: false };
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), x = -sin * f + cos * s, z = -cos * f - sin * s, l = Math.hypot(x, z); return { x: x / l, z: z / l, wants: true };
  }
  get slideReady() { return this.slideCd <= 0 && !this.sliding; }
  endSlide() { if (this.sliding) { this.sliding = false; this.slideCd = SL.cooldown; } }

  update(dt) {
    const k = this.keys, st = this.stick, { x: wx, z: wz, wants } = this.wish();

    // ---- Shift: slide while running, crouch (hold) while standing still ----
    this.slideCd = Math.max(0, this.slideCd - dt);
    const shift = !!k.slide;
    if (shift && !this.shiftPrev && !this.sliding && !this.crouching && this.slideCd <= 0 && this.onGround && wants && this.speed >= SL.minSpeed) {
      this.sliding = true; this.slideT = 0; this.slideDir = { x: wx, z: wz };
    }
    this.shiftPrev = shift;
    if (this.sliding) { this.slideT += dt; if (this.slideT >= SL.time) this.endSlide(); }
    if (shift && !this.sliding && !wants && this.onGround) this.crouching = true;
    if (this.crouching && (!shift || this.sliding)) this.crouching = false;
    // body height: standing up again needs free space above the head
    const want = this.sliding ? SL.height : this.crouching ? CR.height : PL.height;
    if (want <= this.h || this.map.isFree(this.pos, PL.radius - 0.02, want)) this.h = want;
    else if (!this.sliding) this.crouching = true; // something low is above us: stay crouched

    let vx = 0, vz = 0;
    if (this.sliding) { const v = SL.speed + (SL.endSpeed - SL.speed) * ease(Math.min(1, this.slideT / SL.time)); vx = this.slideDir.x * v; vz = this.slideDir.z * v; }
    else if (wants) { const v = (this.crouching ? CR.speed : PL.walkSpeed) * (1 + (this.ad.speedMult - 1) * ease(this.adsAmt)) * (st ? st.n : 1); vx = wx * v; vz = wz * v; }

    if (this.dashT > 0) { this.dashT -= dt; const v = this.dashSpeed; vx = this.dashDir.x * v; vz = this.dashDir.z * v; if (this.vy < 0) this.vy = 0; }
    if (k.jump && this.onGround && !(this.crouching && !shift)) { this.vy = PL.jumpSpeed; this.onGround = false; this.endSlide(); this.crouching = false; } // jumping cancels a slide
    this.padded = false;
    if (this.vy <= 1 && this.map.padAt(this.pos)) { this.vy = PL.padSpeed; this.onGround = false; this.endSlide(); this.padded = true; }

    // ---- move in small steps so that nothing is skipped, even at a low frame rate ----
    if (this.onGround && this.slope < 0.999) { const s = this.slope; vx *= s; vz *= s; } // on a slope the speed along the surface stays the same
    this.fallV = this.vy; const wasG = this.onGround;
    const x0 = this.pos.x, z0 = this.pos.z, n = Math.max(1, Math.ceil(Math.max(Math.hypot(vx, vz), Math.abs(this.vy) + PL.gravity * dt) * dt / 0.12)), h = dt / n;
    for (let i = 0; i < n; i++) this.step(vx, vz, h);
    this.makeRoom(dt);
    this.speed = dt > 0 ? Math.hypot(this.pos.x - x0, this.pos.z - z0) / dt : 0;
    this.moving = this.speed > 0.5; if (this.onGround && !wasG && this.fallV < -4) this.land = Math.min(0.16, -this.fallV * 0.011); // the camera sinks a little when landing
    if (this.sliding && this.slideT > 0.1 && this.speed < 1) this.endSlide(); // ran into a wall
  }
  makeRoom(dt) { // softly pushed out of other players; the map always wins, so nobody is pushed into a wall
    const p = this.pos; let moved = false;
    for (const q of this.others) {
      const dx = p.x - q.x, dz = p.z - q.z, l = Math.hypot(dx, dz), deep = PL.personal - l; if (deep <= 0 || Math.abs(p.y - q.y) > 1.5) continue;
      const k = deep * Math.min(1, dt * 16), a = l > 0.01 ? [dx / l, dz / l] : [Math.cos(this.yaw), -Math.sin(this.yaw)]; p.x += a[0] * k; p.z += a[1] * k; moved = true;
    }
    if (moved) this.map.collide(p, PL.radius, this.h);
  }
  step(vx, vz, dt) {
    const p = this.pos, m = this.map, r = PL.radius, was = this.onGround, x0 = p.x, y0 = p.y, z0 = p.z, dist = Math.hypot(vx, vz) * dt;
    if (dist > 0) {
      p.x += vx * dt; p.z += vz * dt; m.collide(p, r, this.h);
      const done = ((p.x - x0) * vx + (p.z - z0) * vz) / (dist / dt);
      if (was && done < dist * 0.95) { // blocked: is it just a step? lift, move, put down again
        const q = { x: x0, y: y0 + PL.stepUp, z: z0 };
        if (m.isFree(q, r - 0.01, this.h)) {
          q.x += vx * dt; q.z += vz * dt; m.collide(q, r, this.h);
          const up = ((q.x - x0) * vx + (q.z - z0) * vz) / (dist / dt);
          const bx = x0 + vx * dt - p.x, bz = z0 + vz * dt - p.z, k = (r + 0.04) / (Math.hypot(bx, bz) || 1), down = m.raycast({ x: q.x + bx * k, y: q.y + 0.1, z: q.z + bz * k }, { x: 0, y: -1, z: 0 }, PL.stepUp + 0.6); // how high is the thing that is in the way, just in front of the body?
          const top = q.y + 0.1 - down;
          const floor = y0 + 0.1 - m.raycast({ x: x0, y: y0 + 0.1, z: z0 }, { x: 0, y: -1, z: 0 }, 0.6); // below me: I may already be halfway up the edge
          if (up > done + dist * 0.05 && top > Math.min(y0, floor) + 0.02 && top <= y0 + PL.stepUp + 0.02) { p.x = q.x; p.z = q.z; p.y = Math.max(q.y - PL.stepUp, top); m.collide(p, r, this.h); this.lift = Math.min(0.5, (this.lift || 0) + Math.max(0, p.y - y0)); }
        }
      }
      if (this.vy <= 0 && p.y > y0 + PL.stepUp + 0.05) p.y = y0;
    }
    this.vy -= PL.gravity * dt; p.y += this.vy * dt;
    let c = m.collide(p, r, this.h);
    if (!c.ground && was && this.vy <= 0) { // walking down a ramp or a step: stay on the ground instead of hopping
      const { x, y, z } = p; p.y -= 0.25; c = m.collide(p, r, this.h); if (!c.ground || (p.x - x) * vx + (p.z - z) * vz < -0.004 * Math.hypot(vx, vz)) { Object.assign(p, { x, y, z }); c = { ground: false }; } // pushed back: I am just on my way up a step
    }
    this.onGround = c.ground && this.vy <= 0.01; if (this.onGround) this.vy = 0; this.slope += ((c.ny || 1) - this.slope) * Math.min(1, dt * 15);
    if (c.ceil && this.vy > 0) this.vy = 0;
    // edge of the map (invisible wall) and a safety net below it
    p.x = Math.max(m.min[0] + r, Math.min(m.max[0] - r, p.x)); p.z = Math.max(m.min[2] + r, Math.min(m.max[2] - r, p.z));
    if (p.y < m.min[1] - 3) { p.y = m.max[1] + 1; this.vy = 0; }
  }
  applyCamera(dt = 0) {
    const step = dt / this.ad.time;
    this.adsAmt = Math.max(0, Math.min(1, this.adsAmt + (this.adsWant && !this.dead ? step : -step)));
    this.eye += ((this.sliding ? SL.eye : this.crouching ? CR.eye : PL.eye) - this.eye) * Math.min(1, dt * 16);
    this.updateRecoil(dt); this.mouseT += dt;
    this.land = (this.land || 0) * Math.exp(-9 * dt); this.sink = (this.sink || 0) + (this.land - (this.sink || 0)) * Math.min(1, dt * 22);
    this.lift = (this.lift || 0) * Math.exp(-13 * dt); // on a step the camera glides up instead of jumping
    let y = this.pos.y + this.eye - this.sink - this.lift, roll = this.sliding ? 0.035 : 0, pitch = this.aimPitch;
    if (this.dead) { // fall to the floor and roll over
      this.deadT += dt; const q = Math.min(1, this.deadT / 0.6), e = q * q * (3 - 2 * q);
      y = this.pos.y + this.eye - 1.25 * e; roll = 1.1 * e; pitch = Math.max(-1.2, this.pitch - 0.5 * e);
    }
    this.cam.position.set(this.pos.x, y, this.pos.z);
    this.cam.rotation.set(pitch, this.aimYaw, roll, 'YXZ');
  }
}
