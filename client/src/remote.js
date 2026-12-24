// Other players: animated character (legs from the model's own run / walk / idle animations) holding a real gun (arms by IK, see rig.js),
// name tag, crouch and slide poses, death animation. Everything is smoothed toward the server snapshots.
// Enemy name tags are hidden by walls; only TEAMMATES' tags show through walls.
import * as THREE from 'three';
import { Gun } from './guns.js';
import { Rig, MODEL_SCALE } from './rig.js';
import { rayPlayer } from './combat.js';

const TAGCOL = ['#ffffff', '#ff8a8a', '#8ac0ff'];
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);
const MOVES = ['Idle_Gun', 'Run', 'Run_Back', 'Run_Left', 'Run_Right', 'Walk'];
const RUN_SPEED = 5.2, WALK_SPEED = 1.6; // m/s at which the animations' feet do not slip
const POSED = ['Body', 'Hips', 'Abdomen', 'Torso', 'Head', 'UpperArmL', 'LowerArmL', 'WristL', 'UpperArmR', 'LowerArmR', 'WristR', 'UpperLegL', 'LowerLegL', 'UpperLegR', 'LowerLegR', 'FootL', 'FootR'];

function nameTag(name, team) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = "800 38px 'Barlow Condensed', sans-serif"; g.textAlign = 'center'; g.lineWidth = 6;
  g.strokeStyle = '#0a1230'; g.fillStyle = TAGCOL[team] || '#fff';
  g.strokeText(name, 128, 44, 240); g.fillText(name, 128, 44, 240);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: true, depthWrite: false }));
  s.scale.set(1.6, 0.4, 1); s.position.y = 2.05;
  return s;
}
const body = new THREE.CapsuleGeometry(0.33, 1.05, 4, 10).translate(0, 0.86, 0), GLOW = new THREE.MeshBasicMaterial({ color: 0xff3b4e, transparent: true, opacity: 0.5, depthTest: false, depthWrite: false }); // an enemy found by "Scan"
const lerpA = (a, b, k) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * k;

export class Remotes {
  // world = solid map (for falling bodies and guns). onStep(remote, quiet) is called for every footstep, onFall(remote) when a body lands
  constructor(scene, world = null) { this.scene = scene; this.world = world; this.map = new Map(); this.me = null; this.clock = 0; this.onStep = this.onFall = () => {}; }
  // t = server time of this snapshot (seconds). myTeam 0 = everybody is an enemy (solo modes)
  apply(players, myId, myTeam, t = this.clock) {
    const seen = new Set();
    for (const q of players) {
      const p = myTeam ? q : { ...q, team: 0 };
      if (p.id === myId) continue;
      seen.add(p.id);
      let r = this.map.get(p.id);
      if (r && r.skin !== p.sk) { this.remove(p.id); r = null; }
      if (!r) { r = this.create(p); this.map.set(p.id, r); r.root.position.set(p.x, p.y, p.z); r.yaw = p.yaw; }
      if (p.alive) { r.buf.push({ t, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pt: p.pt || 0 }); if (r.buf.length > 12) r.buf.shift(); }
      if (r.team !== p.team) { r.team = p.team; if (r.rig) r.rig.paint(p.team); this.dropTag(r); r.tag = nameTag(p.name, p.team); r.root.add(r.tag); }
      if (r.wid !== p.w) { r.root.remove(r.gun.group); r.gun = new Gun(p.w); r.root.add(r.gun.group); r.wid = p.w; r.gunOnHand = null; } // they picked another gun
      r.sl = p.sl; r.tads = p.ads ? 1 : 0; r.ground = p.g !== 0;
      if (r.alive && !p.alive) r.deadT = p.ig ? 0 : 99; // (left the match: just disappear)                                              // alive -> dead: play the death animation
      if (!r.alive && p.alive) { r.deadT = -1; r.buf = r.buf.slice(-1); r.root.position.set(p.x, p.y, p.z); r.last.copy(r.root.position); r.yaw = p.yaw; r.vel.set(0, 0, 0); r.gun.stopReload(); r.gunOnHand = r.drop = r.fall = null; } // back in the game
      r.alive = p.alive; r.protect = !!p.sp;
      const friendly = !!myTeam && p.team === myTeam;
      r.tag.material.depthTest = !friendly; r.tag.renderOrder = friendly ? 999 : 0;
    }
    for (const id of this.map.keys()) if (!seen.has(id)) this.remove(id);
  }
  remove(id) { const r = this.map.get(id); if (r) { r.gone = true; this.dropTag(r); this.scene.remove(r.root); this.map.delete(id); } }
  dropTag(r) { r.root.remove(r.tag); r.tag.material.map.dispose(); r.tag.material.dispose(); }
  reveal(ids, ms) { for (const id of ids) { const r = this.map.get(id); if (!r) continue; if (!r.glow) { r.glow = new THREE.Mesh(body, GLOW); r.glow.renderOrder = 998; r.root.add(r.glow); } r.glowT = ms / 1000; } }
  weaponState(m) { const r = this.map.get(m.id); if (r) m.st === 'reloading' ? r.gun.startReload(m.dur || 1) : r.gun.stopReload(); }
  killed(id, dx, dz) { const r = this.map.get(id); if (r) r.fall = { x: dx, z: dz }; } // direction of the deadly shot
  threw(id) { const r = this.map.get(id); if (r) r.gun.throwKunai(); }
  fired(id) { const r = this.map.get(id); if (r) { r.gun.fire(1.4); r.kick = 1; } }
  muzzle(id, out) { const r = this.map.get(id); if (!r || !r.rig || !r.root.visible) return null; r.gun.group.updateWorldMatrix(true, false); return r.gun.group.localToWorld(out.copy(r.gun.muzzle)); }

