// Builds the maps "Depot", "Ruins", "Dojo" and "Village" from the lists of blocks below and writes them to client/assets/maps/.
// Change a number, then run:   node\node.exe tools\make-maps.js      and restart the server.   1 unit = 1 m, y = up, floor at y = 0.
// Teams start at the two ends of the z axis. Everything inside mirrored(...) is built twice: once as written and once turned by 180 degrees, so both teams get the same map.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '../client/assets/maps');

class MapBuilder {
  constructor() { this.parts = new Map(); this.turn = false; }
  mirrored(build) { for (const t of [false, true]) { this.turn = t; build(t); } this.turn = false; }
  face(color, name, pts) { // a flat polygon, corners counter-clockwise seen from outside
    const key = name + '|' + color; if (!this.parts.has(key)) this.parts.set(key, { name, color, tris: [] }); const s = this.turn ? -1 : 1, q = pts.map(([x, y, z]) => [x * s, y, z * s]);
    for (let i = 1; i < q.length - 1; i++) this.parts.get(key).tris.push(q[0], q[i], q[i + 1]);
  }
  solid(color, bottom, top, name = 'map') { // bottom and top: the same number of corners, clockwise seen from above
    const n = bottom.length; this.face(color, name, [...top].reverse()); this.face(color, name, bottom);
    for (let i = 0; i < n; i++) { const k = (i + 1) % n; this.face(color, name, [bottom[k], bottom[i], top[i], top[k]]); }
  }
  // box: from corner (x0, y0, z0) to corner (x1, y1, z1)
  box(color, x0, y0, z0, x1, y1, z1, name) { const c = y => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]]; this.solid(color, c(y0), c(y1), name); }
  // ramp: rises from y0 to y1 towards dir ('+x', '-x', '+z', '-z')
  ramp(color, x0, z0, x1, z1, y0, y1, dir) { const h = (x, z) => ({ '+x': x === x1, '-x': x === x0, '+z': z === z1, '-z': z === z0 })[dir] ? y1 : y0 + 0.02, c = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]; this.solid(color, c.map(([x, z]) => [x, y0, z]), c.map(([x, z]) => [x, h(x, z), z])); }
  round(color, x, z, r, y0, y1, n = 10, r1 = r) { const c = (y, r) => Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * 6.2832) * r, y, z + Math.sin(i / n * 6.2832) * r]); this.solid(color, c(y0, r), c(y1, r1)); } // r1 = another radius at the top (a cone)
  ball(color, x, z, r, y, n = 7) { this.round(color, x, z, r * 0.55, y, y + r * 0.6, n, r); this.round(color, x, z, r, y + r * 0.6, y + r * 1.3, n, r * 0.95); this.round(color, x, z, r * 0.95, y + r * 1.3, y + r * 2, n, r * 0.4); }
  wall(color, x0, y0, z0, x1, y1, z1, holes, trim) { // a wall with doors and windows: [from, to, bottom, top], from and to along the wall. trim = colour of the frames, 5 cm thicker than the wall
    const X = x1 - x0 > z1 - z0, put = (c, a, b, lo, hi, e = 0) => { if (b - a > 0.001 && hi - lo > 0.001) X ? this.box(c, a, lo, z0 - e, b, hi, z1 + e) : this.box(c, x0 - e, lo, a, x1 + e, hi, b); }; let at = X ? x0 : z0;
    for (const [a, b, lo, hi] of [...holes].sort((p, q) => p[0] - q[0])) { put(color, at, a, y0, y1); put(color, a, b, y0, lo); put(color, a, b, hi, y1); at = b; const t = lo > y0 ? 0.03 : 0; for (const s of [a, b]) put(trim, s - 0.08, s + 0.08, lo + (lo ? 0.03 : 0), hi - 0.03, 0.05); put(trim, a - 0.08, b + 0.08, hi - 0.03, hi + 0.13, 0.05); if (t) put(trim, a - 0.08, b + 0.08, lo - 0.09, lo + 0.03, 0.05); }
    put(color, at, X ? x1 : z1, y0, y1);
  }
  // roof with the ridge along z: two sloping plates, t thick, h higher in the middle. gable: the three-sided wall below it
  roof(color, x0, z0, x1, z1, y, h, t) { const x = (x0 + x1) / 2, p = (a, ya, b, yb) => e => [[a, ya + e, z0], [b, yb + e, z0], [b, yb + e, z1], [a, ya + e, z1]]; for (const c of [p(x0, y, x, y + h), p(x, y + h, x1, y)]) this.solid(color, c(0), c(t)); }
  gable(color, x0, z0, x1, z1, y, h) { const x = (x0 + x1) / 2, c = (a, b, y) => [[a, y, z0], [b, y, z0], [b, y, z1], [a, y, z1]]; this.solid(color, c(x0, x1, y), c(x - 0.02, x + 0.02, y + h)); }
  rock(color, x, z, r, h) { const ring = (k, y) => Array.from({ length: 6 }, (_, i) => { const a = i / 6 * 6.2832 + r, s = k * r * [0.85, 1.08, 0.95][i % 3]; return [x + Math.cos(a) * s, y, z + Math.sin(a) * s]; }); this.solid(color, ring(1, 0), ring(0.6, h)); }
  pad(x, z) { const n = 'jump pad'; this.box('e8edf5', x - 1.4, 0, z - 1.4, x + 1.4, 0.1, z + 1.4, n + (this.turn ? ' b' : ' a')); this.box('1f8fff', x - 1, 0.1, z - 1, x + 1, 0.16, z + 1); }
  save(file, look) { // look: colours of the land around the map (ground, hills, trees, haze, sky) and snow: 1 = it is snowing, see client/src/world.js
    const nodes = [], meshes = [], accessors = [], bufferViews = [], materials = [], chunks = []; let off = 0; const lin = h => { const v = parseInt(h, 16) / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    for (const { name, color, tris } of this.parts.values()) {
      const f = new Float32Array(tris.flat()), b = Buffer.from(f.buffer), idx = Buffer.from(new Uint32Array(tris.map((_, i) => i)).buffer), min = [0, 1, 2].map(c => Math.min(...tris.map(p => Math.fround(p[c])))), max = [0, 1, 2].map(c => Math.max(...tris.map(p => Math.fround(p[c]))));
      bufferViews.push({ buffer: 0, byteOffset: off, byteLength: b.length }, { buffer: 0, byteOffset: off + b.length, byteLength: idx.length }); off += b.length + idx.length; chunks.push(b, idx);
      accessors.push({ bufferView: bufferViews.length - 2, componentType: 5126, count: tris.length, type: 'VEC3', min, max }, { bufferView: bufferViews.length - 1, componentType: 5125, count: tris.length, type: 'SCALAR' });
      materials.push({ name: color, pbrMetallicRoughness: { baseColorFactor: [lin(color.slice(0, 2)), lin(color.slice(2, 4)), lin(color.slice(4, 6)), 1], metallicFactor: 0 } });
      meshes.push({ primitives: [{ attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1, material: materials.length - 1 }] }); nodes.push({ name, mesh: meshes.length - 1 });
    }
    const bin = Buffer.concat(chunks), json = Buffer.from(JSON.stringify({ asset: { version: '2.0', generator: 'LANSHOTS make-maps' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i), extras: look }], nodes, meshes, materials, accessors, bufferViews, buffers: [{ byteLength: bin.length }] }));
    const J = Buffer.concat([json, Buffer.alloc((4 - json.length % 4) % 4, 32)]), h = Buffer.alloc(20), h2 = Buffer.alloc(8);
    h.write('glTF', 0, 'latin1'); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + J.length + bin.length, 8); h.writeUInt32LE(J.length, 12); h.write('JSON', 16, 'latin1'); h2.writeUInt32LE(bin.length, 0); h2.write('BIN\0', 4, 'latin1');
    fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, file), Buffer.concat([h, J, h2, bin])); console.log(file, Math.round((28 + J.length + bin.length) / 1024) + ' KB');
  }
}

