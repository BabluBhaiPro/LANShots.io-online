// How the melee weapons move. The same movement is used in first person and for other players (guns.js puts the hands on it).
// A pose = where the right hand is and how the weapon lies in it: at [right, up, back] in metres from the resting hand,
// blade = direction from the hand to the tip, edge = direction the sharp side looks. Directions: x right, y up, -z forward.
import * as THREE from 'three';

const V = a => new THREE.Vector3(...a);
const pose = (at, blade, edge) => { // the turn that brings a weapon standing upright (blade up, edge forward) into this position
  const y = V(blade).normalize(), z = V(edge).negate().addScaledVector(y, V(edge).dot(y)).normalize();
  return { at: V(at), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z)) };
};
export const REST = { long: pose([0, 0, 0], [-0.2, 0.85, -0.5], [-0.25, -0.5, -0.85]), short: pose([0, 0, 0], [-0.12, 0.5, -0.85], [0, -0.85, -0.5]) };
// One move: times (seconds) at which the poses are reached: drawn back, in the middle of the hit, at the end of the hit. Then it goes back to the rest.
// turn = how far the body turns with it at these moments (radians, plus = left), dip = how far the upper body leans forward.
const move = (times, poses, turn, dip) => ({ times, poses: poses.map(p => pose(...p)), turn, dip });
export const MOVES = {
  swing: [
    move([0.08, 0.16, 0.26], [[[0.1, 0.12, 0.1], [0.72, 0.62, 0.3], [-0.5, 0.2, -0.85]], [[-0.1, 0.09, -0.16], [0.12, 0.32, -0.95], [-1, 0, -0.1]], [[-0.34, 0.01, -0.04], [-0.95, -0.2, -0.35], [-0.2, -0.2, 0.95]]], [-0.45, 0.1, 0.6], [0, 0.12, 0.1]), // from the right
    move([0.08, 0.16, 0.26], [[[-0.32, 0.1, 0.06], [-0.85, 0.45, 0.2], [0.3, 0.2, -0.95]], [[-0.12, 0.08, -0.17], [-0.12, 0.28, -0.95], [1, 0, -0.1]], [[0.12, 0.01, -0.06], [0.88, -0.12, -0.5], [0.35, -0.2, 0.9]]], [0.5, 0, -0.5], [0, 0.12, 0.08]), // and back from the left
  ],
  chop: [
    move([0.13, 0.23, 0.3], [[[-0.04, 0.2, 0.12], [0.2, 0.72, 0.68], [0, 0.7, -0.72]], [[-0.12, 0.1, -0.2], [-0.05, 0.45, -0.9], [0, -0.9, -0.45]], [[-0.14, 0.03, -0.24], [-0.12, -0.2, -0.97], [0, -0.97, 0.2]]], [-0.25, 0.1, 0.25], [-0.2, 0.22, 0.34]), // over the head
    move([0.13, 0.23, 0.3], [[[-0.22, 0.2, 0.1], [-0.55, 0.7, 0.5], [0.2, 0.6, -0.8]], [[-0.12, 0.1, -0.2], [0.02, 0.42, -0.9], [0.5, -0.8, -0.4]], [[0.0, 0.03, -0.2], [0.35, -0.2, -0.9], [0.5, -0.8, 0.2]]], [0.3, 0, -0.3], [-0.2, 0.22, 0.3]), // from the left shoulder
  ],
  stab: [
    move([0.07, 0.14, 0.19], [[[0.05, 0.02, 0.16], [-0.1, 0.25, -0.95], [0, -0.95, -0.2]], [[-0.1, 0.08, -0.26], [-0.12, 0.06, -1], [0, -1, 0]], [[-0.11, 0.08, -0.32], [-0.12, 0.04, -1], [0, -1, 0]]], [-0.45, 0.35, 0.45], [0, 0.14, 0.18]), // straight ahead
    move([0.07, 0.14, 0.21], [[[0.08, 0.1, 0.06], [0.6, 0.55, -0.55], [-0.6, 0, -0.7]], [[-0.1, 0.08, -0.2], [0.05, 0.16, -1], [-1, 0, 0]], [[-0.28, -0.03, -0.08], [-0.85, -0.1, -0.5], [-0.4, 0, 0.8]]], [-0.4, 0.15, 0.5], [0, 0.12, 0.1]), // a cut across
  ],
};

