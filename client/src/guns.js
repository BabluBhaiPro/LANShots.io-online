// Gun models + their moving parts. Used by BOTH the first-person view (viewmodel.js) and the other players (remote.js),
// so a reload or a pump looks the same from both sides.
// "Gun space": metres, the origin is where the right hand holds the grip, the muzzle points to -z, x is right.
import * as THREE from 'three';
import { loadGLB } from './glb.js';
import { weaponOf } from './config.js';
import { MeleeMove, Streak } from './melee.js';

// To use another model: put the .glb in client/assets/guns/ and describe it here. All numbers are in the MODEL's own units,
// after turning it by `yaw` so that the muzzle points to -z.
//   grip / fore = right / left hand, muzzle = barrel tip, sight = the point your eye lines up with when aiming
//   parts: boxes [yMin, yMax, zMin, zMax]; every separate piece of the model that lies inside becomes that moving part
const GUNS = {
  rifle: { file: 'rifle', scale: 0.19, yaw: 0, grip: [0, -0.43, 0.62], fore: [0, -0.13, -0.72], muzzle: [0, 0.06, -2.31], sight: [0, 0.47, 0.48], eyeDist: 0.2, action: 'auto',
    parts: { mag: [-0.95, -0.25, -0.35, 0.15], bolt: [0.0, 0.14, -0.22, 0.16] }, travel: 0.03 },
  smg: { file: 'smg', scale: 0.13, yaw: 0, grip: [0, -0.72, 1.0], fore: [0, -0.16, -1.2], muzzle: [0, 0.11, -2.33], sight: [0, 0.6, 1.3], eyeDist: 0.24, action: 'auto',
    parts: { mag: [-1.7, -0.2, -0.8, 0.0] }, travel: 0 },
  shotgun: { file: 'shotgun', scale: 0.2, yaw: Math.PI / 2, grip: [0, -0.32, 1.42], fore: [0, -0.1, -0.67], muzzle: [0, 0.14, -2.13], sight: [0, 0.27, 0.6], eyeDist: 0.44, action: 'pump',
    parts: { pump: [-0.15, 0.1, -1.15, -0.2] }, travel: 0.1, port: [0, -0.12, 0.35] },
  sniper: { file: 'sniper', scale: 0.128, yaw: 0, grip: [0, -0.52, 1.12], fore: [0, -0.42, -1.5], muzzle: [0, 0.09, -5.85], sight: [0, 0.53, 1.2], eyeDist: 0.12, action: 'bolt',
    parts: { mag: [-0.7, -0.3, -0.4, 0.25], bolt: [-0.3, 0.2, 0.25, 0.55] }, travel: 0.07, knob: [0.34, -0.12, 0.42] },
  // pistol: held with both hands around the grip; its magazine is not part of the model, so a simple one is made here (magBox = centre and size)
  pistol: { file: 'pistol', scale: 0.052, yaw: 0, grip: [0, -1.15, 1.3], fore: [0.1, -2.1, 1.45], muzzle: [0, 0.3, -2.1], sight: [0, 0.68, 1.6], eyeDist: 0.36, action: 'auto', twoHand: true, hold: [-0.12, 0.03, -0.4],
    parts: { bolt: [0.03, 0.7, -1.95, 1.85] }, travel: 0.045, magBox: [[0, -1.2, 1.42], [0.2, 1.7, 0.6]] },
  ak: { file: 'ak', scale: 0.162, yaw: Math.PI / 2, grip: [0, 0.05, 0.05], fore: [0, 0.47, -1.85], muzzle: [0, 0.56, -3.82], sight: [0, 0.93, 0.1], eyeDist: 0.2, action: 'auto',
    parts: { mag: [-0.8, 0.45, -1.7, -0.6] }, travel: 0 },
  burst: { file: 'burst', scale: 0.145, yaw: Math.PI / 2, grip: [0, 0.05, 0.02], fore: [0, 0.42, -2.0], muzzle: [0, 0.8, -2.72], sight: [0, 1.22, 0.3], eyeDist: 0.2, action: 'auto',
    parts: { mag: [-0.4, 0.36, 0.7, 1.3] }, travel: 0 },
  heavy: { file: 'heavy', scale: 0.165, yaw: Math.PI / 2, grip: [0, -0.02, 0.02], fore: [0, 0.4, -1.5], muzzle: [0, 0.58, -2.25], sight: [0, 1.04, 0.1], eyeDist: 0.22, action: 'auto',
    parts: { mag: [-1.0, 0.3, -1.1, -0.6] }, travel: 0 },
  sawed: { file: 'sawed', scale: 0.155, yaw: Math.PI / 2, grip: [0, 0.03, -0.05], fore: [0, 0.18, -2.1], muzzle: [0, 0.42, -3.29], sight: [0, 0.64, -0.6], eyeDist: 0.34, action: 'break', shells: 2,
    parts: { barrel: [0.05, 0.6, -3.4, -0.75] }, travel: 0, port: [0, 0.5, -0.95], hinge: [0, 0.2, -1.0] },
  dmr: { file: 'dmr', scale: 0.165, yaw: Math.PI / 2, grip: [0, 0.02, 0.85], fore: [0, 0.18, -1.0], muzzle: [0, 0.58, -3.98], sight: [0, 0.8, 0.9], eyeDist: 0.12, action: 'auto',
    parts: { bolt: [0.3, 0.7, 0.42, 0.68], hidden: [-1, 0.42, -1.8, -1.5] }, travel: 0.05, magBox: [[0, 0.05, -0.35], [0.16, 0.6, 0.5]] },
  revolver: { file: 'revolver', scale: 0.145, yaw: Math.PI / 2, grip: [0, 0.02, -0.02], fore: [0.035, -0.31, 0.03], muzzle: [0, 0.45, -1.74], sight: [0, 0.66, -0.1], eyeDist: 0.36, action: 'drum', twoHand: true, hold: [-0.12, 0.03, -0.4],
    parts: { drum: [0.1, 0.56, -0.8, -0.35] }, travel: 0, drum: [0, 0.35, -0.57] },
};
const models = {};
// Melee weapons stand upright in the hand and lean forward by `tilt`. up = direction of the blade in the model, edge = its sharp side,
// at = where the hand is (along up, model units). long = both hands on the handle, otherwise the left hand is free.
const LEAN = -0.55, KNIFE = -1.0;
const upright = (up, edge) => { const u = new THREE.Vector3(...up), z = new THREE.Vector3(...edge).negate(); return new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(u, z), u, z).transpose(); };
const meleeDef = (o) => ({ scale: 1, parts: {}, travel: 0, action: 'none', melee: true, twoHand: true, grip: [0, o.at || 0, 0], muzzle: [0, 0.6, -0.35], sight: [0, 0.2, 0], eyeDist: 0.4, tilt: LEAN, move: 'swing',
  fore: o.short ? [-0.24, -0.02, 0.02] : [0, -0.075, 0.046], hold: o.short ? [-0.08, -0.12, -0.38] : [-0.12, -0.05, -0.36], ...o, ...(o.short ? { tilt: KNIFE, move: 'stab' } : {}) });