// ---------------- Depot: a warehouse with an upper floor in the middle, shipping containers around it ----------------
{
  const m = new MapBuilder(), WALL = 'c9ced8', TRIM = '39435c', FLOOR2 = '8d96a8', WOOD = 'b98a4e', YEL = 'e8b820';
  // ground: a dark road between two lighter yards
  m.box('4a5160', -7, -0.4, -36, 7, 0, 36); m.box('6a7282', -22, -0.4, -36, -7, 0, 36); m.box('6a7282', 7, -0.4, -36, 22, 0, 36);
  // a container: x, z = centre, long side along x or z, y = height it stands on
  const container = (color, x, z, along = 'z', y = 0, len = 6) => { const a = along === 'z' ? [1.25, len / 2] : [len / 2, 1.25], X = a[0], Z = a[1]; m.box(color, x - X, y, z - Z, x + X, y + 2.5, z + Z);
    for (const s of [-1, 1]) for (const e of [-1, 1]) m.box(TRIM, x + s * X - (s > 0 ? 0.12 : 0.06), y - 0.02, z + e * Z - (e > 0 ? 0.12 : 0.06), x + s * X + (s > 0 ? 0.06 : 0.12), y + 2.52, z + e * Z + (e > 0 ? 0.06 : 0.12)); }; // steel corner posts, 2 cm longer than the container at both ends: two colours in the same plane flicker
  const crate = (x, z, s = 1.2, y = 0) => { m.box(WOOD, x - s / 2, y, z - s / 2, x + s / 2, y + s, z + s / 2); };
  m.mirrored(turned => {
    // warehouse: 18 x 16 m. This is one half (z < 0) of it.
    m.box(WALL, -9, 0, -8, -2.5, 5.4, -7.6); m.box(WALL, 2.5, 0, -8, 9, 5.4, -7.6); m.box(WALL, -2.5, 3, -8, 2.5, 5.4, -7.6); // front with a big gate
    m.box(WALL, -9, 0, -7.6, -8.6, 5.4, -5); m.box(WALL, -9, 0, -2, -8.6, 5.4, 0); m.box(WALL, -9, 3.6, -5, -8.6, 5.4, -2); // side with an opening
    m.box(WALL, 8.6, 0, -7.6, 9, 2.8, 0); m.box(WALL, 8.6, 2.8, -7.6, 9, 5.4, -6); m.box(WALL, 8.6, 2.8, -3.6, 9, 5.4, 0); m.box(WALL, 8.6, 4.9, -6, 9, 5.4, -3.6); // side with a door to the catwalk
    m.box(TRIM, -9.4, 5.4, -8.4, 9.4, 5.7, 0); // roof
    m.box(YEL, -2.9, -0.02, -8.15, -2.46, 3.2, -7.45); m.box(YEL, 2.46, -0.02, -8.15, 2.9, 3.2, -7.45); m.box(YEL, -2.9, 3.2, -8.15, 2.9, 3.5, -7.45); // gate frame
    // upper floor along the closed side, with a ramp up to it
    m.box(FLOOR2, 4.6, 2.6, -7.6, 8.6, 2.8, 0); m.ramp(FLOOR2, -0.6, -7.4, 4.6, -5.4, 0, 2.8, '+x');
    m.box(TRIM, 4.6, 2.8, -4.4, 4.75, 3.7, 0); m.box(TRIM, 4.65, 0, -0.35, 4.95, 2.6, 0);
    m.box('2f3a55', -4.6, 0, -3.2, -3.4, 1.3, 0); crate(1.4, -2.2, 1.3); // machines in the middle
    // yard
    container('d8473f', -14, -14); container('2f6fd0', -14, -20.4, 'x'); container('3f9d5a', -14, -16.1, 'z', 2.5, 6.2); m.ramp(WOOD, -18.9, -12.9, -15.25, -11.2, 0, 2.5, '+x');
    container('e0902c', 13.5, -13.5, 'x'); container('2f6fd0', 17.4, -18.6); container('d8473f', 11, -21.2, 'x');
    m.box(TRIM, 9, 2.62, -6, 12.2, 2.8, -3.6); m.box(TRIM, 12.2, 2.5, -12.25, 13.8, 2.8, -3.6); // catwalk from the container to the upper floor
    m.box(TRIM, 13.4, 0, -4, 13.8, 2.5, -3.6);
    crate(-6.6, -11.5); crate(-6.6, -12.8); crate(-6.6, -12.1, 1, 1.2); crate(6.2, -10.8, 1.5); crate(18.5, -8, 1.4); crate(18.6, -9.6, 1.2); crate(-19.6, -4, 1.4); crate(-18, -4.3, 1.1);
    for (const x of [-3.6, 0, 3.6]) m.box(x ? 'd5d9e0' : YEL, x - 1.2, 0, -16.4 - (x ? 0 : 2.4), x + 1.2, 1.1, -15.9 - (x ? 0 : 2.4)); // road blocks
    m.pad(-13, -6.5);
    // start area
    container(turned ? '2f62e0' : 'd8323f', -5, -27.5, 'x'); container(turned ? '2f62e0' : 'd8323f', 8, -27.5, 'x', 0, 7); m.box(WALL, -17, 0, -28, -11.5, 2.4, -27.4); m.box(WALL, 14.5, 0, -28, 18, 2.4, -27.4);
    crate(1.4, -25.2, 1.3);
  });
  m.save('Depot.glb');
}