  create(p) {
    const root = new THREE.Group(), gun = new Gun(p.w), tag = nameTag(p.name, p.team);
    root.add(gun.group, tag); root.visible = false; this.scene.add(root);
    const r = { root, gun, tag, id: p.id, buf: [], step: 0, drop: null, fall: null, wid: p.w, skin: p.sk, team: p.team, tpitch0: 0, last: new THREE.Vector3(p.x, p.y, p.z), vel: new THREE.Vector3(), yaw: p.yaw, tyaw: p.yaw, pitch: 0, tpitch: 0,
      alive: p.alive, deadT: p.alive ? -1 : 99, protect: false, ground: true, sl: 0, crouch: 0, slide: 0, ads: 0, tads: 0, kick: 0, rig: null, gunOnHand: null, w: {} };
    Rig.create(p.sk, p.team).then(rig => { // the model is loaded in the background the first time a skin appears
      if (r.gone) return;
      rig.model.scale.setScalar(MODEL_SCALE); rig.model.rotation.y = Math.PI; // the models look to +z, the game looks to -z
      root.add(rig.model); rig.paint(r.team); rig.model.traverse(o => { if (o.isMesh) o.castShadow = true; });
      r.mixer = new THREE.AnimationMixer(rig.model); r.act = {};
      for (const n of [...MOVES, 'Death']) { const c = rig.clips[n]; if (!c) continue; const x = r.act[n] = r.mixer.clipAction(c); x.play(); x.setEffectiveWeight(n === 'Idle_Gun' ? 1 : 0); r.w[n] = n === 'Idle_Gun' ? 1 : 0; }
      if (r.act.Death) { r.act.Death.setLoop(THREE.LoopOnce); r.act.Death.clampWhenFinished = true; }
      r.saved = POSED.map(n => ({ o: rig.bones[n], p: rig.bones[n].position.clone(), q: rig.bones[n].quaternion.clone() }));
      r.rig = rig;
    }).catch(e => console.error('Could not load skin', p.sk, e));
    return r;
  }
  // viewT = the moment (server time, seconds) to show. It lies a little in the past, so there are always two snapshots to blend between.
  update(dt, viewT = this.clock) {
    this.clock += dt; const k = 1 - Math.exp(-15 * dt);
    for (const r of this.map.values()) {
      const B = r.buf; let i = B.length - 1; while (i > 0 && B[i - 1].t > viewT) i--;
      if (r.alive && i >= 0) {
        const b = B[i], a = B[Math.max(0, i - 1)], jump = Math.hypot(b.x - a.x, b.z - a.z) > 3, f = jump ? 1 : Math.max(0, Math.min(1, (viewT - a.t) / (b.t - a.t || 1)));
        r.root.position.set(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f, a.z + (b.z - a.z) * f); r.yaw = lerpA(a.yaw, b.yaw, f); r.pitch = a.pt + (b.pt - a.pt) * f;
      } else if (!r.alive && r.fall && r.deadT < 0.5) { // turn a little and slide in the direction of the shot
        const want = Math.atan2(r.fall.x, r.fall.z), turn = Math.atan2(Math.sin(want - r.yaw), Math.cos(want - r.yaw)); r.yaw += Math.max(-1, Math.min(1, turn)) * Math.min(1, dt * 7);
        const go = 1.7 * dt * (1 - r.deadT * 2), p = r.root.position; if (!this.world || this.world.raycast({ x: p.x, y: p.y + 0.4, z: p.z }, { x: r.fall.x, y: 0, z: r.fall.z }, 1.4) >= 1.4) { p.x += r.fall.x * go; p.z += r.fall.z * go; }
      }
      r.root.rotation.y = r.yaw; r.ads += (r.tads - r.ads) * k; r.kick *= Math.exp(-14 * dt);
      r.crouch += ((r.sl === 2 ? 1 : 0) - r.crouch) * k; r.slide += ((r.sl === 1 ? 1 : 0) - r.slide) * k;
      if (dt > 0) { r.vel.lerp(r.last.sub(r.root.position).multiplyScalar(-1 / dt), k); r.last.copy(r.root.position); }
      if (!r.alive && r.deadT >= 0) { if (r.deadT < 0.55 && r.deadT + dt >= 0.55) this.onFall(r); r.deadT += dt; }
      const sp = Math.hypot(r.vel.x, r.vel.z); if (r.alive && r.ground && r.sl !== 1 && sp > 1) { r.step += sp * dt; if (r.step > (r.sl === 2 ? 1.5 : 2.2)) { r.step = 0; this.onStep(r, r.sl === 2); } }
      if (r.glow) { r.glowT -= dt; r.glow.visible = r.alive && r.glowT > 0; r.glow.scale.y = 1 - 0.3 * r.crouch - 0.4 * r.slide; }
      r.root.visible = !!r.rig && (r.alive || r.deadT < 2.6); r.tag.visible = r.alive;
      r.tag.position.y = 2.05 - 0.5 * r.crouch - 0.65 * r.slide;
      if (r.root.visible) this.pose(r, dt);
    }
  }
  pose(r, dt) {
    const rig = r.rig, B = rig.bones;
    // ---- 1. animation clips: run in the direction of travel, walk when crouched, stand still, or die ----
    const sin = Math.sin(r.yaw), cos = Math.cos(r.yaw), fwd = -r.vel.x * sin - r.vel.z * cos, side = r.vel.x * cos - r.vel.z * sin, sp = Math.hypot(fwd, side);
    const go = Math.min(1, sp / 1.5) * (1 - r.slide), run = go * (1 - r.crouch), sum = Math.abs(fwd) + Math.abs(side) || 1, want = {};
    want.Run = run * Math.max(0, fwd) / sum; want.Run_Back = run * Math.max(0, -fwd) / sum;
    want.Run_Right = run * Math.max(0, side) / sum; want.Run_Left = run * Math.max(0, -side) / sum;
    want.Walk = go * r.crouch; want.Idle_Gun = 1 - go; want.Death = 0;
    if (!r.alive) for (const n in want) want[n] = n === 'Death' ? 1 : 0;
    if (!r.alive && r.deadT <= dt * 1.5 && r.act.Death) { r.act.Death.reset().play(); }
    const f = 1 - Math.exp(-(r.alive ? 12 : 18) * dt);
    for (const [n, x] of Object.entries(r.act)) {
      r.w[n] += ((want[n] || 0) - r.w[n]) * f; x.setEffectiveWeight(r.w[n] < 0.001 ? 0 : r.w[n]);
      if (n.startsWith('Run')) x.setEffectiveTimeScale(r.ground ? Math.max(0.6, sp / RUN_SPEED) : 0.15); // in the air the legs almost freeze
      if (n === 'Walk') x.setEffectiveTimeScale(Math.max(0.6, sp / WALK_SPEED) * (fwd < -0.1 ? -1 : 1));
    }
    for (const s of r.saved) { s.o.position.copy(s.p); s.o.quaternion.copy(s.q); } // undo last frame's extra bending, then let the clips write the pose
    r.mixer.update(dt);
    for (const s of r.saved) { s.p.copy(s.o.position); s.q.copy(s.o.quaternion); }
    r.root.updateMatrixWorld(true);
    for (const m of rig.mats) { m.transparent = r.protect; m.opacity = r.protect ? 0.45 : 1; } // spawn-protected players look ghostly

    r.gun.update(dt);
    if (!r.alive && (r.drop || r.deadT > 0.18)) return this.dropGun(r, dt);
    if (!r.alive) { // the gun stays in the right hand for a moment, then it is dropped
      if (!r.gunOnHand) { r.gun.stopReload(); r.gunOnHand = new THREE.Matrix4().copy(B.WristR.matrixWorld).invert().multiply(r.lastGun || r.gun.group.matrixWorld); }
      const g = new THREE.Matrix4().copy(r.root.matrixWorld).invert().multiply(B.WristR.matrixWorld).multiply(r.gunOnHand);
      g.decompose(r.gun.group.position, r.gun.group.quaternion, new THREE.Vector3());
      return;
    }

    // ---- 2. crouch and slide: lower the hips and bend the knees so the feet stay on the ground ----
    const right = new THREE.Vector3(cos, 0, -sin), ahead = new THREE.Vector3(-sin, 0, -cos), turn = new THREE.Quaternion(), wq = new THREE.Quaternion(), pq = new THREE.Quaternion();
    const bend = (bone, axis, angle) => { // rotate a bone around a world axis
      bone.getWorldQuaternion(wq); wq.premultiply(turn.setFromAxisAngle(axis, angle)); bone.parent.getWorldQuaternion(pq);
      bone.quaternion.copy(pq.invert().multiply(wq)); bone.updateWorldMatrix(false, true);
    };
    const shift = (bone, v) => { bone.position.copy(bone.parent.worldToLocal(bone.getWorldPosition(new THREE.Vector3()).add(v))); bone.updateWorldMatrix(false, true); };
    const low = Math.max(r.crouch, r.slide);
    if (low > 0.01) {
      if (r.slide > 0.01) { // right leg stretched forward, left leg folded, body leaning back
        const place = (bone, x, y, z) => { const t = r.root.localToWorld(new THREE.Vector3(x, y, z)).sub(bone.getWorldPosition(new THREE.Vector3())).multiplyScalar(r.slide); shift(bone, t); };
        place(B.FootR, 0.12, 0.1, -0.78); place(B.FootL, -0.16, 0.06, -0.22);
        bend(B.FootR, right, 0.6 * r.slide);
      }
      const ankle = {}; for (const s of ['L', 'R']) ankle[s] = B[`LowerLeg${s}_end`].getWorldPosition(new THREE.Vector3());
      if (r.slide > 0.01) for (const s of ['L', 'R']) ankle[s].lerp(B['Foot' + s].getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.03, 0)), r.slide);
      shift(B.Body, new THREE.Vector3(0, -0.4 * r.crouch - 0.62 * r.slide, 0).addScaledVector(ahead, -0.05 * r.crouch - 0.1 * r.slide));
      bend(B.Body, right, -0.3 * r.crouch + 0.5 * r.slide);
      for (const s of ['L', 'R']) rig.leg(s, ankle[s], ahead.clone().addScaledVector(Y, 0.5).addScaledVector(right, s === 'R' ? 0.25 : -0.25));
      bend(B.Torso, right, 0.1 * r.crouch - 0.35 * r.slide);
    }
    // ---- 3. upper body: turn sideways like a shooter, lean with the aim, look where the gun points ----
    const pitch = Math.max(-1.3, Math.min(1.3, r.pitch)), M = r.gun.swing_; if (M) { bend(B.Abdomen, Y, M.turn * 0.45); bend(B.Torso, Y, M.turn * 0.55); bend(B.Abdomen, right, -M.dip); } // a hit with a melee weapon: the whole upper body turns with it
    if (rig.wide) { // a one-piece body (banana) would look crooked with turned hips and a turned chest: it stays upright and faces the aim
      const lean = -0.3 * r.crouch + 0.5 * r.slide, facing = (angle, side) => new THREE.Quaternion().setFromEuler(new THREE.Euler(angle, r.yaw + side, 0, 'YXZ')).multiply(turn.setFromAxisAngle(Y, Math.PI));
      for (const [n, angle] of [['Hips', lean], ['Abdomen', lean + pitch * 0.18], ['Torso', lean + 0.1 * r.crouch - 0.35 * r.slide + pitch * 0.4]]) {
        B[n].getWorldQuaternion(wq).slerp(facing(angle - (M && n === 'Torso' ? M.dip : 0), M ? M.turn * (n === 'Torso' ? 0.6 : 0.2) : 0).multiply(rig.rest[n]), 0.9); // the last 10 % keep a little of the animation
        B[n].parent.getWorldQuaternion(pq); B[n].quaternion.copy(pq.invert().multiply(wq)); B[n].updateWorldMatrix(false, true);
      }
    } else {
      bend(B.Abdomen, Y, -0.3); bend(B.Torso, Y, -0.3);
      bend(B.Abdomen, right, pitch * 0.18); bend(B.Torso, right, pitch * 0.22);
    }
    B.Head.getWorldQuaternion(wq); // head: straight along the aim
    const face = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch * 0.8, r.yaw, 0, 'YXZ')).multiply(turn.setFromAxisAngle(Y, Math.PI));
    B.Head.parent.getWorldQuaternion(pq); B.Head.quaternion.copy(pq.invert().multiply(face)); B.Head.updateWorldMatrix(false, true);

    // ---- 4. the gun: raised when a wall or another player is right in front, so that it never goes through them;
    //         stock against the right shoulder, pointing exactly where the player aims; then both hands go onto it ----
    const aim = new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, r.yaw, 0, 'YXZ')), g = r.gun.group, t = r.gun.tilt;
    if (rig.wide) for (const s of ['L', 'R']) shift(B['UpperArm' + s], new THREE.Vector3(rig.wide[s][0], rig.wide[s][1], -rig.wide[s][2]).applyAxisAngle(Y, r.yaw));
    const H = r.gun.def.hold || [-0.07, -0.1, -0.25];
    r.tuck = (r.tuck || 0) + (this.blocked(r, pitch, -H[2] - r.gun.muzzle.z + 0.12) - (r.tuck || 0)) * (1 - Math.exp(-16 * dt)); const u = r.tuck;
    const at = B.UpperArmR.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(H[0] - 0.04 * r.ads, H[1] + 0.05 * r.ads - 0.03 * t, H[2] - (rig.wide ? rig.wide.gun : 0) + 0.05 * r.kick + 0.1 * u).applyQuaternion(aim));
    g.position.copy(r.root.worldToLocal(at)); g.rotation.set(pitch + (1.25 - Math.max(0, pitch)) * u + 0.07 * r.kick + 0.15 * t, M ? M.turn * 0.35 : 0, -0.35 * t, 'YXZ');
    rig.holdGun(r.gun);
    r.lastGun = (r.lastGun || new THREE.Matrix4()).copy(g.matrixWorld);
  }
  blocked(r, pitch, need) { // 0 = free, 1 = something is so close that the gun does not fit. need = metres from the shoulder to the end of the barrel
    if (r.gun.def.melee) return 0; const p = r.root.position, c = Math.cos(pitch), o = { x: p.x, y: p.y + 1.25 - 0.45 * r.crouch - 0.6 * r.slide, z: p.z }, d = { x: -Math.sin(r.yaw) * c, y: Math.sin(pitch), z: -Math.cos(r.yaw) * c };
    let free = this.world ? this.world.raycast(o, d, need) : need; const hit = q => { const h = rayPlayer(o, d, q); if (h && h.t < free) free = h.t; };
    for (const q of this.map.values()) if (q !== r && q.alive) hit({ x: q.root.position.x, y: q.root.position.y, z: q.root.position.z, sl: q.sl });
    if (this.me) hit(this.me); return Math.max(0, Math.min(1, (need - free) / 0.45));
  }
  dropGun(r, dt) { // the gun leaves the hand, falls and ends up lying flat on the floor
    const g = r.gun.group;
    if (!r.drop) {
      const D = r.drop = { p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3(r.fall ? r.fall.x * 0.9 : 0, 1.2, r.fall ? r.fall.z * 0.9 : 0), flat: new THREE.Quaternion(), y: 0, t: 0 };
      g.updateWorldMatrix(true, false); g.matrixWorld.decompose(D.p, D.q, new THREE.Vector3());
      const e = new THREE.Euler().setFromQuaternion(D.q, 'YXZ'); D.flat.setFromEuler(new THREE.Euler(0, e.y + 0.6, Math.PI / 2, 'YXZ'));
      D.y = r.root.position.y; if (this.world) { const h = this.world.raycast({ x: D.p.x, y: D.p.y, z: D.p.z }, { x: 0, y: -1, z: 0 }, 8); if (h < 8) D.y = D.p.y - h; }
    }
    const D = r.drop; D.t += dt; D.v.y -= 11 * dt; D.p.addScaledVector(D.v, dt); if (D.p.y < D.y + 0.04) { D.p.y = D.y + 0.04; D.v.set(0, 0, 0); }
    D.q.slerp(D.flat, 1 - Math.exp(-9 * dt)); r.root.updateMatrixWorld(true);
    new THREE.Matrix4().copy(r.root.matrixWorld).invert().multiply(new THREE.Matrix4().compose(D.p, D.q, new THREE.Vector3(1, 1, 1))).decompose(g.position, g.quaternion, g.scale);
  }
}