Object.assign(GUNS, {
  katana: meleeDef({ file: 'katana', scale: 0.6, turn: upright([0, 0, -1], [-1, 0, 0]), at: -0.06 }),
  axe: meleeDef({ file: 'axe', scale: 0.68, turn: upright([0, 0, -1], [1, 0, 0]), at: -0.78, move: 'chop' }),
  hammer: meleeDef({ file: 'hammer', scale: 0.52, turn: upright([0, 0, -1], [1, 0, 0]), at: -1.35, move: 'chop' }),
  crowbar: meleeDef({ file: 'crowbar', scale: 0.52, turn: upright([0, 0, -1], [1, 0, 0]), at: -0.62, color: 0xb8322c }),
  bayonet: meleeDef({ file: 'bayonet', scale: 0.38, turn: upright([1, 0, 0], [0, -1, 0]), at: 0.02, short: true }),
});
// The bat and the kunai have no file, they are drawn here.
function drawMelee() {
  const lathe = (pts, n = 12) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n), mat = color => new THREE.MeshLambertMaterial({ color, side: THREE.DoubleSide });
  const add = (id, def, list) => { GUNS[id] = def; models[id] = list.map(([g, color]) => ({ name: 'body', g: g.rotateX(def.tilt), mat: mat(color) })); };
  add('bat', meleeDef({}), [[lathe([[0.016, 0.1], [0.018, 0.2], [0.027, 0.38], [0.036, 0.52], [0.038, 0.68], [0.032, 0.73], [0, 0.745]]), 0xd9a25a], [lathe([[0, -0.155], [0.026, -0.15], [0.026, -0.13], [0.0165, -0.115], [0.0165, 0.1]]), 0x2b2f3a]]);
  const tip = [0, 0.3, 0], end = [0, 0.062, 0], W = 0.036, T = 0.009, Y = 0.125, s = [[0, Y, -W], [T, Y, 0], [0, Y, W], [-T, Y, 0]], v = []; // kunai blade: a flat diamond with a ridge
  for (let k = 0; k < 4; k++) { const p = s[k], q = s[(k + 1) % 4]; v.push(...tip, ...p, ...q, ...end, ...q, ...p); }
  const blade = new THREE.BufferGeometry(); blade.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); blade.computeVertexNormals();
  const wrap = [[0, -0.062]]; for (let k = 0; k <= 9; k++) wrap.push([k % 2 ? 0.0145 : 0.0115, -0.06 + k * 0.0145]); wrap.push([0.0105, 0.078], [0, 0.079]); // leather, wound around the handle
  add('kunai', meleeDef({ short: true }), [[blade, 0xb9c2d0], [lathe(wrap, 10), 0x6e4527], [new THREE.TorusGeometry(0.0235, 0.0052, 8, 20).rotateY(Math.PI / 2).translate(0, -0.088, 0), 0xb9c2d0]]);
}
export const loadGuns = () => (drawMelee(), Promise.all(Object.entries(GUNS).filter(([, def]) => def.file).map(async ([id, def]) => { models[id] = split((await loadGLB(new URL(`../assets/guns/${def.file}.glb`, import.meta.url).href)).scene, def); })));