// ---------------- Ruins: a stepped temple in the middle, columns, arches and two covered passages ----------------
{
  const m = new MapBuilder(), SAND = 'd9b878', STONE = 'c7a66b', DARK = '9a7b4a', LIGHT = 'e8d3a0', GRASS = '7f9a4c', BLUE = '3fb3b8';
  m.box(SAND, -10, -0.4, -38, 10, 0, 38); m.box('cfae70', -24, -0.4, -38, -10, 0, 38); m.box('cfae70', 10, -0.4, -38, 24, 0, 38);
  // temple: two steps and a roof on columns
  m.box(STONE, -8, 0, -7, 8, 1.6, 7); m.box(LIGHT, -5, 1.6, -4, 5, 3.0, 4);
  for (const x of [-4.4, 4.4]) for (const z of [-3.4, 3.4]) m.round(LIGHT, x, z, 0.4, 3, 6);
  m.box(DARK, -5.4, 6, -4.4, 5.4, 6.4, 4.4); m.box(BLUE, -0.6, 3, -0.6, 0.6, 4.2, 0.6);
  m.mirrored(() => {
    m.ramp(DARK, -2, -11, 2, -7, 0, 1.6, '+z'); m.ramp(DARK, 5, -1.6, 8, 1.6, 1.6, 3, '-x'); m.ramp(DARK, 8, 3.4, 12, 6.4, 0, 1.6, '-x'); // stairs of the temple
    m.box(STONE, -8, 1.6, -7, -4, 2.6, -6.6); m.box(STONE, 4, 1.6, -7, 8, 2.6, -6.6);
    // covered passage along the side: walls with openings and a walkable roof
    m.box(STONE, -21, 0, -16, -20.4, 3, 0); m.box(STONE, -16.6, 0, -16, -16, 3, -10.5); m.box(STONE, -16.6, 0, -7.5, -16, 3, -2.5); m.box(DARK, -21.4, 3, -16.4, -15.6, 3.3, 0);
    m.ramp(DARK, -21, -22.9, -16, -16.4, 0, 3.3, '+z');
    // the same side: broken wall and columns
    m.box(LIGHT, 12, 0, -12.4, 16.5, 2.8, -11.8); m.box(LIGHT, 16.5, 0, -12.4, 19, 1.2, -11.8); m.box(LIGHT, 11.4, 0, -16.5, 12, 2.2, -11.8);
    for (const [x, z, h] of [[-8, -13, 4], [-4, -14.5, 1.4], [4, -14.5, 4], [8, -13, 2.4], [15, -5.5, 3.2], [15, -8.5, 1]]) { m.round(LIGHT, x, z, 0.55, 0.25, h); m.box(DARK, x - 0.8, 0, z - 0.8, x + 0.8, 0.25, z + 0.8); }
    // arch in front of the start area
    m.box(STONE, -4.2, 0, -21.6, -2.6, 4, -20); m.box(STONE, 2.6, 0, -21.6, 4.2, 4, -20); m.box(DARK, -4.6, 4, -21.9, 4.6, 4.7, -19.7);
    m.box(STONE, -12, 0, -21.2, -4.2, 2.3, -20.4); m.box(STONE, 4.2, 0, -21.2, 9, 2.3, -20.4); m.box(STONE, 13, 0, -22, 17, 1.2, -20.8);
    m.box(GRASS, -9.5, 0, -28.5, -6.5, 0.9, -25.5); m.box(GRASS, 6.5, 0, -29.5, 10.5, 0.9, -26.5); m.round(DARK, -8, -27, 0.3, 0.9, 3); m.round('5f8a3e', -8, -27, 1.5, 3, 4.6, 7); m.round(DARK, 8.5, -28, 0.3, 0.9, 3.2); m.round('5f8a3e', 8.5, -28, 1.6, 3.2, 5, 7);
    m.box(LIGHT, 17, 0, -28, 20, 2, -25.5); m.box(LIGHT, -18.5, 0, -29, -15, 1.8, -27.5); m.box(LIGHT, -1.2, 0, -26.5, 1.2, 1.2, -25.6);
    m.pad(19.5, -17);
  });
  m.save('Ruins.glb');
}

