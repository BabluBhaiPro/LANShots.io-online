// Walking map for the bots, worked out from the map file. The arena is divided into 1 m squares; every floor in a square where a player fits
// is a "node" (so a square can have a node on the ground and one on a roof). Nodes are linked by walking, dropping off an edge, or a jump pad.
import { CONFIG } from '../client/src/config.js';
const P = CONFIG.player, SIZE = 1, DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]], DOWN = { x: 0, y: -1, z: 0 }, MAX_DROP = 7;

// Position after t seconds of a flight f = { a, b, vy, T, s, e }: up/down by gravity, sideways between the times s and e.
export function flyPoint(f, t) {
  const k = Math.max(0, Math.min(1, (t - f.s) / (f.e - f.s || 1)));
  return { x: f.a.x + (f.b.x - f.a.x) * k, y: t >= f.T ? f.b.y : Math.max(Math.min(f.a.y, f.b.y), f.a.y + f.vy * t - P.gravity * t * t / 2), z: f.a.z + (f.b.z - f.a.z) * k };
}
export function flight(a, b, vy) { // null if b is too high or too far
  const root = vy * vy - 2 * P.gravity * (b.y - a.y); if (root < 0) return null;
  const T = (vy + Math.sqrt(root)) / P.gravity, side = Math.hypot(b.x - a.x, b.z - a.z) / P.walkSpeed;
  if (vy > 0) return side > T * 0.9 ? null : { a, b, vy, T, s: T - side, e: T }; // jump pad: first up, sideways as late as possible
  return { a, b, vy, T: Math.max(T, side), s: 0, e: side };                      // drop: walk over the edge
}