// Low-poly guns are one mesh made of many separate pieces. Find the pieces (triangles that share corners) and sort them into parts.
function split(scene, def) {
  scene.updateMatrixWorld(true);
  const turn = def.turn || new THREE.Matrix4().makeRotationY(def.yaw), prims = [], parent = [], at = new Map(), v = new THREE.Vector3();
  const find = i => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  scene.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(turn, o.matrixWorld)), base = parent.length, idx = g.index.array;
    for (let t = 0; t < idx.length / 3; t++) {
      parent.push(base + t);
      for (let k = 0; k < 3; k++) {
        v.fromBufferAttribute(g.attributes.position, idx[t * 3 + k]);
        const key = `${Math.round(v.x * 500)},${Math.round(v.y * 500)},${Math.round(v.z * 500)}`;
        if (at.has(key)) parent[find(base + t)] = find(at.get(key)); else at.set(key, base + t);
      }
    }
    prims.push({ g, idx, base, mat: o.material });
  });
  const boxes = new Map(); // piece -> [yMin, yMax, zMin, zMax]
  for (const p of prims) for (let i = 0; i < p.idx.length; i++) {
    const r = find(p.base + Math.floor(i / 3)); v.fromBufferAttribute(p.g.attributes.position, p.idx[i]);
    const b = boxes.get(r) || [1e9, -1e9, 1e9, -1e9]; boxes.set(r, [Math.min(b[0], v.y), Math.max(b[1], v.y), Math.min(b[2], v.z), Math.max(b[3], v.z)]);
  }
  const partOf = r => { const b = boxes.get(r); for (const [name, q] of Object.entries(def.parts)) if (b[0] >= q[0] && b[1] <= q[1] && b[2] >= q[2] && b[3] <= q[3]) return name; return 'body'; };
  const out = [];
  for (const p of prims) {
    const lists = {};
    for (let t = 0; t < p.idx.length / 3; t++) (lists[partOf(find(p.base + t))] ||= []).push(p.idx[t * 3], p.idx[t * 3 + 1], p.idx[t * 3 + 2]);
    for (const [name, list] of Object.entries(lists)) {
      if (name === 'hidden') continue; // pieces of the model we do not want (the legs under the marksman rifle)
      const g = p.g.clone(); g.setIndex(list); g.translate(-def.grip[0], -def.grip[1], -def.grip[2]); g.scale(def.scale, def.scale, def.scale); if (def.melee) g.rotateX(def.tilt);
      if (def.color) p.mat.color.setHex(def.color); out.push({ name, g, mat: p.mat });
    }
  }
  return out;
}