// ---------------- Dojo: a small Japanese courtyard for 1 against 1 and 2 against 2. An open hall in the middle, a garden on your left, stairs to a covered gallery on your right ----------------
{
  const m = new MapBuilder(), WOOD = 'b98a5a', DARK = '5d3d2a', RED = 'c0392f', ROOF = '4a5d6e', PAPER = 'f4ecd8', STONE = '8f969c', PINK = 'f0a3c0';
  const rect = (x, z, y) => [[-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z]], lamp = (x, z, y = 0) => { m.round(STONE, x, z, 0.36, y, y + 0.2, 6); m.round(STONE, x, z, 0.16, y + 0.2, y + 0.8, 6); m.round('ffe08a', x, z, 0.24, y + 0.8, y + 1.15, 6); m.round(STONE, x, z, 0.42, y + 1.15, y + 1.35, 6); };
  m.box('d9cdb0', -12, -0.4, -17, 12, 0, 17);
  // the hall: wooden floor, mats, a paper screen in the middle, two roofs on top of each other
  m.box(WOOD, -5.5, 0, -5, 5.5, 0.35, 5); m.box('cfc183', -4.3, 0.35, -3.8, 4.3, 0.37, 3.8);
  m.box(PAPER, -1.72, 0.3, -0.06, 1.72, 2.42, 0.06); for (const x of [-1.8, 0, 1.8]) m.box(DARK, x - 0.1, 0.25, -0.11, x + 0.1, 2.55, 0.11); m.box(DARK, -1.75, 2.4, -0.09, 1.75, 2.5, 0.09);
  m.box('a5794c', -5.4, 3.82, -4.9, 5.4, 3.92, 4.9); m.solid(ROOF, rect(7.2, 6.6, 3.9), rect(7.2, 6.6, 4.1)); m.solid(ROOF, rect(6.8, 6.2, 4.1), rect(2.8, 2.3, 5.6)); m.box(PAPER, -2.4, 5.6, -1.9, 2.4, 6.4, 1.9); m.solid(ROOF, rect(3.5, 3, 6.4), rect(3.5, 3, 6.55)); m.solid(ROOF, rect(3.2, 2.7, 6.55), rect(0.4, 0.4, 7.9)); m.round('e8b820', 0, 0, 0.24, 7.9, 8.5, 6);
  m.mirrored(turned => { // one half of the map (z < 0)
    const team = turned ? '2f62e0' : 'd8323f';
    for (const x of [-5, -2, 5]) m.round(RED, x, -4.5, 0.24, 0.3, 3.87, 8);
    m.box(DARK, -5.2, 2.9, -4.64, 5.2, 3.15, -4.36); m.box(PAPER, -5.1, 3.1, -4.55, 5.1, 3.85, -4.45); for (const x of [-5, 5]) { m.box(DARK, x - 0.14, 2.9, -4.36, x + 0.14, 3.15, 0); m.box(PAPER, x - 0.05, 3.1, -4.45, x + 0.05, 3.85, 0.03); } // beams
    m.box(PAPER, -4.7, 0.48, -4.56, -2.3, 2.95, -4.44); m.box(DARK, -4.76, 0.32, -4.6, -2.24, 0.5, -4.4); m.box(DARK, -3.56, 0.45, -4.6, -3.44, 2.97, -4.4); // paper walls
    m.box(PAPER, 4.94, 0.48, -4.22, 5.06, 2.95, -1.68); m.box(DARK, 4.9, 0.32, -4.26, 5.1, 0.5, -1.65); m.box(DARK, 4.9, 0.45, -3.04, 5.1, 2.97, -2.92); m.box(DARK, 4.86, 0.3, -1.7, 5.14, 2.99, -1.5);
    m.box(DARK, 2, 0.3, -3, 3.8, 1.3, -2.3); m.box(RED, 1.94, 1.3, -3.06, 3.86, 1.38, -2.24); // chest
    for (const [x, z, a, b] of [[-7.2, -6.6, 1, 1], [7.2, -6.6, -1, 1]]) m.solid(ROOF, a > 0 ? [[x, 4.1, z], [x + 1.6, 4.1, z], [x, 4.1, z + 1.6]] : [[x - 1.6, 4.1, z], [x, 4.1, z], [x, 4.1, z + 1.6]], a > 0 ? [[x - 0.35, 4.75, z - 0.35], [x + 1.6, 4.12, z], [x, 4.12, z + 1.6]] : [[x - 1.6, 4.12, z], [x + 0.35, 4.75, z - 0.35], [x, 4.12, z + 1.6]]); // roof corners that point upwards
    m.box(PAPER, 6.32, 0.2, -0.05, 8.48, 1.97, 0.05); for (const x of [6.3, 7.4, 8.5]) m.box(DARK, x - 0.08, 0, -0.1, x + 0.08, 2.1, 0.1); m.box(DARK, 6.3, 1.95, -0.09, 8.5, 2.05, 0.09); m.box(DARK, 6.3, 0.1, -0.09, 8.5, 0.22, 0.09); // screen next to the hall
    // gallery on the right: stairs, a covered floor 2.5 m up, a way through below it
    m.ramp(WOOD, 8.9, -14.4, 12, -9, 0, 2.5, '+z'); m.box(WOOD, 8.6, 2.3, -9, 12, 2.5, -1);
    m.box(RED, 8.6, 2.5, -9, 8.74, 3.35, -5.8); m.box(RED, 8.6, 2.5, -4.2, 8.74, 3.35, -1); m.box(RED, 10.6, 2.5, -1.14, 12, 3.35, -1);
    for (const z of [-8.7, -5, -1.3]) m.round(DARK, 8.86, z, 0.13, 0, 2.3, 6); for (const z of [-8.9, -1.1]) m.round(DARK, 8.67, z, 0.1, 3.35, 4.75, 6);
    m.solid(ROOF, [[8.1, 4.7, -9.5], [12, 4.7, -9.5], [12, 4.7, -0.5], [8.1, 4.7, -0.5]], [[8.1, 4.85, -9.5], [12, 5.7, -9.5], [12, 5.7, -0.5], [8.1, 4.85, -0.5]]); m.box(DARK, 10.2, 0, -6, 11.8, 1.05, -4.9);
    // garden on the left: pond, rocks, a cherry tree, a bamboo fence
    m.box('9db36a', -12, 0, -11.6, -6.6, 0.02, -0.4); m.box(STONE, -11.5, 0, -9.9, -8.1, 0.11, -6.4); m.box('58b6cf', -11.2, 0.11, -9.6, -8.4, 0.13, -6.7);
    m.rock(STONE, -6.8, -7.6, 1.05, 1.35); m.rock('7d848b', -7.9, -6.4, 0.65, 0.8); m.rock('7d848b', -11.4, -10.3, 0.5, 0.6); lamp(-6.4, -10.7);
    m.round(DARK, -10.2, -11.4, 0.2, 0, 2.4, 6); m.round(PINK, -10.2, -11.4, 1.7, 2.4, 3.9, 7); m.round('f7bdd2', -10, -11.3, 1.1, 3.9, 4.9, 7);
    m.box('8fae4b', -11.95, 0, -4.9, -9.5, 2, -4.78); for (const x of [-11.8, -10.7, -9.55]) m.round('6f8c39', x, -4.84, 0.1, 0, 2.15, 6);
    m.pad(-9.9, -2.3);
    // start area: a wall with a red gate, stepping stones, flags in the colour of the team
    for (const x of [-2.1, 2.1]) m.round(RED, x, -12.2, 0.24, 0, 3.7, 8); m.box(RED, -2.8, 2.9, -12.3, 2.8, 3.15, -12.1); m.box(ROOF, -3.3, 3.7, -12.5, 3.3, 3.98, -11.9);
    for (const [a, b] of [[-8, -2.34], [2.34, 6.6]]) { m.box(PAPER, a, 0, -12.32, b, 2.1, -12.08); m.box(ROOF, a - (a < 0 ? 0.15 : 0), 2.1, -12.5, b + (a < 0 ? 0 : 0.15), 2.25, -11.9); m.box(DARK, a - 0.03, 0, -12.36, b + 0.03, 0.25, -12.04); }
    for (const z of [-15.7, -14.3, -12.2, -10.7, -9.3, -7.9, -6.5]) m.box('a8a79f', -0.9, 0, z - 0.45, 0.9, 0.03, z + 0.45);
    for (const x of [-4.4, 4.4]) { m.round(DARK, x, -12.75, 0.05, 0, 3.6, 6); m.box(team, x + 0.05, 1.3, -12.77, x + 0.85, 3.5, -12.73); }
    m.box(DARK, 4.4, 0, -15.4, 6.2, 1.05, -14.5); lamp(-5.2, -15); m.rock(STONE, -9.8, -15.2, 0.9, 1.2);
  });
  m.save('Dojo.glb', { ground: '7f9f52', hills: '6f9256', trees: 'd98aac', haze: 'efdfe6', sky: '5f9fe0' });
}