export class Nav {
  constructor(map) {
    this.map = map; const [x0, , z0] = map.min, [x1, , z1] = map.max;
    this.x0 = x0; this.z0 = z0; this.w = Math.floor((x1 - x0) / SIZE); this.d = Math.floor((z1 - z0) / SIZE);
    this.pos = []; this.cells = [];
    for (let c = 0; c < this.w * this.d; c++) {
      const x = x0 + (c % this.w + 0.5) * SIZE, z = z0 + (Math.floor(c / this.w) + 0.5) * SIZE, list = [];
      for (let from = map.max[1] + 1, k = 0; k < 12; k++) { // from the sky down through all floors
        const h = map.raycast({ x, y: from, z }, DOWN, 200); if (h >= 200) break; const y = from - h; from = y - 0.05;
        if (this.fits(x, y, z)) { list.push(this.pos.length); this.pos.push({ x, y, z }); }
      }
      this.cells.push(list);
    }
    const n = this.pos.length; this.links = Array.from({ length: n }, () => []);
    this.cells.forEach((list, c) => {
      const cx = c % this.w, cz = Math.floor(c / this.w);
      for (const i of list) for (const [dx, dz] of DIRS) {
        const x = cx + dx, z = cz + dz; if (x < 0 || z < 0 || x >= this.w || z >= this.d) continue;
        const A = this.pos[i], to = this.cells[z * this.w + x], len = Math.hypot(dx, dz); let walk = false;
        for (const j of to) if (Math.abs(this.pos[j].y - A.y) < 1.7 && this.clear(A, this.pos[j])) { this.links[i].push({ j, c: len }); walk = true; }
        if (walk) continue;
        const j = to.find(k => this.pos[k].y < A.y - P.stepUp); // highest floor below (the list goes from top to bottom)
        if (j !== undefined && this.canDrop(A, this.pos[j])) this.links[i].push({ j, c: len + 1 + (A.y - this.pos[j].y) * 0.4, vy: 0 });
      }
    });
    const walkOnly = this.links.map(l => l.filter(e => e.vy === undefined));
    for (const pad of map.pads) { // jump pads: every higher place that can be reached by steering in the air
      const i = this.nearest(pad.x, pad.z, pad.y), A = this.pos[i]; if (!A || Math.hypot(A.x - pad.x, A.z - pad.z) > pad.r + 0.5) continue;
      for (let j = 0; j < n; j++) {
        const B = this.pos[j]; if (B.y < A.y + 0.8 || Math.hypot(B.x - A.x, B.z - A.z) > 9) continue;
        const f = flight(A, B, P.padSpeed); if (f && this.freeFlight(f)) this.links[i].push({ j, c: 3 + f.T * 3, vy: P.padSpeed });
      }
    }
    // Usable = everything you can walk/drop/jump to from the biggest walkable area AND get back from.
    const flood = (start, links) => { const mark = new Uint8Array(n), todo = [...start]; for (const s of start) mark[s] = 1; while (todo.length) for (const l of links[todo.pop()]) if (!mark[l.j]) { mark[l.j] = 1; todo.push(l.j); } return mark; };
    const back = Array.from({ length: n }, () => []); this.links.forEach((l, i) => l.forEach(e => back[e.j].push({ j: i })));
    const done = new Uint8Array(n); let core = [];
    for (let s = 0; s < n; s++) if (!done[s]) { const m = flood([s], walkOnly), area = []; for (let i = 0; i < n; i++) if (m[i] && !done[i]) { done[i] = 1; area.push(i); } if (area.length > core.length) core = area; }
    const there = flood(core, this.links), home = flood(core, back); this.ok = there.map((v, i) => v & home[i]);
    this.nodes = []; for (let i = 0; i < n; i++) if (this.ok[i]) { this.nodes.push(i); this.links[i] = this.links[i].filter(l => this.ok[l.j]); } else this.links[i] = [];
    this.high = this.nodes.filter(i => this.pos[i].y > 1);
    this.g = new Float32Array(n); this.from = new Int32Array(n); this.via = new Array(n); this.seen = new Uint32Array(n); this.run = 0;
  }
  fits(x, y, z, r = P.radius + 0.03) { return this.map.isFree({ x, y: y + 0.12, z }, r, P.height - 0.1); } // a little above the floor, so ramps and small steps are fine
  point(i) { const p = this.pos[i]; return { x: p.x, y: p.y, z: p.z }; }
  floor(x, z, from) { const y = from - this.map.raycast({ x, y: from, z }, DOWN, 60); return y > from - 59 && this.fits(x, y, z) ? y : null; } // floor a player can stand on below this height, or null
  tread(x, z, from) { // the same for somebody who is walking there: the exact width of a player, and the edge of a low step (up to 25 cm) is not in the way. A little less strict than the map above, so nobody gets stuck on its paths
    const y = from - this.map.raycast({ x, y: from, z }, DOWN, 60); return y > from - 59 && (this.fits(x, y, z, P.radius) || this.fits(x, y + 0.25, z, P.radius)) ? y : null;
  }
  clear(a, b) { // can you walk in a straight line from a to b?
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.25); let y = a.y;
    for (let k = 1; k <= n; k++) { const t = k / n, f = this.tread(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, y + 1); if (f === null || Math.abs(f - y) > P.stepUp) return false; y = f; }
    return Math.abs(y - b.y) < 0.1;
  }
  canDrop(a, b) { // free space over the edge, and nothing between there and the floor below
    if (a.y - b.y > MAX_DROP || Math.abs(this.map.raycast({ x: b.x, y: a.y + 0.5, z: b.z }, DOWN, 60) - (a.y + 0.5 - b.y)) > 0.1) return false;
    for (const t of [0.35, 0.7, 1]) if (!this.fits(a.x + (b.x - a.x) * t, a.y, a.z + (b.z - a.z) * t)) return false;
    for (let y = a.y - 0.5; y > b.y; y -= 0.5) if (!this.fits(b.x, y, b.z)) return false;
    return true;
  }
  freeFlight(f) { for (let t = 0.05; t < f.T; t += 0.05) { const p = flyPoint(f, t); if (!this.fits(p.x, p.y, p.z)) return false; } return true; }
  nearest(x, z, y = 0) { // closest node; a wrong floor counts as far away
    const cx = Math.floor((x - this.x0) / SIZE), cz = Math.floor((z - this.z0) / SIZE); let best = -1, bd = 1e9;
    for (let r = 0; r < 14 && (best < 0 || r <= Math.min(3, bd)); r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue; const X = cx + dx, Z = cz + dz; if (X < 0 || Z < 0 || X >= this.w || Z >= this.d) continue;
      for (const i of this.cells[Z * this.w + X]) { if (this.ok && !this.ok[i]) continue; const p = this.pos[i], d = Math.hypot(p.x - x, p.z - z) + Math.abs(p.y - y) * 3; if (d < bd) { bd = d; best = i; } }
    }
    return best;
  }
  around(a, max) { // squares you can walk to from here without a drop, the nearest first: [square, metres]
    const out = [[a, 0]], best = new Map([[a, 0]]);
    for (let k = 0; k < out.length; k++) { const [i, m] = out[k]; for (const { j, c, vy } of this.links[i]) if (vy === undefined && m + c <= max && !best.has(j)) { best.set(j, m + c); out.push([j, m + c]); } }
    return out;
  }
  random() { return this.nodes[Math.floor(Math.random() * this.nodes.length)]; }
  path(a, b) { // A* search -> list of points to go through, or null. A point with vy is reached by a drop (0) or a jump pad (> 0) instead of walking.
    if (!(a >= 0 && b >= 0)) return null; const run = ++this.run, B = this.pos[b], heap = [[0, a]], done = new Set();
    const h = i => Math.hypot(this.pos[i].x - B.x, this.pos[i].z - B.z) * 0.7;
    const push = e => { let i = heap.push(e) - 1; while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= e[0]) break; heap[i] = heap[q]; i = q; } heap[i] = e; };
    const pop = () => { const top = heap[0], e = heap.pop(); if (heap.length) { let i = 0; for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= e[0]) break; heap[i] = heap[c]; i = c; } heap[i] = e; } return top; };
    this.g[a] = 0; this.seen[a] = run; this.from[a] = -1; this.via[a] = undefined;
    while (heap.length) {
      const i = pop()[1]; if (i === b) break; if (done.has(i)) continue; done.add(i);
      for (const { j, c, vy } of this.links[i]) { const g = this.g[i] + c; if (this.seen[j] !== run || g < this.g[j] - 1e-4) { this.seen[j] = run; this.g[j] = g; this.from[j] = i; this.via[j] = vy; push([g + h(j), j]); } }
    }
    if (this.seen[b] !== run) return null;
    const out = []; for (let i = b; i >= 0; i = this.from[i]) out.push({ ...this.pos[i], vy: this.via[i] }); return out.reverse();
  }
}