const ease = x => x * x * (3 - 2 * x), clamp01 = x => Math.max(0, Math.min(1, x));
const ramp = (p, a, b) => ease(clamp01((p - a) / (b - a)));   // 0 before a, smooth to 1 at b
const pulse = (p, a, b) => p <= a || p >= b ? 0 : Math.sin((p - a) / (b - a) * Math.PI); // 0 -> 1 -> 0 between a and b

export const lieFlat = id => GUNS[id] && GUNS[id].melee ? -Math.PI / 2 - GUNS[id].tilt : 0; // turn that lays a melee weapon down like a gun
export class Gun {
  constructor(id) {
    this.id = models[id] ? id : 'rifle';
    const def = this.def = GUNS[this.id], m = a => new THREE.Vector3(...a).sub(new THREE.Vector3(...def.grip)).multiplyScalar(def.scale);
    this.group = new THREE.Group(); this.parts = {};
    for (const { name, g, mat } of models[this.id]) {
      if (!this.parts[name]) { this.parts[name] = new THREE.Group(); this.group.add(this.parts[name]); }
      this.parts[name].add(new THREE.Mesh(g, mat));
    }
    const at = a => def.melee ? new THREE.Vector3(...a) : m(a); this.fore = at(def.fore); this.muzzle = at(def.muzzle); this.sight = at(def.sight);
    if (def.parts.mag) this.magAt = m([0, def.parts.mag[0] * 0.75 + def.parts.mag[1] * 0.25, (def.parts.mag[2] + def.parts.mag[3]) / 2]); // where a hand grabs the magazine
    if (def.magBox) {
      const [c, s] = def.magBox, box = new THREE.Mesh(new THREE.BoxGeometry(...s.map(x => x * def.scale)), new THREE.MeshLambertMaterial({ color: 0x23262d }));
      box.position.copy(m(c)); box.rotation.x = -0.22; this.parts.mag = new THREE.Group(); this.parts.mag.add(box); this.group.add(this.parts.mag); this.magAt = m([c[0], c[1] - s[1] * 0.6, c[2]]);
    }
    if (def.port) { // shotgun: single shells are pushed in from below
      this.port = m(def.port);
      this.shell = new THREE.Group();
      const c = (r, l, col, z) => { const x = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 10), new THREE.MeshLambertMaterial({ color: col })); x.rotation.x = Math.PI / 2; x.position.z = z; this.shell.add(x); };
      c(0.0095, 0.045, 0xc02020, -0.01); c(0.0105, 0.014, 0xd9a520, 0.018);
      this.shell.visible = false; this.group.add(this.shell);
    }
    if (def.knob) this.knob = m(def.knob);
    if (def.hinge) this.hinge = m(def.hinge);
    if (def.drum) { this.drumAt = m(def.drum); this.drumTurn = 0; }
    // muzzle flash: two crossed glowing squares
    const fm = new THREE.MeshBasicMaterial({ map: flashTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.flash = new THREE.Group();
    for (const r of [0, Math.PI / 4]) { const q = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), fm); q.rotation.z = r; this.flash.add(q); }
    const side = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.1), fm); side.rotation.y = Math.PI / 2; side.position.z = -0.1; this.flash.add(side);
    this.flash.position.copy(this.muzzle); if (def.melee) { this.flash.position.set(0, 0, 0); this.flash.scale.setScalar(0); } this.flash.visible = false; this.group.add(this.flash);
    this.flashT = 0; this.shotT = 99; this.reload = null; this.tilt = 0;
    if (def.melee) { // the weapon moves inside the group (melee.js); the group itself stays where the hand rests
      const box = new THREE.Box3(), up = new THREE.Matrix4().makeRotationX(-def.tilt); for (const { g } of models[this.id]) { const c = g.clone().applyMatrix4(up); c.computeBoundingBox(); box.union(c.boundingBox); c.dispose(); }
      this.swing_ = new MeleeMove(def.move, def.short, 60 / weaponOf(this.id).rpm); this.streak = new Streak(box.max.y * 0.45, box.max.y); this.group.add(this.streak.mesh);
      this.upright = new THREE.Quaternion().setFromEuler(new THREE.Euler(-def.tilt, 0, 0)); this.handQ = new THREE.Quaternion();
    }
    this.throwT = 99; this.throwing = 0; this.palm = 0; // throwing a kunai with the left hand: 0..1 the hand is away from the gun / 0..1 the hand has let go
    this.left = this.fore.clone();         // where the left palm is right now (gun space)
    this.right = new THREE.Vector3();      // where the right palm is right now
    this.leftOnMag = 0;                    // 0 = under the barrel, 1 = holding the magazine / a shell (turns the hand)
    this.rightOnBolt = 0;
  }
  fire(flashScale = 1) { this.shotT = 0; if (this.def.melee) return this.swing_.start(); if (this.drumAt) this.drumTurn += Math.PI / 3; this.flashT = 0.05; this.flash.rotation.z = Math.random() * 6.28; this.flash.scale.setScalar((0.8 + Math.random() * 0.5) * flashScale); }
  throwKunai() { // only the left hand moves, the gun stays where it is
    if (this.def.melee) return; this.throwT = 0;
    if (!this.knife) { this.knife = new THREE.Group(); for (const { g, mat } of models.kunai) this.knife.add(new THREE.Mesh(g, mat)); this.group.add(this.knife); }
  }
  startReload(dur) { this.reload = { t: 0, dur }; this.shotT = 99; }
  stopReload() { this.reload = null; }

  update(dt) { // moves the parts and works out where both hands are
    const P = this.parts, d = this.def, travel = d.travel;
    this.flashT -= dt; this.flash.visible = this.flashT > 0;
    this.shotT += dt;
    this.left.copy(this.fore); this.right.set(0, 0, 0); this.leftOnMag = this.rightOnBolt = 0;
    if (d.melee) { // weapon and hands follow the movement
      const M = this.swing_; M.update(dt); this.streak.update(dt, M.at, M.q, M.hitting); this.handQ.copy(M.q).multiply(this.upright);
      P.body.position.copy(M.at); P.body.quaternion.copy(this.handQ); this.right.copy(M.at);
      if (d.short) this.left.addScaledVector(tmp.set(-0.1, -0.12, 0.05), Math.max(0, M.turn)); else this.left.applyQuaternion(this.handQ).add(M.at); // knife: the free hand swings back a little
      return;
    }
    let back = 0, tilt = 0; // back: 0..1 how far the bolt / pump is pulled
    if (P.mag) { P.mag.position.set(0, 0, 0); P.mag.visible = !d.magBox || !!this.reload; }
    if (this.shell) this.shell.visible = false;

    // after a shot: automatic guns cycle by themselves, the shotgun is pumped, the sniper's bolt is worked by hand
    if (d.action === 'auto') back = Math.max(0, 1 - this.shotT / 0.06);
    else if (d.action === 'pump') { back = pulse(this.shotT, 0.22, 0.56); tilt = 0.25 * pulse(this.shotT, 0.18, 0.62); }
    else if (d.action === 'bolt') { const h = pulseHold(this.shotT, 0.28, 0.45, 0.95, 1.12); back = pulse(this.shotT, 0.45, 0.95); this.rightOnBolt = h; tilt = 0.2 * h; }

    if (this.reload) {
      const R = this.reload; R.t += dt; const p = clamp01(R.t / R.dur);
      tilt = ramp(p, 0, 0.12) * (1 - ramp(p, 0.9, 1));
      if (d.action === 'drum') { // the cylinder swings out to the left, new rounds go in, it snaps back
        const out = ramp(p, 0.12, 0.26) * (1 - ramp(p, 0.8, 0.9)), on = ramp(p, 0.03, 0.14) * (1 - ramp(p, 0.88, 0.98));
        this.swing = out; this.left.lerp(tmp.copy(this.drumAt).add(tmp2.set(-0.05 * out - 0.02, -0.035 - 0.05 * pulse(p, 0.3, 0.55), 0.03 + 0.05 * pulse(p, 0.3, 0.55))), on); this.leftOnMag = on;
      } else if (d.action === 'pump' || d.action === 'break') { // shells one after the other, then the pump (or the barrels snap shut)
        const n = d.shells || 4, a = 0.1, b = 0.8, q = clamp01((p - a) / (b - a)) * n, k = q % 1, on = ramp(p, 0.02, a) * (1 - ramp(p, b, b + 0.05));
        const down = p > a && p < b ? 1 - ramp(k, 0.1, 0.6) : 1, push = p > a && p < b ? ramp(k, 0.6, 0.85) : 0;
        this.left.lerp(tmp.copy(this.port).add(tmp2.set(-0.03 * down, -0.02 - 0.2 * down, 0.05 * down - 0.03 * push)), on); this.leftOnMag = on;
        this.shell.visible = p > a && p < b && k < 0.85;
        this.shell.position.copy(this.port).add(tmp2.set(-0.03 * down, 0.005 - 0.2 * down + 0.012 * push, 0.05 * down - 0.05 * push));
        back = pulse(p, 0.86, 0.97); this.open = ramp(p, 0.03, 0.1) * (1 - ramp(p, 0.84, 0.92));
      } else { // magazine out, new magazine in, then work the bolt
        const out = ramp(p, 0.16, 0.36) * (1 - ramp(p, 0.46, 0.66)), onMag = ramp(p, 0.03, 0.14) * (1 - ramp(p, 0.7, 0.8));
        P.mag.position.set(-0.05 * out, -0.3 * out, 0.06 * out); P.mag.rotation.x = 0;
        this.left.lerp(tmp.copy(this.magAt).add(P.mag.position), onMag); this.leftOnMag = onMag;
        if (d.action === 'bolt') { this.rightOnBolt = pulseHold(p, 0.72, 0.78, 0.9, 0.97); back = pulse(p, 0.78, 0.9); }
        else back = pulse(p, 0.8, 0.9);
      }
      if (p >= 1) this.reload = null;
    } else this.open = this.swing = 0;
    if (P.barrel) { const r = P.barrel, h = this.hinge; r.rotation.x = -0.55 * (this.open || 0); r.position.copy(h).sub(tmp.copy(h).applyEuler(r.rotation)); } // tips down around the hinge
    if (P.drum) { const r = P.drum, c = this.drumAt; r.rotation.z = this.drumTurn; r.position.copy(c).sub(tmp.copy(c).applyEuler(r.rotation)); r.position.x -= 0.03 * (this.swing || 0); }
    if (P.bolt) P.bolt.position.z = back * travel;
    if (P.pump) { P.pump.position.z = back * travel; if (!this.leftOnMag) this.left.z += back * travel; }
    if (this.knob && this.rightOnBolt > 0) this.right.lerp(tmp.copy(this.knob).add(tmp2.set(0, 0, back * travel)), this.rightOnBolt);
    if (this.throwT < 0.45) { // drawn back beside the head, forward with a flick, back to the gun
      this.throwT += dt; const t = this.throwT, on = ramp(t, -0.02, 0.05) * (1 - ramp(t, 0.24, 0.45)), flick = ramp(t, 0.02, 0.11);
      tmp.set(-0.34, 0.17, -0.12).lerp(tmp2.set(-0.2, 0.08, -0.5), flick); tmp.y += 0.05 * Math.sin(flick * Math.PI); this.left.lerp(tmp, on); this.throwing = on; this.palm = flick;
      this.knife.visible = t < 0.055; this.knife.position.copy(this.left); this.knife.position.y += 0.02; this.knife.rotation.set(0.5 - 1.1 * flick, 0, 0);
    } else if (this.throwing) { this.throwing = 0; this.knife.visible = false; }
    this.tilt += (tilt - this.tilt) * Math.min(1, dt * 16);
  }
}
// The colours of the models on the dark menus: the guns are nearly black there, so dark parts get lighter and every colour gets stronger (never mixed with white, that looks faded)
export function menuColor(c) {
  const h = c.getHSL({}, THREE.SRGBColorSpace), s = h.s * Math.min(1, h.l * 4.5), grey = s < 0.09; // (a tint of nearly black does not count)
  return new THREE.Color().setHSL(grey ? 0.61 : h.h, grey ? 0.12 : Math.min(0.9, s * 1.9), h.l < 0.56 ? 0.23 + h.l * 0.59 : h.l, THREE.SRGBColorSpace);
}
// Side view of every gun, drawn once at the start: white for the kill feed and the HUD, light and shaded for the menus. Returns { white: { rifle: 'data:image/png...', ... }, shaded: { ... } }
export function gunIcons() {
  const R = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true }), out = { white: {}, shaded: {} }, white = new THREE.MeshBasicMaterial({ color: 0xffffff }), box = new THREE.Box3();
  const light = new Map(), menu = m => { if (!light.has(m)) light.set(m, new THREE.MeshLambertMaterial({ color: menuColor(m.color || new THREE.Color(1, 1, 1)) })); return light.get(m); };
  for (const style in out) for (const id in models) {
    const lie = GUNS[id].melee ? new THREE.Matrix4().makeRotationX(-Math.PI / 2 - GUNS[id].tilt) : null; // melee weapons lie flat in the pictures
    const s = new THREE.Scene(); s.add(new THREE.HemisphereLight(0xffffff, 0x5a6488, 1.9)); const sun = new THREE.DirectionalLight(0xfff4e0, 2.2); sun.position.set(3, 4, 1); s.add(sun);
    box.makeEmpty(); for (let { g, mat } of models[id]) { if (lie) g = g.clone().applyMatrix4(lie); s.add(new THREE.Mesh(g, style === 'white' ? white : menu(mat))); g.computeBoundingBox(); box.union(g.boundingBox); }
    const w = box.max.z - box.min.z, h = box.max.y - box.min.y, H = 120, W = Math.round(H * w / h), cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 0.01, 10);
    cam.position.set(5, (box.max.y + box.min.y) / 2, (box.max.z + box.min.z) / 2); cam.lookAt(0, cam.position.y, cam.position.z);
    R.setSize(W, H, false); R.render(s, cam); out[style][id] = R.domElement.toDataURL();
  }
  R.dispose(); R.forceContextLoss(); return out;
}
let flashTex = null;
function flashTexture() { // a soft yellow star, drawn once
  if (flashTex) return flashTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); g.translate(64, 64);
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2, l = i % 2 ? 60 : 38; g.fillStyle = 'rgba(255,170,60,.55)'; g.beginPath(); g.moveTo(Math.cos(a) * l, Math.sin(a) * l); g.lineTo(Math.cos(a + 1.4) * 12, Math.sin(a + 1.4) * 12); g.lineTo(Math.cos(a - 1.4) * 12, Math.sin(a - 1.4) * 12); g.fill(); }
  const r = g.createRadialGradient(0, 0, 0, 0, 0, 34); r.addColorStop(0, 'rgba(255,255,230,1)'); r.addColorStop(0.4, 'rgba(255,215,110,.9)'); r.addColorStop(1, 'rgba(255,150,40,0)');
  g.fillStyle = r; g.fillRect(-64, -64, 128, 128);
  flashTex = new THREE.CanvasTexture(c); flashTex.colorSpace = THREE.SRGBColorSpace; return flashTex;
}
function pulseHold(t, a, b, c, e) { return ramp(t, a, b) * (1 - ramp(t, c, e)); } // up between a-b, stays, down between c-e
const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