// ---------------- Village: a small village in the snow. A square with a big tree in the middle, an inn with an upper floor on your left, a barn with a loft on your right, frozen ponds at both sides ----------------
{
  const m = new MapBuilder(), SNOW = 'd2dce8', ROOF = 'dde6f0', PATH = 'a9b4c1', ICE = '86c3e0', WOOD = 'a06a40', DARK = '5a3a26', PLANK = 'c0915f', STONE = '8791a0', RED = 'b23a2f', WHITE = 'e4e9f0', LIGHT = 'ffd76a', PINE = '2f7551';
  m.box(SNOW, -23, -0.4, -31, 23, 0, 31);
  // the tree on the square, with balls, a star and presents
  m.round(STONE, 0, 0, 2.3, 0, 0.5, 10); m.round(SNOW, 0, 0, 2.1, 0.5, 0.56, 10); m.round(DARK, 0, 0, 0.35, 0.45, 1.2, 6);
  const tiers = [[2.4, 0.95, 0.95, 3], [1.95, 0.7, 2.7, 4.6], [1.45, 0.4, 4.3, 6], [0.95, 0.05, 5.7, 7.5]], balls = ['d8323f', 'ffd23f', '2f62e0', 'e8edf5'];
  tiers.forEach(([a, b, y0, y1], i) => { m.round(PINE, 0, 0, a, y0, y1, 10, b); m.round(ROOF, 0, 0, a + 0.05, y0 - 0.04, y0 + 0.14, 10, a - 0.1); for (let k = 0; k < 7 - i; k++) { const w = k / (7 - i) * 6.2832 + i, t = 0.35 + (k % 2) * 0.25, r = a + (b - a) * t, y = y0 + (y1 - y0) * t; m.ball(balls[(k + i) % 4], Math.cos(w) * r, Math.sin(w) * r, 0.17, y - 0.17); } });
  m.ball('ffd23f', 0, 0, 0.36, 7.35, 5);
  const pine = (x, z, s = 1) => { m.round(DARK, x, z, 0.26 * s, 0, 1.3 * s, 6); m.round(PINE, x, z, 1.7 * s, 1.1 * s, 3 * s, 7, 0.6 * s); m.round(ROOF, x, z, 1.05 * s, 2.55 * s, 2.8 * s, 7, 0.75 * s); m.round(PINE, x, z, 1.2 * s, 2.8 * s, 4.6 * s, 7, 0.1); };
  const present = (color, x, z, s, y = 0, h = s * 1.5, b = 0.07) => { m.box(color, x - s, y, z - s, x + s, y + h, z + s); m.box(LIGHT, x - s - 0.02, y + 0.03, z - b, x + s + 0.02, y + h + 0.02, z + b); m.box(LIGHT, x - b, y + 0.03, z - s - 0.02, x + b, y + h + 0.025, z + s + 0.02); };
  const lamp = (x, z) => { m.round(DARK, x, z, 0.07, 0, 3, 6); m.box(DARK, x - 0.2, 3, z - 0.2, x + 0.2, 3.06, z + 0.2); m.box(LIGHT, x - 0.15, 3.06, z - 0.15, x + 0.15, 3.42, z + 0.15); m.box(ROOF, x - 0.24, 3.42, z - 0.24, x + 0.24, 3.54, z + 0.24); };
  const bales = (x, z, y = 0) => m.box('cfa63f', x - 0.65, y, z - 0.45, x + 0.65, y + 0.9, z + 0.45);
  m.mirrored(turned => { // one half of the map (z < 0)
    const team = turned ? '2f62e0' : 'd8323f';
    m.box(PATH, -2.6, 0, -31, 2.6, 0.02, -2.4); m.box(PATH, -9, 0, -16, -2.6, 0.02, -14); m.box(PATH, 2.6, 0, -17, 8, 0.02, -13); // trodden paths
    // inn: ground floor
    m.box(PLANK, -18.8, 0, -18.8, -9.2, 0.04, -9.2);
    m.wall(WOOD, -19, 0, -19, -18.7, 3, -9, [[-12, -10.5, 1.1, 2.2]], DARK); m.wall(WOOD, -9.3, 0, -19, -9, 3, -9, [[-16, -14, 0, 2.4], [-12.5, -11, 1.1, 2.2]], DARK);
    m.wall(WOOD, -18.7, 0, -19, -9.3, 3, -18.7, [[-13, -11, 0, 2.4], [-16.5, -15, 1.1, 2.2]], DARK); m.wall(WOOD, -18.7, 0, -9.3, -9.3, 3, -9, [[-18, -16, 0, 2.4], [-13.5, -12, 1.1, 2.2]], DARK);
    m.ramp(PLANK, -18.7, -17.6, -16.9, -12, 0.03, 3, '+z'); m.box(DARK, -16.9, 0, -17.2, -16.75, 0.9, -12); // stairs
    m.box(DARK, -15, 0, -15.4, -14.3, 1.05, -12.4); m.box(PLANK, -15.1, 1.05, -15.5, -14.2, 1.13, -12.3); // bar
    m.round(DARK, -11.6, -11.8, 0.16, 0, 0.75, 6); m.round(PLANK, -11.6, -11.8, 0.75, 0.75, 0.83, 8); // table
    m.box('9c3b30', -14, 0.03, -18, -11, 0.06, -14.6); m.box(STONE, -10.5, 0, -18.7, -9.3, 2.8, -17.2); m.box('ff8f3a', -10.55, 0.25, -18.3, -10.45, 1, -17.6); m.box(STONE, -10.4, 5.7, -18.2, -9.4, 9, -17.2); m.box(ROOF, -10.45, 9, -18.25, -9.35, 9.15, -17.15); // fireplace and chimney
    // inn: upper floor with a balcony
    m.box(PLANK, -16.9, 2.8, -18.7, -9.3, 3, -9.3); m.box(PLANK, -18.7, 2.8, -12, -16.9, 3, -9.3); m.box(PLANK, -18.7, 2.8, -18.7, -16.9, 3, -17.6); m.box(DARK, -16.9, 3, -17.6, -16.76, 3.9, -12.9);
    m.wall(WOOD, -19, 3, -19, -18.7, 5.6, -9, [[-11.5, -10, 3.9, 5]], DARK); m.wall(WOOD, -9.3, 3, -19, -9, 5.6, -9, [[-16, -14, 3, 5.2], [-12.4, -10.8, 3.9, 5]], DARK);
    m.wall(WOOD, -18.7, 3, -19, -9.3, 5.6, -18.7, [[-14.6, -13, 3.9, 5]], DARK); m.wall(WOOD, -18.7, 3, -9.3, -9.3, 5.6, -9, [[-16.2, -14.2, 3.9, 5], [-12.6, -10.6, 3.9, 5]], DARK);
    m.box(DARK, -9, 2.8, -17.6, -7.2, 3, -12.4); m.box(WHITE, -7.34, 3, -17.6, -7.2, 3.9, -12.4); m.box(WHITE, -9, 3, -17.6, -7.34, 3.9, -17.46); m.box(WHITE, -9, 3, -12.54, -7.34, 3.9, -12.4); for (const z of [-17.3, -12.7]) m.round(DARK, -7.45, z, 0.12, 0, 2.8, 6);
    m.box(RED, -11.4, 3, -18.4, -9.6, 3.5, -16.8); m.box(WHITE, -11.4, 3.5, -18.4, -10.8, 3.62, -16.8); m.box(DARK, -15.2, 3, -11.9, -14.1, 4, -10.9); // bed, chest
    m.gable(WOOD, -19, -19, -9, -9, 5.6, 2.4); m.roof(DARK, -19.7, -19.6, -8.3, -8.4, 5.42, 2.75, 0.14); m.roof(ROOF, -19.8, -19.7, -8.2, -8.3, 5.52, 2.79, 0.32);
    for (const z of [-19.05, -8.95]) m.round(LIGHT, -14, z, 0.01, 6.6, 6.6, 6);
    // barn with a loft
    m.wall(RED, 8, 0, -20, 8.3, 4.2, -11, [[-17, -13, 0, 3.2]], WHITE); m.wall(RED, 17.7, 0, -20, 18, 4.2, -11, [], WHITE); m.wall(RED, 8.3, 0, -20, 17.7, 4.2, -19.7, [[8.7, 10.5, 0, 2.6]], WHITE); m.wall(RED, 8.3, 0, -11.3, 17.7, 4.2, -11, [[11, 14, 0, 2.9], [15.7, 17.3, 3.1, 4.05]], WHITE);
    m.box('8a6a4a', 8.2, 0, -19.8, 17.8, 0.04, -11.2); m.box(PLANK, 14.6, 2.2, -19.7, 17.7, 2.4, -11.3); m.ramp(PLANK, 10.8, -19.7, 14.6, -17.8, 0.03, 2.4, '+x'); m.box(DARK, 14.6, 2.4, -17.8, 14.75, 3.2, -11.3); for (const z of [-17.6, -14.4]) m.box(DARK, 14.6, 0, z - 0.12, 14.84, 2.2, z + 0.12);
    bales(11.4, -14.6, 0.03); bales(11.4, -13.7, 0.03); bales(11.5, -14.1, 0.93); bales(16.9, -12.9, 0.03); bales(16.6, -16.2, 2.4);
    m.gable(RED, 8, -20, 18, -11, 4.2, 2.3); m.roof(DARK, 7.4, -20.5, 18.6, -10.5, 4.02, 2.63, 0.14); m.roof(ROOF, 7.3, -20.6, 18.7, -10.4, 4.12, 2.67, 0.32);
    // street: town gate, well, sledge, snow walls
    for (const x of [-3.4, 3.4]) { m.box(DARK, x - 0.18, 0, -22.2, x + 0.18, 3.9, -21.8); m.box(ROOF, x - 0.26, 3.9, -22.3, x + 0.26, 4.05, -21.7); } m.box(team, -3.22, 3, -22.1, 3.22, 3.6, -21.9);
    m.round(STONE, -4, -11.3, 0.95, 0, 0.95, 8); for (const x of [-4.75, -3.25]) m.box(DARK, x - 0.07, 0.9, -11.37, x + 0.07, 2.3, -11.23); m.roof(ROOF, -5.1, -12.2, -2.9, -10.4, 2.2, 0.6, 0.16);
    m.box(RED, 2.7, 0.25, -11.1, 5.3, 0.95, -9.9); m.box(DARK, 2.4, 0, -11, 5.6, 0.12, -10.8); m.box(DARK, 2.4, 0, -10.2, 5.6, 0.12, -10); m.box(DARK, 3, 0.12, -10.9, 5, 0.25, -10.1); m.box(RED, 5, 0.95, -11.1, 5.3, 1.4, -9.9); present('2f62e0', 3.5, -10.6, 0.32, 0.95); present('3f9d5a', 4.3, -10.4, 0.28, 0.95); // sledge
    m.rock(SNOW, -4.9, -19, 1.1, 1.2); m.rock(SNOW, 5.2, -19.6, 1.2, 1.15); m.rock(SNOW, 0.4, -15.4, 0.9, 1);
    // square: market stall, snowman, lamps, presents
    m.box(WOOD, -7.6, 0, -6.6, -4.4, 1.05, -5.9); m.box(PLANK, -7.7, 1.05, -6.7, -4.3, 1.12, -5.8); for (const x of [-7.6, -4.4]) for (const z of [-7.9, -5.6]) m.box(DARK, x - 0.07, 0, z - 0.07, x + 0.07, 2.35, z + 0.07); for (let i = 0; i < 6; i++) m.box(i % 2 ? WHITE : RED, -7.8 + i * 0.6, 2.35, -8.2, -7.2 + i * 0.6, 2.5, -5.3); m.box(ROOF, -7.7, 2.5, -8.1, -4.3, 2.66, -5.4);
    m.ball(WHITE, 6.2, -5, 0.72, 0); m.ball(WHITE, 6.2, -5, 0.52, 1.02); m.ball(WHITE, 6.2, -5, 0.34, 1.78); m.round(DARK, 6.2, -5, 0.42, 2.36, 2.42, 8); m.round(DARK, 6.2, -5, 0.26, 2.42, 2.8, 8); m.box('f08a2c', 6.14, 2.06, -4.72, 6.26, 2.16, -4.3);
    lamp(-8.2, -8.2); lamp(7.2, -10); lamp(3.3, -20.4); present('d8323f', 3.7, -1.3, 0.75, 0, 1.7, 0.12); present('2f62e0', 2.6, -2.4, 0.42); present('3f9d5a', 1.4, -2.75, 0.32); // presents, a big one to hide behind
    // frozen pond on the left side of the square, with a fishing hut
    const pond = y => Array.from({ length: 10 }, (_, i) => { const a = i / 10 * 6.2832; return [-15.6 + Math.cos(a) * (4.6 + (i % 3) * 0.3), y, Math.sin(a) * (3.4 + (i % 2) * 0.4)]; }); m.solid(ICE, pond(0), pond(0.02));
    m.box(WOOD, -22, 0, 3.6, -19.8, 2.3, 5.8); m.box(DARK, -21.3, 0, 3.55, -20.5, 1.9, 3.65); m.gable(WOOD, -22, 3.6, -19.8, 5.8, 2.3, 0.62); m.roof(ROOF, -22.4, 3.3, -19.4, 6.1, 2.1, 0.86, 0.25); m.rock(SNOW, -20.9, -4.2, 1.2, 1.25); m.rock(SNOW, -11, -3.6, 1, 1.15); m.rock(SNOW, -12.4, 4.6, 1.1, 1.1); m.rock(SNOW, -9.8, 1.2, 0.8, 0.9);
    // lanes at the outside: firewood behind the inn, trees next to the barn
    m.box(WOOD, -20, 0, -16.6, -19, 1.25, -13.4); m.box(ROOF, -20.05, 1.25, -16.65, -19, 1.37, -13.35); m.rock(SNOW, -21.7, -10.6, 1, 1.15);
    pine(20.8, -16.8, 1.15); pine(21.1, -21.5); m.box(DARK, 18.6, 0, -13.2, 20.4, 0.5, -12.4); m.box(DARK, 18.6, 0.5, -13.05, 20.4, 0.95, -12.55); m.pad(20.9, -9.3);
    // start area: two cabins, a fence, trees
    for (const [x, z] of [[-8.6, -27.4], [4.6, -27.8]]) { m.box(WOOD, x, 0, z, x + 4, 2.6, z + 3.8); m.box(LIGHT, x + 0.6, 1.1, z + 3.75, x + 1.5, 1.9, z + 3.85); m.box(DARK, x + 2.3, 0, z + 3.75, x + 3.3, 2, z + 3.86); m.gable(WOOD, x, z, x + 4, z + 3.8, 2.6, 1.3); m.roof(ROOF, x - 0.5, z - 0.4, x + 4.5, z + 4.2, 2.42, 1.62, 0.28); }
    for (let i = 0; i < 4; i++) m.box(DARK, -22.6 + i * 2, 0, -22.7, -22.44 + i * 2, 1.15, -22.54); for (const y of [0.4, 0.85]) m.box(WOOD, -22.58, y, -22.68, -16.46, y + 0.18, -22.56);
    pine(-20.6, -27.2, 1.2); pine(-13, -29); pine(12.6, -29.2, 1.1); pine(20.2, -27.6); m.rock(SNOW, -13.4, -22.6, 1.5, 1.3); m.rock(SNOW, 13.2, -23.6, 1.4, 1.2);
  });
  m.save('Village.glb', { ground: 'ccd7e4', hills: 'c3d0de', trees: '3f6e58', haze: 'dbe5ef', sky: '7fa9d8', snow: 1 });
}
