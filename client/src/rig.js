// Character skeleton helpers. The arms are not taken from an animation: every frame they are bent (inverse kinematics, "IK")
// so that both hands sit exactly on the gun. That is why the gun can never float, in first person and on other players.
import * as THREE from 'three';
import { loadGLB, cloneModel } from './glb.js';

export const MODEL_SCALE = 0.92; // the models are 1.86 m tall; our hitbox head is at 1.55 m, so they are drawn a little smaller
export const TEAM_COLOR = [0x9fb3ee, 0xe0283c, 0x2560f0]; // no team, red, blue
const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const a = V(), b = V(), c = V(), dir = V(), pole = V(), elbow = V(), cur = V(), q1 = Q(), q2 = Q(), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();

function setWorldQuat(bone, q) { bone.parent.getWorldQuaternion(q2); bone.quaternion.copy(q2.invert().multiply(q)); bone.updateWorldMatrix(false, true); }
function pointAt(bone, child, target) { // turn a bone so that its child lands in the direction of target (keeps the twist)
  bone.getWorldPosition(a); child.getWorldPosition(b); cur.copy(b).sub(a).normalize(); dir.copy(target).sub(a).normalize();
  const turn = Q().setFromUnitVectors(cur, dir); bone.getWorldQuaternion(q1); setWorldQuat(bone, turn.multiply(q1));
}
// Two-bone IK: shoulder-elbow-hand or hip-knee-ankle. bend = direction (world) the elbow / knee should point to.
function solveLimb(upper, lower, end, target, bend) {
  const S = upper.getWorldPosition(V()), E = lower.getWorldPosition(V()), H = end.getWorldPosition(V());
  const l1 = S.distanceTo(E), l2 = E.distanceTo(H), to = target.clone().sub(S), d = Math.min(Math.max(to.length(), Math.abs(l1 - l2) + 1e-4), (l1 + l2) * 0.999);
  to.normalize();
  const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  pole.copy(bend).addScaledVector(to, -bend.dot(to)).normalize();
  elbow.copy(S).addScaledVector(to, x).addScaledVector(pole, h);
  pointAt(upper, lower, elbow.clone());
  pointAt(lower, end, S.clone().addScaledVector(to, d));
}

const WIDE = { banana: { R: [0.01, 0, 0.08], L: [0.01, 0, 0.05], gun: 0.07 } }; // bodies that are thicker than a person: the shoulders of other players move [right, up, forward] in metres, and the gun a bit further forward
const ARM = /^(UpperArm|LowerArm|Wrist|Index|Middle|Ring|Pinky|Thumb)/;

