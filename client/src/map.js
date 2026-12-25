// The arena, shared by the client (movement) and the server (hit checks, spawn points). No three.js imports here.
// Both sides read the SAME file, client/assets/map.glb, so to change the map you only replace that file (1 unit = 1 m, floor centred on 0,0).
// Every triangle of the model is solid. Objects whose name starts with "jump pad" launch players upwards.
export const MAP_FILE = 'assets/map.glb';
export const WALKABLE = 0.6; // a surface is walkable up to about 53 degrees (cosine of the angle)
const CELL = 1; // size (m) of the lookup grid: a ray or a player only tests the triangles in the cells it touches

// ---------- .glb reading ----------
export function parseGLB(buffer) { // buffer: ArrayBuffer -> { json, bin }
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('Not a .glb file');
  const jl = dv.getUint32(12, true);
  return { json: JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jl))), bin: new Uint8Array(buffer, 20 + jl + 8) };
}
const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
export function readAccessor({ json, bin }, i) { // -> { array, size, normalized } (always a tightly packed copy)
  const a = json.accessors[i], v = json.bufferViews[a.bufferView], T = TYPES[a.componentType], size = SIZES[a.type], n = T.BYTES_PER_ELEMENT;
  const out = new T(a.count * size), start = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || size * n;
  for (let k = 0; k < a.count; k++) out.set(new T(bin.buffer.slice(start + k * stride, start + k * stride + size * n)), k * size);
  return { array: out, size, normalized: !!a.normalized };
}
function mul(a, b) { const o = new Array(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; }
function localMatrix(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation || [0, 0, 0, 1], [sx, sy, sz] = n.scale || [1, 1, 1], t = n.translation || [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * sx, 2 * (x * y + z * w) * sx, 2 * (x * z - y * w) * sx, 0, 2 * (x * y - z * w) * sy, (1 - 2 * (x * x + z * z)) * sy, 2 * (y * z + x * w) * sy, 0,
    2 * (x * z + y * w) * sz, 2 * (y * z - x * w) * sz, (1 - 2 * (x * x + y * y)) * sz, 0, t[0], t[1], t[2], 1];
}

// ---------- geometry helpers ----------
function closestOnTri(T, i, px, py, pz, out) { // closest point of triangle i to a point ("Real-Time Collision Detection", Ericson)
  const ax = T[i], ay = T[i + 1], az = T[i + 2], abx = T[i + 3] - ax, aby = T[i + 4] - ay, abz = T[i + 5] - az, acx = T[i + 6] - ax, acy = T[i + 7] - ay, acz = T[i + 8] - az;
  const set = (v, w) => { out.x = ax + abx * v + acx * w; out.y = ay + aby * v + acy * w; out.z = az + abz * v + acz * w; };
  const apx = px - ax, apy = py - ay, apz = pz - az, d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return set(0, 0);
  const bpx = apx - abx, bpy = apy - aby, bpz = apz - abz, d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return set(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return set(d1 / (d1 - d3), 0);
  const cpx = apx - acx, cpy = apy - acy, cpz = apz - acz, d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return set(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return set(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return set(1 - w, w); }
  const k = 1 / (va + vb + vc); set(vb * k, vc * k);
}
function rayTri(T, i, o, d) { // two-sided ray vs triangle, returns distance or Infinity
  const ax = T[i], ay = T[i + 1], az = T[i + 2], e1x = T[i + 3] - ax, e1y = T[i + 4] - ay, e1z = T[i + 5] - az, e2x = T[i + 6] - ax, e2y = T[i + 7] - ay, e2z = T[i + 8] - az;
  const px = d.y * e2z - d.z * e2y, py = d.z * e2x - d.x * e2z, pz = d.x * e2y - d.y * e2x, det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) return Infinity;
  const tx = o.x - ax, ty = o.y - ay, tz = o.z - az, u = (tx * px + ty * py + tz * pz) / det;
  if (u < -1e-6 || u > 1 + 1e-6) return Infinity;
  const qx = ty * e1z - tz * e1y, qy = tz * e1x - tx * e1z, qz = tx * e1y - ty * e1x, v = (d.x * qx + d.y * qy + d.z * qz) / det;
  if (v < -1e-6 || u + v > 1 + 1e-6) return Infinity;
  const t = (e2x * qx + e2y * qy + e2z * qz) / det;
  return t >= 0 ? t : Infinity;
}

export class GameMap {
  constructor(buffer) {
    const glb = parseGLB(buffer), j = glb.json, tris = [];
    this.pads = []; this.look = ((j.scenes || [])[0] || {}).extras || {}; // look: colours of the land around the map, see world.js
    const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
    const walk = (i, parent) => {
      const n = j.nodes[i], m = mul(parent, localMatrix(n));
      if (n.mesh !== undefined) {
        const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
        for (const p of j.meshes[n.mesh].primitives) {
          const v = readAccessor(glb, p.attributes.POSITION).array, idx = p.indices !== undefined ? readAccessor(glb, p.indices).array : v.map((_, k) => k).subarray(0, v.length / 3);
          for (const k of idx) for (let c = 0; c < 3; c++) {
            const q = m[c] * v[k * 3] + m[4 + c] * v[k * 3 + 1] + m[8 + c] * v[k * 3 + 2] + m[12 + c];
            tris.push(q); mn[c] = Math.min(mn[c], q); mx[c] = Math.max(mx[c], q);
          }
        }
        for (let c = 0; c < 3; c++) { min[c] = Math.min(min[c], mn[c]); max[c] = Math.max(max[c], mx[c]); }
        if (/^jump ?pad/i.test(n.name || '')) this.pads.push({ x: (mn[0] + mx[0]) / 2, z: (mn[2] + mx[2]) / 2, r: Math.min(mx[0] - mn[0], mx[2] - mn[2]) / 2, y: mx[1] });
      }
      for (const c of n.children || []) walk(c, m);
    };
    for (const r of j.scenes[j.scene || 0].nodes) walk(r, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    this.tris = new Float32Array(tris); this.min = min; this.max = max;
    // grid over x/z: cell -> list of triangles
    this.w = Math.ceil((max[0] - min[0]) / CELL) + 1; this.d = Math.ceil((max[2] - min[2]) / CELL) + 1;
    this.cells = Array.from({ length: this.w * this.d }, () => []);
    const T = this.tris;
    for (let i = 0; i < T.length; i += 9) {
      const x0 = this.cx(Math.min(T[i], T[i + 3], T[i + 6])), x1 = this.cx(Math.max(T[i], T[i + 3], T[i + 6]));
      const z0 = this.cz(Math.min(T[i + 2], T[i + 5], T[i + 8])), z1 = this.cz(Math.max(T[i + 2], T[i + 5], T[i + 8]));
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (this.triTouchesCell(i, x, z)) this.cells[z * this.w + x].push(i);
    }
    this.stamp = new Uint32Array(T.length / 9); this.query = 0; // remembers which triangles this query already tested
    this.box = new Float64Array(T.length / 9 * 6); // smallest and largest x, y, z of every triangle: most of them can be skipped at once
    for (let i = 0, k = 0; i < T.length; i += 9) for (let c = 0; c < 3; c++) { this.box[k++] = Math.min(T[i + c], T[i + 3 + c], T[i + 6 + c]); this.box[k++] = Math.max(T[i + c], T[i + 3 + c], T[i + 6 + c]); }
  }
  cx(x) { return Math.max(0, Math.min(this.w - 1, Math.floor((x - this.min[0]) / CELL))); }
  cz(z) { return Math.max(0, Math.min(this.d - 1, Math.floor((z - this.min[2]) / CELL))); }
  triTouchesCell(i, x, z) { // 2D separating-axis test on the triangle's edges, so long thin diagonal triangles do not fill the grid
    const T = this.tris, x0 = this.min[0] + x * CELL - 0.01, z0 = this.min[2] + z * CELL - 0.01, s = CELL + 0.02;
    for (let e = 0; e < 3; e++) {
      const a = i + e * 3, b = i + ((e + 1) % 3) * 3, c = i + ((e + 2) % 3) * 3, nx = T[b + 2] - T[a + 2], nz = T[a] - T[b];
      const side = (T[c] - T[a]) * nx + (T[c + 2] - T[a + 2]) * nz; if (Math.abs(side) < 1e-9) continue;
      const sg = Math.sign(side); let inside = false;
      for (const [px, pz] of [[x0, z0], [x0 + s, z0], [x0, z0 + s], [x0 + s, z0 + s]]) if (((px - T[a]) * nx + (pz - T[a + 2]) * nz) * sg >= 0) inside = true;
      if (!inside) return false;
    }
    return true;
  }

  // Distance along the ray (d = unit vector) to the first triangle, or `max` when nothing is hit.
  raycast(o, d, max) {
    this.query++; this.hitTri = -1; const down = !d.x && !d.z, B = this.box;
    let best = max, x = Math.floor((o.x - this.min[0]) / CELL), z = Math.floor((o.z - this.min[2]) / CELL);
    const sx = d.x > 0 ? 1 : -1, sz = d.z > 0 ? 1 : -1, dx = Math.abs(d.x) < 1e-12 ? Infinity : CELL / Math.abs(d.x), dz = Math.abs(d.z) < 1e-12 ? Infinity : CELL / Math.abs(d.z);
    let tx = dx === Infinity ? Infinity : ((x + (sx > 0 ? 1 : 0)) * CELL + this.min[0] - o.x) / d.x, tz = dz === Infinity ? Infinity : ((z + (sz > 0 ? 1 : 0)) * CELL + this.min[2] - o.z) / d.z;
    for (let t = 0; t <= best;) {
      if (x >= 0 && z >= 0 && x < this.w && z < this.d) for (const i of this.cells[z * this.w + x]) {
        const k = i / 9 * 6; if (down && (B[k] > o.x + 0.001 || B[k + 1] < o.x - 0.001 || B[k + 4] > o.z + 0.001 || B[k + 5] < o.z - 0.001)) continue;
        if (this.stamp[i / 9] === this.query) continue; this.stamp[i / 9] = this.query;
        const h = rayTri(this.tris, i, o, d); if (h < best) { best = h; this.hitTri = i; }
      }
      if (tx === Infinity && tz === Infinity) break;
      if (tx < tz) { t = tx; tx += dx; x += sx; } else { t = tz; tz += dz; z += sz; }
    }
    return best;
  }

  // Direction in which the surface hit by the last raycast faces (towards the shooter), or null if nothing was hit.
  hitNormal(d) {
    const i = this.hitTri, T = this.tris; if (i < 0) return null;
    const ax = T[i + 3] - T[i], ay = T[i + 4] - T[i + 1], az = T[i + 5] - T[i + 2], bx = T[i + 6] - T[i], by = T[i + 7] - T[i + 1], bz = T[i + 8] - T[i + 2];
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, l = (Math.hypot(x, y, z) || 1) * (x * d.x + y * d.y + z * d.z > 0 ? -1 : 1);
    return { x: x / l, y: y / l, z: z / l };
  }

  // Push an upright capsule (feet at p, radius r, height h) out of the map. Changes p; returns { ground, ceil, hit }.
  collide(p, r, h) {
    const res = { ground: false, ceil: false, hit: false }, q = this._q || (this._q = { x: 0, y: 0, z: 0 }), T = this.tris, B = this.box;
    const n = Math.max(1, Math.ceil((h - 2 * r) / (r * 0.9))); // the capsule is tested as a stack of overlapping spheres
    for (let it = 0; it < 6; it++) {
      let deep = 1e-4, nx = 0, ny = 0, nz = 0;
      const x0 = this.cx(p.x - r), x1 = this.cx(p.x + r), z0 = this.cz(p.z - r), z1 = this.cz(p.z + r);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) for (const i of this.cells[z * this.w + x]) {
        const k = i / 9 * 6; if (B[k + 2] > p.y + h || B[k + 3] < p.y || B[k] > p.x + r || B[k + 1] < p.x - r || B[k + 4] > p.z + r || B[k + 5] < p.z - r) continue;
        for (let s = 0; s <= n; s++) {
          const cy = p.y + r + (h - 2 * r) * s / n;
          closestOnTri(T, i, p.x, cy, p.z, q);
          const dx = p.x - q.x, dy = cy - q.y, dz = p.z - q.z, l = Math.hypot(dx, dy, dz);
          if (l < r && r - l > deep && l > 1e-7) { deep = r - l; nx = dx / l; ny = dy / l; nz = dz / l; }
        }
      }
      if (deep <= 1e-4) break;
      res.hit = true;
      if (ny > WALKABLE) { p.y += deep / ny; res.ground = true; res.ny = Math.min(res.ny || 1, ny); continue; } // walkable slope: straight up, so you neither slide back nor lose speed
      p.x += nx * deep; p.y += ny * deep; p.z += nz * deep; if (ny < -0.5) res.ceil = true;
    }
    return res;
  }
  // Is there room for a capsule here? (used for standing up again under something low)
  isFree(p, r, h) { const c = { x: p.x, y: p.y + 0.03, z: p.z }; const m = this.collide(c, r, h); return !m.hit || Math.hypot(c.x - p.x, c.y - p.y - 0.03, c.z - p.z) < 0.02; }
  padAt(p) { return this.pads.find(q => Math.hypot(p.x - q.x, p.z - q.z) < q.r && Math.abs(p.y - q.y) < 0.35) || null; }
  // Random open-air spot on the ground floor: the first thing below the sky must be the floor, with free space around it.
  randomSpot(x0, x1, z0, z1, rnd = Math.random) {
    for (let k = 0; k < 400; k++) {
      const x = x0 + (x1 - x0) * rnd(), z = z0 + (z1 - z0) * rnd(), top = this.max[1] + 5;
      const y = top - this.raycast({ x, y: top, z }, { x: 0, y: -1, z: 0 }, 100);
      if (y < -0.1 || y > 0.45 || this.pads.some(q => Math.hypot(x - q.x, z - q.z) < q.r + 1)) continue;
      const p = { x, y: y + 0.02, z }; if (this.isFree(p, 0.7, 1.9)) return p;
    }
    return null;
  }
}