const smooth = x => x * x * (3 - 2 * x), blank = { times: [], turn: [], dip: [] };
export class MeleeMove { // the movement of one weapon in somebody's hands
  // wait = seconds between two hits (the whole movement fits into it)
  constructor(kind, short, wait) { this.list = MOVES[kind]; this.rest = REST[short ? 'short' : 'long']; this.at = this.rest.at.clone(); this.q = this.rest.q.clone(); this.wait = wait; this.n = -1; this.t = 99; this.turn = this.dip = 0; this.hitting = false; this.from = { at: this.at.clone(), q: this.q.clone(), turn: 0, dip: 0 }; this.now = blank; }
  start() { // the next hit comes from the other side; after a break it begins again with the first one
    this.n = this.t < this.wait + 0.45 ? (this.n + 1) % this.list.length : 0; this.now = this.list[this.n]; this.t = 0;
    this.from.at.copy(this.at); this.from.q.copy(this.q); this.from.turn = this.turn; this.from.dip = this.dip;
    const end = this.now.times[2]; this.speed = Math.max(1, (end + 0.16) / this.wait); this.total = Math.min(this.wait * this.speed, end + 0.34); // a fast weapon moves faster
  }
  stop() { this.t = 99; }
  update(dt) {
    this.t += dt; const M = this.now, t = this.t * (this.speed || 1), T = M.times; this.hitting = false;
    const step = (a, b, k, turn0, turn1, dip0, dip1) => { this.at.lerpVectors(a.at, b.at, k); this.q.slerpQuaternions(a.q, b.q, k); this.turn = turn0 + (turn1 - turn0) * k; this.dip = dip0 + (dip1 - dip0) * k; };
    if (M === blank || t >= this.total) return step(this.rest, this.rest, 0, 0, 0, 0, 0);
    if (t < T[0]) { const k = t / T[0]; return step(this.from, M.poses[0], 1 - (1 - k) * (1 - k), this.from.turn, M.turn[0], this.from.dip, M.dip[0]); }
    if (t < T[1]) { this.hitting = true; const k = (t - T[0]) / (T[1] - T[0]); return step(M.poses[0], M.poses[1], k * (0.45 + 0.55 * k), M.turn[0], M.turn[1], M.dip[0], M.dip[1]); } // faster and faster
    if (t < T[2]) { this.hitting = true; const k = (t - T[1]) / (T[2] - T[1]); return step(M.poses[1], M.poses[2], 1 - (1 - k) ** 1.7, M.turn[1], M.turn[2], M.dip[1], M.dip[2]); }
    const k = smooth(Math.min(1, Math.max(0, (t - T[2] - 0.03) / (this.total - T[2] - 0.03)))); step(M.poses[2], this.rest, k, M.turn[2], 0, M.dip[2], 0);
  }
}

// A bright streak behind the blade while it hits: the last places of the blade, joined to a ribbon
const LEN = 14;
export class Streak {
  constructor(from, to) { // metres from the hand along the blade
    this.a = from; this.b = to; this.pos = new Float32Array(LEN * 6); this.col = new Float32Array(LEN * 6); this.old = []; const idx = [];
    for (let i = 0; i < LEN - 1; i++) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(this.col, 3)); g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })); this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.castShadow = false;
  }
  update(dt, at, q, on) {
    for (const o of this.old) o.t += dt; this.old = this.old.filter(o => o.t < 0.11);
    if (on) { const d = new THREE.Vector3(0, 1, 0).applyQuaternion(q); this.old.unshift({ t: 0, p: at.clone().addScaledVector(d, this.a), r: at.clone().addScaledVector(d, this.b) }); if (this.old.length > LEN) this.old.pop(); }
    const n = this.old.length; this.mesh.visible = n > 1; if (n < 2) return;
    for (let i = 0; i < LEN; i++) { const o = this.old[Math.min(i, n - 1)], k = i < n ? 0.2 * (1 - o.t / 0.11) : 0; o.p.toArray(this.pos, i * 6); o.r.toArray(this.pos, i * 6 + 3); for (let c = 0; c < 3; c++) { this.col[i * 6 + c] = k * 0.12; this.col[i * 6 + 3 + c] = k; } }
    this.mesh.geometry.attributes.position.needsUpdate = this.mesh.geometry.attributes.color.needsUpdate = true;
  }
}