export class Rig {
  // armsOnly: keep only the arms (first-person view)
  static async create(skin, team, armsOnly = false) {
    const m = await loadGLB(new URL(`../assets/chars/${skin}.glb`, import.meta.url).href);
    const rig = new Rig(cloneModel(m.scene), m.clips, team, armsOnly); rig.wide = WIDE[skin] || null; return rig;
  }
  constructor(model, clips, team, armsOnly) {
    this.model = model; this.clips = clips; this.mats = new Set(); this.bones = {};
    model.updateMatrixWorld(true);
    model.traverse(o => { if (o.name && !o.isMesh && !this.bones[o.name]) this.bones[o.name] = o; if (o.isMesh) this.mats.add(o.material); });
    this.paint(team);
    // remember how each hand bone sits in the T-pose of the model: needed to aim the hands and curl the fingers
    const bind = new Map();
    model.traverse(o => { if (o.isSkinnedMesh) o.skeleton.bones.forEach((bone, i) => { if (!bind.has(bone)) bind.set(bone, new THREE.Matrix4().multiplyMatrices(o.matrixWorld, m1.copy(o.skeleton.boneInverses[i]).invert())); }); });
    const rot = bone => Q().setFromRotationMatrix(m2.extractRotation(bind.get(bone)));
    this.rest = {}; for (const n of ['Hips', 'Abdomen', 'Torso']) if (bind.has(this.bones[n])) this.rest[n] = rot(this.bones[n]); // standing straight, looking to +z
    this.hand = {};
    for (const s of ['L', 'R']) {
      const fingers = new THREE.Vector3(s === 'R' ? -1 : 1, 0, 0), palm = new THREE.Vector3(0, -1, 0), axis = fingers.clone().cross(palm), wrist = this.bones['Wrist' + s];
      const inv = rot(wrist).invert(), curl = [];
      for (const [name, bone] of Object.entries(this.bones)) {
        const f = name.match(/^(Index|Middle|Ring|Pinky|Thumb)([1-4])([LR])$/); if (!f || f[3] !== s || !bind.has(bone) || !bind.has(bone.parent)) continue;
        const w = rot(bone), local = rot(bone.parent).invert().multiply(w.clone());
        curl.push({ bone, local, axis: axis.clone().applyQuaternion(w.invert()), thumb: f[1] === 'Thumb', n: Number(f[2]) });
      }
      this.hand[s] = { basis: this.basis(fingers.clone().applyQuaternion(inv), palm.clone().applyQuaternion(inv)).invert(), curl };
      this.curl(s, 1);
    }
    if (armsOnly) this.keepArms();
  }
  basis(f, p) { const z = p.clone().addScaledVector(f, -p.dot(f)).normalize(), x = f.clone().normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, V().crossVectors(z, x), z)); }
  paint(team) { // the biggest piece of clothing on the upper body gets the team colour (team 0 = solo modes: the skin's own colour)
    if (this.shirt === undefined) {
      let best = 0; this.shirt = null;
      this.model.traverse(o => { if (o.isMesh && /Body/i.test(o.name || o.parent.name) && !/skin/i.test(o.material.name) && o.geometry.index.count > best) { best = o.geometry.index.count; this.shirt = o.material; } });
    }
    if (this.shirt) { this.own ||= this.shirt.color.clone(); if (team) this.shirt.color.setHex(TEAM_COLOR[team]); else this.shirt.color.copy(this.own); }
  }
  keepArms() {
    this.model.traverse(o => {
      if (!o.isSkinnedMesh) return;
      const g = o.geometry, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, idx = g.index.array, keep = [], names = o.skeleton.bones.map(x => ARM.test(x.name));
      const isArm = v => { let k = 0, w = -1; for (let i = 0; i < 4; i++) if (sw.getComponent(v, i) > w) { w = sw.getComponent(v, i); k = si.getComponent(v, i); } return names[k]; };
      for (let i = 0; i < idx.length; i += 3) if (isArm(idx[i]) && isArm(idx[i + 1]) && isArm(idx[i + 2])) keep.push(idx[i], idx[i + 1], idx[i + 2]);
      if (!keep.length) { o.visible = false; return; }
      o.geometry = g.clone(); o.geometry.setIndex(keep);
    });
  }
  curl(s, amount) { // 0 = flat hand, 1 = closed around a grip. The thumb stays beside the gun, it must not hide the sights
    for (const f of this.hand[s].curl) {
      const deg = f.thumb ? [0, -25, 10, 10][f.n] : [0, 0, 62, 75, 50][f.n];
      f.bone.quaternion.copy(f.local).multiply(q1.setFromAxisAngle(f.axis, deg * amount * Math.PI / 180));
    }
  }
  // Put one hand on a world point. fingers = direction the fingers leave the wrist, palm = direction the palm faces, bend = elbow direction.
  reach(s, point, fingers, palm, bend, scale = 1) {
    const B = this.bones, h = this.hand[s];
    const f = fingers.clone().normalize(), p = palm.clone().addScaledVector(f, -palm.dot(f)).normalize();
    const wrist = point.clone().addScaledVector(f, -0.085 * scale).addScaledVector(p, -0.03 * scale); // the palm centre, not the wrist, touches the gun
    solveLimb(B['UpperArm' + s], B['LowerArm' + s], B['Wrist' + s], wrist, bend);
    setWorldQuat(B['Wrist' + s], this.basis(f, p).multiply(h.basis));
  }
  leg(s, ankle, bend) { solveLimb(this.bones['UpperLeg' + s], this.bones['LowerLeg' + s], this.bones['LowerLeg' + s + '_end'], ankle, bend); }
  // Both hands on a Gun (guns.js) whose group is already placed in the world.
  holdGun(gun) {
    const g = gun.group; g.updateWorldMatrix(true, true); g.getWorldQuaternion(this._gq || (this._gq = Q()));
    const d = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(this._gq), mix = (u, v, t) => u.lerp(v, t);
    const t = gun.rightOnBolt, m = gun.leftOnMag;
    if (gun.def.melee) { // fists around the handle; with a knife the left hand is free, a fist in front of the chest
      for (const s of gun.def.short ? ['R'] : ['L', 'R']) { // further away than the arm is long: the weapon stays in the hand
        const B = this.bones, S = B['UpperArm' + s].getWorldPosition(V()), E = B['LowerArm' + s].getWorldPosition(V()), P = g.localToWorld((s === 'R' ? gun.right : gun.left).clone()), far = P.distanceTo(S) - (S.distanceTo(E) + E.distanceTo(B['Wrist' + s].getWorldPosition(V()))) - 0.05;
        if (far > 0) { const to = g.getWorldPosition(V()).addScaledVector(S.sub(P).normalize(), far); g.position.copy(g.parent.worldToLocal(to)); g.updateWorldMatrix(true, true); }
      }
      const w = this._gq.clone().multiply(gun.handQ), e = (q, x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(q);
      this.reach('R', g.localToWorld(gun.right.clone()), e(w, -0.15, -0.45, -0.88), e(w, -1, 0.05, 0.12), d(0.6, -1, 0.35));
      if (gun.def.short) this.reach('L', g.localToWorld(gun.left.clone()), d(0.35, 0.75, -0.55), d(0.9, -0.1, 0.45), d(-0.6, -1, 0.2)); else this.reach('L', g.localToWorld(gun.left.clone()), e(w, 0.15, -0.45, -0.88), e(w, 1, 0.05, 0.12), d(-0.6, -1, 0.3));
      return;
    }
    this.reach('R', g.localToWorld(gun.right.clone()), mix(d(-0.12, -0.12, -1), d(-0.8, 0.1, -0.6), t), mix(d(-1, 0.05, 0.12), d(-0.4, -0.9, 0), t), d(0.55, -1, 0.35));
    const two = !!gun.def.twoHand; // pistol: the left hand supports the grip from below
    const f = mix(two ? d(0.85, 0.15, -0.5) : d(0.55, 0.12, -0.8), d(0.5, 0.45, -0.75), m), p = mix(d(0.12, 1, 0.1), d(0.8, 0.5, 0.2), m), k = gun.throwing;
    if (k) { mix(f, mix(d(0.15, 0.9, -0.3), d(0.2, -0.25, -1), gun.palm), k); mix(p, mix(d(0.6, 0.1, -0.8), d(0.45, -0.85, 0.1), gun.palm), k); } // throwing a kunai
    this.reach('L', g.localToWorld(gun.left.clone()), f, p, d(-0.55, -1, 0.25));
  }
}
